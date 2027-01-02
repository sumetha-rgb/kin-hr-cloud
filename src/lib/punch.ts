import { and, desc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { attendanceExemptions, attendanceLogs, departments, employees, pairShiftAssignments, requests, shiftAssignments, shifts } from "@/db/schema";
import { describeRun, isOpenPunch, OPEN_HOURS, punchSummary, runAtEntry, shiftWindow, type Roster } from "./shift-runs";
import { countsReal } from "./trial";
import { loadPairRoster, loadRosterSpan } from "./roster";
import { addDays, atBkk, bkkDateStr } from "./time";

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

/** วันนี้ + รายการสุดท้ายก่อนเที่ยงคืน อาศัยดัชนี employee_id, punched_at ไม่จำกัดจำนวนวัน */
export function punchLookback(employeeId: number, dayStart: Date) {
  return sql<Date>`coalesce((select p.punched_at from attendance_logs p
    where p.employee_id = ${employeeId} and p.punched_at < ${dayStart.toISOString()}::timestamptz
    order by p.punched_at desc limit 1), ${dayStart.toISOString()}::timestamptz)`;
}

const entryRoster = cache(async (employeeId: number, timestamp: number) => {
  const entry = new Date(timestamp);
  const date = bkkDateStr(entry);
  const [{ roster, byId, from, to }, pair] = await Promise.all([
    loadRosterSpan(addDays(date, -1), addDays(date, 1), [employeeId]),
    loadPairRoster(date, date, [employeeId]),
  ]);
  const own: Roster = roster.get(employeeId) ?? new Map();
  const other = byId.get(pair.get(employeeId)?.get(date) ?? 0);
  if ((runAtEntry(own, entry)?.length ?? 0) > 1) {
    const [leaves, exemptions, [employment]] = await Promise.all([
      db.select({ start: requests.startDate, end: requests.endDate }).from(requests).where(and(
        eq(requests.employeeId, employeeId), eq(requests.type, "leave"), eq(requests.status, "approved"),
        gte(requests.days, "1"), lte(requests.startDate, to), gte(requests.endDate, from), countsReal,
      )),
      db.select({ start: attendanceExemptions.startDate, end: attendanceExemptions.endDate }).from(attendanceExemptions).where(and(
        eq(attendanceExemptions.employeeId, employeeId), lte(attendanceExemptions.startDate, to),
        or(isNull(attendanceExemptions.endDate), gte(attendanceExemptions.endDate, from)),
      )),
      db.select({ start: employees.startDate, end: employees.endDate }).from(employees).where(eq(employees.id, employeeId)),
    ]);
    for (const d of own.keys()) {
      if ((employment && (d < employment.start || (employment.end && d > employment.end))) ||
          [...leaves, ...exemptions].some((x) => x.start && d >= x.start && (!x.end || d <= x.end))) own.delete(d);
    }
  }
  const run = runAtEntry(own, entry);
  // รักษากฎเดิมของคนทำสองฝ่ายในวันเดียวกัน
  const windows = [own.get(date), other].filter((s) => !!s).map((s) => shiftWindow(date, s));
  const start = Math.min(...windows.map((w) => +w.start));
  const end = Math.max(...windows.map((w) => +w.end));
  const pairUntil = other && end - start > OPEN_HOURS * 3600_000 ? Math.max(...windows.map((w) => +w.to)) : 0;
  return { run, pairUntil };
});

type PunchRow = { type: "in" | "out"; punchedAt: Date };

/** ใช้เกณฑ์เดียวกันในหน้าสแกน แถบเมนู และ API */
export async function punchContext<T extends PunchRow>(employeeId: number, rows: T[], now = new Date()) {
  const last = rows.at(-1);
  if (last?.type !== "in" || last.punchedAt > now) return null;
  const { run, pairUntil } = await entryRoster(employeeId, +last.punchedAt);
  if (!isOpenPunch(last.punchedAt, now, run) && +now > pairUntil) return null;
  return { open: last, run: run && describeRun(run, last.punchedAt) };
}

export async function openIn<T extends PunchRow>(employeeId: number, rows: T[]) {
  return (await punchContext(employeeId, rows))?.open ?? null;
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
    .where(and(eq(attendanceLogs.employeeId, employeeId), lte(attendanceLogs.punchedAt, new Date())))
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

/** หน้าแรก หน้าลงเวลา และแถบล่างใช้ผลเดียวกันภายในคำขอเดียว */
export const loadPunchView = cache(async (employeeId: number) => {
  const now = new Date();
  const today = bkkDateStr(now);
  const dayStart = atBkk(today);
  // เวรเริ่มหลังเที่ยงคืนอาจเปิดให้ลงเวลาตั้งแต่เย็นวันก่อน
  const assignments = (table: typeof shiftAssignments | typeof pairShiftAssignments) =>
    db.select({ date: table.date, code: shifts.code, startTime: shifts.startTime, endTime: shifts.endTime })
      .from(table)
      .innerJoin(shifts, eq(table.shiftId, shifts.id))
      .where(and(eq(table.employeeId, employeeId), gte(table.date, today), lte(table.date, addDays(today, 1))));
  const [rows, schedule] = await Promise.all([
    db.select({
      id: attendanceLogs.id, type: attendanceLogs.type, punchedAt: attendanceLogs.punchedAt,
      method: attendanceLogs.method, note: attendanceLogs.note,
    }).from(attendanceLogs)
      .where(and(eq(attendanceLogs.employeeId, employeeId), gte(attendanceLogs.punchedAt, punchLookback(employeeId, dayStart)), lte(attendanceLogs.punchedAt, now)))
      .orderBy(attendanceLogs.punchedAt, attendanceLogs.id),
    assignments(shiftAssignments).unionAll(assignments(pairShiftAssignments)),
  ]);
  const context = await punchContext(employeeId, rows, now);
  const open = context?.open ?? null;
  return { ...punchSummary(rows, schedule, open, now), open, run: context?.run, now, dayStart };
});
