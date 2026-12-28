import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { leaveTypes, requests } from "@/db/schema";
import { DateInput, TimeInput } from "@/components/date-time-input";
import { SubmitButton } from "@/components/submit-button";
import { Card, Checkbox, Field, Flash, Select, Tabs, Textarea } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { loadAttendance } from "@/lib/attendance-data";
import { addDays, bkkDateStr } from "@/lib/time";
import { holidayBalance, PH_CODE } from "@/lib/holiday-entitlement";
import { loadPairRoster } from "@/lib/roster";
import { employeeView } from "@/lib/employee-view";
import { getSettings } from "@/lib/payroll-run";
import { countsReal } from "@/lib/trial";
import { createRequest } from "../actions";
import { LeaveFields, type LeaveOption } from "./leave-fields";
import { OtFields, type OtDay } from "./ot-fields";

export const metadata = { title: "ยื่นคำขอ" };

export default async function NewRequest({ searchParams }: { searchParams: Promise<{ type?: string; error?: string; date?: string; kind?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  if (!u.employeeId) return <p className="text-stone-500">บัญชีนี้ไม่ได้ผูกกับพนักงาน</p>;
  const type = sp.type === "ot" || sp.type === "time_correction" ? sp.type : "leave";
  const today = bkkDateStr();
  const from = addDays(today, -62), to = addDays(today, 45);
  const thisYear = Number(today.slice(0, 4));
  const nextYear = thisYear + 1;
  const usedYear = sql<string>`left(${requests.startDate}::text, 4)`;
  const [allLts, hb, att, pair, hbNext, used, settings] = await Promise.all([
    db.select().from(leaveTypes).orderBy(asc(leaveTypes.id)),
    holidayBalance(u.employeeId, thisYear),
    // เวลางานรอบวันนี้ ให้ฟอร์ม OT บอกได้ว่าวันที่เลือกเป็นวันทำงานหรือวันหยุด
    type === "ot" ? loadAttendance({ start: from, end: to, employeeIds: [u.employeeId] }) : Promise.resolve([]),
    type === "ot" ? loadPairRoster(from, to, [u.employeeId]) : null,
    type === "leave" ? holidayBalance(u.employeeId, nextYear) : null,
    // วันลาที่ใช้และรออนุมัติ ปีนี้กับปีหน้า (นับแบบเดียวกับตอนส่งคำขอ)
    type === "leave"
      ? db
          .select({ id: requests.leaveTypeId, year: usedYear, n: sql<string>`coalesce(sum(${requests.days}), 0)` })
          .from(requests)
          .where(and(eq(requests.employeeId, u.employeeId), eq(requests.type, "leave"), inArray(requests.status, ["pending", "approved"]), gte(requests.startDate, `${thisYear}-01-01`), lte(requests.startDate, `${nextYear}-12-31`), countsReal))
          .groupBy(requests.leaveTypeId, usedYear)
      : [],
    getSettings(),
  ]);
  const otDays: Record<string, OtDay> = {};
  // วันที่ไปช่วยเวรอีกฝ่าย: เวลางานไม่ตรงกับแผนกตัวเอง ให้ฟอร์มแสดงคำอธิบายกลาง ๆ
  const helping = pair?.get(u.employeeId);
  for (const d of att[0]?.days ?? []) if (d.status !== "not_employed" && !helping?.get(d.date)) otDays[d.date] = { off: !d.scheduled, start: d.shift?.startTime, end: d.shift?.endTime };
  // ใช้สิทธิ์วันหยุดนักขัตฤกษ์ (PH): เฉพาะคนที่ได้สิทธิ์ตามจำนวน เลือกวันเอง
  const hasPH = hb?.mode === "quota" && hb.quota > 0;
  const lts = allLts.filter((l) => l.code !== PH_CODE || hasPH);
  const leaveOptions: LeaveOption[] = lts.map((l) => ({
    id: l.id,
    name: l.name,
    note: l.code === "OL" ? "ระบุเหตุผล" : undefined,
    years: Object.fromEntries(
      [thisYear, nextYear].map((y) => {
        if (l.code === PH_CODE) {
          const b = y === thisYear ? hb : hbNext;
          return [y, { quota: b?.quota ?? 0, left: Math.max(0, (b?.quota ?? 0) - (b?.used ?? 0) - (b?.pending ?? 0)) }];
        }
        return [y, { quota: l.daysPerYear, left: Math.max(0, l.daysPerYear - Number(used.find((r) => r.id === l.id && r.year === String(y))?.n ?? 0)) }];
      }),
    ),
  }));
  const leaveDate = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : today;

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
              <LeaveFields options={leaveOptions} date={leaveDate} showLeft={employeeView(settings).leaveBalance} />
              <Checkbox name="halfDay" label="ลาครึ่งวัน (เฉพาะลาวันเดียว)" />
              <Field label="เหตุผล">
                <Textarea name="reason" />
              </Field>
              <p className="text-sm text-stone-500">ระบบนับเฉพาะวันทำงานตามกะของคุณ ไม่รวมวันหยุด</p>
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
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="ประเภท">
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
                  <DateInput name="date" required defaultValue={/^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") && sp.date! <= today ? sp.date : today} max={today} near />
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
