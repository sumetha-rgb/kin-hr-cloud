import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { employees } from "@/db/schema";
import { Flash, PageHeader } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { loadCodeBook } from "@/lib/employee-code";
import { EmployeeForm } from "../employee-form";

export const metadata = { title: "เพิ่มพนักงาน" };

export default async function NewEmployeePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireRole("admin", "hr");
  const sp = await searchParams;
  // รหัสถัดไปแบบเดียวกับพนักงานจริงคนล่าสุด (ไม่นับบัญชีทดสอบ/พนักงานตัวอย่าง) · กติกาเดียวกับหน้าสมัคร HR แก้ได้
  const [[last], book] = await Promise.all([
    db.select({ code: employees.code }).from(employees).where(eq(employees.isTest, false)).orderBy(desc(employees.id)).limit(1),
    loadCodeBook(),
  ]);
  const m = last?.code.match(/^(.*?)(\d+)$/);
  const suggestedCode = (last && book.nextLike(last.code)) ?? (m ? `${m[1]}${String(Number(m[2]) + 1).padStart(m[2].length, "0")}` : "E0001");
  return (
    <>
      <PageHeader title="เพิ่มพนักงาน" />
      <Flash error={sp.error} />
      <EmployeeForm suggestedCode={suggestedCode} />
    </>
  );
}
