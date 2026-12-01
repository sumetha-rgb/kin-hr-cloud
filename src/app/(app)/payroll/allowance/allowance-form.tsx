"use client";

import { useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Input, Textarea } from "@/components/ui";
import { ALLOWANCE_ITEMS, computeAllowance } from "@/lib/tax-allowance";
import { fmtMoney } from "@/lib/util";
import { submitAllowance } from "./actions";

export function AllowanceForm({ year, initial, otherNote, annualIncome }: { year: number; initial: Record<string, number>; otherNote: string; annualIncome: number }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(initial).map(([k, n]) => [k, String(n)])));
  const values = Object.fromEntries(Object.entries(v).map(([k, s]) => [k, Number(s) || 0]));
  const { lines, total } = computeAllowance(values, annualIncome);
  const capped = new Map(lines.map((l) => [l.key, l]));

  return (
    <form action={submitAllowance} className="space-y-4">
      <input type="hidden" name="year" value={year} />
      <div className="divide-y divide-brand-100 rounded-2xl border border-brand-100">
        {ALLOWANCE_ITEMS.map((it) => {
          const l = capped.get(it.key);
          return (
            <label key={it.key} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="min-w-0">
                <span className="block text-[15px] font-medium text-brand-900 sm:text-sm">{it.label}</span>
                {it.hint && <span className="block text-xs text-stone-500">{it.hint}</span>}
                {l && l.allowed < l.claimed && <span className="block text-xs text-amber-700">ใช้ได้สูงสุด {fmtMoney(l.allowed)} (เกินเพดาน)</span>}
              </span>
              {it.unit === "flag" ? (
                <input
                  type="checkbox"
                  name={`item_${it.key}`}
                  value="1"
                  checked={v[it.key] === "1"}
                  onChange={(e) => setV({ ...v, [it.key]: e.target.checked ? "1" : "" })}
                  className="size-6 self-start rounded border-brand-300 accent-brand-600 sm:self-auto"
                />
              ) : (
                <span className="flex items-center gap-2 sm:w-48">
                  <Input
                    name={`item_${it.key}`}
                    type="number"
                    inputMode={it.unit === "count" ? "numeric" : "decimal"}
                    min={0}
                    max={it.maxCount}
                    step={it.unit === "count" ? 1 : 0.01}
                    value={v[it.key] ?? ""}
                    onChange={(e) => setV({ ...v, [it.key]: e.target.value })}
                    placeholder="0"
                    className="text-right"
                  />
                  <span className="w-8 shrink-0 text-xs text-stone-500">{it.unit === "count" ? "คน" : "บาท"}</span>
                </span>
              )}
            </label>
          );
        })}
      </div>
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-brand-900">หมายเหตุ / รายละเอียดเพิ่มเติม</span>
        <Textarea name="otherNote" defaultValue={otherNote} maxLength={500} placeholder="เช่น ชื่อบุตร ชื่อบริษัทประกัน รายการ “อื่น ๆ”" />
      </label>
      <div className="flex flex-col gap-3 rounded-2xl bg-brand-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-brand-900">
          ค่าลดหย่อนรวม (หลังใช้เพดาน) <b className="text-lg tabular-nums">{fmtMoney(total)}</b> บาท/ปี
        </p>
        <SubmitButton confirm={`ส่งแบบแจ้งค่าลดหย่อน รวม ${fmtMoney(total)} บาท ให้ฝ่ายบุคคลตรวจ?`} confirmLabel="ส่ง">
          ส่งให้ฝ่ายบุคคลตรวจ
        </SubmitButton>
      </div>
      <p className="text-xs text-stone-500">
        ไม่ต้องกรอกลดหย่อนส่วนตัว 60,000 และประกันสังคม — ระบบหักให้อัตโนมัติแล้ว · เตรียมหลักฐาน (เช่น ใบเสร็จเบี้ยประกัน หนังสือรับรองดอกเบี้ย สูติบัตรบุตร) ส่งฝ่ายบุคคล
      </p>
    </form>
  );
}
