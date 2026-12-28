import { asc } from "drizzle-orm";
import { db } from "@/db";
import { leaveTypes } from "@/db/schema";
import { DateInput, TimeInput } from "@/components/date-time-input";
import { SubmitButton } from "@/components/submit-button";
import { Card, Checkbox, Field, Flash, Input, Select, Tabs, Textarea } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { loadAttendance } from "@/lib/attendance-data";
import { addDays, bkkDateStr } from "@/lib/time";
import { holidayBalance, PH_CODE } from "@/lib/holiday-entitlement";
import { loadPairRoster } from "@/lib/roster";
import { createRequest } from "../actions";
import { OtFields, type OtDay } from "./ot-fields";

export const metadata = { title: "ยื่นคำขอ" };

export default async function NewRequest({ searchParams }: { searchParams: Promise<{ type?: string; error?: string; date?: string; kind?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  if (!u.employeeId) return <p className="text-stone-500">บัญชีนี้ไม่ได้ผูกกับพนักงาน</p>;
  const type = sp.type === "ot" || sp.type === "time_correction" ? sp.type : "leave";
  const today = bkkDateStr();
  const from = addDays(today, -62), to = addDays(today, 45);
  const [allLts, hb, att, pair] = await Promise.all([
    db.select().from(leaveTypes).orderBy(asc(leaveTypes.id)),
    holidayBalance(u.employeeId, Number(today.slice(0, 4))),
    // เวลางานรอบวันนี้ ให้ฟอร์ม OT บอกได้ว่าวันที่เลือกเป็นวันทำงานหรือวันหยุด
    type === "ot" ? loadAttendance({ start: from, end: to, employeeIds: [u.employeeId] }) : Promise.resolve([]),
    type === "ot" ? loadPairRoster(from, to, [u.employeeId]) : null,
  ]);
  const otDays: Record<string, OtDay> = {};
  // วันที่ไปช่วยเวรอีกฝ่าย: เวลางานไม่ตรงกับแผนกตัวเอง ให้ฟอร์มแสดงคำอธิบายกลาง ๆ
  const helping = pair?.get(u.employeeId);
  for (const d of att[0]?.days ?? []) if (d.status !== "not_employed" && !helping?.get(d.date)) otDays[d.date] = { off: !d.scheduled, start: d.shift?.startTime, end: d.shift?.endTime };
  // ใช้สิทธิ์วันหยุดนักขัตฤกษ์ (PH): เฉพาะคนที่ได้สิทธิ์ตามจำนวน เลือกวันเอง
  const hasPH = hb?.mode === "quota" && hb.quota > 0;
  const lts = allLts.filter((l) => l.code !== PH_CODE || hasPH);

  return (
    <div className="max-w-xl">
      <Tabs
        active={type}
        items={[
          { key: "leave", href: "?type=leave", label: "ยื่นลา" },
          { key: "ot", href: "?type=ot", label: "ขอ OT" },
          { key: "time_correction", href: "?type=time_correction", label: "ขอแก้เวลา" },
        ]}
      />
      <Flash error={sp.error} />
      <Card>
        <form action={createRequest} className="space-y-3">
          <input type="hidden" name="type" value={type} />
          {type === "leave" && (
            <>
              <Field label="ประเภทการลา">
                <Select
                  name="leaveTypeId"
                  required
                  options={lts.map((l) => ({
                    value: l.id,
                    label:
                      l.code === "OL"
                        ? `${l.name} (ระบุเหตุผล)`
                        : l.code === PH_CODE && hb
                          ? `${l.name} (เหลือ ${hb.remaining} จาก ${hb.quota} ครั้ง)`
                          : l.name + (l.daysPerYear ? ` (${l.daysPerYear} วัน/ปี)` : ""),
                  }))}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="ตั้งแต่วันที่">
                  <DateInput name="startDate" required defaultValue={today} />
                </Field>
                <Field label="ถึงวันที่">
                  <DateInput name="endDate" required defaultValue={today} />
                </Field>
              </div>
              <Checkbox name="halfDay" label="ลาครึ่งวัน (เฉพาะลาวันเดียว)" />
              <Field label="เหตุผล">
                <Textarea name="reason" />
              </Field>
              <p className="text-xs text-stone-400">ระบบนับเฉพาะวันทำงานตามกะของคุณ ไม่รวมวันหยุด</p>
            </>
          )}
          {type === "ot" && (
            <>
              {/* ไม่แสดงอัตราและจำนวนเงินให้พนักงาน — ระบบเลือกอัตราจากวันที่ตอนส่งคำขอ (requests/actions.ts) */}
              <OtFields today={today} days={otDays} />
              <Field label="งานที่ทำ">
                <Textarea name="reason" required placeholder="เช่น อยู่ดูแลคนไข้ต่อ รอเวรถัดไป" />
              </Field>
              <p className="text-sm text-stone-600">ทำ OT หลายวัน ให้ส่งคำขอวันละ 1 ใบ</p>
            </>
          )}
          {type === "time_correction" && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Field label="ประเภท" className="col-span-2 sm:col-span-1">
                  <Select
                    name="correctionType"
                    defaultValue={sp.kind === "out" ? "out" : "in"}
                    options={[
                      { value: "in", label: "เวลาเข้า" },
                      { value: "out", label: "เวลาออก" },
                    ]}
                  />
                </Field>
                <Field label="วันที่">
                  <DateInput name="date" required defaultValue={/^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") && sp.date! <= today ? sp.date : today} max={today} />
                </Field>
                <Field label="เวลา">
                  <TimeInput name="time" required />
                </Field>
              </div>
              <Field label="เหตุผล">
                <Textarea name="reason" required placeholder="เช่น ลืมสแกนเข้างาน" />
              </Field>
            </>
          )}
          <SubmitButton>ส่งคำขอ</SubmitButton>
        </form>
      </Card>
    </div>
  );
}
