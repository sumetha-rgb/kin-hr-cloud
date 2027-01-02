"use client";

import { useState } from "react";
import { DateInput } from "@/components/date-time-input";
import { Field, Select } from "@/components/ui";

/** สิทธิ์ของแต่ละปี (ปีของวันเริ่มลา) · 0 = ไม่มีสิทธิ์, null = ไม่จำกัดหรือตามปฏิทิน */
export type LeaveOption = { id: number; name: string; note?: string; years: Record<string, { quota: number | null; left: number | null; calendar: boolean }> };

/** ประเภทการลา + วันที่ · แสดงวันลาคงเหลือตามปีของวันที่เลือก (ยื่นลาข้ามปีเห็นสิทธิ์ปีใหม่) */
export function LeaveFields({ options, date, showLeft }: { options: LeaveOption[]; date: string; showLeft: boolean }) {
  const [id, setId] = useState(String(options[0]?.id ?? ""));
  const [start, setStart] = useState(date);
  const year = start.slice(0, 4);
  const label = (o: LeaveOption) => {
    const y = o.years[year];
    if (!y) return o.name;
    if (y.calendar) return `${o.name} · หยุดตามปฏิทิน`;
    if (y.quota === 0) return `${o.name} · ไม่มีสิทธิ์`;
    if (y.quota === null || y.left === null) return `${o.name} · ไม่จำกัด${o.note ? " (ระบุเหตุผล)" : ""}`;
    if (!showLeft) return `${o.name} (${y.quota} วัน/ปี)`;
    return y.left > 0 ? `${o.name} · เหลือ ${y.left} วัน` : `${o.name} · ใช้ครบแล้ว`;
  };
  const sel = options.find((o) => String(o.id) === id);
  const cur = sel?.years[year];

  return (
    <>
      <Field label="ประเภทการลา">
        <Select name="leaveTypeId" required value={id} onChange={(e) => setId(e.target.value)}
          options={options.filter((o) => !o.years[year]?.calendar || String(o.id) === id).map((o) => ({ value: o.id, label: label(o) }))} />
      </Field>
      {cur && (cur.calendar || cur.quota === 0) && (
        <p role="status" className="text-rose-700">ปี {Number(year) + 543} {cur.calendar ? "ใช้วันหยุดตามปฏิทิน" : "ไม่มีสิทธิ์ลาประเภทนี้"} กรุณาเลือกประเภทอื่น</p>
      )}
      {showLeft && !!cur?.quota && cur.left !== null && cur.left > 0 && (
        <p className="-mt-1.5 text-sm text-stone-600">
          ปี {Number(year) + 543} ได้ {cur.quota} วัน {cur.left < cur.quota ? `ใช้ไป ${cur.quota - cur.left} วัน (รวมใบที่รออนุมัติ)` : "ยังไม่ได้ใช้"}
        </p>
      )}
      {showLeft && !!cur?.quota && cur.left !== null && cur.left <= 0 && (
        <p role="status" className="rounded-2xl bg-amber-50 px-4 py-3 text-[15px] text-amber-900 ring-1 ring-amber-200">
          ปี {Number(year) + 543} ใช้{sel!.name}ครบ {cur.quota} วันแล้ว เลือกประเภทอื่น หรือถามฝ่ายบุคคล
        </p>
      )}
      <div className="grid gap-3 min-[480px]:grid-cols-2">
        <Field label="ตั้งแต่วันที่">
          <DateInput name="startDate" required defaultValue={date} onChange={setStart} near />
        </Field>
        <Field label="ถึงวันที่">
          <DateInput name="endDate" required defaultValue={date} near />
        </Field>
      </div>
      <p className="text-sm text-stone-600">ระบบตัดสิทธิ์ตามปีของวันเริ่มลา{!cur && " · ตรวจยอดของปีที่เลือกเมื่อส่งคำขอ"}</p>
    </>
  );
}
