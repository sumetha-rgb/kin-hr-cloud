import { and, count, countDistinct, desc, eq, gte, isNull, ne, sql } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { auditLogs, branches, departments, employeePhotos, employees, holidays, trustedDevices, users } from "@/db/schema";
import { headFrom } from "@/lib/approval";
import { Icon } from "@/components/icons";
import { Card, Stat } from "@/components/ui";
import { lockEnabled, lockedUsernames, LOCK_MAX, LOCK_MIN } from "@/lib/lockout";
import { getSettings } from "@/lib/payroll-run";
import { bkkDateStr, fmtDateTime } from "@/lib/time";
import { cn } from "@/lib/util";
import { activeStaff, branchDeptHead } from "@/lib/scope";
import { usageSummary } from "@/lib/usage-status";

export const metadata = { title: "ดูแลระบบ · ภาพรวม" };

type Check = { ok: boolean; level: "danger" | "warn" | "info"; title: string; detail: string; href?: string; cta?: string };

export default async function AdminOverview() {
  const year = Number(bkkDateStr().slice(0, 4));
  const dayAgo = new Date(Date.now() - 86_400_000);
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const active = activeStaff;
  const usageP = usageSummary(); // วิ่งพร้อมกับ query ด้านล่าง

  const [
    s,
    [{ n: empCount }],
    [{ n: noAccount }],
    [{ n: userCount }],
    [{ n: neverLogin }],
    [{ n: withDevice }],
    [{ n: withPhoto }],
    [{ n: noGeo }],
    [{ n: holidayCount }],
    [{ n: noManager }],
    [{ n: failed24 }],
    lockedRows,
    [{ n: active7 }],
    [last],
  ] = await Promise.all([
    getSettings(),
    db.select({ n: count() }).from(employees).where(active),
    db.select({ n: count() }).from(employees).leftJoin(users, eq(users.employeeId, employees.id)).where(and(active, isNull(users.id))),
    db.select({ n: count() }).from(users).where(eq(users.active, true)),
    db.select({ n: count() }).from(users).where(and(eq(users.active, true), isNull(users.lastLoginAt))),
    db
      .select({ n: countDistinct(users.employeeId) })
      .from(trustedDevices)
      .innerJoin(users, eq(trustedDevices.userId, users.id))
      .innerJoin(employees, eq(users.employeeId, employees.id))
      .where(and(active, isNull(trustedDevices.revokedAt))),
    db.select({ n: count() }).from(employeePhotos).innerJoin(employees, eq(employeePhotos.employeeId, employees.id)).where(active),
    db.select({ n: count() }).from(branches).where(and(eq(branches.active, true), isNull(branches.latitude))),
    db.select({ n: count() }).from(holidays).where(and(gte(holidays.date, `${year}-01-01`), sql`${holidays.date} <= ${`${year}-12-31`}`)),
    // ไม่มีหัวหน้าจริง ๆ = ไม่มีทั้งหัวหน้ารายคนและหัวหน้าแผนก (คำขอส่งตรงถึง HR)
    db
      .select({ id: employees.id, managerId: employees.managerId, departmentId: employees.departmentId, noHead: employees.noHead, deptHead: branchDeptHead, deptHr: departments.hrIsHead })
      .from(employees)
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .where(active)
      .then((rows) => [{ n: rows.filter((r) => !r.noHead && !r.deptHr && !headFrom(r, r.deptHead)).length }]),
    db.select({ n: count() }).from(auditLogs).where(and(eq(auditLogs.action, "login_failed"), gte(auditLogs.createdAt, dayAgo))),
    lockedUsernames().then((s) => [...s]),
    db.select({ n: countDistinct(auditLogs.userId) }).from(auditLogs).where(and(eq(auditLogs.action, "login"), gte(auditLogs.createdAt, weekAgo))),
    db.select({ at: auditLogs.createdAt }).from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(1),
  ]);

  const noDevice = Math.max(0, empCount - withDevice);
  const usage = await usageP;
  const apprMissing = usage.approversNoPush;
  const checks: Check[] = [
    {
      ok: lockedRows.length === 0,
      level: "danger",
      title: lockedRows.length ? `มี ${lockedRows.length} บัญชีถูกล็อกชั่วคราว (ใส่รหัสผิดเกิน ${LOCK_MAX} ครั้ง)` : "ไม่มีบัญชีถูกล็อก",
      detail: lockedRows.length ? lockedRows.join(", ") : (await lockEnabled()) ? `ระบบล็อกอัตโนมัติ ${LOCK_MIN} นาทีเมื่อใส่รหัสผิด ${LOCK_MAX} ครั้ง` : "ปิดการล็อกบัญชีอยู่ (ดูแลระบบ › ตั้งค่าระบบ)",
      href: "/admin/users?filter=locked",
      cta: "ดู / ปลดล็อก",
    },
    {
      ok: noGeo === 0,
      level: "warn",
      title: noGeo ? `${noGeo} สาขายังไม่ได้ตั้งพิกัด` : "ทุกสาขาตั้งพิกัดลงเวลาแล้ว",
      detail: "พนักงานจะสแกนลงเวลาที่สาขาไม่ได้จนกว่าจะตั้งพิกัด (ไปที่สาขาแล้วกด “ใช้ตำแหน่งปัจจุบัน”)",
      href: "/organization/branches",
      cta: "ตั้งพิกัด",
    },
    {
      ok: noAccount === 0,
      level: "warn",
      title: noAccount ? `พนักงาน ${noAccount} คนยังไม่มีบัญชีเข้าใช้งาน` : "พนักงานทุกคนมีบัญชีแล้ว",
      detail: "สร้างบัญชีได้ที่หน้าพนักงานแต่ละคน → การ์ด “บัญชีเข้าใช้งาน”",
      href: "/admin/users?filter=no_account",
      cta: "ดูรายชื่อ",
    },
    {
      ok: noDevice === 0,
      level: "warn",
      title: noDevice ? `พนักงาน ${noDevice} คนยังไม่เคยสแกนหน้าลงเวลาบนมือถือ` : "ทุกคนสแกนหน้าลงเวลาบนมือถือแล้ว",
      detail: "ให้พนักงานเข้าสู่ระบบบนมือถือของตัวเอง แล้วกด “สแกนเข้างาน” ที่แถบล่าง",
      href: "/admin/users?filter=no_device",
      cta: "ดูรายชื่อ",
    },
    {
      ok: apprMissing.length === 0,
      level: "warn",
      title: apprMissing.length ? `ผู้อนุมัติ ${apprMissing.length} คนยังไม่เปิดแจ้งเตือนเด้ง` : "ผู้อนุมัติทุกคนเปิดแจ้งเตือนแล้ว",
      detail: `${apprMissing.slice(0, 6).map((r) => r.name).join(", ")}${apprMissing.length > 6 ? " ฯลฯ" : ""} — ให้เข้าระบบบนมือถือตัวเอง แล้วกดเปิดแจ้งเตือนที่หน้าการแจ้งเตือน`,
      href: "/admin/users?filter=approver_no_push",
      cta: "ดูรายชื่อ",
    },
    {
      ok: usage.pushOn === usage.total,
      level: "info",
      title: usage.pushOn === usage.total ? "ทุกคนเปิดแจ้งเตือนแล้ว" : `เปิดแจ้งเตือนเด้งแล้ว ${usage.pushOn}/${usage.total} คน`,
      detail: "คนที่ยังไม่เปิดจะเห็นแจ้งเตือนเฉพาะตอนเข้าเว็บ (กระดิ่งมุมจอ)",
      href: "/admin/users?filter=no_push",
      cta: "ดูรายชื่อ",
    },
    {
      ok: holidayCount >= 13,
      level: "warn",
      title: `วันหยุดประจำปี ${year + 543}: ${holidayCount} วัน`,
      detail: "กฎหมายแรงงานกำหนดไม่น้อยกว่า 13 วัน/ปี (รวมวันแรงงาน)",
      href: `/organization/holidays?year=${year}`,
      cta: "จัดการวันหยุด",
    },
    {
      ok: neverLogin === 0,
      level: "info",
      title: neverLogin ? `${neverLogin} บัญชียังไม่เคยเข้าสู่ระบบ` : "ทุกบัญชีเคยเข้าสู่ระบบแล้ว",
      detail: "อาจยังไม่ได้แจ้งรหัสผ่านให้พนักงาน",
      href: "/admin/users?filter=never",
      cta: "ดูรายชื่อ",
    },
    {
      ok: noManager === 0,
      level: "info",
      title: noManager ? `พนักงาน ${noManager} คนไม่มีหัวหน้า (ทั้งรายคนและหัวหน้าแผนก)` : "พนักงานทุกคนมีหัวหน้า",
      detail: "คำขอลา/OT ของคนกลุ่มนี้ส่งตรงถึง HR — หัวหน้าแผนกที่ยื่นเองก็นับอยู่ในนี้",
      href: "/organization/approvals?f=none",
      cta: "ดูสายการอนุมัติ",
    },
  ];
  const todo = checks.filter((c) => !c.ok);
  const done = checks.filter((c) => c.ok);
  const pct = Math.round((done.length / checks.length) * 100);


  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="บัญชีที่ใช้งานได้" value={userCount} hint={`พนักงาน ${empCount} คน`} icon={<Icon name="user" className="size-4" />} />
        <Stat label="สแกนหน้าบนมือถือแล้ว" value={`${withDevice}/${empCount}`} tone={noDevice ? "warn" : "good"} icon={<Icon name="faceScan" className="size-4" />} />
        <Stat label="เข้าใช้งานใน 7 วัน" value={`${active7} คน`} tone="good" icon={<Icon name="chart" className="size-4" />} />
        <Stat label="เข้าระบบไม่สำเร็จ 24 ชม." value={failed24} tone={failed24 > 10 ? "bad" : "default"} hint="นับทุกความพยายาม" icon={<Icon name="clock" className="size-4" />} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <Card
          title="ความพร้อมก่อนใช้งานจริง"
          subtitle={todo.length ? `เหลือ ${todo.length} รายการที่ควรจัดการ` : "เรียบร้อยครบทุกข้อ"}
          actions={<span className="text-sm font-semibold text-brand-700 tabular-nums">{pct}%</span>}
        >
          <div className="mb-4 h-2 overflow-hidden rounded-full bg-brand-100">
            <div className={cn("h-full rounded-full transition-all", pct === 100 ? "bg-emerald-500" : "bg-gradient-to-r from-brand-400 to-brand-600")} style={{ width: `${pct}%` }} />
          </div>
          <ul className="space-y-2.5">
            {[...todo, ...done].map((c) => (
              <li
                key={c.title}
                className={cn(
                  "flex items-start gap-3 rounded-2xl border p-3.5",
                  c.ok ? "border-emerald-100 bg-emerald-50/40" : c.level === "danger" ? "border-rose-200 bg-rose-50/60" : c.level === "warn" ? "border-amber-200 bg-amber-50/60" : "border-brand-200 bg-brand-50/50",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white",
                    c.ok ? "bg-emerald-500" : c.level === "danger" ? "bg-rose-500" : c.level === "warn" ? "bg-amber-500" : "bg-brand-400",
                  )}
                >
                  <Icon name={c.ok ? "tick" : "alert"} className="size-3.5" strokeWidth={c.ok ? 3 : 2.4} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[15px] font-medium sm:text-sm", c.ok ? "text-emerald-800" : "text-brand-900")}>{c.title}</span>
                  {!c.ok && <span className="mt-0.5 block text-sm text-stone-600">{c.detail}</span>}
                </span>
                {!c.ok && c.href && (
                  <Link href={c.href} className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-brand-200 bg-white py-1.5 pr-2 pl-3 text-sm font-medium text-brand-800 shadow-sm hover:bg-brand-50">
                    {c.cta}
                    <Icon name="chevronRight" className="size-4" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Card>

        <div className="space-y-5">
          <Card title="ทางลัด">
            <div className="grid grid-cols-2 gap-2 text-sm">
              {[
                ["/personnel/new", "+ เพิ่มพนักงาน"],
                ["/organization/branches", "สาขา / พิกัด"],
                ["/organization/shifts", "กะการทำงาน"],
                ["/organization/leave-types", "ประเภทการลา"],
                ["/payroll/settings", "ประกันสังคม / OT"],
                ["/admin/audit?action=login_failed", "ดูการเข้าระบบที่ผิดพลาด"],
              ].map(([href, label]) => (
                <Link key={href} href={href} className="rounded-2xl border border-brand-200 bg-white px-3 py-2.5 font-medium text-brand-800 transition hover:border-brand-300 hover:bg-brand-50">
                  {label}
                </Link>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
