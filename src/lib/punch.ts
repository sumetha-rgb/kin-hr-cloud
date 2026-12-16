import { and, desc, eq, gte, isNull, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { attendanceExemptions, attendanceLogs, departments } from "@/db/schema";
import { atBkk, bkkDateStr } from "./time";

/**
 * การสแกนเข้าที่ยังไม่ได้สแกนออก นับย้อนหลังกี่ชั่วโมง
 * ใช้ช่วงเวลาแทน "วันนี้" เพื่อให้กะข้ามวัน (เข้า 22:00 ออก 07:00) สแกนออกได้หลังเที่ยงคืน
 * ถ้าลืมสแกนออกเกินช่วงนี้ ระบบจะถือว่าเริ่มกะใหม่ (HR แก้เวลาที่ลืมได้ภายหลัง)
 */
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

export const OPEN_PUNCH_HOURS = 18;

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

/** รายการล่าสุดในช่วง OPEN_PUNCH_HOURS — ถ้าเป็น "in" แปลว่ากำลังทำงานอยู่ ต้องสแกนออก */
export async function lastRecentPunch(employeeId: number) {
  const [last] = await db
    .select({ type: attendanceLogs.type, punchedAt: attendanceLogs.punchedAt })
    .from(attendanceLogs)
    .where(and(eq(attendanceLogs.employeeId, employeeId), gte(attendanceLogs.punchedAt, new Date(Date.now() - OPEN_PUNCH_HOURS * 3_600_000))))
    .orderBy(desc(attendanceLogs.punchedAt))
    .limit(1);
  return last ?? null;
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

/** ขั้นถัดไป: ยังไม่ได้สแกนเข้า → "in" · สแกนเข้าแล้ว → "out" */
export function nextPunchType(last: { type: "in" | "out" } | null): "in" | "out" {
  return last?.type === "in" ? "out" : "in";
}

/** สถานะปุ่มลงเวลาบนแถบล่าง: "in" ต้องสแกนเข้า · "out" ต้องสแกนออก · "done" วันนี้เข้า-ออกครบแล้ว (ตรรกะเดียวกับหน้า /checkin) */
export async function punchState(employeeId: number): Promise<"in" | "out" | "done"> {
  const dayStart = atBkk(bkkDateStr());
  const openFrom = new Date(Date.now() - OPEN_PUNCH_HOURS * 3_600_000);
  const rows = await db
    .select({ type: attendanceLogs.type, punchedAt: attendanceLogs.punchedAt })
    .from(attendanceLogs)
    .where(and(eq(attendanceLogs.employeeId, employeeId), gte(attendanceLogs.punchedAt, openFrom < dayStart ? openFrom : dayStart)))
    .orderBy(attendanceLogs.punchedAt);
  const last = rows.findLast((r) => r.punchedAt >= openFrom) ?? null;
  if (nextPunchType(last) === "out") return "out";
  const today = rows.filter((r) => r.punchedAt >= dayStart);
  const lastIn = today.findLast((r) => r.type === "in");
  const lastOut = today.findLast((r) => r.type === "out");
  return lastIn && lastOut && lastOut.punchedAt > lastIn.punchedAt ? "done" : "in";
}
