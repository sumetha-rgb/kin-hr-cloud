import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { employees, taxAllowanceClaims } from "@/db/schema";
import { Icon } from "@/components/icons";
import { Badge, Card, Flash, PageHeader, Tabs, btn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { CLAIM_STATUS, computeAllowance } from "@/lib/tax-allowance";
import { bkkDateStr, fmtDateTime } from "@/lib/time";
import { fmtMoney } from "@/lib/util";
import { AllowanceForm } from "./allowance-form";

export const metadata = { title: "แจ้งค่าลดหย่อนภาษี" };

export default async function AllowancePage({ searchParams }: { searchParams: Promise<{ year?: string; ok?: string; error?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  if (!u.employeeId) return <p className="text-stone-500">บัญชีนี้ไม่ได้ผูกกับพนักงาน</p>;
  const today = bkkDateStr();
  const thisYear = Number(today.slice(0, 4));
  // ธันวาคม: เปิดให้แจ้งของปีหน้าล่วงหน้าได้
  const years = Number(today.slice(5, 7)) === 12 ? [thisYear, thisYear + 1] : [thisYear];
  const year = years.includes(Number(sp.year)) ? Number(sp.year) : thisYear;

  const [[e], [claim]] = await Promise.all([
    db.select().from(employees).where(eq(employees.id, u.employeeId)),
    db
      .select()
      .from(taxAllowanceClaims)
      .where(and(eq(taxAllowanceClaims.employeeId, u.employeeId), eq(taxAllowanceClaims.year, year))),
  ]);
  const monthly = e.payType === "monthly" ? Number(e.baseSalary) : Number(e.baseSalary) * 26;
  const annualIncome = (monthly + Number(e.monthlyAllowance)) * 12;
  const st = claim ? CLAIM_STATUS[claim.status] : null;
  const lines = claim ? computeAllowance(claim.items, annualIncome).lines : [];

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="แจ้งค่าลดหย่อนภาษี (ล.ย.01)"
        subtitle="แจ้งค่าลดหย่อนของคุณ ให้ภาษีที่หักทุกเดือนตรงกับภาษีจริงมากขึ้น ไม่ต้องรอขอคืนตอนยื่นภาษีสิ้นปี"
        actions={
          <Link href="/payroll/my" className={btn.secondary}>
            <Icon name="chevronLeft" className="size-4" /> สลิปเงินเดือน
          </Link>
        }
      />
      {years.length > 1 && <Tabs active={String(year)} items={years.map((y) => ({ key: String(y), href: `?year=${y}`, label: `ปีภาษี ${y + 543}` }))} />}
      <Flash ok={sp.ok} error={sp.error} />

      {claim && st && (
        <Card className="mb-5" title={`ที่แจ้งไว้ ปี ${year + 543}`} actions={<Badge tone={st.tone}>{st.label}</Badge>}>
          <p className="text-sm text-stone-600">
            ส่งเมื่อ {fmtDateTime(claim.submittedAt)} · รวม <b className="text-brand-900 tabular-nums">{fmtMoney(claim.total)}</b> บาท
            {claim.decidedAt ? ` · ตรวจเมื่อ ${fmtDateTime(claim.decidedAt)}` : ""}
          </p>
          {claim.hrNote && (
            <p className="mt-2 rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-900">
              <b>ฝ่ายบุคคล:</b> {claim.hrNote}
            </p>
          )}
          {lines.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {lines.map((l) => (
                <li key={l.key} className="flex justify-between gap-3">
                  <span className="text-stone-600">{l.label}</span>
                  <span className="font-medium text-brand-900 tabular-nums">{fmtMoney(l.allowed)}</span>
                </li>
              ))}
            </ul>
          )}
          {claim.status === "approved" && <p className="mt-3 text-xs text-emerald-700">ฝ่ายบุคคลอนุมัติแล้ว ภาษีที่หักในงวดถัดไปจะคิดตามยอดนี้</p>}
        </Card>
      )}

      <Card title={claim ? "แก้ไขและส่งใหม่" : `กรอกค่าลดหย่อน ปี ${year + 543}`} subtitle={claim ? "ส่งใหม่จะแทนที่ของเดิม และรอฝ่ายบุคคลตรวจอีกครั้ง" : "กรอกเฉพาะรายการที่มี"}>
        <AllowanceForm key={claim?.id ?? 0} year={year} initial={claim?.items ?? {}} otherNote={claim?.otherNote ?? ""} annualIncome={annualIncome} />
      </Card>
    </div>
  );
}
