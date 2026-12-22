import { and, gte, inArray, lte } from "drizzle-orm";
import { db } from "@/db";
import { pairShiftAssignments, shiftAssignments, shifts, type Shift } from "@/db/schema";
import { isWorkDay } from "./attendance";
import { addDays } from "./time";

/** ตารางเวร: Map<employeeId, Map<date, shiftId | null>> — null = หยุด */
export type RosterMap = Map<number, Map<string, number | null>>;

export async function loadRoster(start: string, end: string, employeeIds?: number[]): Promise<RosterMap> {
  if (employeeIds && !employeeIds.length) return new Map();
  const rows = await db
    .select({ employeeId: shiftAssignments.employeeId, date: shiftAssignments.date, shiftId: shiftAssignments.shiftId })
    .from(shiftAssignments)
    .where(and(gte(shiftAssignments.date, start), lte(shiftAssignments.date, end), employeeIds ? inArray(shiftAssignments.employeeId, employeeIds) : undefined));
  const out: RosterMap = new Map();
  for (const r of rows) {
    if (!out.has(r.employeeId)) out.set(r.employeeId, new Map());
    out.get(r.employeeId)!.set(r.date, r.shiftId);
  }
  return out;
}

/** เวรที่ทำให้อีกฝ่าย (คนที่ติ๊ก "ทำงานได้ทั้ง 2 ฝ่าย") — รูปแบบเดียวกับ loadRoster · ไม่มีวันนั้น = ไม่มีเวรของอีกฝ่าย */
export async function loadPairRoster(start: string, end: string, employeeIds: number[]): Promise<RosterMap> {
  if (!employeeIds.length) return new Map();
  const rows = await db
    .select({ employeeId: pairShiftAssignments.employeeId, date: pairShiftAssignments.date, shiftId: pairShiftAssignments.shiftId })
    .from(pairShiftAssignments)
    .where(and(gte(pairShiftAssignments.date, start), lte(pairShiftAssignments.date, end), inArray(pairShiftAssignments.employeeId, employeeIds)));
  const out: RosterMap = new Map();
  for (const r of rows) {
    if (!out.has(r.employeeId)) out.set(r.employeeId, new Map());
    out.get(r.employeeId)!.set(r.date, r.shiftId);
  }
  return out;
}

export async function shiftsById() {
  return new Map((await db.select().from(shifts)).map((s) => [s.id, s]));
}

export type AttendanceMode = "shift" | "roster" | "exempt";

/** วิธีนับวันทำงานจริง: ตำแหน่งที่ติ๊ก "ไม่ต้องลงเวลา" (เช่น ผู้จัดการ) มีผลเหนือค่าของพนักงาน */
export function effectiveMode(emp: { attendanceMode: AttendanceMode }, positionNoClock?: boolean | null): AttendanceMode {
  return positionNoClock ? "exempt" : emp.attendanceMode;
}

export const MODE_LABEL: Record<AttendanceMode, string> = {
  shift: "ตามกะประจำ",
  roster: "ตามตารางเวร",
  exempt: "ไม่ต้องลงเวลา",
};

/** กะที่ต้องทำจริงวันนั้น: ตามตารางเวร (ถ้ามี) มิฉะนั้นตามกะประจำ (คนที่ทำงานตามตารางเวร = หยุด) — null = วันหยุด */
export function effectiveShiftId(
  emp: { id: number; shiftId: number | null; attendanceMode?: AttendanceMode; workDays?: string | null },
  date: string,
  roster: RosterMap,
  byId: Map<number, Shift>,
): number | null {
  const r = roster.get(emp.id);
  if (r?.has(date)) return r.get(date) ?? null;
  if (emp.attendanceMode === "roster") return null;
  const s = emp.shiftId ? byId.get(emp.shiftId) : undefined;
  // วันทำงานต่อสัปดาห์เฉพาะคน (ถ้า HR ตั้งไว้) แทนวันทำงานของกะ
  return s && isWorkDay(date, emp.workDays ? { ...s, workDays: emp.workDays } : s) ? s.id : null;
}

/** ป้ายสั้นของกะ: รหัสที่ตั้งไว้ (เช่น D, N, Kn3) หรือเวลา เช่น 08-17, 19-07 */
export function shiftShort(s: { startTime: string; endTime: string; code?: string | null } | undefined | null) {
  if (!s) return "หยุด";
  return s.code || `${s.startTime.slice(0, 2)}-${s.endTime.slice(0, 2)}`;
}

/** สีประจำกะ (24 ชม. = เหลือง, กะดึก = ม่วง, กะเช้ายาว = ฟ้า, กะปกติ = เขียว) */
export function shiftTone(s: { startTime: string; endTime: string } | undefined | null) {
  if (!s) return "bg-stone-100 text-stone-500";
  if (s.endTime === s.startTime) return "bg-amber-100 text-amber-900"; // 24 ชม. เช่น D+N
  if (s.endTime < s.startTime) return "bg-violet-100 text-violet-800";
  if (s.startTime < "08:00") return "bg-sky-100 text-sky-800";
  return "bg-emerald-100 text-emerald-800";
}

/** ช่องที่พนักงานขอหยุด (แบบตาราง Excel เดิม): ดำ = พื้นดำตัวแดง · เทา = พื้นเทาตัวแดง — ยังแสดงรหัสเวรเดิมถ้ายังจัดไว้ หัวหน้าเป็นคนตัดสินว่าจะให้หยุดไหม */
export const offTone = (k: "must" | "prefer") => (k === "must" ? "bg-stone-900 text-red-500" : "bg-stone-300 text-red-600");
/** ป้ายชื่อคนที่ขอหยุด (ตัวหนังสือยาว ใช้สีอ่านง่าย) */
export const offChipTone = (k: "must" | "prefer") => (k === "must" ? "bg-stone-900 text-white" : "bg-stone-300 text-stone-900");
/** แถบสีมุมมองเดือน (ไม่มีตัวอักษร) */
export const offBarTone = (k: "must" | "prefer") => (k === "must" ? "bg-stone-900" : "bg-stone-300");
export const offTitle = (k: "must" | "prefer") => (k === "must" ? "ขอหยุด (ดำ · ต้องหยุดจริง)" : "ขอหยุด (เทา · สลับได้)");

/** รอบตารางเวร: วันที่ 26 ของเดือนก่อน ถึง 25 ของเดือนนี้ (ตามตาราง Excel ของฝ่ายการพยาบาลและสหวิชาชีพ) */
export const ROSTER_CYCLE_START_DAY = 26;

/** รอบเวรของเดือน ym ("2026-12" = 26 พ.ย. – 25 ธ.ค.) · ไม่ระบุ = รอบที่มีวันนี้ */
export function rosterCycle(today: string, ym?: string) {
  let y: number, m: number;
  if (ym && /^\d{4}-\d{2}$/.test(ym)) [y, m] = ym.split("-").map(Number);
  else {
    [y, m] = today.slice(0, 7).split("-").map(Number);
    if (Number(today.slice(8)) >= ROSTER_CYCLE_START_DAY) m === 12 ? ((y += 1), (m = 1)) : (m += 1);
  }
  const key = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, "0")}`;
  const prevYm = m === 1 ? key(y - 1, 12) : key(y, m - 1);
  const nextYm = m === 12 ? key(y + 1, 1) : key(y, m + 1);
  const d = String(ROSTER_CYCLE_START_DAY).padStart(2, "0");
  return { ym: key(y, m), year: y, month: m, start: `${prevYm}-${d}`, end: addDays(`${key(y, m)}-${d}`, -1), prev: prevYm, next: nextYm };
}

/** ข้อมูลช่องตารางเวรของพนักงาน 1 คนในช่วงวันที่ (ใช้กับ RosterGrid) */
export function rosterCells(
  emp: { id: number; shiftId: number | null; attendanceMode: AttendanceMode; workDays?: string | null },
  dates: string[],
  roster: RosterMap,
  byId: Map<number, Shift>,
) {
  const r = roster.get(emp.id);
  const regularShift = emp.attendanceMode === "roster" || !emp.shiftId ? undefined : byId.get(emp.shiftId);
  return dates.map((d) => {
    const assigned = !!r?.has(d);
    const regular = regularShift && isWorkDay(d, emp.workDays ? { ...regularShift, workDays: emp.workDays } : regularShift) ? regularShift : null;
    const sid = assigned ? (r!.get(d) ?? null) : (regular?.id ?? null);
    return {
      assigned,
      value: assigned ? (r!.get(d) === null ? "off" : String(r!.get(d))) : "",
      shift: sid ? (byId.get(sid) ?? null) : null,
      regular,
    };
  });
}

/**
 * ช่องตารางเวรตามแผนกที่เปิดดู — คนทำ 2 ฝ่ายมีเวรได้ 2 ชุด
 *  asPair = false: shift = เวรแผนกตัวเอง · other = เวรที่ทำให้อีกฝ่าย
 *  asPair = true (ดูในตารางของแผนกคู่): shift = เวรที่ทำให้แผนกนี้ · other = เวรแผนกตัวเอง
 */
export function deptCells(emp: Parameters<typeof rosterCells>[0], dates: string[], roster: RosterMap, pair: RosterMap, byId: Map<number, Shift>, asPair: boolean) {
  const own = rosterCells(emp, dates, roster, byId);
  const p = pair.get(emp.id);
  return own.map((c, i) => {
    const sid = p?.get(dates[i]) ?? null;
    const ps = sid ? (byId.get(sid) ?? null) : null;
    return asPair ? { assigned: !!ps, value: ps ? String(ps.id) : "", shift: ps, regular: null, other: c.shift } : { ...c, other: ps };
  });
}
