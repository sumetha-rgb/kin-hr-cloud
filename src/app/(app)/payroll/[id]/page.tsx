import { and, asc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import Decimal from "decimal.js";
import { db } from "@/db";
import { departments, employees, incomeCategories, incomeItems, payrollItems, payrollLines, payrollRuns } from "@/db/schema";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { Icon } from "@/components/icons";
import { SearchBox } from "@/components/search-box";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Flash, PageHeader, Stat, Table, btn } from "@/components/ui";
import { financeWhere, requireFinance } from "@/lib/finance";
import { fmtDate, fmtDateTime, fmtMonth } from "@/lib/time";
import { fmtMoney, fullName } from "@/lib/util";
import { getSettings } from "@/lib/payroll-run";
import { normRate, otOptionsOf, otPricer } from "@/lib/ot";
import { otDaysOfRun } from "@/lib/ot-day-price";
import { deleteRun, finalizeRun, recalcRun, reopenRun } from "../actions";
import { PayLinesEditor, type EditorCat, type EditorDay, type EditorLine, type LockedLine } from "./pay-lines-editor";

export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string; q?: string; dept?: string }> }) {
  const { u, scope } = await requireFinance();
  const edit = scope.edit; // ผู้จัดการสาขา = ดูอย่างเดียว · ฝ่ายบุคคลสาขา = ใส่ข้อมูลได้เฉพาะคนในสาขา
  const all = scope.all; // ปิดงวด ลบงวด และไฟล์รวมทั้งบริษัท = เฉพาะสิทธิ์ทุกสาขา
  const { id } = await params;
  const sp = await searchParams;
  const [run] = await db
    .select()
    .from(payrollRuns)
    .where(eq(payrollRuns.id, Number(id)));
  if (!run) notFound();
  const items = await db
    .select({ i: payrollItems, e: employees, dept: departments.name })
    .from(payrollItems)
    .innerJoin(employees, eq(payrollItems.employeeId, employees.id))
    .leftJoin(departments, eq(employees.departmentId, departments.id))
    .where(and(eq(payrollItems.runId, run.id), financeWhere(scope)))
    .orderBy(asc(employees.code));
  const total = (k: keyof typeof payrollItems.$inferSelect) => items.reduce((a, { i }) => a.plus(String(i[k] ?? 0)), new Decimal(0));
  const draft = run.status === "draft" && edit;

  // ค้นหา (รหัส ชื่อ นามสกุล ชื่อเล่น · พิมพ์หลายคำได้ ไม่สนวรรณยุกต์/ตัวพิมพ์) + กรองแผนก — ยอดรวมด้านบนยังเป็นทั้งงวด
  const norm = (x: string) => x.toLowerCase().replace(/[่้๊๋์]/g, "");
  const words = norm(sp.q ?? "").split(/\s+/).filter(Boolean);
  const deptOpts = [...new Map(items.filter((r) => r.e.departmentId).map((r) => [r.e.departmentId!, r.dept ?? ""])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], "th"))
    .map(([value, label]) => ({ value, label }));
  const deptSel = sp.dept ?? "";
  const shown = items.filter(({ e }) => {
    if (deptSel && (deptSel === "none" ? e.departmentId !== null : String(e.departmentId) !== deptSel)) return false;
    if (!words.length) return true;
    const hay = norm([e.code, e.firstName, e.lastName, e.nickname ?? "", `${e.firstName}${e.lastName}`].join(" "));
    return words.every((w) => hay.includes(w));
  });
  const filtering = words.length > 0 || deptSel !== "";
  const back = new URLSearchParams(Object.entries({ q: sp.q ?? "", dept: deptSel }).filter(([, v]) => v)).toString();

  // บรรทัด OT / รายได้เพิ่ม ที่ HR ใส่ในงวด + รายการรายได้ (หมวด > รายการย่อย) + ราคา OT ของแต่ละคน
  const [lineRows, st, cats, catItems, otDays] = await Promise.all([
    db.select().from(payrollLines).where(eq(payrollLines.runId, run.id)).orderBy(asc(payrollLines.sort), asc(payrollLines.id)),
    getSettings(),
    draft ? db.select().from(incomeCategories).where(eq(incomeCategories.active, true)).orderBy(asc(incomeCategories.sort), asc(incomeCategories.name)) : [],
    draft ? db.select().from(incomeItems).where(eq(incomeItems.active, true)).orderBy(asc(incomeItems.sort), asc(incomeItems.name)) : [],
    draft ? otDaysOfRun(run, shown.map(({ e }) => e.id)) : [],
  ]);
  const linesBy = new Map<number, typeof lineRows>();
  for (const l of lineRows) linesBy.set(l.employeeId, [...(linesBy.get(l.employeeId) ?? []), l]);
  const otOpts = otOptionsOf(st)
    .filter((o) => o.enabled)
    .map((o) => ({ ...o, rate: normRate(o.rate) }));
  const otLabel = (rate: string) => otOptionsOf(st).find((o) => normRate(o.rate) === rate)?.label ?? `OT ${Number(rate)} เท่า`;
  const UNIT_OF = { hour: "h", day: "d", time: "time", amount: "amount" } as const;
  const editorCats: EditorCat[] = cats
    .map((c) => ({ id: c.id, name: c.name, items: catItems.filter((x) => x.categoryId === c.id).map((x) => ({ id: x.id, name: x.name, unit: UNIT_OF[x.unit], price: x.price })) }))
    .filter((c) => c.items.length);

  return (
    <>
      <PageHeader
        title={`เงินเดือน ${fmtMonth(run.year, run.month)}`}
        subtitle={`${all ? "" : `เฉพาะสาขาของคุณ${edit ? "" : " · ดูอย่างเดียว"}${run.status === "draft" ? " · ฉบับร่าง ตัวเลขอาจเปลี่ยน" : ""} · `}คำนวณล่าสุด ${fmtDateTime(run.calculatedAt)}${run.finalizedAt ? ` · ปิดงวด ${fmtDateTime(run.finalizedAt)}` : ""}`}
        actions={
          edit && <>
            {draft && (
              <Link href={`/payroll/bonus?run=${run.id}`} className={btn.secondary}>
                จ่ายโบนัส
              </Link>
            )}
            {all && <>
            <a href={`/api/reports/payroll?runId=${run.id}`} className={btn.secondary}>
              ไฟล์ Excel
            </a>
            <a href={`/api/reports/bank?runId=${run.id}`} className={btn.secondary}>
              ไฟล์โอนธนาคาร
            </a>
            <a href={`/api/reports/sso?runId=${run.id}`} className={btn.secondary}>
              ประกันสังคม
            </a>
            <a href={`/api/reports/pnd1?runId=${run.id}`} className={btn.secondary}>
              ภ.ง.ด.1
            </a>
            </>}
            {draft ? (
              <>
                <form action={recalcRun}>
                  <input type="hidden" name="id" value={run.id} />
                  <SubmitButton variant="secondary">คำนวณใหม่</SubmitButton>
                </form>
                {all && (
                  <>
                    <form action={finalizeRun}>
                      <input type="hidden" name="id" value={run.id} />
                      <SubmitButton confirm="ปิดงวดแล้วจะแก้ไขไม่ได้ และพนักงานจะเห็นสลิป ยืนยัน?">ปิดงวด</SubmitButton>
                    </form>
                    <form action={deleteRun}>
                      <input type="hidden" name="id" value={run.id} />
                      <SubmitButton variant="ghost" confirm="ลบงวดนี้?">
                        ลบ
                      </SubmitButton>
                    </form>
                  </>
                )}
              </>
            ) : (
              u.role === "admin" && (
                <form action={reopenRun}>
                  <input type="hidden" name="id" value={run.id} />
                  <SubmitButton variant="ghost" confirm="เปิดงวดให้แก้ไขอีกครั้ง?">
                    เปิดงวดใหม่
                  </SubmitButton>
                </form>
              )
            )}
          </>
        }
      />
      <Flash ok={sp.ok} error={sp.error} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="พนักงาน" value={items.length} />
        <Stat label="รายได้รวม" value={fmtMoney(total("gross"))} />
        <Stat label="ประกันสังคม" value={fmtMoney(total("sso"))} hint="ส่วนลูกจ้าง (นายจ้างสมทบเท่ากัน)" />
        <Stat label="ภาษีหัก ณ ที่จ่าย" value={fmtMoney(total("tax"))} />
        <Stat label="จ่ายสุทธิ" value={fmtMoney(total("net"))} tone="good" />
      </div>
      {draft && (
        <p className="mb-2 text-xs text-stone-500">
          กด “+ เพิ่มรายได้ / OT” ในแถว เลือก OT (ราคาของคนนั้น) หรือรายการรายได้ ใส่จำนวนเป็น ชม. / วัน ระบบคูณเงินให้ แล้วกดบันทึก ระบบจะคำนวณภาษีและยอดสุทธิใหม่ (แสดงทีละบรรทัดในสลิป) · โบนัสหลายคนพร้อมกัน ใช้ปุ่ม{" "}
          <Link href={`/payroll/bonus?run=${run.id}`} className="font-medium text-brand-700 underline">
            จ่ายโบนัส
          </Link>
        </p>
      )}
      <FilterBar className="mb-3">
        <SearchBox value={sp.q ?? ""} placeholder="ค้นหารหัส ชื่อ นามสกุล ชื่อเล่น" />
        <FilterSelect
          param="dept"
          value={deptSel}
          label="แผนก"
          options={[...deptOpts, ...(items.some((r) => !r.e.departmentId) ? [{ value: "none", label: "ไม่ระบุแผนก" }] : [])]}
          className="min-w-48 flex-1 sm:flex-none"
        />
        <span className="ml-auto px-3 text-sm text-stone-500">{filtering ? `แสดง ${shown.length} จาก ${items.length} คน` : `${items.length} คน`}</span>
      </FilterBar>
      {/* 14 ค่าเดิม จัดกลุ่มเหลือ 7 คอลัมน์ให้พอดีจอ (ไม่ต้องเลื่อนซ้าย-ขวา) */}
      <Table head={["พนักงาน", "การทำงาน", "เงินได้", "OT / รายได้เพิ่ม / รายหัก", "รายการหัก", "สุทธิ", ""]} empty={shown.length ? false : filtering ? "ไม่พบพนักงานที่ค้นหา" : true}>
        {shown.map(({ i, e, dept }) => {
          const unpaid = i.absentDays + Number(i.unpaidLeaveDays);
          const work = [
            unpaid ? `ขาด ${unpaid}` : null,
            Number(i.paidLeaveDays) ? `ลา ${Number(i.paidLeaveDays)}` : null,
            i.lateMinutes ? `สาย ${i.lateMinutes} น.` : null,
            Number(i.otHours) ? `OT ${Number(i.otHours)} ชม.` : null,
          ].filter(Boolean);
          const deduct = new Decimal(i.lateDeduction).plus(i.sso).plus(i.tax);
          return (
            <tr key={i.id} data-href={`/payroll/${run.id}/slip/${e.id}`}>
              <td>
                <span className="block font-medium text-brand-900">
                  {fullName(e)}
                  {e.nickname && <span className="font-normal text-stone-500"> ({e.nickname})</span>}
                  {e.isTest && <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 align-middle text-[11px] font-medium text-amber-800">ทดสอบ</span>}
                </span>
                <span className="block text-xs font-normal text-stone-500">
                  {e.code}
                  {dept ? ` · ${dept}` : ""} · {i.payType === "monthly" ? "รายเดือน" : "รายวัน"} {fmtMoney(i.baseSalary)}
                </span>
              </td>
              <td>
                <span className="block tabular-nums">
                  {i.workedDays}/{i.scheduledDays} วัน
                </span>
                {work.length > 0 && <span className="block text-xs text-stone-500">{work.join(" · ")}</span>}
              </td>
              <td className="tabular-nums">
                <span className="block">{fmtMoney(new Decimal(i.earnedSalary).plus(i.allowance).plus(i.otAmount))}</span>
                {Number(i.otAmount) > 0 && <span className="block text-xs text-stone-500">รวม OT {fmtMoney(i.otAmount)}</span>}
                {Number(i.bonus) > 0 && <span className="block text-xs font-medium text-emerald-700">+ โบนัส {fmtMoney(i.bonus)}</span>}
              </td>
              <td>
                {draft ? (
                  (() => {
                    const pr = otPricer(e, st);
                    const mine = linesBy.get(e.id) ?? [];
                    // OT จากคำขอในแอป = OT รวมของอัตรานั้น − OT ที่ HR ใส่เอง
                    const extra = new Map<string, { h: Decimal; a: Decimal }>();
                    for (const l of mine.filter((x) => x.kind === "ot")) {
                      const k = normRate(l.otRate ?? "1.5");
                      const cur = extra.get(k) ?? { h: new Decimal(0), a: new Decimal(0) };
                      extra.set(k, { h: cur.h.plus(new Decimal(l.qty).mul(l.unit === "d" ? (l.hoursPerDay ?? 8) : 1)), a: cur.a.plus(l.amount) });
                    }
                    const locked: LockedLine[] = (i.otDetail ?? [])
                      .map((d) => {
                        const x = extra.get(normRate(d.rate));
                        return { label: otLabel(normRate(d.rate)), hours: new Decimal(d.hours).minus(x?.h ?? 0).toFixed(2), amount: new Decimal(d.amount).minus(x?.a ?? 0).toFixed(2), adj: d.adj?.length ?? 0 };
                      })
                      .filter((l) => Number(l.hours) > 0 && Number(l.amount) > 0);
                    const days: EditorDay[] = otDays
                      .filter((d) => d.employeeId === e.id)
                      .map((d) => {
                        const rate = normRate(d.rate ?? "1.5");
                        return { id: d.id, dateText: fmtDate(d.date), label: otLabel(rate), reason: d.reason ?? "", rate, hours: Number(d.hours), normal: pr.price(rate).toString(), price: d.price ? String(Number(d.price)) : "", note: d.note ?? "" };
                      });
                    const initial: EditorLine[] = mine.map((l) => ({
                      kind: l.kind === "ot" ? "ot" : "income",
                      label: l.label,
                      otRate: l.otRate ? normRate(l.otRate) : null,
                      itemId: l.itemId,
                      unitPrice: String(Number(l.unitPrice)),
                      qty: String(Number(l.qty)),
                      unit: (["h", "d", "time", "amount"] as const).find((u) => u === l.unit) ?? "h",
                    }));
                    // ยอดรายได้อื่นแบบเดิม (ก่อนมีบรรทัด) → แสดงเป็นบรรทัด "ยอดเงิน" ไม่ให้หาย
                    if (!mine.length && Number(i.otherIncome) > 0)
                      initial.push({ kind: "income", label: i.otherIncomeNote || "รายได้อื่น", otRate: null, itemId: null, unitPrice: String(Number(i.otherIncome)), qty: "1", unit: "amount" });
                    return (
                      <PayLinesEditor
                        runId={run.id}
                        employeeId={e.id}
                        name={fullName(e)}
                        back={back}
                        ot={otOpts.map((o) => ({ rate: o.rate, label: o.label, price: pr.price(o.rate).toFixed(2), custom: pr.isCustom(o.rate) }))}
                        cats={editorCats}
                        dayHours={Number(pr.dayHours)}
                        locked={locked}
                        days={days}
                        initial={initial}
                        otherDeduction={i.otherDeduction}
                        otherDeductionNote={i.otherDeductionNote ?? ""}
                      />
                    );
                  })()
                ) : (
                  <span className="tabular-nums">
                    {(linesBy.get(e.id) ?? []).map((l) => (
                      <span key={l.id} className={`block text-xs ${l.kind === "ot" ? "text-stone-600" : "text-emerald-700"}`}>
                        {l.label}
                        {l.unit !== "amount" && ` ${Number(l.qty)} ${l.unit === "d" ? "วัน" : l.unit === "time" ? "ครั้ง" : "ชม."}`} +{fmtMoney(l.amount)}
                      </span>
                    ))}
                    {!linesBy.get(e.id)?.length && (
                      <span className="block text-emerald-700">
                        +{fmtMoney(i.otherIncome)}
                        {i.otherIncomeNote && <span className="text-xs text-stone-500"> {i.otherIncomeNote}</span>}
                      </span>
                    )}
                    <span className="block text-rose-700">
                      −{fmtMoney(i.otherDeduction)}
                      {i.otherDeductionNote && <span className="text-xs text-stone-500"> {i.otherDeductionNote}</span>}
                    </span>
                  </span>
                )}
              </td>
              <td className="tabular-nums">
                <span className="block">{fmtMoney(deduct)}</span>
                <span className="block text-xs text-stone-500">
                  ปกส. {fmtMoney(i.sso)} · ภาษี {fmtMoney(i.tax)}
                  {Number(i.bonusTax) > 0 ? ` (โบนัส ${fmtMoney(i.bonusTax)})` : ""}
                  {Number(i.lateDeduction) ? ` · สาย ${fmtMoney(i.lateDeduction)}` : ""}
                </span>
              </td>
              <td className="text-base font-semibold text-brand-900 tabular-nums">{fmtMoney(i.net)}</td>
              <td className="text-right">
                <Link
                  href={`/payroll/${run.id}/slip/${e.id}`}
                  className="inline-flex items-center gap-1 rounded-full border border-brand-200 px-3 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
                >
                  <Icon name="document" className="size-3.5" />
                  สลิป
                </Link>
              </td>
            </tr>
          );
        })}
      </Table>
      {run.status === "finalized" && (
        <p className="mt-3">
          <Badge tone="green">ปิดงวดแล้ว</Badge> <span className="text-sm text-stone-500">พนักงานดูสลิปได้ที่เมนู “สลิปเงินเดือน”</span>
        </p>
      )}
    </>
  );
}
