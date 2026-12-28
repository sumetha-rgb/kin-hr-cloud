"use client";

import { useState } from "react";
import { DateInput, thaiDateLabel } from "@/components/date-time-input";
import { Icon } from "@/components/icons";
import { Field, Input } from "@/components/ui";

/** วันของพนักงาน: off = วันหยุด/ไม่มีเวร · start–end = เวลางานของวันนั้น */
export type OtDay = { off: boolean; start?: string; end?: string };

/** "17:00" + 2.5 ชม. = "19:30" (ข้ามคืน = เวลาของวันถัดไป) */
function plusHours(time: string, hours: number) {
  const [h, m] = time.split(":").map(Number);
  const t = h * 60 + m + Math.round(hours * 60);
  return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}${t >= 1440 ? " ของวันถัดไป" : ""}`;
}

/** ช่องวันที่ + ชั่วโมง OT พร้อมคำอธิบายที่เปลี่ยนตามวันที่เลือก (วันทำงาน / วันหยุด) — ไม่แสดงอัตราและจำนวนเงิน */
export function OtFields({ today, days }: { today: string; days: Record<string, OtDay> }) {
  const [date, setDate] = useState(today);
  const [raw, setRaw] = useState("");
  const day = days[date];
  const n = Number(raw);
  const hours = n >= 0.5 && n <= 16 ? n : 0;
  // เวรข้ามคืนเลิกงานเช้าวันถัดไป — ไม่คำนวณเวลาให้ บอกแค่หลังเลิกงาน
  const end = day && !day.off && day.start && day.end && day.end > day.start ? day.end : null;

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="ทำ OT วันที่">
          <DateInput name="otDate" required defaultValue={today} onChange={setDate} near />
        </Field>
        <Field label="ทำ OT กี่ชั่วโมง">
          <Input type="number" inputMode="decimal" name="otHours" step="0.5" min={0.5} max={16} required value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="เช่น 2 (ครึ่งชั่วโมง = 0.5)" />
        </Field>
      </div>
      <div aria-live="polite" className="rounded-2xl border border-brand-200 bg-brand-50/70 p-4 text-[15px] text-brand-900 sm:text-sm">
        {!day ? (
          <>
            <p className="font-semibold">กรอกเฉพาะชั่วโมงที่ทำเกินเวลางาน</p>
            <p className="mt-1 text-stone-700">ถ้าวันนั้นเป็นวันหยุดของคุณ กรอกชั่วโมงที่มาทำทั้งหมด หักเวลาพักออก</p>
          </>
        ) : day.off ? (
          <>
            <p className="font-semibold">{thaiDateLabel(date)} เป็นวันหยุดของคุณ</p>
            <p className="mt-1 text-stone-700">กรอกชั่วโมงที่มาทำทั้งหมด หักเวลาพักออก</p>
            <p className="mt-1 text-stone-700">เช่น มาทำ 09:00–18:00 พัก 1 ชั่วโมง ให้กรอก 8</p>
          </>
        ) : (
          <>
            <p className="font-semibold">
              {thaiDateLabel(date)} คุณทำงาน {day.start}–{day.end}
            </p>
            <p className="mt-1 text-stone-700">กรอกเฉพาะเวลาที่ทำเพิ่มนอกช่วงนี้ ไม่ต้องรวมเวลางานปกติและพักเที่ยง</p>
            {end && !hours && (
              <p className="mt-1 text-stone-700">
                เช่น เลิกงาน {end} อยู่ต่อถึง {plusHours(end, 2)} ให้กรอก 2
              </p>
            )}
          </>
        )}
        {hours > 0 && (
          <p className="mt-2.5 flex items-start gap-2 border-t border-brand-200 pt-2.5 font-medium">
            <Icon name="checkCircle" className="mt-0.5 size-4 text-emerald-700" />
            <span>
              คุณขอ OT {hours} ชั่วโมง{end && ` เท่ากับอยู่ต่อหลังเลิกงาน ${end} ถึง ${plusHours(end, hours)}`}
            </span>
          </p>
        )}
      </div>
    </>
  );
}
