import { and, count, eq, inArray, isNotNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { departments, employees, pushSubscriptions, users } from "@/db/schema";
import { activeStaff } from "@/lib/scope";

/** จำนวนเครื่องที่เปิดแจ้งเตือนเด้ง ต่อบัญชี (subquery สำหรับ leftJoin) */
export const pushCountSub = () =>
  db.select({ userId: pushSubscriptions.userId, n: count().as("push_n") }).from(pushSubscriptions).groupBy(pushSubscriptions.userId).as("push");

/** พนักงานที่มีหน้าที่อนุมัติคำขอ: HR / หัวหน้างาน / หัวหน้าแผนก / หัวหน้ารายคนของใครสักคน */
export async function approverEmployeeIds(): Promise<Set<number>> {
  const [roles, heads, mgrs] = await Promise.all([
    db.select({ id: users.employeeId }).from(users).where(and(eq(users.active, true), inArray(users.role, ["hr", "manager"]), isNotNull(users.employeeId))),
    db.select({ id: departments.headEmployeeId }).from(departments).where(isNotNull(departments.headEmployeeId)),
    db.selectDistinct({ id: employees.managerId }).from(employees).where(and(activeStaff, isNotNull(employees.managerId), ne(employees.managerId, employees.id))),
  ]);
  return new Set([...roles, ...heads, ...mgrs].map((r) => r.id).filter((x): x is number => x != null));
}

export type UsageRow = { userId: number; employeeId: number; name: string; role: string; loggedIn: boolean; push: number; approver: boolean; app: boolean };

/** สรุปการเข้าใช้งาน/เปิดแจ้งเตือน ของบัญชีที่ใช้งานได้ (ไม่นับบัญชีทดสอบและคนที่ลาออก) */
export async function usageSummary() {
  const push = pushCountSub();
  const [rows, approvers] = await Promise.all([
    db
      .select({ userId: users.id, employeeId: employees.id, first: employees.firstName, last: employees.lastName, nick: employees.nickname, role: users.role, lastLoginAt: users.lastLoginAt, appAt: users.appInstalledAt, push: push.n })
      .from(users)
      .innerJoin(employees, eq(users.employeeId, employees.id))
      .leftJoin(push, eq(push.userId, users.id))
      .where(and(eq(users.active, true), activeStaff, eq(employees.isTest, false))),
    approverEmployeeIds(),
  ]);
  const list: UsageRow[] = rows.map((r) => ({
    userId: r.userId,
    employeeId: r.employeeId,
    name: `${r.first} ${r.last}${r.nick ? ` (${r.nick})` : ""}`,
    role: r.role,
    loggedIn: !!r.lastLoginAt,
    push: Number(r.push ?? 0),
    approver: approvers.has(r.employeeId) || r.role === "hr",
    app: !!r.appAt,
  }));
  const appr = list.filter((r) => r.approver);
  return {
    total: list.length,
    loggedIn: list.filter((r) => r.loggedIn).length,
    pushOn: list.filter((r) => r.push > 0).length,
    appOn: list.filter((r) => r.app).length,
    approvers: appr.length,
    approversPushOn: appr.filter((r) => r.push > 0).length,
    approversNoPush: appr.filter((r) => r.push === 0),
    approverIds: approvers,
  };
}
