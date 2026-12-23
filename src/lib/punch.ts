import { and, desc, eq, gte, isNull, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { attendanceExemptions, attendanceLogs, departments } from "@/db/schema";
import { shiftWindow } from "./attendance";
import { loadPairRoster, loadRoster, shiftsById } from "./roster";
import { atBkk, bkkDateStr } from "./time";

/** รอบเข้า-ออกของวัน (เข้า → ออก) · offsite = สแกนเข้ารอบนั้นนอกพื้นที่สาขา */
export type PunchRound = { in: Date | null; out: Date | null; offsite: boolean };

/** จับคู่รายการสแกน (เรียงตามเวลา) เป็นรอบ: เข้า → ออกถัดไป · ออกที่ไม่มีเข้าก่อนหน้า = รอบที่ไม่มีเวลาเข้า */
export function punchRounds(logs: { type: string; punchedAt: Date; note: string | null }[]): PunchRound[] {
  const rounds: PunchRound[] = [];
  for (const l of logs) {
    const cur = rounds.at(-1);
    if (l.type === "in") rounds.push({ in: l.punchedAt, out: null, offsite: !!l.note?.includes("นอก") });
    else if (cur && cur.in && !cur.out) cur.out = l.punchedAt;
    else rounds.push({ in: null, out: l.punchedAt, offsite: false });
  }
  return rounds;
}

/**
 * การสแกนเข้าที่ยังไม่ได้สแกนออก นับย้อนหลังกี่ชั่วโมง
 * ใช้ช่วงเวลาแทน "วันนี้" เพื่อให้กะข้ามวัน (เข้า 22:00 ออก 07:00) สแกนออกได้หลังเที่ยงคืน
 * ถ้าลืมสแกนออกเกินช่วงนี้ ระบบจะถือว่าเริ่มกะใหม่ (HR แก้เวลาที่ลืมได้ภายหลัง)
 * เวรที่ยาวกว่านี้ (D+N 24 ชม. หรือ 2 เวรต่อกันของคนทำ 2 ฝ่าย) ดูจากตารางเวร: สแกนออกได้ถึง 6 ชม. หลังเลิกเวร
 */
const OPEN_PUNCH_HOURS = 18;
/** ดึงรายการสแกนย้อนหลังเท่านี้ก่อนส่งให้ openIn: เวร 24 ชม. + เข้าก่อนเวลา 4 ชม. + ออกหลังเลิกเวร 6 ชม. */
const LOOKBACK_HOURS = 34;
export const punchLookback = () => new Date(Date.now() - LOOKBACK_HOURS * 3_600_000);

/** เวรของวันที่สแกนเข้ายาวกว่า OPEN_PUNCH_HOURS → สแกนออกได้ถึงเมื่อไร · เวรปกติ = null */
async function longShiftUntil(employeeId: number, inAt: Date): Promise<Date | null> {
  const date = bkkDateStr(inAt);
  const [own, pair, byId] = await Promise.all([loadRoster(date, date, [employeeId]), loadPairRoster(date, date, [employeeId]), shiftsById()]);
  const windows = [own, pair]
    .map((r) => byId.get(r.get(employeeId)?.get(date) ?? 0))
    .filter((s) => !!s)
    .map((s) => shiftWindow(date, s));
  if (!windows.length) return null;
  const start = Math.min(...windows.map((w) => +w.start));
  const end = Math.max(...windows.map((w) => +w.end));
  return end - start > OPEN_PUNCH_HOURS * 3_600_000 ? new Date(Math.max(...windows.map((w) => +w.to))) : null;
}

/** รายการ "เข้า" ที่ยังไม่ได้สแกนออก (กำลังทำงานอยู่) · rows = รายการตั้งแต่ punchLookback() เรียงตามเวลา · null = ขั้นถัดไปคือสแกนเข้า */
export async function openIn<T extends { type: "in" | "out"; punchedAt: Date }>(employeeId: number, rows: T[]): Promise<T | null> {
  const last = rows.at(-1);
  if (last?.type !== "in") return null;
  const now = Date.now();
  if (now - +last.punchedAt <= OPEN_PUNCH_HOURS * 3_600_000) return last;
  const until = await longShiftUntil(employeeId, last.punchedAt);
  return until && now <= +until ? last : null;
}

/** วันนี้ HR ตั้งว่าไม่ต้องลงเวลาหรือไม่ (ช่วงวันรายคน เช่น ปฏิบัติงานนอกสถานที่) — คืนเหตุผลและวันสิ้นสุด */
export async function exemptToday(employeeId: number): Promise<{ reason: string; endDate: string | null } | null> {
  const today = bkkDateStr();
  const [x] = await db
    .select({ reason: attendanceExemptions.reason, endDate: attendanceExemptions.endDate })
    .from(attendanceExemptions)
    .where(
      and(
        eq(attendanceExemptions.employeeId, employeeId),
        lte(attendanceExemptions.startDate, today),
        or(isNull(attendanceExemptions.endDate), gte(attendanceExemptions.endDate, today)),
      ),
    )
    .limit(1);
  return x ?? null;
}

/** ขั้นถัดไปที่ทำได้: กำลังทำงานอยู่ → "out" · ยังไม่ได้สแกนเข้า → "in" */
export async function nextPunch(employeeId: number): Promise<"in" | "out"> {
  const rows = await db
    .select({ type: attendanceLogs.type, punchedAt: attendanceLogs.punchedAt })
    .from(attendanceLogs)
    .where(and(eq(attendanceLogs.employeeId, employeeId), gte(attendanceLogs.punchedAt, punchLookback())))
    .orderBy(desc(attendanceLogs.punchedAt))
    .limit(1);
  return (await openIn(employeeId, rows)) ? "out" : "in";
}

/**
 * แผนกที่เปิด "สแกนเข้านอกพื้นที่ได้หลังรอบแรก" (เช่น การพยาบาล พาผู้ป่วยไปโรงพยาบาล)
 *  - off: แผนกไม่ได้เปิดกฎนี้
 *  - locked: เปิดแล้ว แต่วันนี้ยังไม่ได้สแกนเข้า (ในพื้นที่สาขา) แล้วสแกนออกครบรอบแรก
 *  - unlocked: ลงรอบแรกที่สาขาครบแล้ว → รอบถัดไปสแกนเข้านอกพื้นที่ได้
 */
export async function offsiteAfterFirst(employeeId: number, departmentId: number | null): Promise<"off" | "locked" | "unlocked"> {
  if (!departmentId) return "off";
  const [d] = await db.select({ on: departments.offsiteAfterFirstRound }).from(departments).where(eq(departments.id, departmentId));
  if (!d?.on) return "off";
  const rows = await db
    .select({ type: attendanceLogs.type, branchId: attendanceLogs.branchId })
    .from(attendanceLogs)
    .where(and(eq(attendanceLogs.employeeId, employeeId), gte(attendanceLogs.punchedAt, atBkk(bkkDateStr()))))
    .orderBy(attendanceLogs.punchedAt);
  const firstAtBranch = rows.findIndex((r) => r.type === "in" && r.branchId != null);
  return firstAtBranch >= 0 && rows.slice(firstAtBranch + 1).some((r) => r.type === "out") ? "unlocked" : "locked";
}

/** สถานะปุ่มลงเวลาบนแถบล่าง: "in" ต้องสแกนเข้า · "out" ต้องสแกนออก · "done" วันนี้เข้า-ออกครบแล้ว (ตรรกะเดียวกับหน้า /checkin) */
export async function punchState(employeeId: number): Promise<"in" | "out" | "done"> {
  const dayStart = atBkk(bkkDateStr());
  const rows = await db
    .select({ type: attendanceLogs.type, punchedAt: attendanceLogs.punchedAt })
    .from(attendanceLogs)
    .where(and(eq(attendanceLogs.employeeId, employeeId), gte(attendanceLogs.punchedAt, punchLookback())))
    .orderBy(attendanceLogs.punchedAt);
  if (await openIn(employeeId, rows)) return "out";
  const today = rows.filter((r) => r.punchedAt >= dayStart);
  const lastIn = today.findLast((r) => r.type === "in");
  const lastOut = today.findLast((r) => r.type === "out");
  return lastIn && lastOut && lastOut.punchedAt > lastIn.punchedAt ? "done" : "in";
}
