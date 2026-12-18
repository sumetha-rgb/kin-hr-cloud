"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";

const fmt = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ประมาณค่า OT = ราคาต่อชั่วโมงของอัตราที่เลือก × ชั่วโมง (ค่าจริงคิดตอนคำนวณเงินเดือน) */
export function OtEstimate({ prices }: { prices: Record<string, number> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState({ hours: 0, rate: 0 });
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const read = () => {
      const fd = new FormData(form);
      setV({ hours: Number(fd.get("otHours")) || 0, rate: Number(fd.get("otRate")) || 0 });
    };
    read();
    form.addEventListener("input", read);
    form.addEventListener("change", read);
    return () => {
      form.removeEventListener("input", read);
      form.removeEventListener("change", read);
    };
  }, []);
  const price = prices[v.rate.toFixed(1)] ?? 0;
  const amount = Math.round(price * v.hours * 100) / 100;
  return (
    <div ref={ref} className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm">
      <Icon name="money" className="mt-0.5 size-4 shrink-0 text-emerald-700" />
      <div className="leading-relaxed">
        <p className="font-medium text-emerald-800">
          ได้ค่า OT ประมาณ <span className="text-base font-semibold tabular-nums">{fmt(amount)}</span> บาท
        </p>
        <p className="text-xs text-emerald-700">
          OT {v.rate} เท่า ชั่วโมงละ {fmt(price)} × {v.hours} ชม. · จ่ายพร้อมเงินเดือนหลังหัวหน้าและฝ่ายบุคคลอนุมัติ
        </p>
      </div>
    </div>
  );
}
