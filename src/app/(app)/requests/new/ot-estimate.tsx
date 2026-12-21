"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { OT_RATE_TEXT, otSplit, type OtDayKind } from "@/lib/ot";

const fmt = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * อัตรา OT ที่ระบบเลือกให้จากวันที่ + ประมาณค่า OT (ค่าจริงคิดตอนคำนวณเงินเดือน)
 * dayKinds = วันทำงาน/วันหยุดของพนักงานคนนี้ (วันที่อยู่นอกช่วงที่โหลดมา ระบบจะตัดสินตอนส่งคำขอ)
 */
export function OtEstimate({
  prices,
  dayKinds,
  payType,
  dayHours,
}: {
  prices: Record<string, number>;
  dayKinds: Record<string, OtDayKind>;
  payType: "monthly" | "daily";
  dayHours: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState({ hours: 0, date: "" });
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const read = () => {
      const fd = new FormData(form);
      setV({ hours: Number(fd.get("otHours")) || 0, date: String(fd.get("otDate") ?? "") });
    };
    read();
    form.addEventListener("input", read);
    form.addEventListener("change", read);
    return () => {
      form.removeEventListener("input", read);
      form.removeEventListener("change", read);
    };
  }, []);
  const kind = dayKinds[v.date];
  const lines = kind ? otSplit(kind, v.hours, payType, dayHours) : [];
  const amount = lines.reduce((a, l) => a + Math.round((prices[l.rate] ?? 0) * l.hours * 100) / 100, 0);
  const priced = lines.length > 0 && lines.every((l) => (prices[l.rate] ?? 0) > 0);

  return (
    <div ref={ref} className="space-y-2">
      <p className="text-xs text-stone-500">
        กรอกเฉพาะชั่วโมงที่ทำเกินเวลางาน ไม่รวมพักเที่ยง เช่น กะ 08:00–17:00 แล้วอยู่ต่อถึง 19:00 = 2 ชม. · ถ้ามาทำในวันหยุด กรอกชั่วโมงที่ทำจริงทั้งหมด
      </p>
      {kind ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm">
          <Icon name="money" className="mt-0.5 size-4 shrink-0 text-emerald-700" />
          <div className="space-y-0.5 leading-relaxed">
            <p className="font-medium text-emerald-800">
              {kind === "work" ? "วันนี้เป็นวันทำงานของคุณ" : "วันนี้เป็นวันหยุดของคุณ"}
              {priced && (
                <>
                  {" "}
                  · ได้ค่า OT ประมาณ <span className="text-base font-semibold tabular-nums">{fmt(amount)}</span> บาท
                </>
              )}
            </p>
            {lines.map((l) => (
              <p key={l.rate} className="text-xs text-emerald-700">
                {OT_RATE_TEXT[l.rate]} {l.hours} ชม. × {Number(l.rate)} เท่า
                {(prices[l.rate] ?? 0) > 0 && ` (ชั่วโมงละ ${fmt(prices[l.rate])})`}
              </p>
            ))}
            <p className="text-xs text-emerald-700">ระบบเลือกอัตราให้ตามวันทำงาน/วันหยุดในตารางเวร · จ่ายพร้อมเงินเดือนหลังหัวหน้าและฝ่ายบุคคลอนุมัติ</p>
          </div>
        </div>
      ) : (
        v.date && <p className="text-xs text-stone-500">ระบบจะเลือกอัตรา OT ให้ตามวันทำงาน/วันหยุดของคุณตอนส่งคำขอ</p>
      )}
    </div>
  );
}
