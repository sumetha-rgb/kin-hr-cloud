"use client";

import { useEffect, useRef, useState } from "react";
import { cn, fmtMoney } from "@/lib/util";

/**
 * ราคา OT ของคนนี้ — ใส่ราคาต่อชั่วโมงแยกตามช่วงที่ทำ OT แล้วเห็นผลทันที:
 * ใช้ราคาไหน (ที่ใส่ / อัตโนมัติจากเงินเดือน) และถ้าทำ N ชม. หรือ 1 วัน ได้เงินเท่าไหร่
 * ค่าจ้างต่อชั่วโมงอัตโนมัติคิดสดจากช่อง "ประเภทการจ่าย" และ "เงินเดือน/ค่าแรง" ในฟอร์มเดียวกัน
 */
export function OtPriceCard({
  rates,
  custom,
  dayHours,
  companyHoursPerDay,
  divisorDays,
  payType: payType0,
  baseSalary: base0,
}: {
  rates: Array<{ rate: string; label: string }>;
  custom: Record<string, string>;
  dayHours: string;
  companyHoursPerDay: number;
  divisorDays: number;
  payType: "monthly" | "daily";
  baseSalary: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(rates.map((r) => [r.rate, custom[r.rate] ? String(Number(custom[r.rate])) : ""])));
  const [dh, setDh] = useState(dayHours);
  const [hours, setHours] = useState("2");
  const [pay, setPay] = useState({ type: payType0, base: base0 });

  // อ่านประเภทการจ่าย/เงินเดือนจากฟอร์มเดียวกัน (แก้เงินเดือนแล้วราคาอัตโนมัติเปลี่ยนตามทันที)
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const read = () => {
      const t = (form.elements.namedItem("payType") as HTMLSelectElement | null)?.value;
      const b = (form.elements.namedItem("baseSalary") as HTMLInputElement | null)?.value;
      setPay((p) => ({ type: t === "daily" || t === "monthly" ? t : p.type, base: b ?? p.base }));
    };
    read();
    form.addEventListener("input", read);
    form.addEventListener("change", read);
    return () => {
      form.removeEventListener("input", read);
      form.removeEventListener("change", read);
    };
  }, []);

  const base = Number(pay.base) || 0;
  const hpd = companyHoursPerDay || 8;
  const hourly = pay.type === "monthly" ? base / (divisorDays || 30) / hpd : base / hpd;
  const dayH = Number(dh) > 0 ? Number(dh) : hpd;
  const h = Number(hours) > 0 ? Number(hours) : 0;
  const money = (n: number) => fmtMoney(n.toFixed(2));

  return (
    <div ref={ref}>
      <div className="mb-4 rounded-2xl bg-brand-50/70 p-3.5 text-sm text-brand-900">
        <p>
          <b>ใส่แค่ราคาบาทต่อชั่วโมง</b> — ไม่ต้องเลือกว่ากี่เท่า พนักงานเลือกเองตอนขอ OT ว่าทำช่วงไหน แล้วระบบใช้ราคาของช่วงนั้น
        </p>
        <p className="mt-1 text-brand-700">
          เว้นว่าง = คิดอัตโนมัติจากเงินเดือน (ค่าจ้างต่อชม. {base > 0 ? <b>{money(hourly)} บาท</b> : "— ใส่เงินเดือนก่อน"} × จำนวนเท่า) · ใส่ตัวเลข = ใช้ราคานี้กับคนนี้คนเดียว
        </p>
        <label className="mt-3 flex flex-wrap items-center gap-2">
          <span>ดูตัวอย่าง: ถ้าทำ OT</span>
          <input value={hours} onChange={(e) => setHours(e.target.value)} type="number" min={0.5} step={0.5} max={24} className="w-20 rounded-lg border border-brand-200 bg-white px-2 py-1 text-center" />
          <span>ชั่วโมง จะได้เงินเท่าไหร่ (ดูในกล่องใต้แต่ละช่อง)</span>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {rates.map((o) => {
          const typed = Number(vals[o.rate]) > 0 ? Number(vals[o.rate]) : null;
          const auto = hourly * Number(o.rate);
          const price = typed ?? auto;
          const diff = typed != null && base > 0 ? typed - auto : null;
          return (
            <div key={o.rate} className="flex flex-col">
              <label className="block">
                <span className="block text-sm font-semibold text-brand-900">{o.label}</span>
                <span className="mb-1 block text-xs text-stone-500">กฎหมายกำหนด {Number(o.rate)} เท่า</span>
                <span className="relative block">
                  <input
                    name={`otPrice_${o.rate}`}
                    type="number"
                    step="0.01"
                    min={0}
                    value={vals[o.rate]}
                    onChange={(e) => setVals((v) => ({ ...v, [o.rate]: e.target.value }))}
                    placeholder={base > 0 ? `อัตโนมัติ ${money(auto)}` : "อัตโนมัติ"}
                    className="min-h-10 w-full rounded-xl border border-brand-200 bg-brand-50/40 py-2 pr-16 pl-3.5 text-sm text-brand-900 outline-none placeholder:text-stone-400 focus:border-brand-400 focus:bg-white focus:ring-4 focus:ring-brand-100"
                  />
                  <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-stone-400">บาท/ชม.</span>
                </span>
              </label>
              {/* ผลลัพธ์ */}
              <div className={cn("mt-2 flex-1 rounded-xl px-3 py-2 text-xs leading-relaxed", typed != null ? "bg-amber-50 text-amber-900 ring-1 ring-amber-200" : "bg-stone-50 text-stone-600")}>
                {price > 0 ? (
                  <>
                    <span className="block">
                      ใช้ <b className="text-sm">{money(price)}</b> บาท/ชม. {typed != null ? "(ราคาที่ใส่)" : "(อัตโนมัติ)"}
                    </span>
                    {h > 0 && (
                      <span className="block">
                        ทำ {h} ชม. ได้ <b>{money(price * h)}</b> บาท
                      </span>
                    )}
                    <span className="block">
                      ทำ 1 วัน ({dayH} ชม.) ได้ <b>{money(price * dayH)}</b> บาท
                    </span>
                    {diff != null && Math.abs(diff) >= 0.005 && (
                      <span className="block">
                        {diff > 0 ? "มากกว่า" : "น้อยกว่า"}อัตโนมัติ ({money(auto)}) {money(Math.abs(diff))} บาท/ชม.
                      </span>
                    )}
                  </>
                ) : (
                  "ใส่เงินเดือน/ค่าแรงก่อน ระบบถึงคิดราคาอัตโนมัติได้ — หรือใส่ราคาเองในช่องนี้"
                )}
              </div>
            </div>
          );
        })}
        <label className="block">
          <span className="block text-sm font-semibold text-brand-900">ชั่วโมงต่อ 1 วัน</span>
          <span className="mb-1 block text-xs text-stone-500">ใช้ตอน HR ใส่ OT เป็นวัน</span>
          <input
            name="otDayHours"
            type="number"
            step="0.5"
            min={1}
            max={24}
            value={dh}
            onChange={(e) => setDh(e.target.value)}
            placeholder={String(hpd)}
            className="min-h-10 w-full rounded-xl border border-brand-200 bg-brand-50/40 px-3.5 py-2 text-sm text-brand-900 outline-none placeholder:text-stone-400 focus:border-brand-400 focus:bg-white focus:ring-4 focus:ring-brand-100"
          />
          <span className="mt-1 block text-xs text-stone-500">เว้นว่าง = ตามบริษัท {hpd} ชม.</span>
        </label>
      </div>
    </div>
  );
}
