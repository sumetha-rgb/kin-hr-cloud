import { and, asc, count, eq, gte, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { branches, departments, employees, holidays, positions, shifts, type Employee } from "@/db/schema";
import { DateInput } from "@/components/date-time-input";
import { EmployeePicker } from "@/components/employee-picker";
import { SearchSelect } from "@/components/search-select";
import { SubmitButton } from "@/components/submit-button";
import { Card, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { deptOptions } from "@/lib/dept-options";
import { bkkDateStr } from "@/lib/time";
import { fullName, STATUS_LABEL } from "@/lib/util";
import { saveEmployee } from "./actions";
import { activeStaff } from "@/lib/scope";
import { getSettings } from "@/lib/payroll-run";
import { normRate, otOptionsOf, otPricer } from "@/lib/ot";
import { holidayOverrides, holidayUsage } from "@/lib/holiday-entitlement";
import { NATIONALITIES } from "@/lib/identity";
import { HolidayCard } from "./holiday-card";
import { OtPriceCard } from "./ot-price-card";

export async function EmployeeForm({ employee: e, suggestedCode }: { employee?: Employee; suggestedCode?: string }) {
  const year = Number(bkkDateStr().slice(0, 4));
  const [br, dp, ps, sh, mgr, st, [cal], usage, annual] = await Promise.all([
    // เฉพาะสาขาที่เปิดใช้งาน + สาขาเดิมของพนักงานคนนี้ (ถ้าปิดไปแล้ว ไม่ให้ค่าหายจากฟอร์ม)
    db
      .select()
      .from(branches)
      .where(e?.branchId ? or(eq(branches.active, true), eq(branches.id, e.branchId)) : eq(branches.active, true))
      .orderBy(asc(branches.code)),
    db.select().from(departments).orderBy(asc(departments.name)),
    db.select().from(positions).orderBy(asc(positions.name)),
    db.select().from(shifts).orderBy(asc(shifts.startTime)),
    db.select().from(employees).where(activeStaff).orderBy(asc(employees.firstName)),
    getSettings(),
    db.select({ n: count() }).from(holidays).where(and(gte(holidays.date, `${year}-01-01`), lte(holidays.date, `${year}-12-31`))),
    e ? holidayUsage(year, [e.id]) : Promise.resolve(new Map<number, { used: number; pending: number }>()),
    e ? holidayOverrides(`${year}-01-01`, `${year}-12-31`, [e.id]) : null,
  ]);
  const use = (e && usage.get(e.id)) || { used: 0, pending: 0 };
  // ราคา OT: ราคาอัตโนมัติคิดจากเงินเดือนที่บันทึกไว้ · ช่องว่าง = ใช้ราคาอัตโนมัติ
  const otOpts = otOptionsOf(st).map((o) => ({ ...o, rate: normRate(o.rate) }));
  const pricer = otPricer({ payType: e?.payType ?? "monthly", baseSalary: e?.baseSalary ?? "0", otPrices: e?.otPrices, otDayHours: e?.otDayHours }, st);
  const shownRates = otOpts.filter((o) => o.enabled || pricer.isCustom(o.rate));

  const posNoClock = new Set(ps.filter((p) => p.noClock).map((p) => p.id));

  return (
    <form action={saveEmployee} className="space-y-5">
      {e && <input type="hidden" name="id" value={e.id} />}
      <Card title="ข้อมูลส่วนตัว">
        <div className="fields grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="รหัสพนักงาน">
            <Input name="code" required defaultValue={e?.code ?? suggestedCode} />
          </Field>
          <Field label="คำนำหน้า">
            <Select name="prefix" placeholder="-" defaultValue={e?.prefix ?? ""} options={["นาย", "นาง", "นางสาว"].map((x) => ({ value: x, label: x }))} />
          </Field>
          <Field label="ชื่อ">
            <Input name="firstName" required defaultValue={e?.firstName} />
          </Field>
          <Field label="นามสกุล">
            <Input name="lastName" required defaultValue={e?.lastName} />
          </Field>
          <Field label="ชื่อเล่น">
            <Input name="nickname" defaultValue={e?.nickname ?? ""} />
          </Field>
          <Field label="เลขบัตรประชาชน / พาสปอร์ต">
            <Input name="nationalId" maxLength={20} autoCapitalize="characters" autoComplete="off" defaultValue={e?.nationalId ?? ""} />
          </Field>
          <Field label="สัญชาติ">
            <Input name="nationality" list="nationalities" maxLength={40} placeholder="ไทย" defaultValue={e?.nationality ?? ""} />
            <datalist id="nationalities">
              {NATIONALITIES.map(([th]) => (
                <option key={th} value={th} />
              ))}
            </datalist>
          </Field>
          <Field label="วันเกิด">
            <DateInput name="birthDate" defaultValue={e?.birthDate ?? ""} />
          </Field>
          <Field label="เบอร์โทร">
            <Input name="phone" type="tel" defaultValue={e?.phone ?? ""} />
          </Field>
          <Field label="อีเมล" className="sm:col-span-2">
            <Input name="email" type="email" defaultValue={e?.email ?? ""} />
          </Field>
          <Field label="LINE ID">
            <Input name="lineId" autoCapitalize="none" defaultValue={e?.lineId ?? ""} />
          </Field>
          <Field label="ผู้ติดต่อฉุกเฉิน">
            <Input name="emergencyName" placeholder="ชื่อ (ความสัมพันธ์)" defaultValue={e?.emergencyName ?? ""} />
          </Field>
          <Field label="เบอร์ผู้ติดต่อฉุกเฉิน">
            <Input name="emergencyPhone" type="tel" defaultValue={e?.emergencyPhone ?? ""} />
          </Field>
          <Field label="ที่อยู่ปัจจุบัน (บรรทัดเดียว)" hint="ใช้แสดงในโปรไฟล์ — ช่องแยกด้านล่างใช้ในสัญญาจ้าง" className="sm:col-span-2 lg:col-span-4">
            <Textarea name="address" rows={2} defaultValue={e?.address ?? ""} />
          </Field>
          <div className="fields grid gap-3 rounded-2xl bg-brand-50/50 p-3 sm:col-span-2 sm:grid-cols-3 lg:col-span-4 lg:grid-cols-5">
            <p className="text-sm font-medium text-brand-800 sm:col-span-3 lg:col-span-5">ที่อยู่ตามบัตรประชาชน (แยกช่อง สำหรับสัญญาจ้าง)</p>
            {(
              [
                ["addrNo", "เลขที่"],
                ["addrMoo", "หมู่ที่"],
                ["addrVillage", "หมู่บ้าน / คอนโด"],
                ["addrSoi", "ตรอก / ซอย"],
                ["addrRoad", "ถนน"],
                ["addrSubdistrict", "ตำบล / แขวง"],
                ["addrDistrict", "อำเภอ / เขต"],
                ["addrProvince", "จังหวัด"],
                ["addrZip", "รหัสไปรษณีย์"],
              ] as const
            ).map(([k, label]) => (
              <Field key={k} label={label}>
                <Input name={k} defaultValue={e?.[k] ?? ""} inputMode={k === "addrZip" ? "numeric" : undefined} maxLength={k === "addrZip" ? 5 : undefined} />
              </Field>
            ))}
          </div>
          <Field label="แนะนำตัว" hint="แสดงบนโปรไฟล์ของพนักงาน" className="sm:col-span-2 lg:col-span-4">
            <Textarea name="bio" rows={2} maxLength={300} defaultValue={e?.bio ?? ""} />
          </Field>
        </div>
      </Card>

      <Card title="การจ้างงาน">
        <div className="fields grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="วันเริ่มงาน">
            <DateInput name="startDate" required defaultValue={e?.startDate ?? bkkDateStr()} />
          </Field>
          <Field label="สถานะ">
            <Select name="status" defaultValue={e?.status ?? "probation"} options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
          </Field>
          <Field label="วันที่พ้นสภาพ" hint="กรอกเมื่อลาออก">
            <DateInput name="endDate" defaultValue={e?.endDate ?? ""} />
          </Field>
          <Field label="หมายเหตุการพ้นสภาพ" hint="เช่น ลาออก / เลิกจ้าง / หมดสัญญา">
            <Input name="endNote" maxLength={200} defaultValue={e?.endNote ?? ""} />
          </Field>
          <Field label="สาขา">
            <Select name="branchId" placeholder="- เลือก -" defaultValue={e?.branchId ?? ""} options={br.map((b) => ({ value: b.id, label: `${b.code} ${b.name}${b.active ? "" : " (ปิดใช้งาน)"}` }))} />
          </Field>
          <Field label="แผนก">
            <Select name="departmentId" placeholder="- เลือก -" defaultValue={e?.departmentId ?? ""} options={deptOptions(dp)} />
          </Field>
          <Field label="ตำแหน่ง">
            <SearchSelect name="positionId" defaultValue={e?.positionId} options={ps.map((p) => ({ value: p.id, label: p.name }))} />
          </Field>
          <Field label="การลงเวลา" hint={posNoClock.size ? "ตำแหน่งที่ตั้งว่าไม่ต้องลงเวลา (เช่น ผู้จัดการ) จะไม่ต้องลงเวลาเสมอ" : undefined}>
            <Select
              name="attendanceMode"
              defaultValue={e?.attendanceMode ?? "shift"}
              options={[
                { value: "shift", label: "ตามกะประจำ (ทำงานทุกวันตามกะ)" },
                { value: "roster", label: "ตามตารางเวร (นับเฉพาะวันที่มีเวร)" },
                { value: "exempt", label: "ไม่ต้องลงเวลา" },
              ]}
            />
          </Field>
          <Field label="กะการทำงาน" hint="ใช้เมื่อลงเวลาตามกะประจำ">
            <Select name="shiftId" placeholder="- ค่าเริ่มต้น 08:00-17:00 -" defaultValue={e?.shiftId ?? ""} options={sh.map((s) => ({ value: s.id, label: s.name }))} />
          </Field>
          <div className="field">
            <span className="mb-1 block text-sm font-medium text-brand-800">หัวหน้างานเฉพาะคน</span>
            <EmployeePicker
              name="managerId"
              allowClear="ใช้หัวหน้าแผนก"
              defaultValue={e?.managerId ?? undefined}
              options={mgr.filter((m) => m.id !== e?.id).map((m) => ({ id: m.id, code: m.code, name: fullName(m), nickname: m.nickname, sub: ps.find((p) => p.id === m.positionId)?.name }))}
            />
            <div>
              <span className="mt-1 block text-xs text-stone-500">เว้นว่างไว้ = ให้หัวหน้าแผนกอนุมัติ · ตั้งไว้เมื่อคนนี้ต้องให้คนอื่นอนุมัติแทน</span>
              <Checkbox name="noHead" label="ไม่มีหัวหน้า — คำขอส่งตรงถึง HR" defaultChecked={e?.noHead ?? false} />
            </div>
          </div>
        </div>
        <div className="mt-3 grid gap-2">
          <Checkbox name="allowRemoteCheckin" label="อนุญาตให้ลงเวลานอกสถานที่ (ไม่ต้องอยู่ในรัศมีสาขา เช่น ดูแลผู้ป่วยที่บ้าน)" defaultChecked={e?.allowRemoteCheckin ?? false} />
          <Checkbox name="dualTeam" label="ทำงานได้ทั้ง 2 ฝ่าย (การพยาบาล + ทีมฟื้นฟู) — อยู่ในตารางเวรการพยาบาลและตารางกายภาพ · KIN Care ลงข้อมูลได้ทั้งสองฝ่าย" defaultChecked={e?.dualTeam ?? false} />
        </div>
      </Card>

      <HolidayCard
        annual={e ? annual?.get(e.id)?.get(year) : undefined}
        depts={dp.map((d) => ({ id: d.id, name: d.name, mode: d.holidayMode === "quota" ? "quota" : "cal", quota: d.holidayQuota }))}
        shifts={sh.map((x) => ({ id: x.id, workDays: x.workDays }))}
        initial={{
          departmentId: e?.departmentId ?? null,
          shiftId: e?.shiftId ?? null,
          startDate: e?.startDate ?? bkkDateStr(),
          mode: e?.holidayMode === "quota" || e?.holidayMode === "cal" ? e.holidayMode : null,
          quota: e?.holidayQuota ?? null,
          note: e?.holidayNote ?? null,
          workDays: e?.workDays ?? null,
        }}
        year={year}
        calDays={cal?.n ?? 0}
        used={use.used}
        pending={use.pending}
      />

      <Card title="เงินเดือนและภาษี">
        <div className="fields grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="ประเภทการจ่าย">
            <Select
              name="payType"
              defaultValue={e?.payType ?? "monthly"}
              options={[
                { value: "monthly", label: "รายเดือน" },
                { value: "daily", label: "รายวัน" },
              ]}
            />
          </Field>
          <Field label="เงินเดือน / ค่าแรงต่อวัน (บาท)">
            <Input name="baseSalary" type="number" step="0.01" min={0} defaultValue={e?.baseSalary ?? "0"} />
          </Field>
          <Field label="เงินเพิ่มประจำ/เดือน" hint="เช่น ค่าตำแหน่ง ค่าเดินทาง">
            <Input name="monthlyAllowance" type="number" step="0.01" min={0} defaultValue={e?.monthlyAllowance ?? "0"} />
          </Field>
          <Field label="วิธีหักภาษี ณ ที่จ่าย" hint="พยาบาล Part Time / ผู้รับจ้าง มักหัก 3%">
            <Select
              name="whtRate"
              defaultValue={e?.whtRate ? String(Number(e.whtRate)) : ""}
              options={[
                { value: "", label: "คำนวณตามขั้นบันได (40(1))" },
                { value: "3", label: "หัก 3% ทุกงวด" },
                { value: "1", label: "หัก 1% ทุกงวด" },
                { value: "5", label: "หัก 5% ทุกงวด" },
              ]}
            />
          </Field>
          <Field label="ค่าลดหย่อนภาษีเพิ่มเติม/ปี" hint="นอกจากส่วนตัว 60,000 และประกันสังคม">
            <Input name="extraTaxAllowance" type="number" step="0.01" min={0} defaultValue={e?.extraTaxAllowance ?? "0"} />
          </Field>
          <Field label="ธนาคาร">
            <Input name="bankName" defaultValue={e?.bankName ?? ""} />
          </Field>
          <Field label="เลขบัญชี">
            <Input name="bankAccount" inputMode="numeric" defaultValue={e?.bankAccount ?? ""} />
          </Field>
        </div>
        <div className="mt-3">
          <Checkbox name="ssoEnabled" label="หักเงินประกันสังคม" defaultChecked={e?.ssoEnabled ?? true} />
        </div>
        <div className="mt-2">
          <Checkbox name="isTest" label="บัญชีทดสอบ (คำนวณเงินเดือนได้ แต่ไม่ออกในไฟล์โอนธนาคาร / ภ.ง.ด. / ประกันสังคม)" defaultChecked={e?.isTest ?? false} />
        </div>
      </Card>

      <Card title="ราคา OT ของคนนี้ (บาท/ชม.)">
        <input type="hidden" name="otPriceForm" value="1" />
        <OtPriceCard
          rates={shownRates.map((o) => ({ rate: o.rate, label: o.label }))}
          custom={pricer.custom}
          dayHours={e?.otDayHours ? String(Number(e.otDayHours)) : ""}
          companyHoursPerDay={Number(st.otHoursPerDay) || 8}
          divisorDays={Number(st.otDivisorDays) || 30}
          payType={e?.payType ?? "monthly"}
          baseSalary={String(e?.baseSalary ?? "0")}
        />
      </Card>
      <SubmitButton>บันทึกข้อมูลพนักงาน</SubmitButton>
    </form>
  );
}
