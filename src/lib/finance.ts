import { eq, type SQL } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { employees } from "@/db/schema";
import { requireUser, type CurrentUser } from "./auth";

/**
 * สิทธิ์การเงิน (เมนูเงินเดือน: งวด สลิปทุกคน โบนัส OT ภาษี ประกันสังคม ไฟล์โอน รายงานที่มีตัวเงิน)
 *  - all          = ทุกสาขา ทำได้ทุกอย่าง รวมถึงปิดงวด/ลบงวด/ตั้งค่าเงินเดือน/ให้สิทธิ์คนอื่น (ผู้ดูแลระบบได้สิทธิ์นี้เสมอ)
 *  - ฝ่ายบุคคล (role hr) = เฉพาะสาขาของตัวเอง ใส่ข้อมูลได้เหมือนเดิม (ปรับรายได้/รายหัก โบนัส ยอดยกมาภาษี ค่าลดหย่อน
 *                   แจ้งเข้า-ออกประกันสังคม สร้างงวด/คำนวณใหม่) แต่ปิดงวด ลบงวด และตั้งค่าที่ใช้ทั้งบริษัทไม่ได้
 *  - branch       = เฉพาะสาขาของตัวเอง ดูงวดและสลิปได้อย่างเดียว (ผู้จัดการสาขา)
 *  - none         = ไม่เห็นเมนูเงินเดือน (ยังเห็นสลิปของตัวเองที่ "สลิปเงินเดือนของฉัน")
 * ตั้งได้ที่ พนักงาน > เลือกชื่อ > การ์ดบัญชีเข้าใช้งาน (เฉพาะคนที่มีสิทธิ์ทุกสาขา)
 */
export type FinanceScope = { all: true; edit: true; branchId?: undefined } | { all: false; edit: boolean; branchId: number };

export function financeScope(u: CurrentUser): FinanceScope | null {
  if (u.role === "admin" || u.financeAccess === "all") return { all: true, edit: true };
  if (u.role === "hr" && u.branchId) return { all: false, edit: true, branchId: u.branchId };
  if (u.financeAccess === "branch" && u.branchId) return { all: false, edit: false, branchId: u.branchId };
  return null;
}

export const canSeeFinance = (u: CurrentUser) => financeScope(u) !== null;
/** ใส่/แก้ข้อมูลเงินเดือนได้ (ทุกสาขา หรือเฉพาะสาขาตัวเอง) */
export const canEditFinance = (u: CurrentUser) => financeScope(u)?.edit === true;
/** สิทธิ์การเงินทุกสาขา: ปิดงวด ลบงวด ตั้งค่าที่ใช้ทั้งบริษัท ให้สิทธิ์การเงินคนอื่น */
export const isFinanceAll = (u: CurrentUser) => financeScope(u)?.all === true;

const NO_ACCESS = "/?error=" + encodeURIComponent("คุณไม่มีสิทธิ์ดูข้อมูลการเงิน");

/** หน้าเมนูเงินเดือน: ต้องมีสิทธิ์ดูการเงิน (ทุกสาขา หรือสาขาตัวเอง) */
export async function requireFinance(): Promise<{ u: CurrentUser; scope: FinanceScope }> {
  const u = await requireUser();
  const scope = financeScope(u);
  if (!scope) redirect(NO_ACCESS);
  return { u, scope };
}

/** หน้า/คำสั่งที่ใส่ข้อมูลเงินเดือน: ทุกสาขา หรือฝ่ายบุคคลเฉพาะสาขาตัวเอง */
export async function requireFinanceEdit(): Promise<{ u: CurrentUser; scope: FinanceScope }> {
  const { u, scope } = await requireFinance();
  if (!scope.edit) redirect("/payroll?error=" + encodeURIComponent("สิทธิ์ของคุณดูได้อย่างเดียว เฉพาะสาขาของตัวเอง"));
  return { u, scope };
}

/** คำสั่งที่มีผลทั้งบริษัท (ปิดงวด ลบงวด ตั้งค่าเงินเดือน/OT/ประกันสังคม): ต้องมีสิทธิ์ทุกสาขา */
export async function requireFinanceAll(): Promise<CurrentUser> {
  const u = await requireUser();
  if (!isFinanceAll(u))
    redirect(
      financeScope(u)
        ? "/payroll?error=" + encodeURIComponent("ส่วนนี้มีผลทั้งบริษัท ต้องให้ผู้ที่มีสิทธิ์การเงินทุกสาขาทำ (นางสาวอรชุมา)")
        : NO_ACCESS,
    );
  return u;
}

/** เงื่อนไขกรองพนักงานตามสาขาที่ดูได้ (undefined = ทุกสาขา) */
export function financeWhere(scope: FinanceScope): SQL | undefined {
  return scope.all ? undefined : eq(employees.branchId, scope.branchId);
}

/** พนักงานคนนี้อยู่ในสาขาที่สิทธิ์นี้ครอบคลุมไหม */
export async function inFinanceScope(scope: FinanceScope, employeeId: number): Promise<boolean> {
  if (scope.all) return true;
  const [e] = await db.select({ b: employees.branchId }).from(employees).where(eq(employees.id, employeeId));
  return e?.b === scope.branchId;
}

/** เก็บเฉพาะรหัสพนักงานที่อยู่ในสาขาที่สิทธิ์นี้ครอบคลุม */
export async function filterFinanceScope(scope: FinanceScope, employeeIds: number[]): Promise<number[]> {
  if (scope.all || !employeeIds.length) return employeeIds;
  const rows = await db.select({ id: employees.id }).from(employees).where(eq(employees.branchId, scope.branchId));
  const ok = new Set(rows.map((r) => r.id));
  return employeeIds.filter((id) => ok.has(id));
}
