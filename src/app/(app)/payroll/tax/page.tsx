import { and, asc, desc, eq, gte, or } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { employees, taxAllowanceClaims } from "@/db/schema";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { StepNav } from "@/components/filter-bar";
import { Badge, Card, Flash, PageHeader, btn } from "@/components/ui";
import { PayrollTabs } from "../payroll-tabs";
import { financeWhere, requireFinanceEdit } from "@/lib/finance";
import { annualTaxSummary } from "@/lib/payroll-run";
import { bkkDateStr, fmtDateTime } from "@/lib/time";
import { CLAIM_STATUS, computeAllowance } from "@/lib/tax-allowance";
import { fmtMoney, fullName } from "@/lib/util";
import { decideAllowance, saveOpenings } from "../actions";
import { activeStaff } from "@/lib/scope";

export const metadata = { title: "ภาษีทั้งปี" };

const cell = "w-full min-w-0 rounded-lg border border-brand-200 bg-white px-2 py-1.5 text-right text-sm tabular-nums focus:border-brand-400 focus:outline-none";

export default async function TaxYearPage({ searchParams }: { searchParams: Promise<{ year?: string; ok?: string; error?: string }> }) {
  const { scope } = await requireFinanceEdit();
  const sp = await searchParams;
  const year = Number(sp.year) || Number(bkkDateStr().slice(0, 4));
  const [emps, sum, claims] = await Promise.all([
    db
      .select()
      .from(employees)
      .where(and(or(activeStaff, gte(employees.endDate, `${year}-01-01`)), financeWhere(scope)))
      .orderBy(asc(employees.code)),
    annualTaxSummary(year),
    db
      .select({ c: taxAllowanceClaims, e: employees })
      .from(taxAllowanceClaims)
      .innerJoin(employees, eq(taxAllowanceClaims.employeeId, employees.id))
      .where(and(eq(taxAllowanceClaims.year, year), financeWhere(scope)))
      .orderBy(desc(taxAllowanceClaims.submittedAt)),
  ]);
  const pendingClaims = claims.filter(({ c }) => c.status === "pending").length;
  const mine = new Set(emps.map((e) => e.id)); // ฝ่ายบุคคลสาขา: รวมเฉพาะคนในสาขา
  const totals = [...sum.entries()].filter(([id]) => mine.has(id)).map(([, v]) => v).reduce((a, v) => ({ income: a.income + Number(v.total.income), tax: a.tax + Number(v.total.tax) }), { income: 0, tax: 0 });

  return (
    <>
      <PageHeader
        title={`ภาษีทั้งปี ${year + 543}`}
        subtitle="ยอดยกมาก่อนใช้ระบบ · เงินได้และภาษีสะสม · พิมพ์หนังสือรับรองการหักภาษี (50 ทวิ)"
        actions={<StepNav prev={`?year=${year - 1}`} next={`?year=${year + 1}`} label={`ปี ${year + 543}`} />}
      />
      <PayrollTabs mode={scope.all ? "all" : "branch"} />
      <Flash ok={sp.ok} error={sp.error} />

      {scope.all && (
      <Card className="mb-5" title={`เอกสารสิ้นปีภาษี ${year + 543}`} subtitle={`ยื่นภายในสิ้นเดือน ก.พ. ${year + 544} · ใช้ข้อมูลจากงวดที่ปิดแล้วและยอดยกมา`}>
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { href: `/api/reports/pnd1k?year=${year}`, t: "ภ.ง.ด.1ก", d: "สรุปเงินได้และภาษีที่หักทั้งปี ของพนักงานทุกคน (ไฟล์ Excel)" },
            { href: `/api/reports/wcf?year=${year}`, t: "ค่าจ้างทั้งปี กท.20ก", d: "ยอดค่าจ้างรายคนและรวม สำหรับกองทุนเงินทดแทน (ไม่เกิน 240,000/คน)" },
            { href: `/payroll/tax/${year}/all`, t: "50 ทวิ ทุกคน", d: "พิมพ์รวดเดียวทุกคน เลือกสาขาได้ · รายคนพิมพ์จากตารางด้านล่าง" },
          ].map((x) => (
            <a key={x.t} href={x.href} className="rounded-2xl border border-brand-200 px-4 py-3 transition hover:border-brand-300 hover:bg-brand-50">
              <span className="flex items-center gap-1.5 font-semibold text-brand-900">
                <Icon name="document" className="size-4 text-brand-500" />
                {x.t}
              </span>
              <span className="mt-0.5 block text-xs text-stone-500">{x.d}</span>
            </a>
          ))}
        </div>
      </Card>
      )}

      {/* พนักงานไม่มีปุ่มแจ้งเองแล้ว: แสดงเฉพาะปีที่เคยมีคนแจ้ง */}
      {claims.length > 0 && (
      <Card
        className="mb-5 scroll-mt-6"
        title={<span id="allowance">แบบแจ้งค่าลดหย่อน (ล.ย.01) ปี {year + 543}</span>}
        subtitle="พนักงานกรอกในแอป · ตรวจหลักฐานแล้วอนุมัติ ระบบจะตั้งเป็นค่าลดหย่อนเพิ่มเติมของพนักงาน (กด คำนวณใหม่ ในงวดที่ยังไม่ปิด)"
        actions={pendingClaims > 0 ? <Badge tone="amber">{`รอตรวจ ${pendingClaims}`}</Badge> : undefined}
        padded={false}
      >
          <div className="divide-y divide-brand-100 border-t border-brand-100">
            {claims.map(({ c, e }) => {
              const st = CLAIM_STATUS[c.status];
              const monthly = e.payType === "monthly" ? Number(e.baseSalary) : Number(e.baseSalary) * 26;
              const { lines } = computeAllowance(c.items, (monthly + Number(e.monthlyAllowance)) * 12);
              return (
                <details key={c.id} open={c.status === "pending"} className="px-5 py-3">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                    <span>
                      <span className="font-medium text-brand-900">{fullName(e)}</span>{" "}
                      <span className="text-xs text-stone-500">
                        {e.code} · ส่ง {fmtDateTime(c.submittedAt)}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <b className="tabular-nums text-brand-900">{fmtMoney(c.total)}</b>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </span>
                  </summary>
                  <div className="mt-3 grid gap-4 lg:grid-cols-[1fr_320px]">
                    <div className="text-sm">
                      <ul className="space-y-1">
                        {lines.map((l) => (
                          <li key={l.key} className="flex justify-between gap-3">
                            <span className="text-stone-600">
                              {l.label}
                              {l.allowed < l.claimed && <span className="text-xs text-amber-700"> (ขอ {fmtMoney(l.claimed)} เกินเพดาน)</span>}
                            </span>
                            <span className="font-medium tabular-nums">{fmtMoney(l.allowed)}</span>
                          </li>
                        ))}
                      </ul>
                      {c.otherNote && <p className="mt-2 rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-900">หมายเหตุพนักงาน: {c.otherNote}</p>}
                      <p className="mt-2 text-xs text-stone-500">ค่าลดหย่อนเพิ่มเติมที่ใช้อยู่ตอนนี้: {fmtMoney(e.extraTaxAllowance)} บาท/ปี</p>
                    </div>
                    <form action={decideAllowance} className="space-y-2 rounded-2xl bg-brand-50/60 p-3">
                      <input type="hidden" name="claimId" value={c.id} />
                      <input type="hidden" name="year" value={year} />
                      <label className="block text-xs text-stone-600">
                        ยอดที่อนุมัติ (บาท/ปี)
                        <input name="total" inputMode="decimal" defaultValue={Number(c.total)} className={cell} />
                      </label>
                      <label className="block text-xs text-stone-600">
                        หมายเหตุถึงพนักงาน
                        <input name="hrNote" defaultValue={c.hrNote ?? ""} maxLength={300} placeholder="เช่น ขาดใบเสร็จเบี้ยประกัน" className={cell.replace("text-right", "text-left")} />
                      </label>
                      <div className="flex gap-2">
                        <SubmitButton name="decision" value="approved">
                          อนุมัติ
                        </SubmitButton>
                        <SubmitButton name="decision" value="rejected" variant="ghost" confirm="ไม่อนุมัติแบบแจ้งค่าลดหย่อนนี้?" confirmLabel="ไม่อนุมัติ">
                          ไม่อนุมัติ
                        </SubmitButton>
                      </div>
                    </form>
                  </div>
                </details>
              );
            })}
          </div>
      </Card>
      )}

      <Card className="mb-5" title="ระบบหักภาษีอย่างไร">
        <ul className="list-disc space-y-1 pl-5 text-sm text-stone-600">
          <li>
            คิดภาษีตาม<b>ขั้นบันไดของกรมสรรพากร</b> (150,000 แรกยกเว้น, ถัดไป 5% 10% 15% … ถึง 35%) หลังหักค่าใช้จ่าย 50% (ไม่เกิน 100,000) ลดหย่อนส่วนตัว 60,000 ประกันสังคม
            และค่าลดหย่อนอื่นที่กรอกในข้อมูลพนักงาน
          </li>
          <li>
            หักแบบ<b>สะสมทั้งปี</b>: ทุกเดือนประมาณเงินได้ทั้งปีจากยอดที่จ่ายจริงไปแล้ว + เดือนนี้ × เดือนที่เหลือ แล้วเฉลี่ยภาษีที่ยังขาดไปเดือนที่เหลือ — เดือนธันวาคมยอดหักรวมจะเท่าภาษีจริงพอดี
          </li>
          <li>
            คนที่ระบบยังไม่รู้เงินได้ครบทุกเดือนของปี (เช่น เริ่มใช้ระบบกลางปี) จะใช้วิธีประมาณ × 12 ไปก่อน — <b>กรอก &ldquo;ยอดยกมา&rdquo; ด้านล่าง</b>{" "}
            (เงินได้/ประกันสังคม/ภาษีที่หักไปแล้วในปีนี้ก่อนใช้ระบบ) แล้วกด &ldquo;คำนวณใหม่&rdquo; ในงวดที่ยังไม่ปิด
          </li>
        </ul>
      </Card>

      <form action={saveOpenings} id="employees" className="scroll-mt-6">
        <input type="hidden" name="year" value={year} />
        <div className="overflow-hidden rounded-3xl border border-brand-200/80 bg-white shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-100 px-4 py-3 sm:px-5">
            <p className="text-sm text-stone-600">
              รวมทั้งปี: เงินได้ <b className="tabular-nums text-brand-900">{fmtMoney(totals.income)}</b> · ภาษีหักแล้ว{" "}
              <b className="tabular-nums text-brand-900">{fmtMoney(totals.tax)}</b>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/payroll/tax/${year}/all`} className={btn.secondary}>
                <Icon name="printer" className="size-4" />
                พิมพ์ 50 ทวิ ทุกคน
              </Link>
              <SubmitButton>บันทึกยอดยกมา</SubmitButton>
            </div>
          </div>
          <div className="divide-y divide-brand-100">
            <div className="hidden grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_minmax(0,1.3fr)_auto] gap-3 bg-brand-50/60 px-5 py-2 text-xs font-medium text-brand-700 lg:grid">
              <span>พนักงาน</span>
              <span className="text-right">ยอดยกมา: เงินได้</span>
              <span className="text-right">ประกันสังคม</span>
              <span className="text-right">ภาษีที่หักแล้ว</span>
              <span className="text-right">รวมทั้งปี (เงินได้ / ภาษี)</span>
              <span className="w-20" />
            </div>
            {emps.map((e) => {
              const s = sum.get(e.id);
              const o = s?.opening;
              const v = (x: string | undefined) => (x && Number(x) ? x : "");
              return (
                <div
                  key={e.id}
                  className="grid gap-2 px-4 py-3 sm:px-5 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_minmax(0,1.3fr)_auto] lg:items-center lg:gap-3"
                >
                  <input type="hidden" name="emp" value={e.id} />
                  <div className="min-w-0">
                    <span className="block truncate font-medium text-brand-900">{fullName(e)}</span>
                    <span className="text-xs text-stone-500">
                      {e.code} · ในระบบ {s?.inSystem.months ?? 0} เดือน
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 lg:contents">
                    <label className="text-[11px] text-stone-500 lg:contents">
                      <span className="lg:hidden">เงินได้ยกมา</span>
                      <input name={`income_${e.id}`} inputMode="decimal" defaultValue={v(o?.income)} placeholder="0" className={cell} />
                    </label>
                    <label className="text-[11px] text-stone-500 lg:contents">
                      <span className="lg:hidden">ประกันสังคม</span>
                      <input name={`sso_${e.id}`} inputMode="decimal" defaultValue={v(o?.sso)} placeholder="0" className={cell} />
                    </label>
                    <label className="text-[11px] text-stone-500 lg:contents">
                      <span className="lg:hidden">ภาษีหักแล้ว</span>
                      <input name={`tax_${e.id}`} inputMode="decimal" defaultValue={v(o?.tax)} placeholder="0" className={cell} />
                    </label>
                  </div>
                  <div className="flex items-center justify-between text-sm tabular-nums lg:block lg:text-right">
                    <span className="text-xs text-stone-500 lg:hidden">รวมทั้งปี</span>
                    <span>
                      {fmtMoney(s?.total.income ?? 0)} <span className="text-stone-400">/</span> <b className="text-brand-900">{fmtMoney(s?.total.tax ?? 0)}</b>
                    </span>
                  </div>
                  <Link
                    href={`/payroll/tax/${year}/${e.id}`}
                    className="inline-flex w-20 items-center justify-center gap-1 justify-self-start rounded-full border border-brand-200 px-3 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50 lg:justify-self-end"
                  >
                    <Icon name="printer" className="size-3.5" />
                    50 ทวิ
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      </form>
    </>
  );
}
