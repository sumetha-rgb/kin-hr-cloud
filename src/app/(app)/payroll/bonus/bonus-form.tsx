"use client";

import { useMemo, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Card, Field, Input, Select } from "@/components/ui";
import { estimateBonusTax } from "@/lib/payroll";
import { fmtDate } from "@/lib/time";
import { cn, fmtMoney } from "@/lib/util";
import { saveBonuses } from "../actions";

export type BonusRow = {
  id: number;
  code: string;
  name: string;
  dept: string;
  startDate: string;
  payType: "monthly" | "daily";
  base: number;
  bonus: number;
  bonusTax: number;
  otherIncome: number;
  basis: { annual: string; sso: string; extra: string } | null;
};

type Method = "months" | "percent" | "fixed";

/** อายุงานในปีที่จ่าย (เดือน, นับเดือนที่เริ่มงานเป็น 1 เดือน) */
function monthsInYear(startDate: string, year: number) {
  const y = Number(startDate.slice(0, 4));
  if (y < year) return 12;
  if (y > year) return 0;
  return 13 - Number(startDate.slice(5, 7));
}

function tenure(startDate: string, year: number) {
  const months = (year - Number(startDate.slice(0, 4))) * 12 + (12 - Number(startDate.slice(5, 7)));
  if (months < 12) return `${Math.max(months, 0)} เดือน`;
  return `${Math.floor(months / 12)} ปี${months % 12 ? ` ${months % 12} เดือน` : ""}`;
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700">
      <span className="flex size-5 items-center justify-center rounded-full bg-brand-700 text-[11px] text-white">{n}</span>
      {children}
    </span>
  );
}

export function BonusForm({
  runId,
  runYear,
  rows,
  defaultNote,
  readOnly,
  divisorDays,
}: {
  runId: number;
  runYear: number;
  rows: BonusRow[];
  defaultNote: string;
  readOnly: boolean;
  divisorDays: number;
}) {
  const [amounts, setAmounts] = useState<Record<number, string>>(() => Object.fromEntries(rows.map((r) => [r.id, r.bonus ? String(r.bonus) : ""])));
  const [selected, setSelected] = useState<Set<number>>(() => new Set(rows.map((r) => r.id)));
  const [dept, setDept] = useState("");
  const [method, setMethod] = useState<Method>("months");
  const [value, setValue] = useState("1");
  const [prorate, setProrate] = useState(true);
  const [round, setRound] = useState("1");

  const depts = useMemo(() => [...new Set(rows.map((r) => r.dept).filter(Boolean))].sort((a, b) => Number(a.startsWith("ตัวอย่าง")) - Number(b.startsWith("ตัวอย่าง")) || (a < b ? -1 : 1)), [rows]);
  const shown = rows.filter((r) => !dept || r.dept === dept);
  const targets = shown.filter((r) => selected.has(r.id));
  const monthly = (r: BonusRow) => (r.payType === "monthly" ? r.base : r.base * divisorDays);
  const amt = (r: BonusRow) => Number(amounts[r.id]) || 0;
  /** ภาษีโบนัส: ยอดที่บันทึกแล้วใช้ค่าจากระบบ · ยอดที่ยังไม่บันทึกประมาณจากฐานภาษีของงวด */
  const taxOf = (r: BonusRow, a: number) => (a === r.bonus ? r.bonusTax : r.basis ? estimateBonusTax(r.basis, r.otherIncome, a) : null);

  const calc = (r: BonusRow) => {
    const v = Number(value) || 0;
    let a = method === "months" ? monthly(r) * v : method === "percent" ? (monthly(r) * v) / 100 : v;
    if (prorate) a = (a * monthsInYear(r.startDate, runYear)) / 12;
    const step = Number(round) || 1;
    return Math.max(Math.round(a / step) * step, 0);
  };

  // ตัวอย่างตามวิธีคิดที่ตั้ง (ยังไม่ลงตาราง)
  const preview = targets.map((r) => {
    const a = calc(r);
    return { r, a, tax: r.basis ? estimateBonusTax(r.basis, r.otherIncome, a) : 0 };
  });
  const pv = {
    n: preview.filter((p) => p.a > 0).length,
    total: preview.reduce((s, p) => s + p.a, 0),
    tax: preview.reduce((s, p) => s + p.tax, 0),
    min: preview.length ? Math.min(...preview.map((p) => p.a)) : 0,
    max: preview.length ? Math.max(...preview.map((p) => p.a)) : 0,
  };
  const previewNoBasis = preview.some((p) => p.a > 0 && !p.r.basis);
  const previewMatchesTable = preview.length > 0 && preview.every((p) => amt(p.r) === p.a);

  // ยอดในตาราง (ที่จะบันทึก)
  const inTable = rows.map((r) => ({ r, a: amt(r), tax: taxOf(r, amt(r)) ?? 0 }));
  const total = inTable.reduce((s, x) => s + x.a, 0);
  const totalTax = inTable.reduce((s, x) => s + x.tax, 0);
  const count = inTable.filter((x) => x.a > 0).length;
  const changed = rows.filter((r) => amt(r) !== r.bonus).length;

  const apply = () => {
    const next = { ...amounts };
    for (const p of preview) next[p.r.id] = p.a ? String(p.a) : "";
    setAmounts(next);
  };
  const clearSel = () => {
    const next = { ...amounts };
    for (const r of targets) next[r.id] = "";
    setAmounts(next);
  };
  const resetToSaved = () => setAmounts(Object.fromEntries(rows.map((r) => [r.id, r.bonus ? String(r.bonus) : ""])));
  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.id));
  const toggleAll = () => {
    const next = new Set(selected);
    for (const r of shown) {
      if (allShownSelected) next.delete(r.id);
      else next.add(r.id);
    }
    setSelected(next);
  };
  const methodText =
    method === "months"
      ? `เงินเดือน × ${Number(value) || 0} เดือน`
      : method === "percent"
        ? `${Number(value) || 0}% ของเงินเดือน`
        : `คนละ ${fmtMoney(Number(value) || 0)} บาท`;

  return (
    <form action={saveBonuses} className="space-y-5">
      <input type="hidden" name="runId" value={runId} />
      {rows.map((r) => (
        <input key={r.id} type="hidden" name="emp" value={r.id} />
      ))}

      {!readOnly && (
        <Card title="ตั้งยอดโบนัส" subtitle="ดูตัวอย่างก่อน ยังไม่มีอะไรถูกบันทึกจนกว่าจะกดปุ่มบันทึกด้านล่างตาราง">
          <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1">
            <Step n={1}>ตั้งวิธีคิด แล้วดูตัวอย่าง</Step>
            <Step n={2}>ใส่ยอดลงตาราง แก้รายคนได้</Step>
            <Step n={3}>ตรวจแล้วกดบันทึก</Step>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="วิธีคิด">
              <Select
                value={method}
                onChange={(e) => {
                  const m = e.target.value as Method;
                  setMethod(m);
                  setValue(m === "months" ? "1" : m === "percent" ? "10" : "5000");
                }}
                options={[
                  { value: "months", label: "จำนวนเท่าของเงินเดือน" },
                  { value: "percent", label: "เปอร์เซ็นต์ของเงินเดือน" },
                  { value: "fixed", label: "จำนวนเงินเท่ากันทุกคน" },
                ]}
              />
            </Field>
            <Field label={method === "months" ? "กี่เดือน" : method === "percent" ? "กี่เปอร์เซ็นต์" : "คนละ (บาท)"}>
              <Input type="number" min={0} step={method === "months" ? 0.25 : method === "percent" ? 1 : 100} value={value} onChange={(e) => setValue(e.target.value)} />
            </Field>
            <Field label="ปัดเศษ">
              <Select
                value={round}
                onChange={(e) => setRound(e.target.value)}
                options={[
                  { value: "1", label: "เป็นบาท" },
                  { value: "10", label: "หลักสิบ" },
                  { value: "100", label: "หลักร้อย" },
                ]}
              />
            </Field>
            <Field label="หมายเหตุ (แสดงในสลิป)">
              <Input name="note" defaultValue={defaultNote} maxLength={100} />
            </Field>
          </div>
          <label className="mt-3 inline-flex items-start gap-2.5 text-sm text-brand-900">
            <input type="checkbox" checked={prorate} onChange={(e) => setProrate(e.target.checked)} className="mt-0.5 size-4 rounded border-brand-300 accent-brand-600" />
            <span>
              คิดตามสัดส่วนอายุงานปี {runYear + 543}
              <span className="block text-xs text-stone-500">คนที่เริ่มงานกลางปีได้ตามจำนวนเดือนที่ทำงาน เช่น เริ่ม ก.ค. ได้ 6/12</span>
            </span>
          </label>

          {/* ตัวอย่างก่อนใส่ลงตาราง */}
          <div className="mt-4 rounded-2xl border border-dashed border-brand-300 bg-brand-50/60 p-4">
            <p className="text-xs font-medium tracking-wide text-brand-600">ตัวอย่าง (ยังไม่บันทึก)</p>
            <p className="mt-0.5 text-sm text-brand-900">
              {methodText}
              {prorate ? " · ตามสัดส่วนอายุงาน" : ""} · ให้คนที่เลือก {targets.length} คน
              {dept ? ` (แผนก${dept})` : ""}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["โบนัสรวม", fmtMoney(pv.total), "text-emerald-700"],
                ["ภาษีโบนัส (ประมาณ)", previewNoBasis ? "คำนวณหลังบันทึก" : fmtMoney(pv.tax), previewNoBasis ? "text-stone-400 text-sm" : "text-rose-700"],
                ["หลังหักภาษี", previewNoBasis ? "-" : fmtMoney(pv.total - pv.tax), "text-brand-900"],
                ["ต่ำสุด – สูงสุด ต่อคน", pv.n ? `${fmtMoney(pv.min)} – ${fmtMoney(pv.max)}` : "-", "text-brand-900 text-sm"],
              ].map(([k, v, c]) => (
                <div key={k} className="rounded-xl bg-white px-3 py-2 ring-1 ring-brand-100">
                  <p className="text-[11px] text-stone-500">{k}</p>
                  <p className={cn("font-semibold tabular-nums", c)}>{v}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={apply}
                disabled={!targets.length || previewMatchesTable}
                className="rounded-full bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {previewMatchesTable ? "ใส่ลงตารางแล้ว" : `ใส่ยอดตัวอย่างลงตาราง (${targets.length} คน)`}
              </button>
              <button type="button" onClick={clearSel} className="rounded-full border border-brand-200 bg-white px-4 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50">
                ล้างยอดคนที่เลือก
              </button>
              {changed > 0 && (
                <button type="button" onClick={resetToSaved} className="rounded-full px-3 py-2 text-sm font-medium text-stone-500 hover:text-brand-900">
                  ยกเลิกที่แก้ กลับไปยอดที่บันทึกไว้
                </button>
              )}
            </div>
            <p className="mt-2 text-xs text-stone-500">
              ดูยอดรายคนได้ในคอลัมน์ “ตัวอย่าง” ของตาราง · ภาษีเป็นยอดประมาณจากเงินได้ทั้งปีของแต่ละคน
              {method !== "fixed" && rows.some((r) => r.payType === "daily") ? ` · พนักงานรายวันใช้ค่าแรง × ${divisorDays} วัน เป็นเงินเดือน` : ""}
            </p>
          </div>
        </Card>
      )}

      <section className="overflow-hidden rounded-3xl border border-brand-200/80 bg-white shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-2">
          <div>
            <h2 className="font-semibold text-brand-900">รายชื่อพนักงานในงวด</h2>
            {!readOnly && <p className="text-xs text-stone-500">แถวสีเหลือง = แก้แล้วแต่ยังไม่บันทึก</p>}
          </div>
          {depts.length > 1 && (
            <Select aria-label="กรองแผนก" value={dept} onChange={(e) => setDept(e.target.value)} placeholder="ทุกแผนก" options={depts.map((d) => ({ value: d, label: d }))} className="max-w-56" />
          )}
        </div>
        <table className="rtable w-full text-sm">
          <thead className="bg-brand-50/80 text-left text-xs tracking-wide text-brand-700">
            <tr>
              {!readOnly && (
                <th className="w-10 px-3 py-2.5 pl-4">
                  <input type="checkbox" aria-label="เลือกทั้งหมด" checked={allShownSelected} onChange={toggleAll} className="size-4 rounded border-brand-300 accent-brand-600" />
                </th>
              )}
              <th className="px-3 py-2.5 font-medium first:pl-4">พนักงาน</th>
              <th className="px-3 py-2.5 font-medium">อายุงาน</th>
              <th className="px-3 py-2.5 text-right font-medium">เงินเดือน</th>
              {!readOnly && <th className="px-3 py-2.5 text-right font-medium text-brand-500">ตัวอย่าง</th>}
              <th className="px-3 py-2.5 text-right font-medium">โบนัส (บาท)</th>
              <th className="px-3 py-2.5 text-right font-medium">ภาษีโบนัส</th>
              <th className="px-3 py-2.5 pr-4 text-right font-medium">หลังหักภาษี</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-brand-100 md:[&_td]:px-3 md:[&_td]:py-2.5 md:[&_td:first-child]:pl-4 md:[&_td:last-child]:pr-4">
            {rows.map((r) => {
              const a = amt(r);
              const dirty = a !== r.bonus;
              const tax = taxOf(r, a);
              const sample = selected.has(r.id) && (!dept || r.dept === dept) ? calc(r) : null;
              return (
                <tr key={r.id} className={cn(dept && r.dept !== dept && "hidden", dirty ? "bg-amber-50/70" : a > 0 && "bg-emerald-50/40")}>
                  {!readOnly && (
                    <td data-label="เลือก">
                      <input
                        type="checkbox"
                        aria-label={`เลือก ${r.name}`}
                        checked={selected.has(r.id)}
                        onChange={() => {
                          const next = new Set(selected);
                          if (next.has(r.id)) next.delete(r.id);
                          else next.add(r.id);
                          setSelected(next);
                        }}
                        className="size-4 rounded border-brand-300 accent-brand-600"
                      />
                    </td>
                  )}
                  <td data-label="พนักงาน">
                    <span className="block font-medium text-brand-900">{r.name}</span>
                    <span className="block text-xs text-stone-500">
                      {r.code}
                      {r.dept ? ` · ${r.dept}` : ""}
                    </span>
                  </td>
                  <td data-label="อายุงาน">
                    <span className="block">{tenure(r.startDate, runYear)}</span>
                    <span className="block text-xs text-stone-500">เริ่ม {fmtDate(r.startDate)}</span>
                    {prorate && !readOnly && monthsInYear(r.startDate, runYear) < 12 && (
                      <span className="block text-xs font-medium text-amber-700">คิดสัดส่วน {monthsInYear(r.startDate, runYear)}/12 ของปี</span>
                    )}
                  </td>
                  <td data-label="เงินเดือน" className="text-right tabular-nums">
                    {fmtMoney(r.base)}
                    {r.payType === "daily" && <span className="block text-xs text-stone-500">ต่อวัน</span>}
                  </td>
                  {!readOnly && (
                    <td data-label="ตัวอย่าง" className="text-right text-brand-500 tabular-nums">
                      {sample === null ? <span className="text-stone-300">-</span> : fmtMoney(sample)}
                    </td>
                  )}
                  <td data-label="โบนัส (บาท)" className="text-right">
                    {readOnly ? (
                      <span className="font-semibold text-brand-900 tabular-nums">{fmtMoney(r.bonus)}</span>
                    ) : (
                      <>
                        <input
                          name={`bonus_${r.id}`}
                          type="number"
                          min={0}
                          step="0.01"
                          inputMode="decimal"
                          value={amounts[r.id] ?? ""}
                          onChange={(e) => setAmounts({ ...amounts, [r.id]: e.target.value })}
                          placeholder="0"
                          aria-label={`โบนัสของ ${r.name}`}
                          className={cn(
                            "w-32 rounded-lg border bg-white px-2 py-1.5 text-right font-medium text-emerald-800 tabular-nums focus:border-brand-400 focus:outline-none",
                            dirty ? "border-amber-400" : "border-brand-200",
                          )}
                        />
                        {dirty && <span className="block text-[11px] text-amber-700">บันทึกไว้ {fmtMoney(r.bonus)}</span>}
                      </>
                    )}
                  </td>
                  <td data-label="ภาษีโบนัส" className="text-right tabular-nums">
                    {a > 0 ? (
                      tax === null ? (
                        <span className="text-xs text-stone-400">คำนวณหลังบันทึก</span>
                      ) : (
                        <>
                          {fmtMoney(tax)}
                          {dirty && <span className="block text-[11px] text-stone-500">ประมาณ</span>}
                        </>
                      )
                    ) : (
                      <span className="text-stone-400">-</span>
                    )}
                  </td>
                  <td data-label="หลังหักภาษี" className="text-right font-medium text-brand-900 tabular-nums">
                    {a > 0 && tax !== null ? fmtMoney(a - tax) : <span className="text-stone-400">-</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="flex flex-col gap-3 border-t border-brand-100 bg-brand-50/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-brand-900">
            <p>
              {readOnly ? "ยอดในงวดนี้" : "จะบันทึก"} <b className="tabular-nums">{count}</b> คน · โบนัสรวม <b className="text-base tabular-nums">{fmtMoney(total)}</b> บาท
            </p>
            <p className="text-xs text-stone-500">
              ภาษีโบนัส{changed ? " (ประมาณ)" : ""} {fmtMoney(totalTax)} · หลังหักภาษี {fmtMoney(total - totalTax)}
              {changed > 0 && !readOnly && <span className="ml-2 font-medium text-amber-700">แก้แล้ว {changed} คน ยังไม่บันทึก</span>}
            </p>
          </div>
          {!readOnly && (
            <SubmitButton
              confirm={`บันทึกโบนัส ${count} คน รวม ${fmtMoney(total)} บาท? ภาษีโบนัสประมาณ ${fmtMoney(totalTax)} บาท · ระบบจะคำนวณภาษีและยอดสุทธิของงวดนี้ใหม่`}
              confirmLabel="บันทึกโบนัส"
            >
              {changed ? `บันทึกโบนัส (แก้ ${changed} คน)` : "บันทึกโบนัส"}
            </SubmitButton>
          )}
        </div>
      </section>
    </form>
  );
}
