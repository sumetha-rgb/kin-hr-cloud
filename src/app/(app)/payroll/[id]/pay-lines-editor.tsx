"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { cn } from "@/lib/util";
import { savePayLines } from "../actions";

export type EditorOt = { rate: string; label: string; price: string; custom: boolean };
export type EditorCat = { id: number; name: string; items: Array<{ id: number; name: string; unit: Unit; price: string }> };
export type EditorLine = { kind: "ot" | "income"; label: string; otRate: string | null; itemId: number | null; unitPrice: string; qty: string; unit: Unit };
/** ยอด OT จากแอปในงวดที่คำนวณล่าสุด (สรุปในแถว) · adj = จำนวนวันที่แก้ราคา */
export type LockedLine = { label: string; hours: string; amount: string; adj: number };
/** OT ที่อนุมัติในแอป 1 วัน · normal = ราคาปกติไม่ปัดเศษ · price ว่าง = ใช้ราคาปกติ */
export type EditorDay = { id: number; dateText: string; label: string; reason: string; rate: string; hours: number; normal: string; price: string; note: string };
type Unit = "h" | "d" | "time" | "amount";

const UNIT: Record<Unit, string> = { h: "ชม.", d: "วัน", time: "ครั้ง", amount: "ยอดเงิน" };
const money = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const amountOf = (l: EditorLine, dayHours: number) =>
  l.unit === "amount" ? r2(Number(l.unitPrice) || 0) : r2((Number(l.unitPrice) || 0) * (Number(l.qty) || 0) * (l.unit === "d" ? dayHours : 1));
const priceOf = (d: EditorDay) => (d.price.trim() === "" ? Number(d.normal) : Number(d.price) || 0);
const changed = (d: EditorDay) => d.price.trim() !== "" && r2(Number(d.price) || 0) !== r2(Number(d.normal));
/** ยอด OT ทุกวัน — ปัดเศษแบบเดียวกับ otLinesAmount: ราคาปกติรวมชั่วโมงต่ออัตราก่อน วันที่แก้ราคาปัดทีละวัน */
function daysTotal(days: EditorDay[]) {
  const byRate = new Map<string, number>();
  let sum = 0;
  for (const d of days) {
    if (changed(d)) sum += r2(priceOf(d) * d.hours);
    else byRate.set(d.rate, (byRate.get(d.rate) ?? 0) + d.hours);
  }
  for (const [rate, hours] of byRate) sum += r2(Number(days.find((d) => d.rate === rate)!.normal) * hours);
  return r2(sum);
}
const inputCls = "w-full min-w-0 rounded-lg border border-brand-200 bg-white px-2 py-1.5 text-sm focus:border-brand-400 focus:outline-none disabled:bg-stone-50 disabled:text-stone-500";

/** ใส่ OT / รายได้เพิ่ม ทีละบรรทัด (ราคา × จำนวน ชม./วัน/ครั้ง) และรายหักอื่น ของพนักงาน 1 คนในงวด */
export function PayLinesEditor(p: {
  runId: number;
  employeeId: number;
  name: string;
  /** ตัวกรองของหน้า (q, dept) — บันทึกแล้วกลับมาหน้าเดิมที่กรองไว้ */
  back?: string;
  ot: EditorOt[];
  cats: EditorCat[];
  dayHours: number;
  locked: LockedLine[];
  days: EditorDay[];
  initial: EditorLine[];
  otherDeduction: string;
  otherDeductionNote: string;
}) {
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<EditorLine[]>(p.initial);
  const [days, setDays] = useState<EditorDay[]>(p.days);
  const [ded, setDed] = useState(Number(p.otherDeduction) ? p.otherDeduction : "");
  const [dedNote, setDedNote] = useState(p.otherDeductionNote);
  const [focusLast, setFocusLast] = useState(false);

  // หลังบันทึก หน้าโหลดข้อมูลใหม่ (props ใหม่) → ปิดหน้าต่าง ใช้ค่าที่บันทึกแล้ว
  useEffect(() => {
    setOpen(false);
    setLines(p.initial);
    setDays(p.days);
    setDed(Number(p.otherDeduction) ? p.otherDeduction : "");
    setDedNote(p.otherDeductionNote);
  }, [p.initial, p.days, p.otherDeduction, p.otherDeductionNote]);
  function cancel() {
    setOpen(false);
    setLines(p.initial);
    setDays(p.days);
    setDed(Number(p.otherDeduction) ? p.otherDeduction : "");
    setDedNote(p.otherDeductionNote);
  }

  const setDay = (i: number, patch: Partial<EditorDay>) => setDays((xs) => xs.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const total = useMemo(() => lines.reduce((a, l) => a + amountOf(l, p.dayHours), 0) + daysTotal(days), [lines, p.dayHours, days]);

  function add(key: string) {
    let l: EditorLine | null = null;
    if (key.startsWith("ot:")) {
      const o = p.ot.find((x) => x.rate === key.slice(3));
      if (o) l = { kind: "ot", label: o.label, otRate: o.rate, itemId: null, unitPrice: o.price, qty: "", unit: "h" };
    } else if (key.startsWith("item:")) {
      const it = p.cats.flatMap((c) => c.items).find((x) => x.id === Number(key.slice(5)));
      if (it) l = { kind: "income", label: it.name, otRate: null, itemId: it.id, unitPrice: Number(it.price) ? String(Number(it.price)) : "", qty: "", unit: it.unit };
    } else if (key === "custom") l = { kind: "income", label: "", otRate: null, itemId: null, unitPrice: "", qty: "", unit: "h" };
    else if (key === "amount") l = { kind: "income", label: "", otRate: null, itemId: null, unitPrice: "", qty: "1", unit: "amount" };
    if (!l) return;
    setLines((xs) => [...xs, l]);
    setFocusLast(true);
    setOpen(true);
  }
  const set = (i: number, patch: Partial<EditorLine>) => setLines((xs) => xs.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const picker = (
    <select
      value=""
      onChange={(e) => add(e.target.value)}
      aria-label="เพิ่มรายได้หรือ OT"
      className="min-h-10 w-full rounded-xl border border-brand-200 bg-white px-3 py-2 text-[15px] font-medium text-brand-800 focus:border-brand-400 focus:outline-none"
    >
      <option value="">+ เพิ่มรายได้ / OT …</option>
      {p.ot.length > 0 && (
        <optgroup label="OT (ราคาของคนนี้)">
          {p.ot.map((o) => (
            <option key={o.rate} value={`ot:${o.rate}`}>
              {o.label} · {money(Number(o.price))}/ชม.{o.custom ? " (ตั้งเอง)" : ""}
            </option>
          ))}
        </optgroup>
      )}
      {p.cats.map((c) => (
        <optgroup key={c.id} label={c.name}>
          {c.items.map((it) => (
            <option key={it.id} value={`item:${it.id}`}>
              {it.name}
              {it.unit === "amount" ? (Number(it.price) ? ` · ${money(Number(it.price))}` : "") : ` · ${money(Number(it.price))}/${UNIT[it.unit]}`}
            </option>
          ))}
        </optgroup>
      ))}
      <optgroup label="อื่น ๆ">
        <option value="custom">ระบุเอง (ใส่ราคาต่อหน่วย)</option>
        <option value="amount">ยอดเงิน (พิมพ์ยอดเอง)</option>
      </optgroup>
    </select>
  );

  const saved = p.initial;
  const savedDed = Number(p.otherDeduction);

  return (
    <div className="ml-auto w-full max-w-80 space-y-1.5 md:ml-0">
      {/* สรุปในแถว */}
      {(p.locked.length > 0 || saved.length > 0 || savedDed > 0) && (
        <button type="button" onClick={() => setOpen(true)} className="block w-full rounded-lg px-1 py-0.5 text-left text-[13px] hover:bg-brand-50" title="แก้ไขรายการ">
          {p.locked.map((l, i) => (
            <span key={`k${i}`} className="flex justify-between gap-2 text-stone-500">
              <span className="min-w-0">
                <span className="block truncate">{l.label} · {Number(l.hours)} ชม. (แอป)</span>
                {l.adj > 0 && <span className="block text-xs text-amber-800">แก้ราคาเฉพาะวัน {l.adj} วัน</span>}
              </span>
              <span className="tabular-nums">{money(Number(l.amount))}</span>
            </span>
          ))}
          {saved.map((l, i) => (
            <span key={i} className="flex justify-between gap-2 text-emerald-700">
              <span className="truncate">
                {l.label}
                {l.unit !== "amount" && ` · ${Number(l.qty)} ${UNIT[l.unit]}`}
              </span>
              <span className="tabular-nums">+{money(amountOf(l, p.dayHours))}</span>
            </span>
          ))}
          {savedDed > 0 && (
            <span className="flex justify-between gap-2 text-rose-700">
              <span className="truncate">{p.otherDeductionNote || "รายหักอื่น"}</span>
              <span className="tabular-nums">−{money(savedDed)}</span>
            </span>
          )}
        </button>
      )}
      <div className="flex gap-1.5">
        {picker}
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="แก้ไขรายการ"
          aria-label="แก้ไขรายการ"
          className="flex min-h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-800 hover:bg-brand-200"
        >
          <Icon name="pencil" className="size-[18px]" />
        </button>
      </div>

      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-brand-900/45 backdrop-blur-[2px] sm:items-center sm:p-6" onClick={cancel}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`OT และรายได้เพิ่ม ${p.name}`}
              onClick={(e) => e.stopPropagation()}
              className="animate-in max-h-[92dvh] w-full overflow-y-auto rounded-t-[28px] bg-white pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-lift sm:max-w-2xl sm:rounded-[28px]"
            >
              <form action={savePayLines}>
                <input type="hidden" name="runId" value={p.runId} />
                <input type="hidden" name="employeeId" value={p.employeeId} />
                <input type="hidden" name="back" value={p.back ?? ""} />
                <input type="hidden" name="lines" value={JSON.stringify(lines)} />
                <input type="hidden" name="otDays" value={JSON.stringify(days.map((d) => ({ id: d.id, price: d.price, note: d.note })))} />
                <div className="sticky top-0 z-10 flex items-center justify-between bg-white/95 px-5 pt-4 pb-3 backdrop-blur">
                  <div>
                    <h2 className="text-lg font-semibold text-brand-900">OT / รายได้เพิ่ม / รายหัก</h2>
                    <p className="text-sm text-stone-500">
                      {p.name} · 1 วัน = {p.dayHours} ชม.
                    </p>
                  </div>
                  <button type="button" onClick={cancel} className="rounded-full px-3 py-1 text-sm text-stone-500 hover:bg-stone-100">
                    ปิด
                  </button>
                </div>

                <div className="space-y-2 px-5">
                  <div className="hidden grid-cols-[1fr_88px_12px_64px_76px_12px_88px_28px] gap-1.5 px-0.5 text-xs text-stone-500 sm:grid">
                    <span>รายการ</span>
                    <span className="text-right">ราคา/หน่วย</span>
                    <span />
                    <span className="text-right">จำนวน</span>
                    <span>หน่วย</span>
                    <span />
                    <span className="text-right">เป็นเงิน</span>
                    <span />
                  </div>

                  {days.length > 0 && (
                    <fieldset className="rounded-xl bg-stone-50 px-2 py-2">
                      <legend className="sr-only">OT ที่อนุมัติในแอป แยกตามวัน</legend>
                      <p className="px-0.5 pb-1 text-xs text-stone-500">
                        <b className="font-medium text-stone-700">OT ที่อนุมัติในแอป</b> · แก้ราคาวันไหน เปลี่ยนเฉพาะวันนั้น
                      </p>
                      <ul className="divide-y divide-stone-200">
                        {days.map((d, i) => {
                          const on = changed(d);
                          return (
                            <li key={d.id} className="py-2">
                              <div className="grid grid-cols-[88px_12px_1fr_12px_88px] items-center gap-1.5 text-sm sm:grid-cols-[1fr_88px_12px_64px_76px_12px_88px_28px]">
                                <span className="col-span-5 min-w-0 sm:col-span-1">
                                  <span className="block font-medium text-brand-900">{d.dateText}</span>
                                  <span className="block truncate text-xs text-stone-500" title={d.reason}>
                                    {d.label}
                                    {d.reason && ` · ${d.reason}`}
                                  </span>
                                </span>
                                <input
                                  value={d.price}
                                  onChange={(e) => setDay(i, { price: e.target.value })}
                                  type="number"
                                  inputMode="decimal"
                                  step="0.01"
                                  min={0.01}
                                  max={100000}
                                  placeholder={money(Number(d.normal))}
                                  aria-label={`ราคา OT ต่อชั่วโมง วันที่ ${d.dateText}`}
                                  className={cn(inputCls, "text-right tabular-nums", on && "border-amber-400! bg-amber-50! font-semibold text-amber-900")}
                                />
                                <span className="text-center text-stone-400">×</span>
                                <span className="text-right tabular-nums">
                                  {d.hours} <span className="sm:hidden">ชม.</span>
                                </span>
                                <span className="hidden sm:block">ชม.</span>
                                <span className="text-center text-stone-400">=</span>
                                <span className="text-right font-medium text-brand-900 tabular-nums">{money(r2(priceOf(d) * d.hours))}</span>
                              </div>
                              {on && (
                                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                                  <input
                                    value={d.note}
                                    onChange={(e) => setDay(i, { note: e.target.value })}
                                    required
                                    maxLength={200}
                                    placeholder="เหตุผลที่แก้ราคา เช่น คนไข้เพิ่ม งานเยอะกว่าปกติ"
                                    aria-label={`เหตุผลที่แก้ราคา วันที่ ${d.dateText}`}
                                    className={cn(inputCls, "min-w-48 flex-1")}
                                  />
                                  <button type="button" onClick={() => setDay(i, { price: "", note: "" })} className="text-xs font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">
                                    ใช้ราคาปกติ {money(Number(d.normal))}
                                  </button>
                                  {priceOf(d) < Number(d.normal) && <span className="basis-full text-xs text-rose-700">ราคานี้ต่ำกว่าราคาปกติของพนักงาน</span>}
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </fieldset>
                  )}

                  {lines.map((l, i) => {
                    const amt = amountOf(l, p.dayHours);
                    const last = i === lines.length - 1 && focusLast;
                    const units: Unit[] = l.kind === "ot" ? ["h", "d"] : ["h", "d", "time"];
                    return (
                      <div key={i} className={cn("rounded-xl border px-2 py-2", l.kind === "ot" ? "border-brand-200 bg-brand-50/40" : "border-emerald-200 bg-emerald-50/30")}>
                        <div className="grid grid-cols-[1fr_28px] items-center gap-1.5 sm:grid-cols-[1fr_88px_12px_64px_76px_12px_88px_28px]">
                          <input
                            value={l.label}
                            onChange={(e) => set(i, { label: e.target.value })}
                            maxLength={100}
                            placeholder="ชื่อรายการ"
                            aria-label="ชื่อรายการ"
                            autoFocus={last && !l.label}
                            className={cn(inputCls, "sm:col-span-1")}
                          />
                          <button
                            type="button"
                            onClick={() => setLines((xs) => xs.filter((_, j) => j !== i))}
                            className="rounded-lg py-1 text-lg leading-none text-stone-400 hover:bg-rose-50 hover:text-rose-600 sm:order-last"
                            title="ลบบรรทัดนี้"
                            aria-label="ลบบรรทัดนี้"
                          >
                            ×
                          </button>
                          {l.unit === "amount" ? (
                            <>
                              <span className="col-span-2 text-xs text-stone-500 sm:col-span-5 sm:text-right">พิมพ์ยอดเงินเอง</span>
                              <input
                                value={l.unitPrice}
                                onChange={(e) => set(i, { unitPrice: e.target.value })}
                                type="number"
                                step="0.01"
                                min={0}
                                placeholder="0.00"
                                aria-label="ยอดเงิน"
                                autoFocus={last && !!l.label}
                                className={cn(inputCls, "col-span-2 text-right tabular-nums sm:col-span-1")}
                              />
                            </>
                          ) : (
                            <div className="col-span-2 grid grid-cols-[1fr_12px_64px_76px_12px_88px] items-center gap-1.5 sm:contents">
                              <input
                                value={l.unitPrice}
                                onChange={(e) => set(i, { unitPrice: e.target.value })}
                                type="number"
                                step="0.01"
                                min={0}
                                placeholder="ราคา"
                                aria-label={`ราคาต่อ${UNIT[l.unit]}`}
                                className={cn(inputCls, "text-right tabular-nums")}
                              />
                              <span className="text-center text-stone-400">×</span>
                              <input
                                value={l.qty}
                                onChange={(e) => set(i, { qty: e.target.value })}
                                type="number"
                                step="0.25"
                                min={0}
                                placeholder="0"
                                aria-label="จำนวน"
                                autoFocus={last && !!l.label}
                                className={cn(inputCls, "text-right tabular-nums")}
                              />
                              <select value={l.unit} onChange={(e) => set(i, { unit: e.target.value as Unit })} aria-label="หน่วย" className={inputCls}>
                                {units.map((u) => (
                                  <option key={u} value={u}>
                                    {UNIT[u]}
                                  </option>
                                ))}
                              </select>
                              <span className="text-center text-stone-400">=</span>
                              <span className="text-right font-medium text-brand-900 tabular-nums">{money(amt)}</span>
                            </div>
                          )}
                        </div>
                        {l.unit === "d" && Number(l.qty) > 0 && (
                          <p className="mt-1 text-xs text-stone-500">
                            {Number(l.qty)} วัน × {p.dayHours} ชม. = {r2(Number(l.qty) * p.dayHours)} ชม. × {money(Number(l.unitPrice) || 0)} บาท
                          </p>
                        )}
                      </div>
                    );
                  })}

                  <div className="max-w-96">{picker}</div>
                  {days.length === 0 && lines.length === 0 && <p className="text-sm text-stone-400">ยังไม่มีรายการ เลือกจากช่องด้านบน</p>}

                  <div className="flex items-center justify-between border-t border-brand-100 pt-2 text-sm">
                    <span className="text-stone-600">รวม OT + รายได้เพิ่ม</span>
                    <span className="text-base font-semibold text-emerald-700 tabular-nums">{money(total)} บาท</span>
                  </div>

                  <div className="grid grid-cols-[120px_1fr] items-center gap-1.5 pt-1">
                    <input
                      name="otherDeduction"
                      value={ded}
                      onChange={(e) => setDed(e.target.value)}
                      type="number"
                      step="0.01"
                      min={0}
                      placeholder="− รายหัก"
                      aria-label="รายหักอื่น"
                      className={cn(inputCls, "text-right text-rose-700 tabular-nums")}
                    />
                    <input
                      name="otherDeductionNote"
                      value={dedNote}
                      onChange={(e) => setDedNote(e.target.value)}
                      maxLength={100}
                      placeholder="หมายเหตุรายหัก (แสดงในสลิป)"
                      aria-label="หมายเหตุรายหักอื่น"
                      className={inputCls}
                    />
                  </div>
                  <p className="text-xs text-stone-500">
                    OT คิดภาษีแต่ไม่คิดประกันสังคม · บรรทัดที่ยังไม่ใส่จำนวนจะไม่ถูกบันทึก
                  </p>
                </div>

                <div className="mt-4 flex justify-end gap-2 px-5">
                  <button type="button" onClick={cancel} className="rounded-full px-4 py-2 text-sm text-stone-600 hover:bg-stone-100">
                    ยกเลิก
                  </button>
                  <SubmitButton>บันทึกและคำนวณใหม่</SubmitButton>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
