import { and, asc, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { departments, employees, holidays } from "@/db/schema";
import { DateInput } from "@/components/date-time-input";
import { SubmitButton } from "@/components/submit-button";
import { StepNav } from "@/components/filter-bar";
import { Badge, Card, Field, Flash, Input, Table, Tabs } from "@/components/ui";
import { holidayOverrides, holidayUsage } from "@/lib/holiday-entitlement";
import { activeStaff } from "@/lib/staff";
import { DeptHolidayForm, HolidayQuotaPeople, type QDept, type QStaff } from "./holiday-quota";
import { bkkDateStr, fmtDate, isoWeekday, WEEKDAY_TH } from "@/lib/time";
import { deleteHoliday, saveHoliday } from "../actions";

export const metadata = { title: "วันหยุด" };

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ year?: string; tab?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const year = Number(sp.year) || Number(bkkDateStr().slice(0, 4));
  const rows = await db
    .select()
    .from(holidays)
    .where(and(gte(holidays.date, `${year}-01-01`), lte(holidays.date, `${year}-12-31`)))
    .orderBy(asc(holidays.date));
  const tab = sp.tab === "quota" ? "quota" : "list";
  const tabs = (
    <Tabs
      active={tab}
      items={[
        { key: "list", href: `?year=${year}`, label: `รายการวันหยุด ${year + 543}` },
        { key: "quota", href: `?tab=quota&year=${year}`, label: "สิทธิ์วันหยุด" },
      ]}
    />
  );
  if (tab === "quota") return <QuotaTab year={year} calDays={rows.length} calPassed={rows.filter((h) => h.date <= bkkDateStr()).length} sp={sp} tabs={tabs} />;

  return (
    <>
    {tabs}
    <Flash ok={sp.ok} error={sp.error} />
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <Card
        title={`วันหยุดประจำปี ${year + 543} · ${rows.length} วัน`}
        subtitle="กฎหมายกำหนดไม่น้อยกว่า 13 วัน/ปี รวมวันแรงงาน"
        padded={false}
        actions={<StepNav label={`ปี ${year + 543}`} prev={`?year=${year - 1}`} next={`?year=${year + 1}`} />}
      >
        <Table flush head={["วันที่", "วัน", "ชื่อวันหยุด", ""]} empty={!rows.length}>
          {rows.map((h) => (
            <tr key={h.id}>
              <td>{fmtDate(h.date)}</td>
              <td>{WEEKDAY_TH[isoWeekday(h.date)]}</td>
              <td>{h.name}</td>
              <td className="text-right">
                <form action={deleteHoliday}>
                  <input type="hidden" name="id" value={h.id} />
                  <SubmitButton variant="ghost" confirm={`ลบวันหยุด ${h.name}?`}>
                    ลบ
                  </SubmitButton>
                </form>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="เพิ่มวันหยุด">
        <form action={saveHoliday} className="space-y-3">
          <Field label="วันที่">
            <DateInput name="date" required />
          </Field>
          <Field label="ชื่อวันหยุด">
            <Input name="name" required placeholder="เช่น วันสงกรานต์" />
          </Field>
          <SubmitButton>บันทึก</SubmitButton>
        </form>
      </Card>
    </div>
    </>
  );
}

/** แท็บสิทธิ์วันหยุด: ตั้งวิธีหยุดของแต่ละแผนก + ตั้งเฉพาะคน */
async function QuotaTab({ year, calDays, calPassed, sp, tabs }: { year: number; calDays: number; calPassed: number; sp: { ok?: string; error?: string }; tabs: React.ReactNode }) {
  const [deptRows, staffRows, usage, annual] = await Promise.all([
    db
      .select({
        id: departments.id,
        name: departments.name,
        mode: departments.holidayMode,
        quota: departments.holidayQuota,
      })
      .from(departments)
      .orderBy(asc(departments.name)),
    db
      .select({
        id: employees.id,
        code: employees.code,
        firstName: employees.firstName,
        lastName: employees.lastName,
        nickname: employees.nickname,
        deptId: employees.departmentId,
        startDate: employees.startDate,
        mode: employees.holidayMode,
        quota: employees.holidayQuota,
        note: employees.holidayNote,
      })
      .from(employees)
      .where(activeStaff)
      .orderBy(asc(employees.code)),
    holidayUsage(year),
    holidayOverrides(`${year}-01-01`, `${year}-12-31`),
  ]);
  const depts: QDept[] = deptRows.map((d) => ({ id: d.id, name: d.name, mode: d.mode === "quota" ? "quota" : "cal", quota: d.quota }));
  const staff: QStaff[] = staffRows.map((e) => ({
    id: e.id,
    code: e.code,
    name: `${e.firstName} ${e.lastName}`,
    nickname: e.nickname,
    deptId: e.deptId,
    startDate: e.startDate,
    mode: e.mode === "quota" || e.mode === "cal" ? e.mode : null,
    quota: e.quota,
    note: e.note,
    used: usage.get(e.id)?.used ?? 0,
    pending: usage.get(e.id)?.pending ?? 0,
    annual: annual.get(e.id)?.get(year),
  }));
  const overrideCount = new Map<number, number>();
  const headcount = new Map<number, number>();
  for (const e of staff) {
    if (!e.deptId) continue;
    headcount.set(e.deptId, (headcount.get(e.deptId) ?? 0) + 1);
    if (e.mode || e.annual !== undefined) overrideCount.set(e.deptId, (overrideCount.get(e.deptId) ?? 0) + 1);
  }

  return (
    <>
      {tabs}
      <Flash ok={sp.ok} error={sp.error} />
      <div className="space-y-5">
        <Card
          title="สิทธิ์ของแต่ละแผนก"
          subtitle={`คนในแผนกใช้ค่านี้อัตโนมัติ ยกเว้นคนที่ตั้งเฉพาะคนไว้ด้านล่าง · ปฏิทินบริษัทปี ${year + 543} มี ${calDays} วัน`}
          padded={false}
          actions={<StepNav label={`ปี ${year + 543}`} prev={`?tab=quota&year=${year - 1}`} next={`?tab=quota&year=${year + 1}`} />}
        >
          <Table flush head={["แผนก", "คน", "ตั้งเฉพาะคน", "วิธีหยุด / สิทธิ์ต่อปี"]} empty={!depts.length && "ยังไม่มีแผนก"}>
            {deptRows.map((d, i) => (
              <tr key={d.id}>
                <td className="font-medium">{d.name}</td>
                <td className="tabular-nums">{headcount.get(d.id) ?? 0}</td>
                <td>{overrideCount.get(d.id) ? <Badge tone="amber">{overrideCount.get(d.id)} คน</Badge> : <span className="text-stone-400">-</span>}</td>
                <td>
                  <DeptHolidayForm d={depts[i]} year={year} />
                </td>
              </tr>
            ))}
          </Table>
          <p className="px-5 py-3 text-xs text-stone-500">
            ได้สิทธิ์ตามจำนวน: วันหยุดในปฏิทินบริษัทไม่หยุดอัตโนมัติ · พนักงานเลือกวันเองโดยยื่นคำขอ &quot;วันหยุดนักขัตฤกษ์ (ใช้สิทธิ์)&quot; ในหน้ายื่นลา หัวหน้าอนุมัติ · ใช้ครบแล้วยื่นเพิ่มไม่ได้ · เริ่มงานกลางปีได้ตามสัดส่วนเดือน · ไม่สะสมข้ามปี
          </p>
        </Card>
        <Card title="ตั้งเฉพาะคน" subtitle="ค้นหาชื่อจริง นามสกุล รหัส หรือชื่อเล่น แล้วกดเลือกเพื่อตั้งค่า · คนที่ตั้งไว้แล้วแสดงในตารางด้านล่าง" padded={false}>
          <HolidayQuotaPeople depts={depts} staff={staff} year={year} calDays={calDays} calPassed={calPassed} />
        </Card>
      </div>
    </>
  );
}
