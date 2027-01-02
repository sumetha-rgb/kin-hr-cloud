import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, departments, employees } from "@/db/schema";
import { requireRole } from "@/lib/auth";
import { leaveBalances } from "@/lib/leave-balances";
import { getSettings } from "@/lib/payroll-run";
import { employeeView } from "@/lib/employee-view";
import { activeStaff } from "@/lib/staff";
import { bkkDateStr, fmtDateTime } from "@/lib/time";
import { EntitlementEditor } from "./editor";

export const metadata = { title: "สิทธิ์การลารายบุคคล" };

export default async function EntitlementsPage({ searchParams }: { searchParams: Promise<{ employee?: string; year?: string }> }) {
  await requireRole("admin", "hr");
  const sp = await searchParams;
  const thisYear = Number(bkkDateStr().slice(0, 4));
  const selected = Number(sp.year);
  const year = Number.isInteger(selected) && selected >= 1900 && selected <= 2200 ? selected : thisYear;
  const staff = await db.select({
    id: employees.id, code: employees.code, firstName: employees.firstName, lastName: employees.lastName,
    nickname: employees.nickname, department: departments.name,
  }).from(employees).leftJoin(departments, eq(employees.departmentId, departments.id))
    .where(activeStaff).orderBy(employees.code);
  const person = sp.employee ? staff.find((p) => p.id === Number(sp.employee)) : staff[0];
  if (!person) return <p>ไม่พบพนักงานที่ใช้งานอยู่</p>;
  const [settings, balances, events] = await Promise.all([
    getSettings(),
    leaveBalances(person.id, year),
    db.select({ time: auditLogs.createdAt, detail: auditLogs.detail })
      .from(auditLogs).where(and(eq(auditLogs.entity, "employee"), eq(auditLogs.entityId, String(person.id)),
        eq(auditLogs.action, "update_leave_entitlements"), sql`${auditLogs.detail}->>'year' = ${String(year)}`))
      .orderBy(desc(auditLogs.id)).limit(50),
  ]);
  const history = events.map(({ time, detail }) => ({
    time: fmtDateTime(time), ...detail as { actor: string; edits: string[]; reason: string },
  }));
  const { maternity, leaveBalance } = employeeView(settings);
  return <EntitlementEditor visibility={{ maternity, leaveBalance }} key={`${person.id}-${year}`} staff={staff} employeeId={person.id} year={year} thisYear={thisYear} rows={balances} history={history} />;
}
