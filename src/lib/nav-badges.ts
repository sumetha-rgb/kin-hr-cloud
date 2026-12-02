import { and, count, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { certificateRequests, employeeLicenses, employees, notifications, warnings } from "@/db/schema";
import { pendingForUser } from "./approval";
import type { CurrentUser } from "./auth";
import { activeStaff } from "./scope";
import { addDays, bkkDateStr } from "./time";

/**
 * ตัวเลขบนเมนู (ดึงสดทุกครั้ง ไม่ cache) — ใช้ทั้งตอนสร้างหน้า (layout) และตอนเช็กซ้ำทุก 2 นาที (/api/badges)
 * ทุกคำสั่งยิงพร้อมกันในรอบเดียว
 */
export async function navCounts(user: CurrentUser) {
  const hr = user.role === "admin" || user.role === "hr";
  const mgr = hr || user.role === "manager";
  const [[{ n: unread }], [myWarnings], approvals, [{ n: certs }], [{ n: licenses }]] = await Promise.all([
    db
      .select({ n: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt))),
    // ใบเตือนของตัวเอง (ไม่นับที่ยกเลิก) — มีเมื่อไหร่จึงแสดงเมนู "ใบเตือนของฉัน"
    !hr && user.employeeId
      ? db
          .select({
            total: count(),
            pending: count(sql`case when ${warnings.acknowledgedAt} is null then 1 end`),
          })
          .from(warnings)
          .where(and(eq(warnings.employeeId, user.employeeId), isNull(warnings.voidedAt)))
      : Promise.resolve([{ total: 0, pending: 0 }]),
    // "อนุมัติคำขอ" = คำขอที่รอ "คุณ" ตัดสิน ณ ขั้นปัจจุบัน
    mgr ? pendingForUser(user).then((x) => x.length) : Promise.resolve(0),
    hr ? db.select({ n: count() }).from(certificateRequests).where(eq(certificateRequests.status, "pending")) : Promise.resolve([{ n: 0 }]),
    hr
      ? db
          .select({ n: count() })
          .from(employeeLicenses)
          .innerJoin(employees, eq(employeeLicenses.employeeId, employees.id))
          .where(and(isNotNull(employeeLicenses.expiresAt), lte(employeeLicenses.expiresAt, addDays(bkkDateStr(), 30)), activeStaff))
      : Promise.resolve([{ n: 0 }]),
  ]);
  return { unread, myWarnings, approvals, certs, licenses };
}

export type NavCounts = Awaited<ReturnType<typeof navCounts>>;

/** ตัวเลขตามลิงก์เมนู — ให้หน้าจอเอาไปแทนตัวเลขเดิมได้ตรงตัว */
export function badgesByHref(c: NavCounts): Record<string, number> {
  return {
    "/notifications": c.unread,
    "/requests/inbox": c.approvals,
    "/warnings": c.myWarnings.pending,
    "/personnel": c.licenses,
    "/certificates": c.certs,
  };
}
