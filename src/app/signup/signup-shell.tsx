"use client";

import Link from "next/link";
import { useState } from "react";
import { LANG_COOKIE, type Lang } from "@/lib/signup-check";
import { SignupForm, type Dept } from "./signup-form";

/** หัวหน้าสมัคร + ปุ่มเปลี่ยนภาษา (Eng / ไทย) + ฟอร์ม · เปลี่ยนภาษาแล้วข้อมูลที่กรอกไว้ไม่หาย */
export function SignupShell({ initialLang, depts, branches }: { initialLang: Lang; depts: Dept[]; branches: Array<{ id: number; name: string }> }) {
  const [lang, setLang] = useState<Lang>(initialLang);
  const t = (th: string, en: string) => (lang === "en" ? en : th);
  const toggle = () => {
    const next: Lang = lang === "en" ? "th" : "en";
    setLang(next);
    document.cookie = `${LANG_COOKIE}=${next}; path=/signup; max-age=31536000; samesite=lax`;
  };

  return (
    <div lang={lang}>
      <div className="mb-6 flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/kin-logo.png?v=3" alt="KIN Rehabilitation & Homecare" width={52} height={52} />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl leading-tight font-semibold text-brand-900 sm:text-2xl">
            {t("สมัครใช้งาน", "Sign up for")} <span className="whitespace-nowrap">KIN HR</span>
          </h1>
          <p className="text-sm text-stone-600">{t("สำหรับพนักงานฝ่ายการพยาบาลและทีมวิชาชีพ", "For nursing and therapy staff")}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2 sm:flex-row-reverse sm:items-center sm:gap-4">
          <button
            type="button"
            onClick={toggle}
            lang={lang === "en" ? "th" : "en"}
            aria-label={lang === "en" ? "เปลี่ยนเป็นภาษาไทย" : "Switch to English"}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-brand-300 bg-white px-3.5 text-sm font-semibold text-brand-800 shadow-sm transition hover:bg-brand-50"
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
              <circle cx="12" cy="12" r="9" />
              <path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z" />
            </svg>
            {lang === "en" ? "ไทย" : "Eng"}
          </button>
          <Link href="/login" className="text-right text-sm font-medium text-brand-700 underline-offset-4 hover:underline">
            <span className="hidden sm:inline">{t("มีบัญชีแล้ว? ", "Have an account? ")}</span>
            {t("เข้าสู่ระบบ", "Log in")}
          </Link>
        </div>
      </div>

      {depts.length ? (
        <SignupForm lang={lang} depts={depts} branches={branches} />
      ) : (
        <section className="rounded-3xl bg-white p-6 text-center shadow-card ring-1 ring-brand-100">
          <p className="text-lg font-semibold text-brand-900">{t("ตอนนี้ปิดรับสมัครใช้งาน", "Sign-up is closed right now")}</p>
          <p className="mt-1 text-sm text-stone-600">{t("ติดต่อฝ่ายบุคคลเพื่อขอบัญชีเข้าใช้งาน", "Contact HR to get an account")}</p>
          <p className="mt-3 text-xs text-stone-500">สำหรับฝ่ายบุคคล: เปิดรับสมัครได้ที่ ดูแลระบบ → ตั้งค่าระบบ → สมัครใช้งานเอง</p>
        </section>
      )}
    </div>
  );
}
