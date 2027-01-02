import { and, asc, eq, inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { departments, employees, positions, users } from "@/db/schema";
import { activeStaff } from "@/lib/staff";
import { professionOf, professionOrder } from "@/lib/profession";
import type { EmployeeMenu, ViewGroup, ViewOption, ViewSwitch } from "@/components/view-as";
import { Suspense } from "react";
import { NavProgress } from "@/components/nav-progress";
import { KeepScroll } from "@/components/keep-scroll";
import { Sidebar, type NavItem } from "@/components/sidebar";
import { after } from "next/server";
import { navCounts } from "@/lib/nav-badges";
import { loadPunchView } from "@/lib/punch";
import { maybeRunDailyJobs } from "@/lib/daily-jobs";
import { requireUser, VIEW_AS_COOKIE } from "@/lib/auth";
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
  const [counts, [me], punchView] = await Promise.all([
    navCounts(user),
    user.employeeId ? db.select({ mode: employees.attendanceMode }).from(employees).where(eq(employees.id, user.employeeId)) : Promise.resolve([]),
    // ปุ่มกลางแถบล่าง: สแกนเข้างาน / สแกนออกงาน / ครบแล้ว
    user.employeeId ? loadPunchView(user.employeeId).catch(() => null) : Promise.resolve(null),
  ]);
  const punch = punchView?.state ?? (user.employeeId ? "in" : null);
  const rosterStaff = me?.mode === "roster";
  const viewSwitch = user.role === "admin" || user.viewAs ? await viewOptions(user.viewAs ? ((await cookies()).get(VIEW_AS_COOKIE)?.value ?? "self") : "self", user.viewAs?.label ?? "", user.viewAs?.realId ?? user.id) : undefined;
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
  const myRoster: NavItem = { href: "/roster/me", match: ["/roster/dayoff"], label: "ตารางเวร", sub: "เวรของฉันและเพื่อน แลกเวร", icon: "calendar", section: ME };
  const myCerts: NavItem = { href: "/certificates", label: "ขอหนังสือรับรอง", sub: "รับรองการทำงาน / เงินเดือน", icon: "document", section: ME };
  const profile: NavItem = { href: "/account", label: "โปรไฟล์ของฉัน", icon: "user", section: ME };
  const alerts: NavItem = { href: "/notifications", label: "การแจ้งเตือน", icon: "bell", badge: unread };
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
    alerts,
    // ของฉัน
    ...(user.employeeId ? [scan, myRequests, myAttendance] : []),
    ...(user.employeeId && rosterStaff ? [myRoster] : []),
    ...(user.employeeId ? [mySlips] : []),
    ...(user.employeeId && !hr ? [myCerts] : []),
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
    profile,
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

  // ผู้ดูแลระบบ: เมนูชุดเดียวกับที่พนักงานเห็น ใช้เปิดดูแยกตามวิชาชีพ (ตารางเวรมีเฉพาะคนที่ทำงานตามตารางเวร)
  const employeeMenus: EmployeeMenu[] = [home, alerts, scan, myRequests, myAttendance, myRoster, { ...mySlips, label: "สลิปเงินเดือน" }, myCerts, profile].map((m) => ({
    href: m.href,
    label: m.label,
    icon: m.icon,
    rosterOnly: m === myRoster,
  }));

  // แถบล่างมือถือ: ปุ่มสแกนหน้าอยู่กลาง (ช่องที่ 3) · คนทำงานตามตารางเวรเปิดดูเวรบ่อยกว่า จึงเป็น "ตารางเวร" แทน "เวลางาน"
  const mobileItems: NavItem[] = user.employeeId ? (mgr ? [home, approve, scan, myRequests] : [home, rosterStaff ? myRoster : myAttendance, scan, myRequests]) : [home, approve, personnel, teamAttendance];

  return (
    <div className="min-h-dvh">
      {/* เส้นวิ่งบนสุดระหว่างรอหน้าใหม่ */}
      <Suspense fallback={null}>
        <NavProgress />
        <KeepScroll />
      </Suspense>
      <Sidebar
        punchRefreshAt={punchView?.refreshAt}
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
        viewSwitch={viewSwitch}
        employeeMenus={viewSwitch ? employeeMenus : undefined}
      />
      <main className="px-4 pt-5 pb-32 sm:px-6 lg:ml-64 lg:px-10 lg:py-8">
        {user.viewAs && (
          <div className="no-print mx-auto mb-4 flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
            <span className="min-w-0 flex-1">
              กำลังดูในมุมมอง <b>{user.viewAs.label}</b> ({ROLE_LABEL[user.role]}) · ดูได้อย่างเดียว บันทึกหรือแก้ไขไม่ได้
            </span>
            {/* ลิงก์ธรรมดา ไม่ prefetch */}
            <a href="/api/view-as?to=self" className="shrink-0 rounded-xl bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700">
              กลับเป็นผู้ดูแลระบบ
            </a>
          </div>
        )}
        <div className="animate-in mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}

/** รายชื่อสำหรับ "ดูในมุมมอง" (ผู้ดูแลระบบเท่านั้น): หัวหน้างาน HR และพนักงานที่มีบัญชีและยังทำงานอยู่ */
async function viewOptions(current: string, currentLabel: string, realId: number): Promise<ViewSwitch> {
  const rows = await db
    .select({ id: users.id, role: users.role, code: employees.code, firstName: employees.firstName, lastName: employees.lastName, nickname: employees.nickname, dept: departments.name, pos: positions.name, mode: employees.attendanceMode, isTest: employees.isTest, finance: users.financeAccess })
    .from(users)
    .innerJoin(employees, eq(users.employeeId, employees.id))
    .leftJoin(departments, eq(employees.departmentId, departments.id))
    .leftJoin(positions, eq(employees.positionId, positions.id))
    .where(and(eq(users.active, true), inArray(users.role, ["hr", "manager", "employee"]), activeStaff))
    .orderBy(asc(departments.name), asc(employees.code));
  const options: ViewOption[] = rows
    .filter((r) => r.id !== realId)
    .map((r) => {
      const name = r.nickname ? `${r.firstName} ${r.lastName} (${r.nickname})` : `${r.firstName} ${r.lastName}`;
      return {
        id: r.id,
        name,
        role: r.role as ViewOption["role"],
        sub: [r.code, r.pos, r.dept].filter(Boolean).join(" · "),
        search: [r.code, r.firstName, r.lastName, r.nickname, r.dept, r.pos].filter(Boolean).join(" ").toLowerCase().replace(/\s+/g, "").replace(/[่้๊๋์]/g, ""),
      };
    });
  // แยกตามวิชาชีพ: แต่ละกลุ่มใช้พนักงาน 1 คนเป็นตัวอย่าง — แบบการทำงานเหมือนคนส่วนใหญ่ในกลุ่ม (เมนูจะได้ตรง) แล้วเลี่ยงคนที่มีสิทธิ์การเงินเพิ่ม และเลือกบัญชีตัวอย่างก่อนคนจริง
  const byGroup = new Map<string, typeof rows>();
  for (const r of rows) {
    if (r.role !== "employee") continue;
    const label = professionOf(r.pos, r.dept);
    byGroup.set(label, [...(byGroup.get(label) ?? []), r]);
  }
  const groups: ViewGroup[] = [...byGroup]
    .map(([label, list]) => {
      const roster = list.filter((r) => r.mode === "roster").length * 2 >= list.length;
      const score = (r: (typeof rows)[number]) => ((r.mode === "roster") === roster ? 4 : 0) + (r.finance === "none" ? 2 : 0) + (r.isTest ? 1 : 0);
      const pick = list.reduce((a, b) => (score(b) > score(a) ? b : a));
      return { label, count: list.length, userId: pick.id, name: options.find((o) => o.id === pick.id)?.name ?? "", isTest: pick.isTest, roster: pick.mode === "roster", positions: [...new Set(list.flatMap((r) => r.pos ?? []))] };
    })
    .sort((a, b) => professionOrder(a.label) - professionOrder(b.label) || a.label.localeCompare(b.label, "th"));
  const now = rows.find((r) => current === `u:${r.id}` && r.role === "employee");
  return { current, currentLabel: current === "hr" ? "HR (บัญชีนี้)" : currentLabel, options, groups, currentGroup: now ? professionOf(now.pos, now.dept) : null };
}
