"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { employees, auditLogs, leaveEntitlements as t } from "@/db/schema";
import { requireRole } from "@/lib/auth";
import { activeStaff } from "@/lib/staff";
import { PH_CODE } from "@/lib/holiday-rules";
import { leaveBalances, leaveLock, requireUnchanged, staleBalance, unchanged } from "@/lib/leave-balances";
import { ruleError, ruleText, sameRule } from "@/lib/leave-rules";

const rule = z.union([
  z.object({ mode: z.literal("custom"), days: z.number().finite() }),
  z.object({ mode: z.enum(["default", "calendar", "unlimited"]) }),
]);
const payload = z.object({
  employeeId: z.number().int().positive(), year: z.number().int().min(1900).max(2200),
  reason: z.string().trim().min(1).max(500),
  changes: z.array(z.object({ id: z.number().int().positive(), before: rule, after: rule, base: z.number().nullable() })).min(1),
});

export async function saveEntitlements(input: unknown) {
  const actor = await requireRole("admin", "hr");
  const parsed = payload.safeParse(input);
  if (!parsed.success) return { error: "กรุณาตรวจสอบสิทธิ์และระบุเหตุผล" };
  const { employeeId, year, reason, changes } = parsed.data;
  const ids = changes.map((x) => x.id);
  if (new Set(ids).size !== ids.length) return { error: "พบประเภทการลาซ้ำ" };
  const target = and(activeStaff, eq(employees.id, employeeId));
  const [[employee], balances] = await Promise.all([
    db.select({ code: employees.code }).from(employees).where(target),
    leaveBalances(employeeId, year),
  ]);
  if (!employee) return { error: "ไม่พบพนักงานที่ใช้งานอยู่" };
  const conflict = { error: "ข้อมูลมีการเปลี่ยนแปลง กรุณาโหลดหน้าใหม่แล้วตรวจสอบสิทธิ์อีกครั้ง" };
  const guards = [sql`exists (select 1 from ${employees} where ${target})`];
  const values: (typeof t.$inferInsert)[] = [];
  const edits: string[] = [];
  for (const change of changes) {
    const row = balances.find((b) => b.id === change.id);
    if (!row || !sameRule(row.rule, change.before) || row.base !== change.base) return conflict;
    if (sameRule(row.rule, change.after)) return { error: "ไม่มีการเปลี่ยนแปลงสิทธิ์" };
    const error = ruleError(row, change.after);
    if (error) return { error: `${row.name} · ${error}` };
    guards.push(unchanged(employeeId, year, row));
    if (change.after.mode !== "default") {
      values.push({ employeeId, year, leaveTypeId: row.id, days: change.after.mode === "custom" ? String(change.after.days) : null });
    }
    const ph = row.code === PH_CODE;
    edits.push(`${row.name} · ${ruleText(row.rule, ph)} → ${ruleText(change.after, ph)}`);
  }
  try {
    await db.batch([
      leaveLock(employeeId),
      requireUnchanged(and(...guards)!),
      db.delete(t).where(and(eq(t.employeeId, employeeId), eq(t.year, year), inArray(t.leaveTypeId, ids))),
      values.length ? db.insert(t).values(values) : db.execute(sql`select 1`),
      db.insert(auditLogs).values({
        userId: actor.id, action: "update_leave_entitlements", entity: "employee", entityId: String(employeeId),
        detail: { year, reason, edits, changes, actor: actor.displayName, code: employee.code },
      }),
    ]);
  } catch (e) {
    if (staleBalance(e)) return conflict;
    throw e;
  }
  for (const path of ["/organization/leave-entitlements", "/organization/holidays", "/requests/mine", "/requests/new", "/attendance", "/"]) revalidatePath(path);
  return { error: null };
}
