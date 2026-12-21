import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "@/db";
import { dayOffRequests, departments, employees, positions } from "@/db/schema";
import { effectiveMode } from "./roster";
import { activeStaff } from "./staff";

/**
 * ขอวันหยุดล่วงหน้า (ตามตาราง Excel เดิมของสหวิชาชีพ) — ใช้เฉพาะแผนกที่เปิด "dayOffPlanning" (วิชาชีพ/กายภาพ):
 * - "ดำ" (must)  = ต้องการหยุดจริง ได้หยุดแน่นอน
 * - "เทา" (prefer) = อยากหยุด ถ้าคนไม่พอหัวหน้าสลับให้มาทำงานได้
 * - Full time 8 วัน/รอบ (ดำ 4 เทา 4) · Part time (จ่ายรายวัน) 6 วัน/รอบ (ดำ 4 เทา 2)
 * - ห้ามหยุดตรงกันจนคนอยู่เวรเหลือน้อยกว่า "คนขั้นต่ำต่อวัน" ของแผนก
 */
export type DayOffKind = "must" | "prefer";
export const DAYOFF_LABEL: Record<DayOffKind, string> = { must: "ดำ", prefer: "เทา" };
export const DAYOFF_HINT: Record<DayOffKind, string> = { must: "ต้องการหยุดจริง", prefer: "อยากหยุด สลับได้" };

export function dayOffQuota(e: { payType: "monthly" | "daily" }) {
  return e.payType === "daily" ? { must: 4, prefer: 2, label: "Part time" } : { must: 4, prefer: 4, label: "Full time" };
}

export type DayOffRow = { employeeId: number; date: string; kind: DayOffKind; status: "pending" | "approved" | "rejected"; note: string | null };

export async function loadDayOffs(start: string, end: string, employeeIds: number[]): Promise<DayOffRow[]> {
  if (!employeeIds.length) return [];
  return db
    .select({ employeeId: dayOffRequests.employeeId, date: dayOffRequests.date, kind: dayOffRequests.kind, status: dayOffRequests.status, note: dayOffRequests.note })
    .from(dayOffRequests)
    .where(and(inArray(dayOffRequests.employeeId, employeeIds), gte(dayOffRequests.date, start), lte(dayOffRequests.date, end)));
}

/** Map<employeeId, Map<date, kind>> เฉพาะคำขอที่ยังมีผล (รออนุมัติ/อนุมัติแล้ว) */
export function dayOffMap(rows: DayOffRow[]) {
  const m = new Map<number, Map<string, DayOffKind>>();
  for (const r of rows) {
    if (r.status === "rejected") continue;
    if (!m.has(r.employeeId)) m.set(r.employeeId, new Map());
    m.get(r.employeeId)!.set(r.date, r.kind);
  }
  return m;
}

/** ทีมที่นับคนขั้นต่ำ: คนในแผนก (สาขาเดียวกัน) ที่ทำงานตามตารางเวร/กะ (ไม่รวมคนที่ไม่ต้องลงเวลา) */
export async function dayOffTeam(emp: { id: number; departmentId: number | null; branchId: number | null }) {
  if (!emp.departmentId) return { members: [{ id: emp.id, name: "" }], minOnDuty: null as number | null, deptName: "", planning: false, simple: false, cutoffDay: null as number | null };
  const [[dept], rows] = await Promise.all([
    db.select({ name: departments.name, minOnDuty: departments.minOnDuty, planning: departments.dayOffPlanning, simple: departments.dayOffSimple, cutoffDay: departments.dayOffCutoffDay }).from(departments).where(eq(departments.id, emp.departmentId)),
    db
      .select({ e: employees, noClock: positions.noClock })
      .from(employees)
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .where(and(eq(employees.departmentId, emp.departmentId), activeStaff, emp.branchId ? eq(employees.branchId, emp.branchId) : undefined)),
  ]);
  const members = rows
    .filter((x) => effectiveMode(x.e, x.noClock) !== "exempt")
    .map((x) => ({ id: x.e.id, name: x.e.nickname || x.e.firstName }));
  return { members, minOnDuty: dept?.minOnDuty ?? null, deptName: dept?.name ?? "", planning: !!dept?.planning, simple: !!dept?.simple, cutoffDay: dept?.cutoffDay ?? null };
}

/**
 * วันปิดรับขอวันหยุด (ดำ/เทา) ของรอบเวร — วันที่ cutoffDay ของเดือนที่รอบเริ่ม
 * เช่น รอบ ม.ค. (26 ธ.ค.–25 ม.ค.) ตั้ง 15 → ปิดรับ 15 ธ.ค. · null = ไม่ปิดรับ (หัวหน้าตั้งที่หน้าจัดตารางเวร)
 */
export function dayOffDeadline(cycleStart: string, cutoffDay: number | null | undefined) {
  if (!cutoffDay) return null;
  return `${cycleStart.slice(0, 8)}${String(Math.min(25, Math.max(1, cutoffDay))).padStart(2, "0")}`;
}

/** ข้อความปิดรับ (ตัวหนังสือสีแดงในหน้าของพนักงาน) · closed = เลยวันปิดรับแล้ว */
export function dayOffDeadlineInfo(cycleStart: string, cutoffDay: number | null | undefined, today: string) {
  const d = dayOffDeadline(cycleStart, cutoffDay);
  if (!d) return null;
  const days = Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);
  return { date: d, closed: today > d, days };
}

/** จำนวนคนที่ขอหยุดได้มากสุดต่อวัน (null = ไม่จำกัด) */
export const maxOffPerDay = (teamSize: number, minOnDuty: number | null) => (minOnDuty == null ? null : Math.max(0, teamSize - minOnDuty));
