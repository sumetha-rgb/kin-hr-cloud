import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/icons";
import { db } from "@/db";
import { branches, employees, positions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { LANG_COOKIE } from "@/lib/signup-check";
import { enName } from "@/lib/signup-names";
import { SavePassword } from "./save-password";

export const metadata = { title: "สมัครสำเร็จ" };

/** หน้าแจ้งหลังสมัครเสร็จ: รหัสพนักงาน + วิธีเข้าระบบครั้งต่อไป (อยู่จนกว่าจะกดเริ่มใช้งาน) */
export default async function SignupDonePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.employeeId) redirect("/");
  const [e] = await db
    .select({ code: employees.code, firstName: employees.firstName, lastName: employees.lastName, email: employees.email, position: positions.name, branch: branches.name })
    .from(employees)
    .leftJoin(positions, eq(positions.id, employees.positionId))
    .leftJoin(branches, eq(branches.id, employees.branchId))
    .where(eq(employees.id, user.employeeId));
  if (!e) redirect("/");
  const en = (await cookies()).get(LANG_COOKIE)?.value === "en";
  const t = (th: string, eng: string) => (en ? eng : th);

  return (
    <main lang={en ? "en" : "th"} className="flex min-h-dvh items-center justify-center bg-[radial-gradient(70%_40%_at_50%_0%,#f6ede1_0%,transparent_70%),linear-gradient(#fbf8f4,#f7f2ec)] px-4 py-8">
      <section className="w-full max-w-md rounded-3xl bg-white p-6 text-center shadow-card ring-1 ring-brand-100 sm:p-8">
        <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
          <Icon name="checkCircle" className="size-9" />
        </span>
        <SavePassword code={e.code ?? ""} />
        <h1 className="mt-4 text-2xl font-semibold text-brand-900">{t("สมัครใช้งานสำเร็จ", "You're signed up")}</h1>
        <p className="mt-1 text-[15px] text-stone-600">
          {e.firstName} {e.lastName}
        </p>
        <p className="text-sm text-stone-500">{[e.position, e.branch].flatMap((x) => (x ? [en ? enName(x) : x] : [])).join(" · ")}</p>

        <div className="mt-5 rounded-2xl border border-brand-200 bg-brand-50 px-4 py-4">
          <p className="text-sm text-brand-800">{t("รหัสพนักงานของคุณ", "Your employee ID")}</p>
          <p className="mt-0.5 font-mono text-3xl font-semibold tracking-wide text-brand-900 select-all">{e.code}</p>
          <p className="mt-1 text-xs text-stone-500">{t("จดหรือแคปหน้าจอนี้เก็บไว้", "Write it down or take a screenshot")}</p>
        </div>

        <dl className="mt-5 space-y-2 text-left text-sm">
          <div className="flex gap-3">
            <dt className="w-20 shrink-0 font-medium text-brand-900">KIN HR</dt>
            <dd className="min-w-0 text-stone-600">{t("เข้าด้วยรหัสพนักงานนี้ และรหัสผ่านที่ตั้งไว้", "Log in with this employee ID and your password")}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-20 shrink-0 font-medium text-brand-900">KIN Care</dt>
            <dd className="min-w-0 break-words text-stone-600">{en ? `Log in with ${e.email ?? "your email"} and the same password` : `เข้าด้วยอีเมล ${e.email ?? ""} และรหัสผ่านเดียวกัน`}</dd>
          </div>
        </dl>

        <Link href="/" className="mt-6 block rounded-2xl bg-brand-700 px-6 py-3.5 text-[15px] font-semibold text-white shadow-sm transition hover:bg-brand-800">
          {t("เริ่มใช้งาน", "Get started")}
        </Link>
      </section>
    </main>
  );
}
