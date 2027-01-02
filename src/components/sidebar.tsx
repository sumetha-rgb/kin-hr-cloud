"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { releasePushBeforeLogout } from "@/lib/push-client";
import { cn } from "@/lib/util";
import { Avatar } from "./avatar";
import { KinLogo } from "./brand";
import { Icon } from "./icons";
import { InstallApp } from "./install-app";
import { EmployeeMenus, ViewAsSwitcher, type EmployeeMenu, type ViewSwitch } from "./view-as";

export { Icon }; // ไฟล์เดิมหลายไฟล์ import Icon จากที่นี่

export type NavItem = {
  href: string;
  label: string;
  sub?: string;
  icon: string;
  short?: string;
  badge?: number;
  /** หัวข้อหมวดในแถบซ้าย (เช่น "ของฉัน" / "งานจัดการ") */
  section?: string;
  /** path อื่นที่นับเป็นเมนูนี้ด้วย */
  match?: string[];
  /** เปิดระบบอื่นในแท็บใหม่ (เช่น KIN Stock) */
  external?: boolean;
  /** ปุ่มลงเวลา: ขั้นถัดไปของวันนี้ (สีและชื่อปุ่มกลางแถบล่างเปลี่ยนตามนี้) */
  punch?: "in" | "out" | "done";
};

/** เลือกเมนูที่ตรงกับ path มากที่สุด (กัน /attendance กับ /attendance/me ติดไฮไลต์พร้อมกัน) */
function activeHref(items: NavItem[], path: string): string | null {
  let best: string | null = null;
  let len = -1;
  for (const it of items)
    for (const h of [it.href, ...(it.match ?? [])]) {
      const hit = h === "/" ? path === "/" : path === h || path.startsWith(h + "/");
      if (hit && h.length > len) [best, len] = [it.href, h.length];
    }
  return best;
}

function CountBadge({ n, className, inverted }: { n?: number; className?: string; inverted?: boolean }) {
  if (!n) return null;
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
        inverted ? "bg-white text-rose-600" : "bg-rose-500 text-white",
        className,
      )}
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

/** เช็กตัวเลขบนเมนูซ้ำทุก 2 นาที */
const BADGE_POLL_MS = 120_000;
/** เว้นระยะขั้นต่ำระหว่างการเช็ก (กันยิงถี่ตอนสลับหน้าจอ/เปลี่ยนหน้าไปมา) */
const BADGE_MIN_GAP_MS = 20_000;

type LiveBadges = { unread: number; byHref: Record<string, number> };

/**
 * ตัวเลขบนเมนูแบบสด: เช็ก /api/badges ทุก 2 นาที "เฉพาะตอนหน้าจอเปิดอยู่"
 * — สลับแอป/ล็อกจอ/ย่อหน้าต่าง = หยุดเช็ก · กลับมาที่หน้าจอ หรือเปลี่ยนหน้า = เช็กทันที 1 ครั้ง
 * ไม่ cache (ดึงสดทุกครั้ง) และไม่ต่ออายุการเข้าสู่ระบบ · หมดเวลาเข้าระบบแล้ว (401) = หยุดเช็ก
 */
function useLiveBadges(path: string, resetKey: unknown) {
  const [live, setLive] = useState<LiveBadges | null>(null);
  const last = useRef(Date.now()); // เพิ่งได้ตัวเลขสดจากตอนสร้างหน้า
  const stopped = useRef(false);
  const checkRef = useRef<() => void>(() => {});

  // หน้าเพิ่งสร้างใหม่จากเซิร์ฟเวอร์ (เช่น หลังกดบันทึก/อนุมัติ) = ตัวเลขใน props สดกว่า → ใช้ของใหม่
  useEffect(() => {
    setLive(null);
    last.current = Date.now();
  }, [resetKey]);

  useEffect(() => {
    const check = async () => {
      if (stopped.current || document.visibilityState !== "visible") return;
      if (Date.now() - last.current < BADGE_MIN_GAP_MS) return;
      last.current = Date.now();
      try {
        const r = await fetch("/api/badges", { cache: "no-store" });
        if (r.status === 401) {
          stopped.current = true;
          return;
        }
        if (r.ok) setLive(await r.json());
      } catch {
        // เน็ตหลุดชั่วคราว — รอบหน้าค่อยลองใหม่
      }
    };
    checkRef.current = check;
    const timer = setInterval(check, BADGE_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  // เปลี่ยนหน้าในระบบ = ผู้ใช้กำลังใช้งาน → เช็กเลย (ถ้าเกินระยะขั้นต่ำแล้ว)
  useEffect(() => {
    checkRef.current();
  }, [path]);

  return live;
}

export function Sidebar({
  punchRefreshAt,
  items,
  mobileItems,
  user,
  logoutAction,
  unread = 0,
  viewSwitch,
  employeeMenus,
}: {
  punchRefreshAt?: number;
  items: NavItem[];
  /** ไม่เกิน 4 รายการ แสดงในแถบล่างของมือถือ (ช่องที่ 5 คือปุ่ม "เมนู") */
  mobileItems: NavItem[];
  user: {
    name: string;
    role: string;
    employeeId: number | null;
    photoVersion: number | null;
    appInstalled?: boolean;
  };
  logoutAction: () => Promise<void>;
  /** จำนวนการแจ้งเตือนที่ยังไม่ได้อ่าน */
  unread?: number;
  /** ผู้ดูแลระบบ: ตัวเลือก "ดูในมุมมอง" */
  viewSwitch?: ViewSwitch;
  /** ผู้ดูแลระบบ: เมนูชุดที่พนักงานเห็น (เลือกดูตามวิชาชีพ) */
  employeeMenus?: EmployeeMenu[];
}) {
  const path = usePathname();
  const router = useRouter();
  // เปลี่ยนปุ่มเมื่อถึงช่วงรับสแกน แม้เปิดหน้าค้างไว้ตั้งแต่เวรก่อน
  useEffect(() => {
    if (!punchRefreshAt) return;
    const deadline = punchRefreshAt;
    let refreshed = false;
    function refresh() {
      if (!refreshed && document.visibilityState === "visible" && Date.now() >= deadline) {
        refreshed = true;
        router.refresh();
      }
    }
    const timer = window.setTimeout(refresh, Math.max(1000, deadline - Date.now() + 200));
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [punchRefreshAt, router]);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const live = useLiveBadges(path, items);
  // ตัวเลขล่าสุด: ใช้ค่าจากการเช็กซ้ำถ้ามี ไม่งั้นใช้ค่าตอนสร้างหน้า (เฉพาะเมนูที่มีตัวเลขอยู่แล้ว)
  const badgeOf = (it: NavItem) => (it.badge !== undefined && live && it.href in live.byHref ? live.byHref[it.href] : it.badge);
  const unreadNow = live?.unread ?? unread;
  // กดเมนูแล้วไฮไลต์ย้ายทันที (ไม่ต้องรอหน้าใหม่โหลด) · หน้าใหม่มาแล้วกลับไปใช้ค่าจาก path
  const [picked, setPicked] = useState<{ href: string; path: string } | null>(null);
  const pick = (href: string) => setPicked({ href, path });
  const pickedNow = picked && picked.path === path ? picked.href : null;
  const current = pickedNow && items.some((it) => it.href === pickedNow) ? pickedNow : activeHref(items, path);
  const currentMobile = pickedNow && mobileItems.some((it) => it.href === pickedNow) ? pickedNow : activeHref(mobileItems, path);
  const hasSections = items.some((it) => it.section);

  // แถบไฮไลต์เมนูที่เลือก เลื่อนจากเมนูเดิมไปเมนูใหม่ (วัดตำแหน่งจริงของเมนู)
  const navRef = useRef<HTMLElement>(null);
  const hlRef = useRef<HTMLSpanElement>(null);
  const [hlReady, setHlReady] = useState(false);
  useLayoutEffect(() => {
    const n = navRef.current;
    const hl = hlRef.current;
    if (!n || !hl) return;
    const place = () => {
      const a = n.querySelector<HTMLElement>("a[data-active]");
      if (!a) return void (hl.style.opacity = "0");
      Object.assign(hl.style, { opacity: "1", height: `${a.offsetHeight}px`, transform: `translateY(${a.offsetTop}px)` });
    };
    place();
    if (!hlReady) requestAnimationFrame(() => setHlReady(true));
    const ro = new ResizeObserver(place);
    ro.observe(n);
    return () => ro.disconnect();
  }, [current, items, hlReady]);

  // เมนูของพนักงาน: กำลังดูในมุมมองอื่น = บนสุด · มุมมองปกติ = คั่นก่อนหมวด "งานจัดการ"
  const empMenus = viewSwitch && employeeMenus && <EmployeeMenus view={viewSwitch} menus={employeeMenus} />;
  const viewing = !!viewSwitch && viewSwitch.current !== "self";
  const manageAt = items.findIndex((it) => it.section === "งานจัดการ");

  const nav = (
    <nav ref={navRef} className="relative flex flex-col gap-0.5 px-3 py-4">
      <span
        ref={hlRef}
        aria-hidden
        className={cn(
          "pointer-events-none absolute top-0 right-3 left-3 rounded-2xl bg-gradient-to-r from-brand-400 to-brand-500 opacity-0 shadow-md shadow-brand-500/30",
          hlReady && "transition-[transform,height,opacity] duration-[380ms] ease-[cubic-bezier(.34,1.25,.64,1)] motion-reduce:transition-none",
        )}
      />
      {viewing && empMenus}
      {!hasSections && <div className="px-3 pb-2 text-[11px] font-medium tracking-[0.14em] text-stone-400 uppercase">เมนู</div>}
      {items.map((it, i) => {
        const active = it.href === current;
        const newSection = it.section && it.section !== items[i - 1]?.section;
        return (
          <Fragment key={it.href}>
            {!viewing && i === manageAt && empMenus}
            {newSection && <div className="px-3 pt-4 pb-1.5 text-xs font-semibold text-brand-500">{it.section}</div>}
            <Link
              href={it.href}
              {...(it.external ? { target: "_blank", rel: "noopener", prefetch: false } : {})}
              data-active={active ? "" : undefined}
              onClick={(e) => !it.external && !(e.metaKey || e.ctrlKey || e.shiftKey) && pick(it.href)}
              className={cn(
                "group relative flex items-center gap-3 rounded-2xl px-3 py-2.5 text-[15px] transition-colors duration-200",
                active
                  ? cn("font-medium text-white", !hlReady && "bg-gradient-to-r from-brand-400 to-brand-500 shadow-md shadow-brand-500/30")
                  : "text-stone-600 hover:bg-brand-50 hover:text-brand-900",
              )}
            >
              <span
                className={cn(
                  "flex size-8 items-center justify-center rounded-xl transition duration-200",
                  active ? "bg-white/25" : "bg-brand-50 text-brand-500 group-hover:translate-x-0.5 group-hover:bg-brand-100 motion-reduce:group-hover:translate-x-0",
                )}
              >
                <Icon name={it.icon} className="size-[18px]" />
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                {it.label}
                {it.sub && <span className={cn("block text-[11px] font-normal", active ? "text-white/85" : "text-stone-400")}>{it.sub}</span>}
              </span>
              {it.external && <Icon name="external" className="size-4 shrink-0 text-stone-400" />}
              <CountBadge n={badgeOf(it)} inverted={active} />
            </Link>
          </Fragment>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* แถบบนมือถือ */}
      <header className="no-print sticky top-0 z-30 flex items-center justify-between border-b border-brand-200/70 bg-white/85 px-4 py-2.5 backdrop-blur-md lg:hidden">
        <Link href="/">
          <KinLogo size={42} />
        </Link>
        <Link
          href="/notifications"
          className="relative ml-auto flex size-10 items-center justify-center rounded-full text-brand-700 active:bg-brand-50"
          aria-label={`การแจ้งเตือน${unreadNow ? ` (${unreadNow} ใหม่)` : ""}`}
        >
          <Icon name="bell" className="size-[22px]" />
          <CountBadge n={unreadNow} className="absolute -top-0.5 -right-0.5 h-[18px] min-w-[18px] px-1 text-[10px] ring-2 ring-white" />
        </Link>
        <Link href="/account" className="flex max-w-[50%] items-center gap-2 rounded-full py-1 pr-1 pl-2 active:bg-brand-50" aria-label="โปรไฟล์ของฉัน">
          <span className="hidden truncate text-right text-sm leading-tight text-brand-800 min-[420px]:block">
            {user.name}
            <span className="block text-[11px] text-brand-600">{user.role}</span>
          </span>
          <Avatar name={user.name} employeeId={user.employeeId} version={user.photoVersion} size={36} ring />
        </Link>
      </header>

      {/* เมนูเต็ม: คอม = แถบซ้ายถาวร · มือถือ = ลิ้นชัก */}
      {open && <div className="fixed inset-0 z-40 bg-brand-900/50 backdrop-blur-[2px] lg:hidden" onClick={() => setOpen(false)} />}
      <aside
        className={cn(
          "no-print fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-brand-200/80 bg-white shadow-2xl transition-transform lg:w-64 lg:translate-x-0 lg:shadow-none",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <Link href="/">
            <KinLogo size={54} />
          </Link>
          <button onClick={() => setOpen(false)} className="rounded-xl p-2 text-brand-700 hover:bg-brand-50 lg:hidden" aria-label="ปิดเมนู">
            <Icon name="x" className="size-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">{nav}</div>
        <div className="p-3">
          <div className="rounded-2xl bg-brand-50/70 p-2 ring-1 ring-brand-200/70">
            {/* ติดตั้งแอปบนเครื่องนี้ (คอม / มือถือ) — ซ่อนเองเมื่อเปิดจากแอปที่ติดตั้งแล้ว */}
            <InstallApp variant="menu" installedBefore={user.appInstalled} />
            <Link href="/account" className="flex items-center gap-3 rounded-xl p-2 transition hover:bg-white">
              <Avatar name={user.name} employeeId={user.employeeId} version={user.photoVersion} size={40} className="ring-2 ring-white" />
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-sm font-medium text-brand-900">{user.name}</span>
                <span className="block text-xs text-brand-600">{user.role} · ดูโปรไฟล์</span>
              </span>
            </Link>
            {viewSwitch && <ViewAsSwitcher view={viewSwitch} />}
            {/* ออกจากระบบ = หยุดแจ้งเตือนของบัญชีนี้บนเครื่องนี้ด้วย (เครื่องที่ใช้ร่วมกัน แจ้งเตือนของคนก่อนจะไม่เด้งให้คนถัดไปเห็น) */}
            <form
              action={async () => {
                await releasePushBeforeLogout();
                await logoutAction();
              }}
            >
              <button className="mt-1 w-full rounded-xl px-3 py-2 text-left text-sm text-stone-500 transition hover:bg-white hover:text-rose-700">ออกจากระบบ</button>
            </form>
          </div>
        </div>
      </aside>

      {/* แถบล่างมือถือ — กดง่ายด้วยนิ้วโป้ง */}
      <nav
        className="no-print fixed inset-x-3 bottom-3 z-30 grid grid-cols-5 rounded-3xl border border-brand-200/70 bg-white/90 pb-[env(safe-area-inset-bottom)] shadow-lift backdrop-blur-md lg:hidden"
        aria-label="เมนูหลัก"
      >
        {mobileItems.slice(0, 4).map((it) => {
          const active = it.href === currentMobile;
          const scan = it.icon === "faceScan";
          return (
            <Link
              key={it.href}
              // ยังต้องสแกน → เปิดกล้องทันทีที่หน้าลงเวลา
              href={scan && it.punch !== "done" ? `${it.href}?scan=1` : it.href}
              onClick={(e) => !(e.metaKey || e.ctrlKey || e.shiftKey) && pick(it.href)}
              className={cn(
                "group flex flex-col items-center gap-1 py-2.5 text-[11px] whitespace-nowrap transition-colors",
                scan ? (it.punch === "out" ? "font-semibold text-rose-700" : it.punch === "done" ? "font-medium text-stone-500" : "font-semibold text-emerald-700") : active ? "font-semibold text-brand-800" : "text-stone-500",
              )}
            >
              {scan ? (
                <span
                  className={cn(
                    "relative -mt-7 flex size-14 items-center justify-center rounded-full text-white shadow-lg ring-4 ring-white transition-transform duration-150 group-active:scale-90",
                    it.punch === "out"
                      ? "bg-gradient-to-br from-rose-500 to-rose-700 shadow-rose-700/35"
                      : it.punch === "done"
                        ? "bg-gradient-to-br from-stone-400 to-stone-600 shadow-stone-600/30"
                        : "bg-gradient-to-br from-emerald-500 to-emerald-700 shadow-emerald-700/35",
                  )}
                >
                  {it.punch !== "out" && it.punch !== "done" && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-emerald-400/30 [animation-duration:2.6s] motion-reduce:hidden" />}
                  <Icon name="faceScan" className="relative size-7" strokeWidth={1.6} />
                  {it.punch === "done" && (
                    <span className="absolute -right-1 -bottom-0.5 flex size-5 items-center justify-center rounded-full bg-white text-stone-700 shadow">
                      <Icon name="tick" className="size-3" strokeWidth={3} />
                    </span>
                  )}
                </span>
              ) : (
                /* เมนูที่เลือก: พื้นหลังยืดออกจากกลาง ไอคอนยกขึ้นนิดหนึ่ง · กดแล้วไอคอนยุบรับนิ้ว */
                <span className="relative flex h-7 w-12 items-center justify-center">
                  <span
                    aria-hidden
                    className={cn(
                      "absolute inset-0 rounded-full bg-brand-100 transition duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] motion-reduce:transition-none",
                      active ? "scale-100 opacity-100" : "scale-x-50 opacity-0",
                    )}
                  />
                  <Icon
                    name={it.icon}
                    className={cn(
                      "relative size-[22px] transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] group-active:scale-90 motion-reduce:transition-none",
                      active && "-translate-y-px scale-105",
                    )}
                  />
                  <CountBadge n={badgeOf(it)} className="absolute -top-1.5 right-0.5 h-[18px] min-w-[18px] px-1 text-[10px] ring-2 ring-white" />
                </span>
              )}
              <span className="leading-none">{it.short ?? it.label}</span>
            </Link>
          );
        })}
        <button onClick={() => setOpen(true)} className="flex flex-col items-center gap-1 py-2.5 text-[11px] text-stone-500" aria-label="เปิดเมนูทั้งหมด">
          <span className="flex h-7 w-12 items-center justify-center">
            <Icon name="menu" className="size-[22px]" />
          </span>
          <span className="leading-none">เมนู</span>
        </button>
      </nav>
    </>
  );
}
