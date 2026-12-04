/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/icons";
import { InstallApp } from "@/components/install-app";
import { getCurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/payroll-run";
import { LoginForm, type DemoAccount } from "./login-form";

export const metadata = { title: "เข้าสู่ระบบ" };

// บัญชีทดลอง (ข้อมูลจำลอง) — อยู่ฝั่งเซิร์ฟเวอร์ ส่งไปหน้าเว็บเฉพาะตอนเปิดปุ่มทดลอง
const DEMO_ACCOUNTS: DemoAccount[] = [
  { key: "hr", username: "e0002", password: "Demo@1234", label: "HR", desc: "จัดการทั้งระบบ" },
  { key: "emp", username: "demo71", password: "1234", label: "พนักงาน", desc: "ลาดพร้าว 71 · ลงเวลา · ยื่นลา" },
  // พนักงานตัวอย่างที่ทำงานตามตารางเวร (แผนกตัวอย่าง มีเพื่อนในทีมและเวรครบทั้งรอบ)
  { key: "nurse", username: "demo-nurse", password: "1234", label: "พยาบาล", desc: "ตารางเวร D / N · แลกเวร" },
  { key: "pt", username: "demo-pt", password: "1234", label: "นักกายภาพ", desc: "ตารางเวร Kn3 / KnO · ทีมฟื้นฟู" },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getCurrentUser()) redirect("/");
  const { next } = await searchParams;
  // ปุ่มบัญชีทดลอง: HR เปิด/ปิดได้ที่ ดูแลระบบ → ตั้งค่าระบบ (ถ้าอ่านฐานข้อมูลไม่ได้ ให้ซ่อนไว้ก่อน)
  const settings = await getSettings().catch(() => null);
  const demo = settings?.demoLogin ? DEMO_ACCOUNTS : [];
  // วิดีโอสอนใช้งาน: ลิงก์ที่ HR ตั้งไว้ (เช่น YouTube) หรือวิดีโอในแอป
  const video = settings?.tutorialVideoUrl || "/help/video";
  const external = video.startsWith("http");
  return (
    <main className="relative flex min-h-dvh flex-col bg-[radial-gradient(70%_50%_at_50%_0%,#f6ede1_0%,transparent_70%),linear-gradient(#fbf8f4,#f7f2ec)] px-5 py-8">
      <div className="mx-auto grid w-full max-w-[400px] flex-1 content-center gap-10 lg:max-w-[900px] lg:grid-cols-[400px_1fr] lg:items-center">
        <div>
          {/* โลโก้ */}
          <div className="mb-7 flex flex-col items-center text-center">
            <img src="/kin-logo.png?v=3" alt="KIN Rehabilitation & Homecare" width={96} height={96} />
            <p className="mt-3 text-lg font-semibold tracking-wide text-brand-900">KIN HR</p>
            <p className="text-xs text-brand-500">Rehabilitation &amp; Homecare</p>
          </div>

          {/* ฟอร์ม */}
          <section className="animate-in rounded-[28px] bg-white p-6 shadow-[0_24px_48px_-28px_rgba(94,72,48,0.35)] ring-1 ring-brand-100 sm:p-7">
            <h1 className="text-2xl font-semibold text-brand-900">เข้าสู่ระบบ</h1>
            <p className="mt-1 mb-6 text-sm text-stone-600">ใช้รหัสพนักงานและรหัสผ่านที่ได้รับจากฝ่ายบุคคล</p>
            <LoginForm next={next ?? "/"} demo={demo} />
          </section>

          {/* มือถือ: ลิงก์ช่วยเหลือใต้ฟอร์ม */}
          <div className="mt-6 flex flex-col items-center gap-3 lg:hidden">
            <div className="flex flex-wrap justify-center gap-2">
              <VideoButton href={video} external={external} />
              <InstallApp variant="link" />
              <Link href="/help/checkin" className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-white px-3.5 py-2 text-sm font-medium text-brand-800 hover:bg-brand-50">
                <Icon name="finger" className="size-4 text-brand-500" />
                วิธีลงเวลา
              </Link>
            </div>
            <ForgotPassword />
          </div>
        </div>

        {/* คอม: แผงช่วยเหลือสำหรับพนักงาน */}
        <aside className="hidden lg:block">
          <p className="text-xs font-semibold tracking-[0.12em] text-brand-500">สำหรับพนักงาน</p>
          <h2 className="mt-1 text-xl font-semibold text-brand-900">เริ่มใช้งานครั้งแรก</h2>
          <ol className="mt-4 space-y-3">
            {[
              ["เข้าสู่ระบบ", "ใช้รหัสพนักงานและรหัสผ่านที่ฝ่ายบุคคลให้มา"],
              ["เปลี่ยนรหัสผ่าน", "ที่เมนู โปรไฟล์ของฉัน ให้เป็นรหัสที่จำได้เอง"],
              ["ลงทะเบียนมือถือ", "ที่เมนู ลงเวลาเข้า-ออก ทำครั้งเดียวบนมือถือของตัวเอง"],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700">{i + 1}</span>
                <span className="leading-snug">
                  <span className="block font-medium text-brand-900">{t}</span>
                  <span className="block text-sm text-stone-600">{d}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="mt-6 grid gap-2.5">
            {(
              <a href={video} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="flex items-center gap-4 rounded-2xl bg-brand-800 px-4 py-3 text-white shadow-sm transition hover:bg-brand-900">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/15">
                  <svg viewBox="0 0 24 24" className="ml-0.5 size-5" fill="currentColor" aria-hidden>
                    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
                  </svg>
                </span>
                <span className="min-w-0 flex-1 leading-snug">
                  <span className="block font-semibold">ดูวิดีโอสอนใช้งาน</span>
                  <span className="block text-sm text-white/75">เข้าสู่ระบบ ลงทะเบียนมือถือ และลงเวลา ใน 2 นาที</span>
                </span>
                <Icon name="chevronRight" className="size-5 shrink-0 text-white/70" />
              </a>
            )}
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-white/80 px-4 py-3 ring-1 ring-brand-100">
              <span className="leading-snug">
                <span className="block font-medium text-brand-900">ติดตั้งแอปบนมือถือ</span>
                <span className="block text-sm text-stone-600">ไม่ต้องโหลดจาก App Store เปิดจากหน้าจอโฮมได้เลย</span>
              </span>
              <InstallApp variant="link" label="ดูวิธีติดตั้ง" />
            </div>
            <Link href="/help/checkin" className="flex items-center justify-between gap-3 rounded-2xl bg-white/80 px-4 py-3 ring-1 ring-brand-100 transition hover:bg-white">
              <span className="leading-snug">
                <span className="block font-medium text-brand-900">วิธีลงเวลา</span>
                <span className="block text-sm text-stone-600">มือถือไม่มีสแกนนิ้วหรือหน้า ใช้รหัสปลดล็อกเครื่องได้</span>
              </span>
              <Icon name="chevronRight" className="size-5 shrink-0 text-brand-400" />
            </Link>
            <div className="rounded-2xl bg-white/80 px-4 py-3 ring-1 ring-brand-100">
              <ForgotPassword />
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}

function ForgotPassword() {
  return (
    <p className="flex items-start gap-2 text-sm text-brand-900">
      <Icon name="info" className="mt-0.5 size-4 shrink-0 text-brand-500" />
      <span>
        <b className="font-semibold">ลืมรหัสผ่าน?</b> ติดต่อฝ่ายบุคคลเพื่อตั้งรหัสใหม่
      </span>
    </p>
  );
}

function VideoButton({ href, external }: { href: string; external: boolean }) {
  return (
    <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="inline-flex items-center gap-1.5 rounded-full bg-brand-800 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-900">
      <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden>
        <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
      </svg>
      วิดีโอสอนใช้งาน
    </a>
  );
}
