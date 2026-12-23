"use client";

import { unstable_rethrow } from "next/navigation";
import { startTransition, useActionState, useEffect, useState } from "react";
import { login } from "./actions";
import { Icon } from "@/components/icons";
import { offerSavePassword } from "@/lib/save-password";
import { cn } from "@/lib/util";

const SAVED_USER = "kinhr:lastUser";
const SAVED_REMEMBER = "kinhr:remember";

export type DemoAccount = { key: "emp" | "nurse" | "pt"; username: string; password: string; label: string; desc: string };

const fieldCls =
  "peer w-full min-h-13 rounded-2xl border border-brand-200 bg-white pr-4 pl-12 text-base text-brand-900 outline-none transition placeholder:text-stone-400 hover:border-brand-300 focus:border-brand-400 focus:ring-4 focus:ring-brand-100";

function FieldIcon({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-brand-400 transition peer-focus:text-brand-600"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

/** เข้าสำเร็จ = เซิร์ฟเวอร์สั่งเปลี่ยนหน้า → ให้เบราว์เซอร์ถามบันทึกรหัสผ่าน (ไม่ถามกับบัญชีทดลอง และเมื่อไม่ได้ติ๊กจดจำ เช่น เครื่องส่วนกลาง) */
async function submitLogin(prev: { error?: string } | undefined, fd: FormData) {
  try {
    return await login(prev, fd);
  } catch (e) {
    try {
      unstable_rethrow(e);
    } catch (redirecting) {
      if (fd.get("remember") === "on" && !fd.get("demo")) offerSavePassword(String(fd.get("username") ?? "").trim().toLowerCase(), String(fd.get("password") ?? ""));
      throw redirecting;
    }
    throw e;
  }
}

/** demo: ส่งมาจากเซิร์ฟเวอร์เฉพาะตอน HR เปิดปุ่มบัญชีทดลอง (ปิดแล้วรหัสจะไม่อยู่ในหน้าเว็บเลย) */
/** สีและไอคอนของปุ่มบัญชีทดลองแต่ละแบบ */
const DEMO_LOOK: Record<DemoAccount["key"], { bg: string; icon: string }> = {
  emp: { bg: "bg-emerald-600", icon: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8" },
  // กากบาทการแพทย์
  nurse: { bg: "bg-sky-600", icon: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" },
  // คนยืดเหยียด (กายภาพ)
  pt: { bg: "bg-teal-600", icon: "M12 5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM4 9l8 1 8-1M12 10v5m0 0-3 7m3-7 3 7" },
};

export function LoginForm({ next, demo }: { next: string; demo: DemoAccount[] }) {
  const [state, action, pending] = useActionState(submitLogin, undefined);
  const [show, setShow] = useState(false);
  // ควบคุมค่าเองเพื่อไม่ให้ชื่อผู้ใช้ถูกล้างเมื่อรหัสผ่านผิด (React ล้างฟอร์มหลังส่งทุกครั้ง)
  const [username, setUsername] = useState("");
  const [remember, setRemember] = useState(true);
  // จำรหัสพนักงานไว้ในเครื่องนี้ (ไม่เก็บรหัสผ่าน) — เปิดครั้งหน้าไม่ต้องพิมพ์รหัสพนักงานใหม่
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SAVED_USER);
      if (saved) setUsername((u) => u || saved);
      if (localStorage.getItem(SAVED_REMEMBER) === "0") setRemember(false);
    } catch {}
  }, []);
  const rememberUser = () => {
    try {
      if (remember && username && !demo.some((d) => d.username === username)) localStorage.setItem(SAVED_USER, username.trim());
      else if (!remember) localStorage.removeItem(SAVED_USER);
      localStorage.setItem(SAVED_REMEMBER, remember ? "1" : "0");
    } catch {}
  };

  function loginAsDemo(d: DemoAccount) {
    setUsername(d.username);
    const fd = new FormData();
    fd.set("next", next);
    fd.set("username", d.username);
    fd.set("password", d.password);
    fd.set("remember", "on");
    fd.set("demo", "1");
    startTransition(() => action(fd));
  }

  return (
    <form action={action} onSubmit={rememberUser} className="space-y-4">
      <input type="hidden" name="next" value={next} />

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-brand-800">รหัสพนักงาน</span>
        <span className="relative block">
          <input name="username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus className={fieldCls} placeholder="เช่น E0014" />
          <FieldIcon d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8" />
        </span>
      </label>

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-brand-800">รหัสผ่าน</span>
        <span className="relative block">
          <input name="password" type={show ? "text" : "password"} autoComplete="current-password" required className={cn(fieldCls, "pr-14")} placeholder="••••••••" />
          <FieldIcon d="M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z" />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-xl px-2.5 py-1.5 text-xs font-medium text-brand-600 hover:bg-brand-50"
            aria-label={show ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
          >
            {show ? "ซ่อน" : "แสดง"}
          </button>
        </span>
      </label>

      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl px-1 py-0.5">
        <span className="flex items-center gap-2.5 text-[15px] text-brand-900 sm:text-sm">
          <input type="checkbox" name="remember" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-5 rounded border-brand-300 accent-brand-600" />
          จดจำการเข้าสู่ระบบ
        </span>
        <span className="text-xs text-stone-500">{remember ? "ไม่ต้องเข้าใหม่ 90 วัน" : "ออกเมื่อปิดเบราว์เซอร์"}</span>
      </label>

      {state?.error && (
        <p role="alert" className="animate-in flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <Icon name="alert" className="mt-px size-[18px]" />
          {state.error}
        </p>
      )}

      <button
        disabled={pending}
        className="flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-brand-500 to-brand-700 text-base font-semibold text-white shadow-lg shadow-brand-600/25 transition hover:from-brand-600 hover:to-brand-800 active:scale-[.99] disabled:opacity-60"
      >
        {pending ? (
          <>
            <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
            กำลังเข้าสู่ระบบ…
          </>
        ) : (
          <>
            เข้าสู่ระบบ
            <Icon name="arrowRight" className="size-5" />
          </>
        )}
      </button>

      {/* พนักงานใหม่ (การพยาบาล · วิชาชีพ) สมัครเอง — HR เปิด/ปิดรับสมัครที่ตั้งค่าระบบ */}
      <a
        href="/signup"
        className="flex min-h-12 w-full items-center justify-center rounded-2xl border border-brand-300 bg-white text-base font-semibold text-brand-800 transition hover:bg-brand-50 active:scale-[.99]"
      >
        สมัครใช้งาน
      </a>

      {demo.length > 0 && (
        <>
      <div className="flex items-center gap-3 pt-1 text-xs text-stone-400">
        <span className="h-px flex-1 bg-brand-100" />
        หรือทดลองใช้งาน
        <span className="h-px flex-1 bg-brand-100" />
      </div>

      <div className="grid grid-cols-2 gap-2">
        {demo.map((d) => (
          <button
            key={d.key}
            type="button"
            disabled={pending}
            onClick={() => loginAsDemo(d)}
            className="flex items-center gap-2.5 rounded-2xl border border-brand-100 bg-brand-50/50 odd:last:col-span-2 px-3 py-2.5 text-left transition hover:border-brand-200 hover:bg-brand-50 active:scale-[.98] disabled:opacity-50"
          >
            <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-xl text-white", DEMO_LOOK[d.key].bg)}>
              <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d={DEMO_LOOK[d.key].icon} />
              </svg>
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block text-sm font-semibold text-brand-900">{d.label}</span>
              <span className="block truncate text-[11px] text-stone-500">ทดลองใช้งาน</span>
            </span>
          </button>
        ))}
      </div>
        </>
      )}
    </form>
  );
}
