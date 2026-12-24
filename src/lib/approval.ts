import { and, asc, eq, gte, inArray, isNotNull, lte, ne, or, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { departments, employeePhotos, employees, leaveTypes, requests, rosterEditors, users } from "@/db/schema";
import { isHR, type CurrentUser } from "./auth";
import { branchDeptHead, branchVisible } from "./staff";
import { bkkDateStr } from "./time";
import { countsReal, stillOpen } from "./trial";

/**
 * ลำดับการอนุมัติ
 *  - ลา / แก้ไขเวลา : หัวหน้าแผนก (ขั้นที่ 1) → HR (ขั้นสุดท้าย)
 *  - OT             : หัวหน้าแผนกอนุมัติจบในขั้นเดียว แล้วแจ้ง HR ให้ทราบ
 *  - ไม่มีหัวหน้า (แผนกยังไม่ตั้ง / ผู้ยื่นเป็นหัวหน้าเอง) → ส่งตรงถึง HR
 *  - HR ข้ามขั้นหัวหน้าไม่ได้ (เว้นแต่ HR เป็นหัวหน้าของคนนั้นเอง)
 * หัวหน้า = "หัวหน้างาน" ที่ตั้งรายคน (ถ้ามี) มิฉะนั้นใช้หัวหน้าแผนก
 *  - หัวหน้าแผนกดูแลเฉพาะคนสาขาเดียวกับตัวเอง (branchDeptHead) · คนแผนกเดียวกันที่อยู่สาขาอื่น → ตั้งหัวหน้ารายคน ไม่ตั้ง = ส่งตรงถึง HR
 *  - พนักงานที่ตั้ง "ไม่มีหัวหน้า" (noHead) → ส่งตรงถึง HR ทุกเรื่อง
 *  - หัวหน้าที่ตั้ง "ให้ HR อนุมัติแทน" (hrApprovesTeam) → คำขอ ลา/OT/แก้เวลา ของลูกทีมส่งตรงถึง HR
 *    (เรื่องตารางเวร แลกเวร วันหยุด ยังเป็นของหัวหน้าคนนั้นตามเดิม)
 */
export type Stage = "head" | "hr" | "done";
export const HEAD_IS_FINAL = new Set(["ot"]);

type EmpLite = {
  id: number;
  managerId: number | null;
  departmentId: number | null;
  noHead?: boolean | null;
};

/** หัวหน้าขั้นที่ 1 จากข้อมูลที่ join มาแล้ว (ไม่ใช่ตัวผู้ยื่นเอง) · skip = หัวหน้าที่ให้ HR อนุมัติแทน (ใช้กับคำขอ) */
export function headFrom(emp: EmpLite, deptHead: number | null | undefined, skip?: Set<number>): number | null {
  return headSource(emp, deptHead, skip).headId;
}

/** หัวหน้าขั้นที่ 1 + ที่มา: person = ตั้งรายคน · dept = หัวหน้าแผนก · hr = หัวหน้าให้ HR อนุมัติแทน · none = ไม่มี (ส่งตรงถึง HR) */
export type HeadSource = "person" | "dept" | "hr" | "none";
export function headSource(
  emp: EmpLite,
  deptHead: number | null | undefined,
  skip?: Set<number>,
): { headId: number | null; source: HeadSource; skippedHeadId?: number } {
  if (emp.noHead) return { headId: null, source: "none" };
  const raw =
    emp.managerId && emp.managerId !== emp.id
      ? { headId: emp.managerId, source: "person" as const }
      : deptHead && deptHead !== emp.id
        ? { headId: deptHead, source: "dept" as const }
        : { headId: null, source: "none" as const };
  if (raw.headId && skip?.has(raw.headId)) return { headId: null, source: "hr", skippedHeadId: raw.headId };
  return raw;
}

/** หัวหน้าที่ตั้งให้ HR อนุมัติคำขอของลูกทีมแทน */
export async function hrApprovedHeads(): Promise<Set<number>> {
  const rows = await db.select({ id: employees.id }).from(employees).where(eq(employees.hrApprovesTeam, true));
  return new Set(rows.map((r) => r.id));
}

/**
 * คนที่ถูกตั้งเป็นหัวหน้าต้องเห็นเมนูอนุมัติ → ปรับสิทธิ์ "พนักงาน" เป็น "หัวหน้างาน" ให้อัตโนมัติ
 * ไม่ลดสิทธิ์ใคร (HR / ผู้ดูแลระบบคงเดิม) · คืนจำนวนบัญชีที่ถูกปรับ
 */
export async function promoteHeads(employeeIds: Array<number | null | undefined>): Promise<number> {
  const ids = [...new Set(employeeIds.filter((v): v is number => !!v))];
  if (!ids.length) return 0;
  const up = await db
    .update(users)
    .set({ role: "manager" })
    .where(and(inArray(users.employeeId, ids), eq(users.role, "employee")))
    .returning({ id: users.id });
  return up.length;
}

/** หัวหน้าขั้นที่ 1 ของพนักงานคนนี้ (อ่านจากฐานข้อมูล) · forRequests = ใช้กับคำขอ ลา/OT/แก้เวลา (ข้ามหัวหน้าที่ให้ HR อนุมัติแทน) */
export async function headOf(employeeId: number, forRequests = false): Promise<number | null> {
  const [[row], skip] = await Promise.all([
    db
      .select({
        id: employees.id,
        managerId: employees.managerId,
        departmentId: employees.departmentId,
        noHead: employees.noHead,
        deptHead: branchDeptHead,
      })
      .from(employees)
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .where(eq(employees.id, employeeId)),
    forRequests ? hrApprovedHeads() : undefined,
  ]);
  return row ? headFrom(row, row.deptHead, skip) : null;
}

/** ผู้อนุมัติแทนที่ยังมีผลวันนี้: Map<หัวหน้า, ผู้อนุมัติแทน> (หัวหน้าตั้งเองระหว่างลา) */
export async function actingMap(): Promise<Map<number, number>> {
  const rows = await db
    .select({ id: employees.id, acting: employees.actingApproverId })
    .from(employees)
    .where(and(isNotNull(employees.actingApproverId), gte(employees.actingUntil, bkkDateStr())));
  return new Map(rows.map((r) => [r.id, r.acting!]));
}

/** หัวหน้าขั้นที่ 1 + ผู้อนุมัติแทน (ถ้าหัวหน้าตั้งไว้และยังไม่หมดเวลา) */
export async function approversOf(employeeId: number, forRequests = false): Promise<{ headId: number | null; actingId: number | null }> {
  const headId = await headOf(employeeId, forRequests);
  if (!headId) return { headId, actingId: null };
  const acting = (await actingMap()).get(headId) ?? null;
  return { headId, actingId: acting && acting !== employeeId ? acting : null };
}

export function stageOf(r: { status: string; headApprovedAt: Date | null }, headId: number | null): Stage {
  if (r.status !== "pending") return "done";
  return headId && !r.headApprovedAt ? "head" : "hr";
}

/** ผู้ใช้คนนี้ตัดสินคำขอนี้ได้ไหม (ณ ขั้นปัจจุบัน) */
export function canDecide(
  u: Pick<CurrentUser, "role" | "employeeId">,
  r: { employeeId: number; status: string; headApprovedAt: Date | null },
  headId: number | null,
  actingId: number | null = null,
) {
  if (u.employeeId === r.employeeId) return false; // ห้ามอนุมัติของตัวเอง
  const st = stageOf(r, headId);
  // ขั้นหัวหน้า: หัวหน้าเอง หรือผู้อนุมัติแทนระหว่างหัวหน้าลา
  if (st === "head") return !!u.employeeId && (u.employeeId === headId || u.employeeId === actingId);
  if (st === "hr") return u.role === "admin" || u.role === "hr";
  return false;
}

/** คำขอที่รออยู่ทั้งหมด + ขั้นปัจจุบัน + หัวหน้าที่ต้องอนุมัติ (ใช้คัดว่ารอใคร) */
export async function pendingWithStage() {
  const [rows, acting, skip] = await Promise.all([pendingRows(), actingMap(), hrApprovedHeads()]);
  return rows.map((x) => {
    const headId = headFrom(x.e, x.deptHead, skip);
    const a = headId ? (acting.get(headId) ?? null) : null;
    return { ...x, headId, actingId: a && a !== x.e.id ? a : null, stage: stageOf(x.r, headId) };
  });
}

function pendingRows() {
  return db
    .select({
      r: requests,
      e: employees,
      leaveName: leaveTypes.name,
      deptHead: branchDeptHead,
      photoAt: employeePhotos.updatedAt,
    })
    .from(requests)
    .innerJoin(employees, eq(requests.employeeId, employees.id))
    .leftJoin(departments, eq(employees.departmentId, departments.id))
    .leftJoin(employeePhotos, eq(employeePhotos.employeeId, employees.id))
    .leftJoin(leaveTypes, eq(requests.leaveTypeId, leaveTypes.id))
    .where(and(eq(requests.status, "pending"), stillOpen, branchVisible))
    .orderBy(asc(requests.createdAt));
}

/** คำขอที่รอ "ผู้ใช้คนนี้" ตัดสิน */
export async function pendingForUser(u: CurrentUser) {
  return (await pendingWithStage()).filter((x) => canDecide(u, x.r, x.headId, x.actingId));
}

/** ประวัติคำขอที่ผู้ใช้เกี่ยวข้อง: HR = ทั้งหมด · หัวหน้า = ที่ตัวเองอนุมัติ/ไม่อนุมัติ (ขั้นใดก็ได้) */
export function historyWhere(u: CurrentUser): SQL | undefined {
  const notSelf = u.employeeId ? ne(requests.employeeId, u.employeeId) : undefined;
  if (isHR(u)) return notSelf;
  return and(or(eq(requests.decidedBy, u.id), eq(requests.headApprovedBy, u.id)), notSelf);
}

/** ชื่อสั้น (ชื่อ นามสกุล) ของพนักงาน/ผู้ใช้ — ใช้แสดงว่าใครอนุมัติหรือรอใคร */
export async function namesOf(ids: { users?: (number | null)[]; employees?: (number | null)[] }) {
  const uIds = [...new Set((ids.users ?? []).filter((x): x is number => !!x))];
  const eIds = [...new Set((ids.employees ?? []).filter((x): x is number => !!x))];
  const [us, es] = await Promise.all([
    uIds.length
      ? db
          .select({
            id: users.id,
            username: users.username,
            firstName: employees.firstName,
            lastName: employees.lastName,
          })
          .from(users)
          .leftJoin(employees, eq(users.employeeId, employees.id))
          .where(inArray(users.id, uIds))
      : [],
    eIds.length
      ? db
          .select({
            id: employees.id,
            firstName: employees.firstName,
            lastName: employees.lastName,
          })
          .from(employees)
          .where(inArray(employees.id, eIds))
      : [],
  ]);
  return {
    user: new Map(us.map((x) => [x.id, x.firstName ? `${x.firstName} ${x.lastName}` : x.username])),
    employee: new Map(es.map((x) => [x.id, `${x.firstName} ${x.lastName}`])),
  };
}

/** พนักงานที่ผู้ใช้เป็นหัวหน้า (รายคน + คนในแผนกที่เป็นหัวหน้าแผนก เฉพาะสาขาเดียวกับหัวหน้า) */
export async function teamOf(employeeId: number): Promise<number[]> {
  const [heads, [me]] = await Promise.all([
    db.select({ id: departments.id }).from(departments).where(eq(departments.headEmployeeId, employeeId)),
    db.select({ branchId: employees.branchId }).from(employees).where(eq(employees.id, employeeId)),
  ]);
  const deptTeam = heads.length && me?.branchId ? and(inArray(employees.departmentId, heads.map((d) => d.id)), eq(employees.branchId, me.branchId)) : undefined;
  const rows = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(ne(employees.id, employeeId), branchVisible, or(eq(employees.managerId, employeeId), deptTeam)));
  return rows.map((r) => r.id);
}

/**
 * ใบลาของคนแผนกเดียวกัน สาขาเดียวกัน ที่วันทับกับใบลาที่รออนุมัติ (อนุมัติแล้ว + รออนุมัติ)
 * ใช้เตือนหัวหน้า/HR ก่อนกดอนุมัติ ว่าวันนั้นแผนกจะขาดคนกี่คน
 */
export async function leaveOverlaps(items: Array<{ id: number; employeeId: number; departmentId: number | null; branchId: number | null; startDate: string | null; endDate: string | null }>) {
  const leaves = items.filter((x) => x.startDate && x.endDate && x.departmentId);
  const out = new Map<number, Array<{ name: string; startDate: string; endDate: string; status: string }>>();
  if (!leaves.length) return out;
  const min = leaves.reduce((a, x) => (x.startDate! < a ? x.startDate! : a), leaves[0].startDate!);
  const max = leaves.reduce((a, x) => (x.endDate! > a ? x.endDate! : a), leaves[0].endDate!);
  const others = await db
    .select({ id: requests.id, employeeId: requests.employeeId, startDate: requests.startDate, endDate: requests.endDate, status: requests.status, e: employees })
    .from(requests)
    .innerJoin(employees, eq(requests.employeeId, employees.id))
    .where(
      and(
        eq(requests.type, "leave"),
        inArray(requests.status, ["approved", "pending"]),
        lte(requests.startDate, max),
        gte(requests.endDate, min),
        countsReal,
        inArray(employees.departmentId, [...new Set(leaves.map((x) => x.departmentId!))]),
      ),
    );
  for (const x of leaves) {
    const hits = others.filter(
      (o) => o.id !== x.id && o.employeeId !== x.employeeId && o.e.departmentId === x.departmentId && o.e.branchId === x.branchId && o.startDate! <= x.endDate! && o.endDate! >= x.startDate!,
    );
    if (hits.length)
      out.set(
        x.id,
        hits.map((o) => ({ name: `${o.e.firstName} ${o.e.lastName}`, startDate: o.startDate!, endDate: o.endDate!, status: o.status })),
      );
  }
  return out;
}

/**
 * คนที่ผู้ใช้นี้จัดตารางเวรได้: ลูกทีม (teamOf) + สิทธิ์จัดเวรเพิ่ม (roster_editors: แผนก × สาขา เช่น ผู้จัดการสาขา)
 * ใช้เฉพาะตารางเวร/วันหยุดที่ขอ — ไม่เปลี่ยนสายอนุมัติใบลา OT
 */
export async function rosterTeamOf(employeeId: number): Promise<number[]> {
  const [team, grants] = await Promise.all([
    teamOf(employeeId),
    db.select({ branchId: rosterEditors.branchId, departmentId: rosterEditors.departmentId }).from(rosterEditors).where(eq(rosterEditors.employeeId, employeeId)),
  ]);
  const extra = grants.length
    ? await db
        .select({ id: employees.id })
        .from(employees)
        .where(and(ne(employees.id, employeeId), branchVisible, or(...grants.map((g) => and(eq(employees.branchId, g.branchId), eq(employees.departmentId, g.departmentId))))))
    : [];
  const ids = [...new Set([...team, ...extra.map((r) => r.id)])];
  return [...new Set([...ids, ...(await dualFor(ids, employeeId))])];
}

/**
 * ทำงานได้ทั้ง 2 ฝ่าย (employees.dual_team): คนแผนกการพยาบาลที่ติ๊กไว้ อยู่ในตารางเวรของแผนกวิชาชีพ (ทีมฟื้นฟู) ด้วย และกลับกัน
 * แยกแผนกจากชื่อ: มีคำว่า "พยาบาล" = การพยาบาล · "วิชาชีพ" "ฟื้นฟู" "กายภาพ" = ทีมฟื้นฟู
 */
export type TeamSide = "nurse" | "rehab";
export const deptSide = (name: string | null | undefined): TeamSide | null =>
  !name ? null : /พยาบาล/.test(name) ? "nurse" : /วิชาชีพ|ฟื้นฟู|กายภาพ/.test(name) ? "rehab" : null;
/** แผนกตัวอย่างสำหรับคลิปสอนใช้งาน — ไม่ปนกับแผนกจริง */
const isSampleDept = (name: string | null | undefined) => !!name?.startsWith("ตัวอย่าง");
/** แผนกคู่ของแผนกนี้ (การพยาบาล ↔ วิชาชีพ) · แผนกตัวอย่างคู่กับแผนกตัวอย่างเท่านั้น */
export async function pairDeptIds(deptId: number): Promise<number[]> {
  const all = await db.select({ id: departments.id, name: departments.name }).from(departments);
  const own = all.find((d) => d.id === deptId);
  const side = deptSide(own?.name);
  return side ? all.filter((d) => { const s = deptSide(d.name); return s && s !== side && isSampleDept(d.name) === isSampleDept(own?.name); }).map((d) => d.id) : [];
}
/** คนในตารางเวรของแผนกนี้: คนในแผนก + คนแผนกคู่ที่ติ๊ก "ทำงานได้ทั้ง 2 ฝ่าย" */
export async function inRosterDept(deptId: number): Promise<SQL | undefined> {
  const pair = await pairDeptIds(deptId);
  return pair.length ? or(eq(employees.departmentId, deptId), and(eq(employees.dualTeam, true), inArray(employees.departmentId, pair))) : eq(employees.departmentId, deptId);
}
/**
 * แผนกที่พนักงานเปิดดูได้ในหน้า "ตารางเวร": แผนกตัวเอง + แผนกคู่ ถ้าติ๊ก "ทำงานได้ทั้ง 2 ฝ่าย"
 * ขอแผนกอื่น (แก้ลิงก์เอง) = กลับมาแผนกตัวเอง
 */
export async function myRosterDept(me: { departmentId: number | null; dualTeam: boolean }, requested: number | null) {
  if (!me.departmentId) return { deptId: null, deptIds: [] as number[] };
  const deptIds = [me.departmentId, ...(me.dualTeam ? await pairDeptIds(me.departmentId) : [])];
  return { deptId: requested && deptIds.includes(requested) ? requested : me.departmentId, deptIds };
}
/** คนที่ติ๊ก 2 ฝ่าย ในแผนกคู่ของลูกทีม (สาขาเดียวกัน) · ให้หัวหน้าแผนกการพยาบาลเห็นคนวิชาชีพที่ติ๊กไว้ในตารางเวร และกลับกัน */
async function dualFor(ids: number[], me: number): Promise<number[]> {
  if (!ids.length) return [];
  const [team, all] = await Promise.all([
    db.select({ branchId: employees.branchId, departmentId: employees.departmentId }).from(employees).where(inArray(employees.id, ids)),
    db.select({ id: departments.id, name: departments.name }).from(departments),
  ]);
  const sideOf = new Map(all.map((d) => [d.id, deptSide(d.name)]));
  const want = new Set<string>();
  for (const t of team) { const s = t.departmentId ? sideOf.get(t.departmentId) : null; if (s && t.branchId) want.add(`${t.branchId}|${s === "nurse" ? "rehab" : "nurse"}`); }
  if (!want.size) return [];
  const dual = await db.select({ id: employees.id, branchId: employees.branchId, departmentId: employees.departmentId }).from(employees)
    .where(and(eq(employees.dualTeam, true), ne(employees.id, me), branchVisible));
  return dual.filter((x) => x.branchId && x.departmentId && want.has(`${x.branchId}|${sideOf.get(x.departmentId)}`)).map((x) => x.id);
}

/** แผนกที่ผู้ใช้นี้ได้สิทธิ์จัดเวรเพิ่ม (ใช้ทำตัวกรองแผนกในหน้าจัดตารางเวร) */
export async function rosterGrantDepts(employeeId: number) {
  return db
    .selectDistinct({ id: departments.id, name: departments.name })
    .from(rosterEditors)
    .innerJoin(departments, eq(departments.id, rosterEditors.departmentId))
    .where(eq(rosterEditors.employeeId, employeeId))
    .orderBy(asc(departments.name));
}
