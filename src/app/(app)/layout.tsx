import { eq } from "drizzle-orm";
import { db } from "@/db";
import { employees } from "@/db/schema";
import { Suspense } from "react";
import { NavProgress } from "@/components/nav-progress";
import { KeepScroll } from "@/components/keep-scroll";
import { Sidebar, type NavItem } from "@/components/sidebar";
import { after } from "next/server";
import { navCounts } from "@/lib/nav-badges";
import { punchState } from "@/lib/punch";
import { maybeRunDailyJobs } from "@/lib/daily-jobs";
import { requireUser } from "@/lib/auth";
import { financeScope } from "@/lib/finance";
import { ROLE_LABEL } from "@/lib/util";
import { logout } from "../login/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // งานประจำวัน (เตือนคำขอค้าง ใบอนุญาต ลืมสแกนออก) — รันหลังส่งหน้าเสร็จ วันละครั้ง
  after(maybeRunDailyJobs);
  const hr = user.role === "admin" || user.role === "hr";
  const mgr = hr || user.role === "manager";
  const finance = financeScope(user);
  // ดึงตัวเลขบนเมนูทั้งหมดพร้อมกันในรอบเดียว (ไม่ cache — เห็นตัวเลขล่าสุดเสมอ) · หน้าจอเช็กซ้ำเองทุก 2 นาทีผ่าน /api/badges
  // เมนู "ตารางเวร" เฉพาะคนที่ทำงานตามตารางเวร (พยาบาล ผู้ช่วย วิชาชีพ Part time) — คนทำงานตามกะประจำไม่ต้องมี
  const [counts, [me], punch] = await Promise.all([
    navCounts(user),
    user.employeeId ? db.select({ mode: employees.attendanceMode }).from(employees).where(eq(employees.id, user.employeeId)) : Promise.resolve([]),
    // ปุ่มกลางแถบล่าง: สแกนเข้างาน / สแกนออกงาน / ครบแล้ว
    user.employeeId ? punchState(user.employeeId).catch(() => "in" as const) : Promise.resolve(null),
  ]);
  const rosterStaff = me?.mode === "roster";
  const { unread, myWarnings, approvals: pendingApprovals } = counts;
  const certPending = { n: counts.certs };
  const licenseDue = { n: counts.licenses };

  // ชื่อเมนูภาษาไทยล้วน บอกว่ากดแล้วทำอะไรได้ (บรรทัดรองเป็นตัวอย่างสิ่งที่อยู่ข้างใน)
  // หัวหน้า/HR แบ่ง 2 หมวด: "ของฉัน" (เรื่องของตัวเอง) กับ "งานจัดการ" (ทำให้คนอื่น) — พนักงานทั่วไปไม่มีหมวด
  const ME = mgr ? "ของฉัน" : undefined;
  const MANAGE = "งานจัดการ";
  const home: NavItem = { href: "/", label: "หน้าหลัก", icon: "home" };
  const scan: NavItem = {
    href: "/checkin",
    label: "ลงเวลาเข้า-ออก",
    sub: "สแกนหน้า",
    short: punch === "out" ? "สแกนออกงาน" : punch === "done" ? "ครบแล้ว" : "สแกนเข้างาน",
    icon: "faceScan",
    punch: punch ?? undefined,
    section: ME,
  };
  const myRequests: NavItem = {
    href: "/requests/mine",
    match: ["/requests/new"],
    label: "ลา / OT / แก้เวลา",
    sub: "ยื่นและติดตามคำขอ",
    short: "ลา/OT",
    icon: "document",
    section: ME,
  };
  const myAttendance: NavItem = {
    href: "/attendance/me",
    label: "เวลาทำงานของฉัน",
    sub: "ปฏิทินเข้า-ออกงาน",
    short: "เวลางาน",
    icon: "clock",
    section: ME,
  };
  const mySlips: NavItem = {
    href: "/payroll/my",
    label: mgr ? "สลิปเงินเดือนของฉัน" : "สลิปเงินเดือน",
    sub: "ดูสลิปย้อนหลัง",
    short: "สลิป",
    icon: "money",
    section: ME,
  };
  const approve: NavItem = {
    href: "/requests/inbox",
    match: ["/requests/history", "/requests/calendar"],
    label: "อนุมัติคำขอ",
    sub: hr ? "ลา OT แก้เวลา ทุกคน" : "ลา OT แก้เวลา ของลูกทีม",
    short: "อนุมัติ",
    icon: "check",
    badge: pendingApprovals,
    section: MANAGE,
  };
  const teamAttendance: NavItem = {
    href: "/attendance",
    label: hr ? "เวลาทำงานพนักงาน" : "เวลาทำงานลูกทีม",
    sub: "มาสาย ขาด ลา รายการสแกน",
    short: "เวลางาน",
    icon: "clock",
    section: MANAGE,
  };
  const personnel: NavItem = {
    href: "/personnel",
    label: "พนักงาน",
    sub: "ข้อมูลพนักงาน บัญชีผู้ใช้",
    short: "พนักงาน",
    icon: "people",
    section: MANAGE,
  };

  const items: NavItem[] = [
    home,
    {
      href: "/notifications",
      label: "การแจ้งเตือน",
      icon: "bell",
      badge: unread,
    },
    // ของฉัน
    ...(user.employeeId ? [scan, myRequests, myAttendance] : []),
    ...(user.employeeId && rosterStaff ? [{ href: "/roster/me", label: "ตารางเวร", sub: "เวรของฉันและเพื่อน แลกเวร", icon: "calendar", section: ME }] : []),
    ...(user.employeeId ? [mySlips] : []),
    ...(user.employeeId && !hr ? [{ href: "/certificates", label: "ขอหนังสือรับรอง", sub: "รับรองการทำงาน / เงินเดือน", icon: "document", section: ME }] : []),
    ...(!hr && myWarnings.total > 0
      ? [
          {
            href: "/warnings",
            label: "ใบเตือนของฉัน",
            sub: "อ่านและกดรับทราบ",
            icon: "flag",
            badge: myWarnings.pending,
            section: ME,
          },
        ]
      : []),
    { href: "/account", label: "โปรไฟล์ของฉัน", icon: "user", section: ME },
    // งานจัดการ
    ...(hr ? [{ href: "/dashboard", label: "แดชบอร์ด HR", sub: "OT · มาสาย · การลา · ลาออก", icon: "chart", section: MANAGE }] : []),
    ...(mgr ? [approve, teamAttendance, { href: "/roster", label: "จัดตารางเวร", sub: "จัดเวร อนุมัติแลกเวร", icon: "calendar", section: MANAGE }] : []),
    ...(hr
      ? [
          { ...personnel, badge: licenseDue.n, sub: licenseDue.n ? "ใบอนุญาตใกล้หมดอายุ" : personnel.sub },
          { href: "/contracts", label: "สัญญาจ้าง", sub: "ออกสัญญาตามแม่แบบตำแหน่ง", icon: "document", section: MANAGE },
          { href: "/certificates", label: "หนังสือรับรอง", sub: "ออกหนังสือให้พนักงาน", icon: "document", badge: certPending.n, section: MANAGE },
        ]
      : []),
    // เงินเดือน: ตามสิทธิ์ดูการเงิน (lib/finance.ts) ไม่ใช่ตามบทบาท HR
    ...(finance
      ? [
          {
            href: "/payroll",
            label: "เงินเดือน",
            sub: finance.all ? "งวดเงินเดือน โบนัส OT ภาษี" : finance.edit ? "เฉพาะสาขาของฉัน" : "สาขาของฉัน · ดูอย่างเดียว",
            icon: "money",
            section: MANAGE,
          },
        ]
      : []),
    ...(hr
      ? [
          {
            href: "/warnings",
            label: "ใบเตือน",
            sub: "ออกใบเตือน ประวัติวินัย",
            icon: "flag",
            section: MANAGE,
          },
          {
            href: "/reports",
            label: "รายงาน",
            sub: "ดาวน์โหลด Excel",
            icon: "chart",
            section: MANAGE,
          },
          {
            href: "/organization",
            label: "ตั้งค่าองค์กร",
            sub: "สาขา แผนก กะ วันหยุด",
            icon: "org",
            section: MANAGE,
          },
          {
            href: "/admin",
            label: "ดูแลระบบ",
            sub: "บัญชีผู้ใช้ ประวัติ ตั้งค่า",
            icon: "shield",
            section: MANAGE,
          },
        ]
      : []),
    // ระบบอื่นของ KIN — ทุกคนเห็น เปิดในแท็บใหม่ (เข้าระบบให้อัตโนมัติเมื่อตั้ง STOCK_SSO_SECRET แล้ว)
    { href: "/go/stock", label: "คลังสินค้า", sub: "KIN Stock · เบิกของ ขอซื้อ", icon: "box", external: true, section: "ระบบอื่นของ KIN" },
  ];

  // แถบล่างมือถือ: ปุ่มสแกนหน้าอยู่กลาง (ช่องที่ 3)
  const mobileItems: NavItem[] = user.employeeId ? (mgr ? [home, approve, scan, myRequests] : [home, myAttendance, scan, myRequests]) : [home, approve, personnel, teamAttendance];

  return (
    <div className="min-h-dvh">
      {/* เส้นวิ่งบนสุดระหว่างรอหน้าใหม่ */}
      <Suspense fallback={null}>
        <NavProgress />
        <KeepScroll />
      </Suspense>
      <Sidebar
        items={items}
        mobileItems={mobileItems}
        user={{
          name: user.displayName,
          role: ROLE_LABEL[user.role],
          employeeId: user.employeeId,
          photoVersion: user.photoVersion,
          appInstalled: user.appInstalled,
        }}
        logoutAction={logout}
        unread={unread}
      />
      <main className="px-4 pt-5 pb-32 sm:px-6 lg:ml-64 lg:px-10 lg:py-8">
        <div className="animate-in mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
