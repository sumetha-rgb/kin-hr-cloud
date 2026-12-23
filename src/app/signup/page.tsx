import { and, asc, eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { branches, departments, positions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { loadCodeBook } from "@/lib/employee-code";
import { getSettings } from "@/lib/payroll-run";
import { SignupForm } from "./signup-form";

export const metadata = { title: "สมัครใช้งาน" };
export const maxDuration = 60; // เผื่อเวลาปลุก Google Sheet หลังสมัครเสร็จ

/** ตำแหน่งที่ไม่เปิดให้สมัครเอง (หัวหน้า/ผู้บริหาร — HR ตั้งให้) */
const NOT_SELF = /^(หัวหน้า|ผู้ดำเนินการ|ผู้จัดการ)/;

export default async function SignupPage() {
  if (await getCurrentUser()) redirect("/");
  const settings = await getSettings().catch(() => null);
  const open = !!settings?.signupCode;
  const depts = open ? await db.select({ id: departments.id, name: departments.name }).from(departments).where(eq(departments.selfSignup, true)).orderBy(asc(departments.name)) : [];
  const [pos, brs] = depts.length
    ? await Promise.all([
        db
          .select({ id: positions.id, name: positions.name, departmentId: positions.departmentId })
          .from(positions)
          .where(and(inArray(positions.departmentId, depts.map((d) => d.id))))
          .orderBy(asc(positions.name)),
        db.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.active, true)).orderBy(asc(branches.id)),
      ])
    : [[], []];
  const book = depts.length ? await loadCodeBook() : null;

  return (
    <main className="min-h-dvh bg-[radial-gradient(70%_40%_at_50%_0%,#f6ede1_0%,transparent_70%),linear-gradient(#fbf8f4,#f7f2ec)] px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-6 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/kin-logo.png?v=3" alt="KIN Rehabilitation & Homecare" width={52} height={52} />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold text-brand-900">สมัครใช้งาน KIN HR</h1>
            <p className="text-sm text-stone-600">สำหรับพนักงานฝ่ายการพยาบาลและทีมวิชาชีพ</p>
          </div>
          <Link href="/login" className="shrink-0 text-sm font-medium text-brand-700 underline-offset-4 hover:underline">
            มีบัญชีแล้ว? เข้าสู่ระบบ
          </Link>
        </div>

        {!open || !depts.length ? (
          <section className="rounded-3xl bg-white p-6 text-center shadow-card ring-1 ring-brand-100">
            <p className="text-lg font-semibold text-brand-900">ตอนนี้ปิดรับสมัครใช้งาน</p>
            <p className="mt-1 text-sm text-stone-600">ติดต่อฝ่ายบุคคลเพื่อขอบัญชีเข้าใช้งาน</p>
            <p className="mt-3 text-xs text-stone-500">สำหรับฝ่ายบุคคล: เปิดรับสมัครได้ที่ ดูแลระบบ → ตั้งค่าระบบ → สมัครใช้งานเอง</p>
          </section>
        ) : (
          <SignupForm
            depts={depts.map((d) => ({ ...d, positions: pos.filter((p) => p.departmentId === d.id && !NOT_SELF.test(p.name)).map((p) => ({ id: p.id, name: p.name, code: book!.next(p.id, d.id) })) }))}
            branches={brs}
          />
        )}
      </div>
    </main>
  );
}
