import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { branches, departments, employees, leaveTypes, pairShiftAssignments, requests, rosterEditors, shiftAssignments, wards, type Shift } from "@/db/schema";
import { deptSide } from "./approval";
import { isHR, type CurrentUser } from "./auth";
import { activeStaff } from "./staff";
import { countsReal } from "./trial";
import { formatWard, resolveWard, shiftHalves, type WardLite } from "./ward-rules";

/** วอร์ดของแต่ละช่องเวร: Map<employeeId, Map<date, w>> (รูปแบบ w ดู ward-rules) · ไม่มี = วอร์ดประจำ */
export type WardMap = Map<number, Map<string, string>>;

/** วอร์ดทั้งหมดของแผนกเหล่านี้ (รวมที่เลิกใช้ — เวรเก่ายังต้องแสดงชื่อได้) เรียงตามลำดับที่ตั้งไว้ */
export async function loadWards(departmentIds: number[], branchId?: number | null): Promise<WardLite[]> {
  if (!departmentIds.length) return [];
  return db
    .select({ id: wards.id, name: wards.name, color: wards.color, branchId: wards.branchId, patients: wards.patients, minDay: wards.minDay, minNight: wards.minNight, active: wards.active })
    .from(wards)
    .where(and(inArray(wards.departmentId, departmentIds), branchId ? eq(wards.branchId, branchId) : undefined))
    .orderBy(asc(wards.branchId), asc(wards.sort), asc(wards.id));
}

async function wardRows(t: typeof shiftAssignments | typeof pairShiftAssignments, start: string, end: string, ids: number[]): Promise<WardMap> {
  const out: WardMap = new Map();
  if (!ids.length) return out;
  const rows = await db
    .select({ e: t.employeeId, date: t.date, d: t.wardId, n: t.nightWardId })
    .from(t)
    .where(and(gte(t.date, start), lte(t.date, end), inArray(t.employeeId, ids), sql`(${t.wardId} is not null or ${t.nightWardId} is not null)`));
  for (const r of rows) {
    if (!out.has(r.e)) out.set(r.e, new Map());
    out.get(r.e)!.set(r.date, formatWard(r.d, r.n));
  }
  return out;
}
export const loadRosterWards = (start: string, end: string, ids: number[]) => wardRows(shiftAssignments, start, end, ids);
export const loadPairWards = (start: string, end: string, ids: number[]) => wardRows(pairShiftAssignments, start, end, ids);

/** แผนก × สาขา ที่ผู้ใช้นี้ตั้งวอร์ดได้: HR = ทุกสาขาที่มีคนแผนกการพยาบาล · หัวหน้าแผนก = สาขาตัวเอง · คนที่ได้สิทธิ์จัดเวรเพิ่ม = ตามสิทธิ์ */
export async function wardScopes(u: CurrentUser) {
  if (!isHR(u) && (u.role === "employee" || !u.employeeId)) return [];
  const [rows, grants, me] = await Promise.all([
    db
      .selectDistinct({ deptId: departments.id, deptName: departments.name, head: departments.headEmployeeId, branchId: branches.id, branchName: branches.name })
      .from(employees)
      .innerJoin(departments, eq(departments.id, employees.departmentId))
      .innerJoin(branches, eq(branches.id, employees.branchId))
      .where(and(activeStaff, eq(branches.active, true)))
      .orderBy(asc(branches.id), asc(departments.id)),
    u.employeeId ? db.select().from(rosterEditors).where(eq(rosterEditors.employeeId, u.employeeId)) : Promise.resolve([]),
    u.employeeId ? db.select({ branchId: employees.branchId }).from(employees).where(eq(employees.id, u.employeeId)) : Promise.resolve([]),
  ]);
  return rows
    .filter((r) => deptSide(r.deptName) === "nurse")
    .filter((r) => isHR(u) || (r.head === u.employeeId && r.branchId === me[0]?.branchId) || grants.some((g) => g.branchId === r.branchId && g.departmentId === r.deptId))
    .map(({ deptId, deptName, branchId, branchName }) => ({ deptId, deptName, branchId, branchName }));
}

/** ใบลาที่อนุมัติแล้วในช่วงวันที่: Map<employeeId, Map<date, { name, full }>> · full = ลาเต็มวัน (ไม่นับเป็นคนขึ้นเวร) */
export async function loadLeaveDays(start: string, end: string, ids: number[]) {
  const out = new Map<number, Map<string, { name: string; full: boolean }>>();
  if (!ids.length) return out;
  const rows = await db
    .select({ e: requests.employeeId, s: requests.startDate, t: requests.endDate, days: requests.days, name: leaveTypes.name })
    .from(requests)
    .leftJoin(leaveTypes, eq(leaveTypes.id, requests.leaveTypeId))
    .where(and(eq(requests.type, "leave"), eq(requests.status, "approved"), lte(requests.startDate, end), gte(requests.endDate, start), inArray(requests.employeeId, ids), countsReal));
  for (const r of rows) {
    if (!r.s || !r.t) continue;
    const full = r.s !== r.t || r.days === null || Number(r.days) >= 1;
    if (!out.has(r.e)) out.set(r.e, new Map());
    const m = out.get(r.e)!;
    for (let d = r.s < start ? start : r.s; d <= r.t && d <= end; d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) m.set(d, { name: r.name ?? "ลา", full: full || !!m.get(d)?.full });
  }
  return out;
}

/** วอร์ดที่แสดงในหน้าของพนักงาน: วอร์ดของช่วงเช้า/ดึก (ซ้ำกัน = รายการเดียว) */
export function wardsOfShift(s: Shift | null | undefined, w: string | undefined, home: number | null, byId: Map<number, WardLite>): WardLite[] {
  if (!s) return [];
  const r = resolveWard(w, home, shiftHalves(s));
  return [...new Set([r.d, r.n])].map((id) => (id ? byId.get(id) : undefined)).filter((x) => !!x);
}
