/* eslint-disable @next/next/no-img-element */
import { redirect } from "next/navigation";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { getCurrentUser } from "@/lib/auth";
import { logout } from "../login/actions";
import { setFirstPassword } from "./actions";

export const metadata = { title: "ตั้งรหัสผ่านใหม่" };

const field =
  "w-full min-h-13 rounded-2xl border border-brand-200 bg-white px-4 text-base text-brand-900 outline-none transition placeholder:text-stone-400 focus:border-brand-400 focus:ring-4 focus:ring-brand-100";

export default async function ChangePasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  if (!u.mustChangePassword) redirect("/");
  const { error } = await searchParams;
  return (
    <main className="flex min-h-dvh flex-col bg-[radial-gradient(70%_50%_at_50%_0%,#f6ede1_0%,transparent_70%),linear-gradient(#fbf8f4,#f7f2ec)] px-5 py-8">
      <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="flex size-16 items-center justify-center rounded-[20px] bg-white shadow-[0_8px_24px_-12px_rgba(94,72,48,0.35)] ring-1 ring-brand-100">
            <img src="/kin-mark.png?v=2" alt="" width={40} height={40} />
          </span>
        </div>
        <section className="rounded-[28px] bg-white p-6 shadow-[0_24px_48px_-28px_rgba(94,72,48,0.35)] ring-1 ring-brand-100 sm:p-7">
          <h1 className="text-2xl font-semibold text-brand-900">ตั้งรหัสผ่านใหม่</h1>
          <p className="mt-1 text-sm text-stone-600">
            สวัสดี <b className="text-brand-900">{u.displayName}</b> · เข้าสู่ระบบครั้งแรก กรุณาตั้งรหัสผ่านของคุณเองก่อนใช้งาน
          </p>
          <ul className="mt-4 space-y-1 rounded-2xl bg-brand-50/70 px-4 py-3 text-sm text-brand-900">
            <li>อย่างน้อย 8 ตัวอักษร</li>
            <li>ไม่ใช้รหัสเดิม (5 ตัวท้ายบัตรประชาชน)</li>
            <li>จำให้ได้ — ถ้าลืม ต้องติดต่อฝ่ายบุคคล</li>
          </ul>
          {error && (
            <p role="alert" className="mt-4 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              <Icon name="alert" className="mt-px size-[18px]" />
              {error}
            </p>
          )}
          <form action={setFirstPassword} className="mt-5 space-y-4">
            <input type="text" name="username" autoComplete="username" defaultValue={u.username} hidden readOnly />
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-brand-800">รหัสผ่านใหม่</span>
              <input name="next" type="password" autoComplete="new-password" minLength={8} required autoFocus className={field} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-brand-800">ยืนยันรหัสผ่านใหม่</span>
              <input name="confirm" type="password" autoComplete="new-password" minLength={8} required className={field} />
            </label>
            <SubmitButton className="w-full min-h-13 justify-center text-base">บันทึกรหัสผ่านและเริ่มใช้งาน</SubmitButton>
          </form>
        </section>
        <form action={logout} className="mt-5 text-center">
          <button className="text-sm text-stone-500 underline-offset-4 hover:text-brand-800 hover:underline">ออกจากระบบ</button>
        </form>
      </div>
    </main>
  );
}
