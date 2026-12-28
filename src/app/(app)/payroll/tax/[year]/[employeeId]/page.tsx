import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db";
import { employees } from "@/db/schema";
import { Icon } from "@/components/icons";
import { Pnd50Form } from "@/components/pnd50-form";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth";
import { canEditFinance, financeScope, inFinanceScope } from "@/lib/finance";
import { employeeView } from "@/lib/employee-view";
import { getSettings } from "@/lib/payroll-run";
import { pnd50Year } from "@/lib/pnd50";

export const metadata = { title: "หนังสือรับรองการหักภาษี ณ ที่จ่าย (50 ทวิ)" };

export default async function Pnd50Tawi({ params }: { params: Promise<{ year: string; employeeId: string }> }) {
  const u = await requireUser();
  const p = await params;
  const year = Number(p.year);
  const empId = Number(p.employeeId);
  // ฝ่ายการเงิน/บุคคล: ดู 50 ทวิ ของพนักงานในสาขาที่ตัวเองมีสิทธิ์ · คนอื่น: ของตัวเองเท่านั้น
  const scope = financeScope(u);
  const hr = canEditFinance(u) && !!scope && (await inFinanceScope(scope, empId));
  if (!hr && u.employeeId !== empId) notFound();
  const [[e], { dataOf, isThisYear }] = await Promise.all([db.select().from(employees).where(eq(employees.id, empId)), pnd50Year(year)]);
  if (!e) notFound();
  // ของตัวเอง: เปิดได้เมื่อ HR เปิดให้เห็น และปีนั้นจบแล้ว
  if (!hr && (isThisYear || !employeeView(await getSettings()).taxCert)) redirect("/?error=" + encodeURIComponent("หนังสือรับรองภาษี (50 ทวิ) ยังไม่เปิดให้ดู สอบถามฝ่ายบุคคล"));
  const data = dataOf(e);

  return (
    <div className="mx-auto max-w-[210mm]">
      <div className="no-print mb-4 flex items-center justify-between gap-3">
        <Link href={hr ? `/payroll/tax?year=${year}` : "/payroll/my"} className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-900">
          <Icon name="chevronLeft" className="size-4" />
          {hr ? `ภาษีทั้งปี ${year + 543}` : "สลิปเงินเดือนของฉัน"}
        </Link>
        <PrintButton />
      </div>
      {isThisYear && (
        <p className="no-print mb-3 rounded-2xl bg-amber-50 px-4 py-2.5 text-sm text-amber-800 ring-1 ring-amber-200">
          ปีภาษีนี้ยังไม่จบ ยอดในเอกสารเป็นยอดสะสมถึงงวดล่าสุดที่ปิดแล้ว — ฉบับจริงควรออกหลังปิดงวดธันวาคม
        </p>
      )}
      <p className="no-print mb-3 text-sm text-stone-500">แบบฟอร์มตามกรมสรรพากร · พิมพ์แล้วได้ 2 หน้า: ฉบับที่ 1 (แนบยื่นภาษี) และฉบับที่ 2 (เก็บเป็นหลักฐาน)</p>

      <Pnd50Form v={data} copy={1} first />
      <div className="my-6 print:my-0" />
      <Pnd50Form v={data} copy={2} />
    </div>
  );
}
