import { and, asc, desc, eq } from "drizzle-orm";
import Link from "next/link";
import Decimal from "decimal.js";
import { db } from "@/db";
import { departments, employees, payrollItems, payrollRuns } from "@/db/schema";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Icon } from "@/components/icons";
import { Card, Flash, LinkButton, PageHeader, Stat, btn } from "@/components/ui";
import { financeWhere, requireFinanceEdit } from "@/lib/finance";
import { estimateBonusTax } from "@/lib/payroll";
import { calculateRun, getSettings } from "@/lib/payroll-run";
import { fmtMonth } from "@/lib/time";
import { fmtMoney, fullName } from "@/lib/util";
import { BonusForm, type BonusRow } from "./bonus-form";
import { PayrollTabs } from "../payroll-tabs";

export const metadata = { title: "จ่ายโบนัส" };

export default async function BonusPage({ searchParams }: { searchParams: Promise<{ run?: string; ok?: string; error?: string }> }) {
  const { scope } = await requireFinanceEdit();
  const sp = await searchParams;
  const runs = await db.select().from(payrollRuns).orderBy(desc(payrollRuns.year), desc(payrollRuns.month));
  const drafts = runs.filter((r) => r.status === "draft");
  const run = runs.find((r) => r.id === Number(sp.run)) ?? drafts[0] ?? null;

  const header = (
    <PageHeader
      title="จ่ายโบนัส"
      subtitle="ใส่โบนัสให้หลายคนพร้อมกัน จ่ายรวมกับเงินเดือนงวดที่เลือก ระบบหักภาษีโบนัสให้ถูกต้องตามวิธีของสรรพากร"
      actions={
        <Link href={run ? `/payroll/${run.id}` : "/payroll"} className={btn.secondary}>
          <Icon name="chevronLeft" className="size-4" /> {run ? `งวด ${fmtMonth(run.year, run.month)}` : "เงินเดือน"}
        </Link>
      }
    />
  );
  const tabs = <PayrollTabs mode={scope.all ? "all" : "branch"} />;
  if (!run)
    return (
      <>
        {header}
        {tabs}
        <Card>
          <p className="text-sm text-stone-600">ยังไม่มีงวดเงินเดือนที่เปิดอยู่ — สร้างงวดของเดือนที่จะจ่ายโบนัสก่อน แล้วกลับมาที่หน้านี้</p>
          <div className="mt-3">
            <LinkButton href="/payroll">ไปสร้างงวดเงินเดือน</LinkButton>
          </div>
        </Card>
      </>
    );

  const loadItems = () =>
    db
      .select({ i: payrollItems, e: employees, dept: departments.name })
      .from(payrollItems)
      .innerJoin(employees, eq(payrollItems.employeeId, employees.id))
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .where(and(eq(payrollItems.runId, run.id), financeWhere(scope)))
      .orderBy(asc(employees.code));
  let [items, settings] = await Promise.all([loadItems(), getSettings()]);
  // งวดร่างที่คำนวณไว้ก่อนมีฐานภาษี → คำนวณใหม่ครั้งเดียว ให้ตัวอย่างภาษีโบนัสใช้ได้ทุกคน
  if (run.status === "draft" && items.some(({ i }) => !i.taxBasis)) {
    await calculateRun(run.id);
    [items, settings] = await Promise.all([loadItems(), getSettings()]);
  }
  // ภาษีเฉพาะส่วนของโบนัส: คิดจากฐานภาษีของงวด (วิธีเดียวกับตัวอย่างก่อนบันทึก)
  // งวดเก่าที่ยังไม่มีฐานภาษี → แบ่ง bonusTax (โบนัส + รายได้อื่น) ตามสัดส่วน
  const taxOfBonus = (i: (typeof items)[number]["i"]) => {
    const b = Number(i.bonus);
    if (i.taxBasis) return estimateBonusTax(i.taxBasis, Number(i.otherIncome), b);
    const all = b + Number(i.otherIncome);
    return all > 0 ? Math.round((Number(i.bonusTax) * b * 100) / all) / 100 : 0;
  };
  const rows: BonusRow[] = items.map(({ i, e, dept }) => ({
    id: e.id,
    code: e.code,
    name: fullName(e),
    dept: dept ?? "",
    startDate: e.startDate,
    payType: e.payType,
    base: Number(e.baseSalary),
    bonus: Number(i.bonus),
    bonusTax: taxOfBonus(i),
    otherIncome: Number(i.otherIncome),
    basis: i.taxBasis ?? null,
  }));
  const paid = items.filter(({ i }) => Number(i.bonus) > 0);
  const total = paid.reduce((a, { i }) => a.plus(i.bonus), new Decimal(0));
  const totalTax = paid.reduce((a, { i }) => a.plus(taxOfBonus(i)), new Decimal(0));
  const lastNote = paid.find(({ i }) => i.bonusNote)?.i.bonusNote ?? `โบนัสประจำปี ${run.year + 543}`;
  const draft = run.status === "draft";

  return (
    <>
      {header}
      {tabs}
      <Flash ok={sp.ok} error={sp.error} />
      <FilterBar className="mb-4">
        <FilterSelect
          param="run"
          value={String(run.id)}
          label="จ่ายพร้อมงวด"
          placeholder="เลือกงวด"
          options={runs.map((r) => ({ value: r.id, label: `${fmtMonth(r.year, r.month)}${r.status === "draft" ? "" : " (ปิดแล้ว)"}` }))}
          className="min-w-56"
        />
      </FilterBar>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="ได้รับโบนัส" value={`${paid.length} คน`} icon={<Icon name="people" className="size-4" />} />
        <Stat label="โบนัสรวม" value={fmtMoney(total)} tone="good" icon={<Icon name="money" className="size-4" />} />
        <Stat label="ภาษีหักจากโบนัส" value={fmtMoney(totalTax)} hint="รวมอยู่ในภาษีของงวดนี้แล้ว" />
        <Stat label="โบนัสหลังหักภาษี" value={fmtMoney(total.minus(totalTax))} />
      </div>

      {!draft && (
        <p className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          งวดนี้ปิดแล้ว ดูยอดได้อย่างเดียว — ถ้าจะจ่ายโบนัสเพิ่ม ให้เลือกงวดที่ยังเป็นฉบับร่าง
        </p>
      )}

      <BonusForm runId={run.id} runYear={run.year} rows={rows} defaultNote={lastNote} readOnly={!draft} divisorDays={settings.otDivisorDays} />

      <Card title="ภาษีโบนัสคิดอย่างไร" className="mt-5">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-stone-700">
          <li>
            โบนัสเป็น<b>รายได้ครั้งเดียว</b> ระบบคิดภาษีทั้งปีเมื่อรวมโบนัส ลบด้วยภาษีทั้งปีเมื่อไม่รวมโบนัส แล้วหักส่วนต่างทั้งก้อนในเดือนที่จ่าย
            (ไม่นำโบนัสไปคูณเหมือนได้ทุกเดือน)
          </li>
          <li>โบนัสไม่นำไปคิดประกันสังคม</li>
          <li>ยอดโบนัสแสดงในสลิปพร้อมหมายเหตุ และรวมอยู่ในเงินได้ทั้งปี / ภ.ง.ด.1 / 50 ทวิ ให้อัตโนมัติ</li>
          <li>ช่อง &ldquo;รายได้อื่น&rdquo; ในหน้างวดเงินเดือนก็คิดภาษีแบบรายได้ครั้งเดียวเหมือนกัน</li>
        </ul>
      </Card>
    </>
  );
}
