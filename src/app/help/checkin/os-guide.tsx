"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/util";

type Os = "ios" | "android";

/** กรอบมือถือจำลอง */
function Phone({ os, children }: { os: Os; children: React.ReactNode }) {
  return (
    <div className={cn("w-[250px] max-w-full bg-stone-900 p-2 shadow-[0_20px_40px_-20px_rgba(60,40,20,0.5)]", os === "ios" ? "rounded-[34px]" : "rounded-[24px]")}>
      <div className={cn("relative flex min-h-[460px] flex-col gap-2.5 overflow-hidden bg-brand-50/60 px-3 pt-3 pb-9", os === "ios" ? "rounded-[27px]" : "rounded-[17px]")}>
        {os === "ios" ? <div className="mx-auto h-4 w-20 rounded-full bg-stone-900" /> : <div className="mx-auto size-2.5 rounded-full bg-stone-900" />}
        {children}
        {os === "android" && (
          <div className="absolute inset-x-0 bottom-2 flex justify-center gap-10">
            <i className="size-3 rounded-sm border border-stone-400" />
            <i className="size-3 rounded-full border border-stone-400" />
            <i className="size-3 rounded-sm border border-stone-400" />
          </div>
        )}
      </div>
    </div>
  );
}

const AppBar = () => (
  <div className="flex items-center gap-2 text-xs font-semibold text-brand-900">
    <span className="flex size-6 items-center justify-center rounded-lg bg-brand-100 text-brand-700">K</span>KIN HR · ลงเวลาเข้า-ออก
  </div>
);

function RegisterScreen({ os }: { os: Os }) {
  return (
    <Phone os={os}>
      <AppBar />
      <div className="rounded-2xl border border-brand-200 bg-white p-3 text-center">
        <span className="mx-auto mb-1.5 flex size-11 items-center justify-center rounded-xl bg-brand-700 text-lg font-semibold text-white">✓</span>
        <p className="text-sm font-semibold text-brand-900">ลงทะเบียนมือถือเพื่อลงเวลา</p>
        <p className="text-[11px] leading-snug text-stone-500">ใช้นิ้ว ใบหน้า หรือรหัสปลดล็อกเครื่องที่ตั้งไว้</p>
        <span className="mt-2 block rounded-xl bg-brand-700 py-2 text-xs font-semibold text-white">ลงทะเบียนมือถือเครื่องนี้</span>
      </div>
      <div className="rounded-xl bg-brand-100/70 p-2.5 text-[11px] leading-snug text-stone-600 outline-2 outline-offset-2 outline-amber-500 outline-dashed">
        <p className="mb-1 font-semibold text-brand-900">มือถือไม่มีสแกนนิ้วหรือสแกนใบหน้า?</p>
        ใช้ได้เหมือนกัน มือถือจะให้ใส่ <b className="text-brand-900">PIN รูปแบบ หรือรหัสผ่านเครื่อง</b> แทน
      </div>
    </Phone>
  );
}

function SettingsScreen({ os }: { os: Os }) {
  if (os === "ios")
    return (
      <Phone os="ios">
        <p className="font-semibold text-brand-900">Face ID และรหัส</p>
        <div className="overflow-hidden rounded-xl border border-brand-200 bg-white text-xs">
          <div className="flex items-center justify-between px-3 py-2.5">
            ปลดล็อก iPhone <span className="h-4 w-7 rounded-full bg-stone-200" />
          </div>
        </div>
        <div className="overflow-hidden rounded-xl border border-brand-200 bg-white text-xs outline-2 outline-offset-2 outline-amber-500 outline-dashed">
          <div className="flex justify-between px-3 py-2.5 font-semibold text-brand-700">
            เปิดใช้รหัส <span className="text-stone-400">›</span>
          </div>
          <div className="flex justify-between border-t border-brand-100 px-3 py-2.5">
            เปลี่ยนรหัส <span className="text-stone-400">›</span>
          </div>
        </div>
        <p className="rounded-xl bg-white p-2.5 text-[11px] leading-snug text-stone-600">
          <b className="text-brand-900">ใส่รหัส 6 หลัก</b> ที่จำได้ แล้วใส่ซ้ำอีกครั้ง
        </p>
      </Phone>
    );
  const rows: Array<[string, string, boolean, boolean]> = [
    ["ปัด", "ไม่มีความปลอดภัย", false, false],
    ["รูปแบบ", "ลากเส้นต่อจุด", true, false],
    ["PIN", "ตัวเลข 4 หลักขึ้นไป", true, true],
    ["รหัสผ่าน", "ตัวอักษรและตัวเลข", false, false],
    ["ไม่มี", "", false, false],
  ];
  return (
    <Phone os="android">
      <p className="font-semibold text-brand-900">‹ ประเภทการล็อกหน้าจอ</p>
      <div className="overflow-hidden rounded-xl border border-brand-200 bg-white text-xs">
        {rows.map(([t, d, good, on]) => (
          <div key={t} className={cn("flex items-center justify-between border-t border-brand-100 px-3 py-2 first:border-t-0", good && "bg-amber-50")}>
            <span>
              <span className={cn("block", good && "font-semibold text-brand-700")}>{t}</span>
              {d && <span className="block text-[10px] text-stone-500">{d}</span>}
            </span>
            <span className={cn("size-4 rounded-full border-2", on ? "border-emerald-600 bg-emerald-600 shadow-[inset_0_0_0_3px_#fff]" : "border-stone-300")} />
          </div>
        ))}
      </div>
      <p className="rounded-xl bg-white p-2.5 text-[11px] leading-snug text-stone-600">
        เลือก <b className="text-brand-900">PIN</b> หรือ <b className="text-brand-900">รูปแบบ</b> · ห้ามเลือก &quot;ปัด&quot; หรือ &quot;ไม่มี&quot;
      </p>
    </Phone>
  );
}

function PunchScreen({ os }: { os: Os }) {
  return (
    <Phone os={os}>
      <AppBar />
      <p className="text-center text-3xl font-semibold text-brand-900 tabular-nums">08:02</p>
      <span className="mx-auto flex size-24 items-center justify-center rounded-full bg-emerald-600 text-xs font-semibold text-white">สแกนเข้างาน</span>
      <div className="absolute inset-0 bg-black/45" />
      <div className={cn("absolute inset-x-2 grid gap-2 rounded-2xl bg-white p-3 text-center", os === "ios" ? "bottom-2" : "bottom-7")}>
        {os === "ios" ? (
          <>
            <p className="text-sm font-semibold text-brand-900">ยืนยันตัวตนเพื่อลงเวลา</p>
            <p className="text-[11px] text-stone-500">ใส่รหัสปลดล็อก iPhone</p>
            <div className="flex justify-center gap-2.5">
              {[1, 1, 1, 0, 0, 0].map((f, i) => (
                <i key={i} className={cn("size-2.5 rounded-full border border-brand-900", f > 0 && "bg-brand-900")} />
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", ""].map((k, i) => (
                <span key={i} className="rounded-lg bg-brand-50 py-1.5 text-sm font-medium tabular-nums">
                  {k}
                </span>
              ))}
            </div>
          </>
        ) : (
          <>
            <p className="text-[10px] text-stone-500">Google Password Manager</p>
            <p className="text-sm font-semibold text-brand-900">ยืนยันว่าเป็นคุณ</p>
            <p className="text-[11px] text-stone-500">ใช้การล็อกหน้าจอเพื่อลงชื่อเข้าใช้ KIN HR</p>
            <div className="relative mx-auto grid w-28 grid-cols-3 justify-items-center gap-5 py-1">
              {[1, 1, 1, 0, 1, 0, 1, 0, 0].map((on, i) => (
                <i key={i} className={cn("relative z-10 size-3.5 rounded-full", on > 0 ? "bg-brand-700" : "bg-brand-200")} />
              ))}
              <svg viewBox="0 0 112 112" className="absolute inset-0 size-28 text-brand-500 opacity-60" aria-hidden>
                <polyline points="19,15 56,15 93,15 56,52 19,90" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <p className="text-[11px] text-stone-500">ลากรูปแบบ หรือกด &quot;ใช้ PIN&quot;</p>
          </>
        )}
      </div>
    </Phone>
  );
}

const STEPS: Record<Os, { title: string; body: string }[]> = {
  ios: [
    { title: "เปิดหน้าลงเวลา", body: "ใต้ปุ่มลงทะเบียนมีกล่องคำแนะนำ กดเปิดดูได้ ถ้ามือถือไม่มีสแกนนิ้วหรือหน้า" },
    { title: "ตั้งรหัสล็อกหน้าจอ", body: "ตั้งค่า › Face ID และรหัส (รุ่นมีปุ่มโฮม: Touch ID และรหัส) › เปิดใช้รหัส · ทำครั้งเดียว" },
    { title: "ลงเวลาทุกวัน", body: "กดสแกนเข้างาน iPhone จะขึ้นช่องใส่รหัสแทนการสแกน ใส่เสร็จ บันทึกเวลาทันที" },
  ],
  android: [
    { title: "เปิดหน้าลงเวลาใน Chrome", body: "หน้าเดียวกับ iPhone กดเปิดกล่องคำแนะนำ ถ้ามือถือไม่มีสแกนนิ้ว" },
    { title: "ตั้งล็อกหน้าจอเป็น PIN หรือรูปแบบ", body: "ตั้งค่า › ความปลอดภัย › ล็อกหน้าจอ · Samsung: ตั้งค่า › หน้าจอล็อก › ประเภทการล็อกหน้าจอ" },
    { title: "ลงเวลาทุกวัน", body: "กดสแกนเข้างาน Android ขึ้นหน้าต่างให้ลากรูปแบบหรือใส่ PIN ใส่เสร็จ บันทึกเวลาทันที" },
  ],
};

const HOW: Record<Os, { path: string[]; steps: React.ReactNode[]; note: string }> = {
  ios: {
    path: ["ตั้งค่า", "Face ID และรหัส", "เปิดใช้รหัส"],
    steps: [
      <>
        เปิดแอป <b>ตั้งค่า</b>
      </>,
      <>
        เลือก <b>Face ID และรหัส</b> (รุ่นมีปุ่มโฮมจะเป็น <b>Touch ID และรหัส</b>)
      </>,
      <>
        กด <b>เปิดใช้รหัส</b> แล้วใส่รหัส 6 หลักสองครั้ง
      </>,
      <>
        กลับมาที่ KIN HR › ลงเวลาเข้า-ออก › <b>ลงทะเบียนมือถือเครื่องนี้</b>
      </>,
    ],
    note: "ใช้ Safari หรือแอปที่ติดตั้งจากหน้าเว็บ · ถ้าเปิดลิงก์จาก LINE ให้กดเมนูแล้วเลือก “เปิดในเบราว์เซอร์”",
  },
  android: {
    path: ["ตั้งค่า", "ความปลอดภัย", "ล็อกหน้าจอ"],
    steps: [
      <>
        เปิดแอป <b>ตั้งค่า</b>
      </>,
      <>
        เลือก <b>ความปลอดภัย</b> (บางยี่ห้อเรียก <b>หน้าจอล็อก</b> หรือ <b>ความปลอดภัยและความเป็นส่วนตัว</b>)
      </>,
      <>
        กด <b>ล็อกหน้าจอ</b> แล้วเลือก <b>PIN</b> หรือ <b>รูปแบบ</b>
      </>,
      <>
        กลับมาที่ KIN HR › ลงเวลาเข้า-ออก › <b>ลงทะเบียนมือถือเครื่องนี้</b>
      </>,
    ],
    note: "ใช้ Chrome หรือแอปที่ติดตั้งจากหน้าเว็บ · ห้ามตั้งล็อกหน้าจอเป็น “ปัด” หรือ “ไม่มี”",
  },
};

export function OsGuide() {
  const [os, setOs] = useState<Os>("ios");
  useEffect(() => {
    if (/android/i.test(navigator.userAgent)) setOs("android");
  }, []);
  const how = HOW[os];
  return (
    <>
      <div role="tablist" aria-label="เลือกระบบมือถือ" className="mb-5 inline-flex gap-1 rounded-full bg-brand-100 p-1">
        {(["ios", "android"] as const).map((o) => (
          <button
            key={o}
            type="button"
            role="tab"
            aria-selected={os === o}
            onClick={() => setOs(o)}
            className={cn("rounded-full px-5 py-1.5 text-sm font-semibold transition", os === o ? "bg-white text-brand-900 shadow-sm" : "text-stone-500 hover:text-brand-900")}
          >
            {o === "ios" ? "iPhone" : "Android"}
          </button>
        ))}
      </div>

      <div className="grid justify-items-center gap-6 md:grid-cols-3">
        {[RegisterScreen, SettingsScreen, PunchScreen].map((Screen, i) => (
          <div key={i} className="grid min-w-0 justify-items-center gap-3">
            <Screen os={os} />
            <div className="max-w-[270px] text-center">
              <p className="font-semibold text-brand-900">
                <span className="mr-1.5 inline-flex size-6 items-center justify-center rounded-full bg-brand-700 text-xs text-white">{i + 1}</span>
                {STEPS[os][i].title}
              </p>
              <p className="text-sm text-stone-500">{STEPS[os][i].body}</p>
            </div>
          </div>
        ))}
      </div>

      <section className="mt-8 rounded-3xl border border-brand-200/80 bg-white p-5 shadow-card">
        <h2 className="text-lg font-semibold text-brand-900">วิธีตั้งรหัสล็อกหน้าจอ ({os === "ios" ? "iPhone" : "Android"})</h2>
        <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
          {how.path.map((p, i) => (
            <span key={p} className="inline-flex items-center gap-1.5">
              {i > 0 && <span className="text-stone-400">›</span>}
              <span className="rounded-lg bg-brand-50 px-2 py-0.5 text-brand-800">{p}</span>
            </span>
          ))}
        </p>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[15px] text-stone-700 sm:text-sm">
          {how.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
        <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{how.note}</p>
      </section>
    </>
  );
}
