import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { employees, leaveTypes } from "@/db/schema";
import { otPricer } from "@/lib/ot";
import { otDayKinds } from "@/lib/ot-day";
import { getSettings } from "@/lib/payroll-run";
import { OtEstimate } from "./ot-estimate";
import { DateInput, TimeInput } from "@/components/date-time-input";
import { SubmitButton } from "@/components/submit-button";
import { Card, Checkbox, Field, Flash, Input, Select, Tabs, Textarea } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { addDays, bkkDateStr } from "@/lib/time";
import { holidayBalance, PH_CODE } from "@/lib/holiday-entitlement";
import { createRequest } from "../actions";

export const metadata = { title: "ยื่นคำขอ" };

export default async function NewRequest({ searchParams }: { searchParams: Promise<{ type?: string; error?: string; date?: string; kind?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  if (!u.employeeId) return <p className="text-stone-500">บัญชีนี้ไม่ได้ผูกกับพนักงาน</p>;
  const type = sp.type === "ot" || sp.type === "time_correction" ? sp.type : "leave";
  const today = bkkDateStr();
  const [allLts, settings, [me], hb, dayKinds] = await Promise.all([
    db.select().from(leaveTypes).orderBy(asc(leaveTypes.id)),
    getSettings(),
    db
      .select({ payType: employees.payType, baseSalary: employees.baseSalary, otPrices: employees.otPrices, otDayHours: employees.otDayHours })
      .from(employees)
      .where(eq(employees.id, u.employeeId)),
    holidayBalance(u.employeeId, Number(bkkDateStr().slice(0, 4))),
    // วันทำงาน/วันหยุดของตัวเอง ย้อนหลัง 2 เดือน ล่วงหน้า 1 เดือน ให้หน้าฟอร์มบอกอัตรา OT ได้ทันที
    type === "ot" ? otDayKinds(u.employeeId, addDays(today, -62), addDays(today, 31)) : Promise.resolve({}),
  ]);
  // ใช้สิทธิ์วันหยุดนักขัตฤกษ์ (PH): เฉพาะคนที่ได้สิทธิ์ตามจำนวน เลือกวันเอง
  const hasPH = hb?.mode === "quota" && hb.quota > 0;
  const lts = allLts.filter((l) => l.code !== PH_CODE || hasPH);
  // ราคา OT ต่อชั่วโมงของคนนี้ แยกตามอัตรา (ราคาที่ HR ตั้งเฉพาะคน หรือ ค่าจ้าง/ชม. × อัตรา)
  const pricer = me ? otPricer(me, settings) : null;
  const prices = Object.fromEntries(["1.0", "1.5", "2.0", "3.0"].map((r) => [r, pricer ? pricer.price(r).toDecimalPlaces(2).toNumber() : 0]));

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
              <div className="grid grid-cols-2 gap-3">
                <Field label="วันที่ทำ OT">
                  <DateInput name="otDate" required defaultValue={today} />
                </Field>
                <Field label="จำนวนชั่วโมง">
                  <Input type="number" name="otHours" step="0.5" min={0.5} max={16} required defaultValue={2} />
                </Field>
              </div>
              {/* อัตราเลือกให้อัตโนมัติจากวันที่ (วันทำงาน 1.5 เท่า · วันหยุด 1/2 เท่า ส่วนเกินชม.ปกติ 3 เท่า) */}
              <OtEstimate
                prices={prices}
                dayKinds={dayKinds}
                payType={me?.payType ?? "monthly"}
                dayHours={pricer ? pricer.dayHours.toNumber() : Number(settings.otHoursPerDay) || 8}
              />
              <Field label="งานที่ทำ">
                <Textarea name="reason" required />
              </Field>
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
