import { and, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { leaveEntitlements as overrides, leaveTypes, requests } from "@/db/schema";
import { defaultHoliday, PH_CODE } from "./holiday-entitlement";
import { readRule, type LeaveBalance } from "./leave-rules";
import { countsReal } from "./trial";

function usageFilter(employeeId: number, year: number) {
  return and(eq(requests.employeeId, employeeId), eq(requests.type, "leave"),
    inArray(requests.status, ["approved", "pending"]), countsReal,
    gte(requests.startDate, `${year}-01-01`), lte(requests.startDate, `${year}-12-31`));
}

export async function leaveBalances(employeeId: number, year: number): Promise<LeaveBalance[]> {
  const [ph, rows] = await Promise.all([
    defaultHoliday(employeeId, year),
    db.select({
      id: leaveTypes.id, code: leaveTypes.code, name: leaveTypes.name, annual: leaveTypes.daysPerYear,
      overrideId: overrides.leaveTypeId, days: overrides.days,
      used: sql<string>`coalesce(sum(${requests.days}) filter (where ${requests.status} = 'approved'), 0)`,
      pending: sql<string>`coalesce(sum(${requests.days}) filter (where ${requests.status} = 'pending'), 0)`,
    }).from(leaveTypes)
      .leftJoin(overrides, and(eq(overrides.employeeId, employeeId), eq(overrides.year, year), eq(overrides.leaveTypeId, leaveTypes.id)))
      .leftJoin(requests, and(eq(requests.leaveTypeId, leaveTypes.id), usageFilter(employeeId, year)))
      .groupBy(leaveTypes.id, overrides.leaveTypeId, overrides.days).orderBy(leaveTypes.id),
  ]);
  return rows.map((r) => ({
    id: r.id, code: r.code, name: r.name, used: Number(r.used), pending: Number(r.pending),
    base: r.code === PH_CODE ? (ph?.mode === "quota" ? ph.quota : null) : r.annual || null,
    rule: readRule(r.code, r.overrideId === null ? undefined : r.days),
  }));
}

// Serialize HR changes and submissions for the same employee. Neon HTTP batches are transactional.
export const leaveLock = (employeeId: number) =>
  db.execute(sql`select pg_advisory_xact_lock(hashtext('employee-leave'), ${employeeId}::int)`);

// Recheck the values used in validation after acquiring the lock.
export function unchanged(employeeId: number, year: number, b: LeaveBalance) {
  const match = and(eq(overrides.employeeId, employeeId), eq(overrides.year, year), eq(overrides.leaveTypeId, b.id));
  const same = b.rule.mode === "default"
    ? sql`not exists (select 1 from ${overrides} where ${match})`
    : sql`exists (select 1 from ${overrides} where ${match} and ${overrides.days} is not distinct from ${b.rule.mode === "custom" ? b.rule.days : null}::numeric)`;
  return and(same,
    sql`(select coalesce(sum(${requests.days}),0) from ${requests}
      where ${usageFilter(employeeId, year)} and ${requests.leaveTypeId} = ${b.id}) = ${b.used + b.pending}`,
    b.code === PH_CODE ? undefined : sql`exists (select 1 from ${leaveTypes} where ${leaveTypes.id} = ${b.id} and ${leaveTypes.daysPerYear} = ${b.base ?? 0})`,
  )!;
}

// As in signup, a failed precondition aborts the entire batch, including its audit entry.
export const requireUnchanged = (condition: SQL) =>
  db.execute(sql`select 1 / (case when ${condition} then 1 else 0 end)`);

export function staleBalance(e: unknown) {
  const err = e as { code?: string; cause?: {code?: string} };
  return (err.code ?? err.cause?.code) === "22012";
}
