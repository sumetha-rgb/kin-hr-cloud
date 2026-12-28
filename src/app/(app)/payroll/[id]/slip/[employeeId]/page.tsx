/* eslint-disable @next/next/no-img-element */
import { and, asc, eq, lt, sql } from "drizzle-orm";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Decimal from "decimal.js";
import { db } from "@/db";
import { branches, departments, employees, payrollItems, payrollLines, payrollRuns, positions, taxOpeningBalances } from "@/db/schema";
import { Icon, type IconName } from "@/components/icons";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth";
import { financeScope } from "@/lib/finance";
import { employeeView } from "@/lib/employee-view";
import { otDetailLines } from "@/lib/ot";
import { getSettings } from "@/lib/payroll-run";
import { fmtDate, fmtMonth } from "@/lib/time";
import { cn, fmtMoney, fullName } from "@/lib/util";

export const metadata = { title: "สลิปเงินเดือน" };

/** แสดงเลขบัญชีแค่ 4 ตัวท้าย (สลิปอาจถูกส่งต่อ/พิมพ์ทิ้งไว้) */
function maskAccount(acc: string | null) {
  const d = (acc ?? "").replace(/\D/g, "");
  return d.length >= 4 ? `•••• ${d.slice(-4)}` : acc || "-";
}

function Lines({
  title,
  icon,
  tone,
  rows,
  total,
  totalLabel,
  keep = 1,
}: {
  title: string;
  icon: IconName;
  tone: "in" | "out";
  rows: Array<[string, string | Decimal, string?]>;
  total: string | Decimal;
  totalLabel: string;
  /** จำนวนบรรทัดแรกที่แสดงเสมอแม้เป็น 0 */
  keep?: number;
}) {
  const shown = rows.filter(([, v], i) => i < keep || !new Decimal(v).isZero()); // บรรทัดแรก ๆ แสดงเสมอ ที่เหลือซ่อนถ้าเป็น 0
  return (
    <section className="rounded-2xl border border-brand-100 p-4 print:break-inside-avoid">
      <h3 className={cn("mb-3 flex items-center gap-2 text-sm font-semibold", tone === "in" ? "text-emerald-700" : "text-rose-700")}>
        <span className={cn("flex size-7 items-center justify-center rounded-lg", tone === "in" ? "bg-emerald-50" : "bg-rose-50")}>
          <Icon name={icon} className="size-4" />
        </span>
        {title}
      </h3>
      <dl className="space-y-2 text-[15px] sm:text-sm">
        {shown.map(([k, v, sub], n) => (
          <div key={`${k}-${n}`} className="flex items-baseline justify-between gap-3">
            <dt className="text-stone-600">
              {k}
              {sub && <span className="block text-xs whitespace-pre-line text-stone-400">{sub}</span>}
            </dt>
            <dd className="font-medium text-brand-900 tabular-nums">{fmtMoney(v as string)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex items-baseline justify-between border-t border-dashed border-brand-200 pt-3 text-[15px] font-semibold sm:text-sm">
        <span className="text-brand-900">{totalLabel}</span>
        <span className={cn("tabular-nums", tone === "in" ? "text-emerald-700" : "text-rose-700")}>
          {tone === "out" && !new Decimal(total).isZero() ? "−" : ""}
          {fmtMoney(total as string)}
        </span>
      </div>
    </section>
  );
}

export default async function SlipPage({ params }: { params: Promise<{ id: string; employeeId: string }> }) {
  const u = await requireUser();
  const { id, employeeId } = await params;
  // ดูได้: ตัวเอง · สิทธิ์การเงินทุกสาขา · สิทธิ์เฉพาะสาขา (พนักงานสาขาเดียวกัน)
  const scope = financeScope(u);
  const self = u.employeeId === Number(employeeId);
  const hr = !!scope;
  if (!hr && !self) redirect("/payroll/my");

  const [row] = await db
    .select({ i: payrollItems, run: payrollRuns, e: employees, branch: branches.name, dept: departments.name, pos: positions.name })
    .from(payrollItems)
    .innerJoin(payrollRuns, eq(payrollItems.runId, payrollRuns.id))
    .innerJoin(employees, eq(payrollItems.employeeId, employees.id))
    .leftJoin(branches, eq(employees.branchId, branches.id))
    .leftJoin(departments, eq(employees.departmentId, departments.id))
    .leftJoin(positions, eq(employees.positionId, positions.id))
    .where(and(eq(payrollItems.runId, Number(id)), eq(payrollItems.employeeId, Number(employeeId))));
  if (!row || (!hr && row.run.status !== "finalized")) notFound();
  if (!self && scope && !scope.all && row.e.branchId !== scope.branchId) notFound();
  const { i, run, e } = row;
  // ยอดสะสมตั้งแต่ต้นปีถึงงวดนี้ = งวดก่อนหน้าที่ปิดแล้ว + ยอดยกมา + งวดนี้
  const [company, [prev], [opening], lines] = await Promise.all([
    getSettings(),
    db
      .select({
        income: sql<string>`coalesce(sum(greatest(${payrollItems.gross} - ${payrollItems.lateDeduction}, 0)), 0)`,
        sso: sql<string>`coalesce(sum(${payrollItems.sso}), 0)`,
        tax: sql<string>`coalesce(sum(${payrollItems.tax}), 0)`,
      })
      .from(payrollItems)
      .innerJoin(payrollRuns, eq(payrollItems.runId, payrollRuns.id))
      .where(and(eq(payrollItems.employeeId, i.employeeId), eq(payrollRuns.year, run.year), lt(payrollRuns.month, run.month), eq(payrollRuns.status, "finalized"))),
    db
      .select()
      .from(taxOpeningBalances)
      .where(and(eq(taxOpeningBalances.employeeId, i.employeeId), eq(taxOpeningBalances.year, run.year))),
    db
      .select()
      .from(payrollLines)
      .where(and(eq(payrollLines.runId, i.runId), eq(payrollLines.employeeId, i.employeeId)))
      .orderBy(asc(payrollLines.sort), asc(payrollLines.id)),
  ]);
  const ytd = {
    income: Number(prev?.income ?? 0) + Number(opening?.income ?? 0) + Math.max(Number(i.gross) - Number(i.lateDeduction), 0),
    sso: Number(prev?.sso ?? 0) + Number(opening?.sso ?? 0) + Number(i.sso),
    tax: Number(prev?.tax ?? 0) + Number(opening?.tax ?? 0) + Number(i.tax),
  };
  const final = run.status === "finalized";

  // OT แยกตามอัตรา เช่น "2 ชม. × 1.5 เท่า = 437.50"
  // วันที่ HR แก้ราคาเฉพาะวัน แยกบรรทัด เช่น "5 ม.ค. 2570: 3 ชม. × 90.00 บาท = 270.00"
  // พนักงานดูสลิปตัวเอง: ตัวคูณ/ราคาแสดงตามที่ตั้งไว้ · ผู้มีสิทธิ์การเงินเห็นเสมอ
  const otSub = hr || employeeView(company).otRate ? (i.otDetail ?? []).flatMap(otDetailLines).join("\n") : "";
  // รายได้เพิ่มที่ HR ใส่ในงวด แสดงทีละบรรทัด เช่น "เวรดึก" 2 วัน × 8 ชม. × 60.00
  const UNIT = { h: "ชม.", d: "วัน", time: "ครั้ง" } as Record<string, string>;
  const lineSub = (l: (typeof lines)[number]) =>
    l.unit === "amount"
      ? undefined
      : l.unit === "d"
        ? `${Number(l.qty)} วัน × ${Number(l.hoursPerDay ?? 8)} ชม. × ${fmtMoney(l.unitPrice)}`
        : `${Number(l.qty)} ${UNIT[l.unit] ?? ""} × ${fmtMoney(l.unitPrice)}`;
  const incomeLines = lines.filter((l) => l.kind === "income");
  const incomes: Array<[string, string, string?]> = [
    [i.payType === "monthly" ? "เงินเดือน" : `ค่าจ้างรายวัน (${i.workedDays} วัน)`, i.earnedSalary],
    [`ค่าล่วงเวลา (OT ${Number(i.otHours)} ชม.)`, i.otAmount, otSub || undefined],
    ["เงินเพิ่มประจำ", i.allowance],
    ["โบนัส", i.bonus, i.bonusNote ?? undefined],
    ...(incomeLines.length
      ? incomeLines.map((l): [string, string, string?] => [l.label, l.amount, lineSub(l)])
      : [["รายได้อื่น", i.otherIncome, i.otherIncomeNote ?? undefined] as [string, string, string?]]),
  ];
  const deductions: Array<[string, string, string?]> = [
    ["ประกันสังคม", i.sso],
    // แสดงทั้ง 2 บรรทัดเสมอ — คนที่หักแบบอัตราคงที่ใช้บรรทัดบน คนอื่นใช้บรรทัด 40(1)
    [`ภาษีหัก ณ ที่จ่าย ${Number(i.taxBasis?.flat ?? 3)}%`, i.taxBasis?.flat ? i.tax : "0", i.taxBasis?.flat && Number(i.bonusTax) > 0 ? `รวมภาษีของโบนัส/รายได้อื่น ${fmtMoney(i.bonusTax)}` : undefined],
    ["ภาษีเงินได้บุคคลธรรมดา 40(1)", i.taxBasis?.flat ? "0" : i.tax, !i.taxBasis?.flat && Number(i.bonusTax) > 0 ? `รวมภาษีของโบนัส/รายได้อื่น ${fmtMoney(i.bonusTax)}` : undefined],
    ["รายหักอื่น", i.otherDeduction, i.otherDeductionNote ?? undefined],
  ];
  const totalDeduct = deductions.reduce((a, [, v]) => a.plus(v), new Decimal(0));

  return (
    <div className="mx-auto max-w-3xl">
      <div className="no-print mb-4 flex items-center justify-between gap-3">
        <Link href={hr ? `/payroll/${run.id}` : "/payroll/my"} className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-900">
          <Icon name="chevronLeft" className="size-4" />
          {hr ? "กลับไปงวดเงินเดือน" : "สลิปทั้งหมด"}
        </Link>
        <PrintButton />
      </div>

      <article className="overflow-hidden rounded-3xl border border-brand-200/80 bg-white shadow-card print:rounded-none print:border-0 print:shadow-none">
        {/* หัวเอกสาร */}
        <header className="flex flex-col gap-4 border-b border-brand-100 bg-gradient-to-b from-brand-50/70 to-white px-6 pt-6 pb-5 sm:flex-row sm:items-start sm:justify-between sm:px-8">
          <div className="flex items-start gap-3">
            <img src="/kin-logo.png?v=3" alt="" width={80} height={80} className="shrink-0" />
            <div className="min-w-0">
              <p className="font-semibold leading-snug text-brand-900">{company.name}</p>
              {company.address && <p className="mt-0.5 text-xs leading-relaxed text-stone-500">{company.address}</p>}
              {company.taxId && <p className="text-xs text-stone-500">เลขประจำตัวผู้เสียภาษี {company.taxId}</p>}
            </div>
          </div>
          <div className="shrink-0 sm:text-right">
            <p className="text-xs font-medium tracking-[0.18em] text-brand-500">PAYSLIP</p>
            <p className="text-lg font-semibold text-brand-900">ใบแจ้งเงินเดือน</p>
            <p className="text-sm text-brand-700">งวด {fmtMonth(run.year, run.month)}</p>
            <span
              className={cn(
                "mt-1.5 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
                final ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
              )}
            >
              <Icon name={final ? "checkCircle" : "info"} className="size-3.5" />
              {final ? `ออกเมื่อ ${fmtDate(run.finalizedAt)}` : "ฉบับร่าง — ยังไม่ปิดงวด"}
            </span>
          </div>
        </header>

        <div className="space-y-5 px-6 py-6 sm:px-8">
          {/* ยอดสุทธิ */}
          <section className="flex flex-col gap-3 rounded-2xl bg-gradient-to-br from-brand-700 to-brand-900 p-5 text-white sm:flex-row sm:items-end sm:justify-between print:bg-none print:text-brand-900 print:ring-1 print:ring-brand-300">
            <div>
              <p className="text-sm text-brand-200 print:text-stone-500">รับสุทธิ</p>
              <p className="mt-1 text-[34px] leading-none font-semibold tracking-tight tabular-nums">
                {fmtMoney(i.net)} <span className="text-lg font-normal text-brand-200 print:text-stone-500">บาท</span>
              </p>
            </div>
            <div className="text-sm text-brand-100 sm:text-right print:text-stone-600">
              <p className="text-xs text-brand-300 print:text-stone-500">โอนเข้าบัญชี</p>
              <p className="font-medium tabular-nums">
                {e.bankName ?? "-"} {maskAccount(e.bankAccount)}
              </p>
            </div>
          </section>

          {/* ข้อมูลพนักงาน */}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-2xl bg-brand-50/60 p-4 text-sm sm:grid-cols-3 print:bg-transparent print:ring-1 print:ring-brand-100">
            {[
              ["ชื่อ-สกุล", fullName(e)],
              ["รหัสพนักงาน", e.code],
              ["ตำแหน่ง", row.pos ?? "-"],
              ["แผนก", row.dept ?? "-"],
              ["สาขา", row.branch ?? "-"],
              ["ประเภทการจ้าง", i.payType === "monthly" ? "รายเดือน" : "รายวัน"],
            ].map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-xs text-stone-500">{k}</dt>
                <dd className="font-medium break-words text-brand-900">{v}</dd>
              </div>
            ))}
          </dl>

          {/* รายได้ / รายการหัก */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Lines title="รายได้" icon="logIn" tone="in" rows={incomes} total={i.gross} totalLabel="รวมรายได้" />
            <Lines title="รายการหัก" icon="logOut" tone="out" rows={deductions} total={totalDeduct} totalLabel="รวมรายการหัก" keep={3} />
          </div>

          {/* ยอดสะสมทั้งปี */}
          <section className="rounded-2xl border border-brand-100 px-4 py-3 print:break-inside-avoid">
            <p className="text-xs font-medium text-stone-500">ยอดสะสมตั้งแต่ต้นปี {run.year + 543} ถึงงวดนี้</p>
            <div className="mt-1 grid grid-cols-3 gap-2 text-center">
              {[
                ["เงินได้สะสม", ytd.income],
                ["ประกันสังคมสะสม", ytd.sso],
                ["ภาษีสะสม", ytd.tax],
              ].map(([k, v]) => (
                <div key={String(k)}>
                  <p className="text-[11px] text-stone-500">{k}</p>
                  <p className="font-semibold text-brand-900 tabular-nums">{fmtMoney(v)}</p>
                </div>
              ))}
            </div>
          </section>
        </div>

        <footer className="flex flex-col gap-1 border-t border-brand-100 bg-brand-50/40 px-6 py-4 text-xs text-stone-500 sm:flex-row sm:justify-between sm:px-8">
          <span>เอกสารนี้ออกโดยระบบ KIN HR ไม่ต้องลงลายมือชื่อหรือตราประทับ</span>
          <span>ข้อมูลเงินเดือนเป็นความลับเฉพาะบุคคล</span>
        </footer>
      </article>
    </div>
  );
}
