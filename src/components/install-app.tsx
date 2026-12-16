"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/util";
import { Icon } from "./icons";

type Platform = "ios" | "android" | "pc";
type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

function detect() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const inApp = /Line\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(ua); // เปิดจากในแอปแชท/โซเชียล ติดตั้งไม่ได้
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const edge = /Edg\//.test(ua);
  const firefox = /Firefox\//.test(ua);
  const safari = !ios && /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua);
  const pc = !ios && !android;
  return { ios, android, pc, inApp, standalone, edge, firefox, safari };
}

const ICON = {
  share: "M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7",
  plus: "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM12 8v8M8 12h8",
  dots: "M12 5h.01M12 12h.01M12 19h.01",
  monitor: "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8 21h8M12 16v5",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  check: "M5 12l5 5 9-11",
};

function Glyph({ d, className }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("inline size-[18px] align-[-3px]", className)} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

const STEPS: Record<Platform, Array<{ t: React.ReactNode; d?: React.ReactNode }>> = {
  ios: [
    { t: "เปิดเว็บนี้ด้วย Safari", d: "ถ้าเปิดจาก LINE / Facebook ให้กด ••• มุมขวา แล้วเลือก “เปิดใน Safari” ก่อน (Chrome บน iPhone ก็ทำได้ แต่ Safari ง่ายที่สุด)" },
    {
      t: (
        <>
          แตะปุ่ม <b>แชร์</b> <Glyph d={ICON.share} className="text-sky-600" />
        </>
      ),
      d: "รูปสี่เหลี่ยมมีลูกศรชี้ขึ้น อยู่แถบล่างของ Safari · iOS รุ่นใหม่ให้แตะ ••• ข้างช่องที่อยู่เว็บก่อน แล้วเลือก “แชร์”",
    },
    {
      t: (
        <>
          เลือก <b>“เพิ่มไปยังหน้าจอโฮม”</b> <Glyph d={ICON.plus} />
        </>
      ),
      d: "ถ้าไม่เห็น ให้เลื่อนรายการลงด้านล่าง",
    },
    { t: (<>แตะ <b>“เพิ่ม”</b> มุมขวาบน</>), d: "ถ้ามีสวิตช์ “เปิดเป็นเว็บแอป” ให้เปิดไว้" },
    { t: "เปิดแอป KIN HR จากหน้าจอโฮม", d: "เข้าสู่ระบบอีกครั้ง 1 ครั้ง (ติ๊ก จดจำไว้) แล้วกดสแกนที่แถบล่างลงเวลาได้เลย" },
  ],
  android: [
    { t: "เปิดเว็บนี้ด้วย Chrome", d: "ถ้าเปิดจาก LINE / Facebook ให้กด ⋮ มุมขวาบน แล้วเลือก “เปิดใน Chrome” ก่อน" },
    {
      t: (
        <>
          แตะเมนู <Glyph d={ICON.dots} /> มุมขวาบนของ Chrome
        </>
      ),
    },
    {
      t: (
        <>
          เลือก <b>“ติดตั้งแอป”</b> หรือ <b>“เพิ่มลงในหน้าจอหลัก”</b> <Glyph d={ICON.download} />
        </>
      ),
      d: "มือถือ Samsung ที่ใช้ Samsung Internet: แตะ ≡ ด้านล่าง > “เพิ่มหน้าลงใน” > “หน้าจอหลัก”",
    },
    { t: (<>แตะ <b>“ติดตั้ง”</b></>), d: "ไอคอน KIN HR จะอยู่บนหน้าจอหลักและในรายการแอป" },
    { t: "เปิดแอป KIN HR แล้วลงเวลาด้วยการสแกนหน้าได้เลย" },
  ],
  pc: [
    { t: "เปิดเว็บนี้ด้วย Google Chrome หรือ Microsoft Edge", d: "Firefox ติดตั้งเป็นแอปไม่ได้ · Mac ใช้ Safari ได้ (ดูข้อ 4)" },
    {
      t: (
        <>
          กดไอคอน <b>ติดตั้ง</b> <Glyph d={ICON.monitor} /> ท้ายช่องที่อยู่เว็บ (มุมขวาบน)
        </>
      ),
      d: "ถ้าไม่เห็นไอคอน — Chrome: กด ⋮ > “แคสต์ บันทึก และแชร์” > “ติดตั้งหน้าเป็นแอป” · Edge: กด ••• > “แอป” > “ติดตั้งไซต์นี้เป็นแอป”",
    },
    { t: (<>กด <b>“ติดตั้ง”</b></>), d: "แอป KIN HR จะเปิดเป็นหน้าต่างของตัวเอง และมีไอคอนบนเดสก์ท็อป / เมนู Start" },
    { t: "Mac + Safari", d: "เมนู “ไฟล์” ด้านบน > “เพิ่มลงใน Dock” > “เพิ่ม” (macOS Sonoma ขึ้นไป)" },
    { t: "ครั้งต่อไปเปิด KIN HR จากไอคอนได้เลย", d: "ปักหมุดไว้ที่แถบงาน (Taskbar) ได้ด้วยการคลิกขวาที่ไอคอน > “ปักหมุดที่แถบงาน”" },
  ],
};

const PLATFORM_LABEL: Record<Platform, string> = { ios: "iPhone / iPad", android: "Android", pc: "คอมพิวเตอร์" };

const platformOf = (e: ReturnType<typeof detect>): Platform => (e.ios ? "ios" : e.android ? "android" : "pc");

/** แจ้งระบบว่าบัญชีนี้ติดตั้งแอปแล้ว (HR ดูได้ที่ ดูแลระบบ > บัญชีผู้ใช้) · เปิดจากแอป = วันละครั้งต่อเครื่อง */
function reportInstalled(platform: Platform, opened: boolean) {
  const key = "kin-app-seen";
  const today = new Date().toISOString().slice(0, 10);
  if (opened) {
    try {
      if (localStorage.getItem(key) === today) return;
      localStorage.setItem(key, today);
    } catch {}
  }
  fetch("/api/app-installed", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ platform, opened }), keepalive: true }).catch(() => {});
}

/**
 * ปุ่ม "ติดตั้งบนเครื่องนี้" — มือถือ (iPhone / Android) และคอมพิวเตอร์ (Chrome / Edge / Safari บน Mac)
 * เบราว์เซอร์ที่ติดตั้งได้ทันที (Chrome / Edge ทั้งมือถือและคอม) กดแล้วขึ้นหน้าต่างติดตั้งของระบบเลย
 * ที่เหลือเปิดวิธีติดตั้งทีละขั้นของเครื่องนั้น · เปิดจากแอปที่ติดตั้งแล้วจะไม่แสดงปุ่ม
 *  - variant="box"  = กล่องใหญ่ เลือกชนิดเครื่อง
 *  - variant="link" = ปุ่มเล็กบรรทัดเดียว (หน้าเข้าสู่ระบบ)
 *  - variant="top"  = ปุ่มมุมขวาบนของหน้าเข้าสู่ระบบ · เครื่องที่ติดตั้งได้ทันทีจะเป็นปุ่มสีเข้ม กดแล้วติดตั้งเลย
 *  - variant="menu" = แถวเล็กในแถบข้าง (ต้องเข้าสู่ระบบแล้ว) · บันทึกว่าติดตั้งแล้ว และซ่อนเองเมื่อบัญชีนี้ติดตั้งแล้ว
 */
export function InstallApp({
  className,
  variant = "box",
  label = "ติดตั้งบนเครื่องนี้",
  installedBefore = false,
}: {
  className?: string;
  variant?: "box" | "link" | "menu" | "top";
  label?: string;
  /** บัญชีนี้เคยติดตั้งแอปแล้ว (จากฐานข้อมูล) → แถวเมนูไม่ต้องแสดง */
  installedBefore?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Platform>("ios");
  const [env, setEnv] = useState<ReturnType<typeof detect> | null>(null);
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const e = detect();
    setEnv(e);
    setTab(platformOf(e));
    // แถวเมนูอยู่ในหน้าที่เข้าสู่ระบบแล้ว: เปิดจากแอปที่ติดตั้ง → บันทึกว่าติดตั้งแล้ว
    if (variant === "menu" && e.standalone) reportInstalled(platformOf(e), true);
    // ให้เบราว์เซอร์นับว่าเป็นแอปที่ติดตั้งได้ (ใช้ service worker ตัวเดียวกับแจ้งเตือน — ไม่แคชหน้าเว็บ)
    if ("serviceWorker" in navigator) navigator.serviceWorker.getRegistration("/sw.js").then((r) => r ?? navigator.serviceWorker.register("/sw.js")).catch(() => {});
    const onPrompt = (ev: Event) => {
      ev.preventDefault();
      setPrompt(ev as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      if (variant === "menu") reportInstalled(platformOf(e), false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [variant]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (env?.standalone || (variant === "menu" && (installed || installedBefore))) return null; // ติดตั้ง/เปิดจากแอปแล้ว ไม่ต้องแสดง

  async function installNow() {
    if (!prompt) return;
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === "accepted") {
        setInstalled(true);
        if (variant === "menu" && env) reportInstalled(platformOf(env), false);
      }
    } catch {
      // เบราว์เซอร์ไม่ยอมเปิดหน้าต่างติดตั้ง → เปิดวิธีติดตั้งทีละขั้นแทน
      setTab(env ? platformOf(env) : "ios");
      setOpen(true);
    }
    setPrompt(null);
  }

  const openFor = (p: Platform) => {
    setTab(p);
    setOpen(true);
  };
  const mine: Platform | null = env ? (env.ios ? "ios" : env.android ? "android" : "pc") : null;
  // มีหน้าต่างติดตั้งของระบบ → กดแล้วติดตั้งเลย · ไม่มี → เปิดวิธีติดตั้งของเครื่องนี้
  const quick = () => (prompt && !env?.inApp ? installNow() : openFor(mine ?? "ios"));

  return (
    <>
      {variant === "menu" ? (
        <button
          type="button"
          onClick={quick}
          className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium text-brand-700 transition hover:bg-white hover:text-brand-900", className)}
        >
          <Glyph d={mine === "pc" ? ICON.monitor : ICON.download} className="size-4 shrink-0 align-middle text-brand-500" />
          <span className="truncate">{label}</span>
        </button>
      ) : variant === "top" ? (
        <button
          type="button"
          onClick={quick}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold whitespace-nowrap shadow-sm ring-1 transition",
            prompt && !env?.inApp ? "bg-brand-800 text-white ring-brand-800 hover:bg-brand-900" : "bg-white/90 text-brand-800 ring-brand-200 backdrop-blur hover:bg-white",
            className,
          )}
        >
          <Glyph d={mine === "pc" ? ICON.monitor : ICON.download} className="size-4" />
          {prompt && !env?.inApp ? "ติดตั้งแอป" : label}
        </button>
      ) : variant === "link" ? (
        <button
          type="button"
          onClick={quick}
          className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full whitespace-nowrap border border-brand-200 bg-white px-3.5 py-2 text-sm font-medium text-brand-800 transition hover:border-brand-300 hover:bg-brand-50", className)}
        >
          <svg viewBox="0 0 24 24" className="size-4 text-brand-500" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM12 7v7M9 11l3 3 3-3" />
          </svg>
          {label}
        </button>
      ) : (
      <div className={cn("rounded-2xl border border-brand-200 bg-white p-3 shadow-sm", className)}>
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 text-white shadow-sm">
            <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM12 7v7M9 11l3 3 3-3M11 19h2" />
            </svg>
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block font-semibold text-brand-900">ติดตั้งแอป KIN HR บนมือถือหรือคอม</span>
            <span className="block text-xs text-stone-500">ไม่ต้องโหลดจาก App Store / Play Store · เปิดได้จากหน้าจอโฮมหรือเดสก์ท็อป</span>
          </span>
        </div>
        <p className="mt-3 mb-1.5 text-xs font-medium text-stone-500">เลือกชนิดเครื่องเพื่อดูวิธีติดตั้ง</p>
        <div className="grid grid-cols-3 gap-2">
          {(["ios", "android", "pc"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => openFor(p)}
              className={cn(
                "flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition",
                mine === p ? "border-brand-500 bg-brand-50 text-brand-900" : "border-brand-200 bg-white text-brand-800 hover:bg-brand-50",
              )}
            >
              {p === "ios" ? "iPhone" : p === "android" ? "Android" : "คอม"}
              {mine === p && <span className="rounded-full bg-brand-600 px-1.5 py-px text-[10px] whitespace-nowrap text-white">เครื่องนี้</span>}
              <Icon name="chevronRight" className="size-4 text-brand-400" />
            </button>
          ))}
        </div>
      </div>
      )}

      {/* portal ไปที่ body — ถ้าอยู่ใต้กล่องที่มี animation/transform, position:fixed จะไม่เต็มจอ */}
      {open &&
        createPortal(
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-brand-900/45 backdrop-blur-[2px] sm:items-center sm:p-6" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="ติดตั้งแอปบนเครื่องนี้"
            onClick={(e) => e.stopPropagation()}
            className="animate-in max-h-[92dvh] w-full overflow-y-auto rounded-t-[28px] bg-white pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-lift sm:max-w-md sm:rounded-[28px]"
          >
            <div className="sticky top-0 z-10 bg-white/95 px-5 pt-3 pb-3 backdrop-blur">
              <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-brand-200 sm:hidden" />
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-brand-900">ติดตั้งแอปบนเครื่องนี้</h2>
                <button type="button" onClick={() => setOpen(false)} className="flex size-9 items-center justify-center rounded-full text-brand-700 hover:bg-brand-50" aria-label="ปิด">
                  <Icon name="x" className="size-5" />
                </button>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-1 rounded-full bg-brand-50 p-1 ring-1 ring-brand-100">
                {(Object.entries(PLATFORM_LABEL) as Array<[Platform, string]>).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTab(k)}
                    className={cn("rounded-full py-2 text-sm font-medium transition", tab === k ? "bg-white text-brand-900 shadow-sm" : "text-stone-500 hover:text-brand-800")}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-5">
              {env?.inApp && (
                <p className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  ตอนนี้เปิดจากในแอปแชท/โซเชียล ซึ่งติดตั้งไม่ได้ — กรุณาเปิดลิงก์นี้ใน {tab === "ios" ? "Safari" : tab === "pc" ? "Chrome หรือ Edge" : "Chrome"} ก่อน
                </p>
              )}

              {tab === mine && (installed || prompt) && (
                <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center">
                  {installed ? (
                    <p className="font-medium text-emerald-700">
                      <Glyph d={ICON.check} /> ติดตั้งแล้ว — เปิดแอป KIN HR จาก{tab === "pc" ? "ไอคอนบนเดสก์ท็อป" : "หน้าจอหลัก"}ได้เลย
                    </p>
                  ) : (
                    <>
                      <p className="text-sm text-emerald-800">เครื่องนี้ติดตั้งได้ทันที</p>
                      <button type="button" onClick={installNow} className="mt-2 w-full rounded-full bg-emerald-600 py-2.5 font-semibold text-white shadow-sm hover:bg-emerald-700">
                        <Glyph d={ICON.download} /> ติดตั้งเลย
                      </button>
                      <p className="mt-2 text-xs text-emerald-700">หรือทำตามขั้นตอนด้านล่าง</p>
                    </>
                  )}
                </div>
              )}

              <ol className="space-y-3">
                {STEPS[tab].map((s, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-semibold text-white">{i + 1}</span>
                    <span className="pt-0.5 leading-snug">
                      <span className="block text-[15px] text-brand-900">{s.t}</span>
                      {s.d && <span className="mt-0.5 block text-sm text-stone-500">{s.d}</span>}
                    </span>
                  </li>
                ))}
              </ol>

              <div className="mt-5 rounded-2xl bg-brand-50 p-4 text-sm text-brand-800 ring-1 ring-brand-100">
                <b>หมายเหตุ</b>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-brand-700">
                  <li>ไม่ต้องโหลดจาก App Store / Play Store และไม่กินพื้นที่เครื่อง</li>
                  {tab === "pc" ? (
                    <li>ใช้งานได้ทุกเมนูเหมือนเปิดในเว็บ แต่เปิดได้จากไอคอนทันที ไม่ต้องพิมพ์ที่อยู่เว็บ</li>
                  ) : (
                    <>
                      <li>เปิดแอปครั้งแรกให้กด “อนุญาต” ตำแหน่ง (GPS) เพื่อใช้ลงเวลา</li>
                      <li>หลังติดตั้งแล้ว กด “สแกนเข้างาน” ที่แถบล่าง แล้วมองกล้องหน้าได้เลย</li>
                    </>
                  )}
                  {tab === "ios" && <li>บน iPhone แนะนำให้ติดตั้งผ่าน Safari</li>}
                </ul>
              </div>
            </div>
          </div>
        </div>,
          document.body,
        )}
    </>
  );
}
