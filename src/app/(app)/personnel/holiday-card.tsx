"use client";

import { useEffect, useRef, useState } from "react";
import { Card, fieldClass, inputCls } from "@/components/ui";
import { effectiveHoliday, HOLIDAY_DEFAULT_QUOTA, HOLIDAY_LEGAL_MIN, type HolidayMode } from "@/lib/holiday-rules";
import { cn } from "@/lib/util";

const DAYS = [
  [1, "จ"],
  [2, "อ"],
  [3, "พ"],
  [4, "พฤ"],
  [5, "ศ"],
  [6, "ส"],
  [7, "อา"],
] as const;
const dayText = (wd: string) => {
  const set = new Set(wd.split(",").map(Number));
  return DAYS.filter(([n]) => set.has(n)).map(([, t]) => t).join(" ") || "-";
};

/** การ์ด "วันหยุด" ในฟอร์มพนักงาน: สิทธิ์วันหยุดนักขัตฤกษ์ (ตามแผนก / ตามปฏิทิน / ตามจำนวน) + วันทำงานต่อสัปดาห์เฉพาะคน */
export function HolidayCard(p: {
  annual?: number | null;
  depts: Array<{ id: number; name: string; mode: HolidayMode; quota: number | null }>;
  shifts: Array<{ id: number; workDays: string }>;
  initial: { departmentId: number | null; shiftId: number | null; startDate: string; mode: HolidayMode | null; quota: number | null; note: string | null; workDays: string | null };
  year: number;
  calDays: number;
  used: number;
  pending: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [deptId, setDeptId] = useState(p.initial.departmentId);
  const [shiftId, setShiftId] = useState(p.initial.shiftId);
  const [mode, setMode] = useState<"dept" | HolidayMode>(p.initial.mode ?? "dept");
  const [quota, setQuota] = useState(String(p.initial.quota ?? HOLIDAY_DEFAULT_QUOTA));
  const [custom, setCustom] = useState(!!p.initial.workDays);
  const [days, setDays] = useState(new Set((p.initial.workDays ?? "1,2,3,4,5").split(",").map(Number)));

  // ตามช่อง แผนก / กะ ที่เลือกในฟอร์มเดียวกัน (ยังไม่ต้องบันทึกก็เห็นผล)
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const on = (e: Event) => {
      const t = e.target as HTMLSelectElement;
      if (t.name === "departmentId") setDeptId(Number(t.value) || null);
      if (t.name === "shiftId") setShiftId(Number(t.value) || null);
    };
    form.addEventListener("change", on);
    return () => form.removeEventListener("change", on);
  }, []);

  const dept = p.depts.find((d) => d.id === deptId);
  const shiftDays = p.shifts.find((s) => s.id === shiftId)?.workDays ?? "1,2,3,4,5";
  const q = Math.max(0, Math.floor(Number(quota) || 0));
  const eff = effectiveHoliday(
    { holidayMode: mode === "dept" ? null : mode, holidayQuota: mode === "quota" ? q : null, startDate: p.initial.startDate },
    dept && { holidayMode: dept.mode, holidayQuota: dept.quota },
    p.year,
  );
  const taken = p.used + p.pending;
  const deptText = dept ? `${dept.name} · ${dept.mode === "cal" ? `หยุดตามปฏิทินบริษัท ${p.calDays} วัน` : `ได้สิทธิ์ตามจำนวน ${dept.quota ?? HOLIDAY_DEFAULT_QUOTA} ครั้ง/ปี`}` : "ยังไม่ได้เลือกแผนก · หยุดตามปฏิทินบริษัท";

  const radio = (value: "dept" | HolidayMode, title: string, sub: string) => (
    <label className={cn("flex cursor-pointer gap-3 rounded-2xl border px-4 py-3 transition", mode === value ? "border-brand-400 bg-brand-50 ring-2 ring-brand-100" : "border-brand-100 hover:border-brand-200")}>
      <input type="radio" name="holidayMode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1 size-4 accent-brand-600" />
      <span>
        <span className="block text-[15px] font-medium text-brand-900 sm:text-sm">{title}</span>
        <span className="block text-xs text-stone-500">{sub}</span>
      </span>
    </label>
  );

  return (
    <Card title="วันหยุด">
      <div ref={ref} className="grid gap-5 lg:grid-cols-2">
        <input type="hidden" name="holidayForm" value="1" />
        <div className="space-y-2.5">
          <p className="text-sm font-medium text-brand-800">ค่าเริ่มต้นวันหยุดนักขัตฤกษ์</p>
          {p.annual !== undefined && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            ปี {p.year + 543} ใช้สิทธิ์รายบุคคล {p.annual === null ? "ตามปฏิทิน" : `${p.annual} วัน`} · แก้ไขด้วยปุ่มสิทธิ์การลา
          </p>}
          {radio("dept", "ตามแผนก", deptText)}
          {radio("cal", "หยุดตามปฏิทินบริษัท", `หยุดนักขัตฤกษ์ทั้ง ${p.calDays} วันอัตโนมัติ ไม่ต้องขอ`)}
          {radio("quota", "ได้สิทธิ์ตามจำนวน (กำหนดเอง)", "เลือกวันหยุดเองแล้วขออนุมัติ เหมือนยื่นลา")}
          <div className="flex flex-wrap items-end gap-3">
            {mode === "quota" && (
              <label className="block">
                <span className="mb-1 block text-sm font-medium text-brand-800">จำนวนครั้งต่อปี</span>
                <span className="flex items-center gap-2">
                  <input name="holidayQuota" type="number" min={0} max={60} required value={quota} onChange={(e) => setQuota(e.target.value)} className={fieldClass("w-24 text-right")} />
                  <span className="text-sm text-stone-600">ครั้ง</span>
                </span>
              </label>
            )}
            {mode !== "dept" && (
              <label className="block min-w-56 flex-1">
                <span className="mb-1 block text-sm font-medium text-brand-800">เหตุผล (ไม่บังคับ)</span>
                <input name="holidayNote" defaultValue={p.initial.note ?? ""} maxLength={120} placeholder="เช่น Part time ตามสัญญา" className={inputCls} />
              </label>
            )}
          </div>
          {p.annual === undefined && eff.mode === "quota" && (
            <div className="grid grid-cols-3 gap-2">
              {[
                [eff.prorated ? `สิทธิ์ปีนี้ (เต็ม ${eff.full})` : "สิทธิ์ปีนี้", `${eff.quota} ครั้ง`],
                ["ใช้ไป", `${p.used} ครั้ง` + (p.pending ? ` +รอ ${p.pending}` : "")],
                ["คงเหลือ", `${Math.max(0, eff.quota - taken)} ครั้ง`],
              ].map(([k, v], i) => (
                <div key={k} className={cn("rounded-xl px-3 py-2", i === 2 ? "bg-emerald-50 text-emerald-800" : "bg-stone-50")}>
                  <div className="text-xs text-stone-500">{k}</div>
                  <div className="font-semibold tabular-nums">{v}</div>
                </div>
              ))}
            </div>
          )}
          {eff.mode === "quota" && (eff.quota < taken || eff.full < HOLIDAY_LEGAL_MIN) && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
              {eff.quota < taken
                ? `ตั้งน้อยกว่าที่ใช้/ขอไปแล้ว (${taken} ครั้ง) · ที่ใช้ไปแล้วไม่ถูกยกเลิก แต่ยื่นเพิ่มไม่ได้`
                : `น้อยกว่า ${HOLIDAY_LEGAL_MIN} วัน/ปี ตามที่กฎหมายกำหนด · บันทึกได้ (เช่น Part time / สัญญาจ้างพิเศษ)`}
            </p>
          )}
        </div>

        <div className="space-y-2.5">
          <p className="text-sm font-medium text-brand-800">วันทำงานต่อสัปดาห์</p>
          <div className="inline-flex rounded-full bg-brand-50 p-1">
            {[
              [false, `ตามกะ (${dayText(shiftDays)})`],
              [true, "กำหนดเอง"],
            ].map(([v, t]) => (
              <button
                key={String(v)}
                type="button"
                onClick={() => {
                  setCustom(v as boolean);
                  if (v && !p.initial.workDays) setDays(new Set(shiftDays.split(",").map(Number)));
                }}
                className={cn("rounded-full px-4 py-1.5 text-sm font-medium transition", custom === v ? "bg-white text-brand-900 shadow-sm" : "text-brand-700 hover:text-brand-900")}
              >
                {t as string}
              </button>
            ))}
          </div>
          <input type="hidden" name="workDaysMode" value={custom ? "custom" : "shift"} />
          {custom && (
            <>
              <div className="grid max-w-sm grid-cols-7 gap-1.5">
                {DAYS.map(([n, t]) => {
                  const on = days.has(n);
                  return (
                    <label key={n} className={cn("grid h-11 cursor-pointer place-items-center rounded-xl border text-sm font-medium transition select-none", on ? "border-brand-600 bg-brand-600 text-white" : "border-brand-200 bg-white text-stone-500 hover:border-brand-300")}>
                      <input
                        type="checkbox"
                        name="workDay"
                        value={n}
                        checked={on}
                        onChange={() => setDays((s) => (s.has(n) ? new Set([...s].filter((x) => x !== n)) : new Set([...s, n])))}
                        className="sr-only"
                      />
                      {t}
                    </label>
                  );
                })}
              </div>
              <p className="text-xs text-stone-500">
                สีเข้ม = วันทำงาน · ทำงาน {days.size} วัน หยุด {7 - days.size} วัน/สัปดาห์ · ใช้แทนวันทำงานของกะ (เวลาเข้า-ออกยังตามกะ) · ถ้าจัดตารางเวรไว้ ตารางเวรมาก่อน
              </p>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
