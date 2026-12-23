import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { departments, employees, leaveTypes, requests } from "@/db/schema";
import { countsReal } from "./trial";
import { effectiveHoliday, PH_CODE } from "./holiday-rules";

export * from "./holiday-rules";

export async function phLeaveTypeId() {
  const [r] = await db.select({ id: leaveTypes.id }).from(leaveTypes).where(eq(leaveTypes.code, PH_CODE));
  return r?.id ?? null;
}

/** จำนวนวันที่ใช้สิทธิ์ไปแล้ว (อนุมัติ) และรออนุมัติ ของปี แยกตามพนักงาน */
export async function holidayUsage(year: number, employeeIds?: number[]) {
  const out = new Map<number, { used: number; pending: number }>();
  if (employeeIds && !employeeIds.length) return out;
  const rows = await db
    .select({
      employeeId: requests.employeeId,
      used: sql<string>`coalesce(sum(${requests.days}) filter (where ${requests.status} = 'approved'), 0)`,
      pending: sql<string>`coalesce(sum(${requests.days}) filter (where ${requests.status} = 'pending'), 0)`,
    })
    .from(requests)
    .innerJoin(leaveTypes, eq(requests.leaveTypeId, leaveTypes.id))
    .where(
      and(
        eq(leaveTypes.code, PH_CODE),
        inArray(requests.status, ["approved", "pending"]),
        gte(requests.startDate, `${year}-01-01`),
        lte(requests.startDate, `${year}-12-31`),
        countsReal,
        employeeIds ? inArray(requests.employeeId, employeeIds) : undefined,
      ),
    )
    .groupBy(requests.employeeId);
  for (const r of rows) out.set(r.employeeId, { used: Number(r.used), pending: Number(r.pending) });
  return out;
}

/** สิทธิ์ + ใช้ไป + คงเหลือ ของพนักงานหนึ่งคน */
export async function holidayBalance(employeeId: number, year: number) {
  const [row] = await db
    .select({ e: { holidayMode: employees.holidayMode, holidayQuota: employees.holidayQuota, startDate: employees.startDate }, d: { holidayMode: departments.holidayMode, holidayQuota: departments.holidayQuota } })
    .from(employees)
    .leftJoin(departments, eq(employees.departmentId, departments.id))
    .where(eq(employees.id, employeeId));
  if (!row) return null;
  const eff = effectiveHoliday(row.e, row.d, year);
  const u = (await holidayUsage(year, [employeeId])).get(employeeId) ?? { used: 0, pending: 0 };
  return { ...eff, ...u, remaining: Math.max(0, eff.quota - u.used - u.pending) };
}
