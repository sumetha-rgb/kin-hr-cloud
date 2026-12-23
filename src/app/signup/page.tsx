import { and, asc, eq, inArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { branches, departments, positions } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { loadCodeBook } from "@/lib/employee-code";
import { getSettings } from "@/lib/payroll-run";
import { LANG_COOKIE } from "@/lib/signup-check";
import { SignupShell } from "./signup-shell";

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
  const lang = (await cookies()).get(LANG_COOKIE)?.value === "en" ? "en" : "th";
  const book = depts.length ? await loadCodeBook() : null;

  return (
    <main className="min-h-dvh bg-[radial-gradient(70%_40%_at_50%_0%,#f6ede1_0%,transparent_70%),linear-gradient(#fbf8f4,#f7f2ec)] px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-2xl">
        <SignupShell
          initialLang={lang}
          depts={depts.map((d) => ({ ...d, positions: pos.filter((p) => p.departmentId === d.id && !NOT_SELF.test(p.name)).map((p) => ({ id: p.id, name: p.name, code: book!.next(p.id, d.id) })) }))}
          branches={brs}
        />
      </div>
    </main>
  );
}
