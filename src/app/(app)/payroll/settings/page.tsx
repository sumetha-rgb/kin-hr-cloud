import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import Decimal from "decimal.js";
import { db } from "@/db";
import { departments, employees, incomeCategories, incomeItems, requests } from "@/db/schema";
import { StepNav } from "@/components/filter-bar";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Card, Field, Flash, Input, PageHeader, SectionHeader, Stat, Table } from "@/components/ui";
import { Icon } from "@/components/icons";
import { requireFinanceAll } from "@/lib/finance";
import { hourlyRate, normRate, otDetailLines, otLinesAmount, otOptionsOf, otPricer, type OtLine } from "@/lib/ot";
import { getSettings } from "@/lib/payroll-run";
import { activeStaff } from "@/lib/staff";
import { bkkDateStr, fmtMonth, monthRange } from "@/lib/time";
import { fmtMoney, fullName } from "@/lib/util";
import { saveOtSettings, savePaySettings } from "../actions";
import { PayrollTabs } from "../payroll-tabs";
import { countsReal } from "@/lib/trial";
import { IncomeCatalog } from "./income-catalog";

export const metadata = { title: "ตั้งค่าเงินเดือน" };

export default async function PayrollSettingsPage({ searchParams }: { searchParams: Promise<{ m?: string; ok?: string; error?: string }> }) {
  await requireFinanceAll();
  const sp = await searchParams;
  const today = bkkDateStr();
  const [y, m] = (/^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : today.slice(0, 7)).split("-").map(Number);
  const { start, end } = monthRange(y, m);
  const ym = (yy: number, mm: number) => `${mm === 0 ? yy - 1 : mm === 13 ? yy + 1 : yy}-${String(mm === 0 ? 12 : mm === 13 ? 1 : mm).padStart(2, "0")}`;

  const [s, emps, ots, incomeCats, incomeList] = await Promise.all([
    getSettings(),
    db
      .select({ e: employees, dept: departments.name })
      .from(employees)
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .where(activeStaff)
      .orderBy(asc(employees.code)),
    db
      .select({ employeeId: requests.employeeId, hours: requests.otHours, rate: requests.otRate, price: requests.otPrice, date: requests.otDate, status: requests.status })
      .from(requests)
      .where(and(eq(requests.type, "ot"), inArray(requests.status, ["approved", "pending"]), gte(requests.otDate, start), lte(requests.otDate, end), countsReal)),
    db.select().from(incomeCategories).orderBy(asc(incomeCategories.sort), asc(incomeCategories.name)),
    db.select().from(incomeItems).orderBy(asc(incomeItems.sort), asc(incomeItems.name)),
  ]);
  const opts = otOptionsOf(s).map((o) => ({ ...o, rate: normRate(o.rate) }));
  const enabled = opts.filter((o) => o.enabled);
  // ตารางตั้งค่า: แถวที่มีอยู่ + แถวว่างไว้เพิ่ม (รวมไม่เกิน 10)
  const rows = [...opts, ...Array.from({ length: Math.max(2, 6 - opts.length) }, () => ({ rate: "", label: "", enabled: true }))].slice(0, 10);
  const hoursPerDay = Number(s.otHoursPerDay);

  // OT เดือนที่เลือก รายคน
  const byEmp = new Map<number, { approved: OtLine[]; pending: Decimal }>();
  for (const o of ots) {
    const cur = byEmp.get(o.employeeId) ?? { approved: [], pending: new Decimal(0) };
    if (o.status === "approved") cur.approved.push({ rate: o.rate ?? "1.5", hours: o.hours ?? "0", price: o.price, date: o.date });
    else cur.pending = cur.pending.plus(o.hours ?? 0);
    byEmp.set(o.employeeId, cur);
  }
  const monthRows = emps
    .filter(({ e }) => byEmp.has(e.id))
    .map(({ e, dept }) => {
      const x = byEmp.get(e.id)!;
      const { detail, total } = otLinesAmount(otPricer(e, s), x.approved);
      return { e, dept, detail, total, pending: x.pending };
    });
  const monthTotal = monthRows.reduce((a, r) => a.plus(r.total), new Decimal(0));
  const monthHours = monthRows.reduce((a, r) => a.plus(r.detail.reduce((b, d) => b.plus(d.hours), new Decimal(0))), new Decimal(0));
  const pendingHours = monthRows.reduce((a, r) => a.plus(r.pending), new Decimal(0));

  return (
    <>
      <PageHeader title="ตั้งค่าเงินเดือน" subtitle="ประกันสังคม วันจ่ายเงินเดือน และค่าล่วงเวลา (OT) — แก้แล้วกด “คำนวณใหม่” ในงวดที่ยังไม่ปิด" />
      <PayrollTabs />
      <Flash ok={sp.ok} error={sp.error} />

      <form action={savePaySettings} className="mb-8">
        <Card title="ประกันสังคมและการจ่ายเงินเดือน" subtitle="ใช้คำนวณเงินสมทบทุกงวด และใส่ในไฟล์ประกันสังคม / ภ.ง.ด.1 / ไฟล์โอนเงิน">
          <div className="fields grid gap-3 sm:grid-cols-3">
            <Field label="อัตราเงินสมทบ (%)" hint="ลูกจ้างและนายจ้างจ่ายเท่ากัน">
              <Input name="ssoRate" type="number" step="0.01" min={0} max={20} required defaultValue={Number(s.ssoRate)} />
            </Field>
            <Field label="ฐานค่าจ้างต่ำสุด (บาท)">
              <Input name="ssoMinBase" type="number" step="0.01" min={0} required defaultValue={Number(s.ssoMinBase)} />
            </Field>
            <Field label="ฐานค่าจ้างสูงสุด (บาท)" hint={`หักสูงสุดเดือนละ ${fmtMoney((Number(s.ssoMaxBase) * Number(s.ssoRate)) / 100)} บาท`}>
              <Input name="ssoMaxBase" type="number" step="0.01" min={0} required defaultValue={Number(s.ssoMaxBase)} />
            </Field>
            <Field label="วันที่จ่ายเงินเดือน" hint="ใช้เป็นวันที่จ่ายใน ภ.ง.ด.1 (เกินวันที่ 28 จะใช้วันที่ 28)">
              <Input name="payDay" type="number" min={1} max={31} step={1} required defaultValue={s.payDay} />
            </Field>
            <Field label="เลขที่บัญชีนายจ้าง (ประกันสังคม)" hint="10 หลัก ตามหนังสือขึ้นทะเบียนนายจ้าง">
              <Input name="ssoEmployerNo" inputMode="numeric" maxLength={20} defaultValue={s.ssoEmployerNo ?? ""} />
            </Field>
            <Field label="ลำดับที่สาขา (ประกันสังคม)" hint="สำนักงานใหญ่ = 000000">
              <Input name="ssoBranchNo" inputMode="numeric" maxLength={6} defaultValue={s.ssoBranchNo ?? "000000"} />
            </Field>
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-xs text-amber-700">
            <Icon name="alert" className="size-4 shrink-0" />
            ตรวจเพดานค่าจ้างตามประกาศสำนักงานประกันสังคมฉบับล่าสุดก่อนคำนวณเงินเดือน (มีแผนปรับเพดานขึ้นเป็นขั้น ๆ)
          </p>
          <div className="mt-4">
            <SubmitButton>บันทึกประกันสังคมและการจ่ายเงิน</SubmitButton>
          </div>
        </Card>
      </form>

      <SectionHeader title="ค่าล่วงเวลา (OT)" subtitle="วิธีคิดค่าล่วงเวลา อัตราที่ให้พนักงานเลือก และค่า OT ที่แต่ละคนจะได้" />
      <div className="mb-5 grid gap-5 lg:grid-cols-[1fr_1.3fr]">
        <form action={saveOtSettings} className="contents">
          <Card title="วิธีคิดค่าจ้างต่อชั่วโมง" subtitle="ใช้คิดค่า OT ทุกอัตรา">
            <div className="fields grid grid-cols-2 gap-3">
              <Field label="หารด้วยจำนวนวัน (รายเดือน)" hint="กฎหมายใช้ 30 วัน">
                <Input name="otDivisorDays" type="number" min={20} max={31} step={1} required defaultValue={s.otDivisorDays} />
              </Field>
              <Field label="ชั่วโมงทำงานต่อวัน" hint="กฎหมายใช้ 8 ชั่วโมง">
                <Input name="otHoursPerDay" type="number" min={1} max={12} step={0.5} required defaultValue={hoursPerDay} />
              </Field>
            </div>
            <div className="mt-4 space-y-1.5 rounded-2xl bg-brand-50/70 p-4 text-sm text-brand-900">
              <p>
                <b>พนักงานรายเดือน</b> ค่าจ้างต่อชั่วโมง = เงินเดือน ÷ {s.otDivisorDays} ÷ {hoursPerDay}
              </p>
              <p>
                <b>พนักงานรายวัน</b> ค่าจ้างต่อชั่วโมง = ค่าแรงต่อวัน ÷ {hoursPerDay}
              </p>
              <p className="pt-1 text-stone-600">
                ค่า OT = ค่าจ้างต่อชั่วโมง × จำนวนชั่วโมง × อัตรา (เท่า)
                <br />
                ตัวอย่าง เงินเดือน 30,000 ทำ OT 2 ชม. อัตรา 1.5 เท่า ={" "}
                <b className="tabular-nums">{fmtMoney(hourlyRate("monthly", 30000, s).mul(2).mul(1.5).toDecimalPlaces(2))} บาท</b>
              </p>
            </div>
            <p className="mt-3 text-xs text-stone-500">ค่า OT ไม่นำไปคิดประกันสังคม แต่นำไปคิดภาษีรวมกับเงินเดือน</p>
          </Card>

          <Card title="ช่วงเวลา OT ที่ให้พนักงานเลือก" subtitle="แสดงในหน้า ขอ OT · ติ๊กออกเพื่อปิด · ลบชื่อและอัตราเพื่อเอาออก">
            <div className="space-y-2">
              <div className="hidden grid-cols-[auto_1fr_96px] gap-2 px-1 text-xs font-medium text-brand-700 sm:grid">
                <span className="w-10 text-center">เปิด</span>
                <span>ชื่อช่วงเวลา (พนักงานเห็น)</span>
                <span className="text-right">อัตรา (เท่า)</span>
              </div>
              {rows.map((o, i) => (
                <div key={i} className="grid grid-cols-[auto_1fr_84px] items-center gap-2 sm:grid-cols-[auto_1fr_96px]">
                  <label className="flex w-10 justify-center">
                    <span className="sr-only">เปิดใช้</span>
                    <input type="checkbox" name={`enabled_${i}`} defaultChecked={o.enabled} className="size-5 rounded border-brand-300 accent-brand-600 sm:size-4" />
                  </label>
                  <Input name={`label_${i}`} defaultValue={o.label} placeholder={o.rate ? "" : "เพิ่มช่วงเวลาใหม่ เช่น เวรดึก"} aria-label="ชื่อช่วงเวลา" />
                  <Input name={`rate_${i}`} type="number" step={0.1} min={0.1} max={10} defaultValue={o.rate} placeholder="เท่า" aria-label="อัตรา" className="text-right" />
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <SubmitButton>บันทึกการตั้งค่า OT</SubmitButton>
              <SubmitButton variant="ghost" name="reset" value="1" confirm="คืนค่าตามกฎหมาย? (หาร 30 วัน 8 ชม. และอัตรา 1, 1.5, 2, 3 เท่า)">
                คืนค่าตามกฎหมาย
              </SubmitButton>
            </div>
            <p className="mt-3 text-xs text-stone-500">
              ตามกฎหมาย: หลังเลิกงานวันปกติไม่น้อยกว่า 1.5 เท่า · ทำงานในวันหยุด รายเดือน 1 เท่า รายวัน 2 เท่า · ทำเกินเวลาในวันหยุด 3 เท่า
            </p>
          </Card>
        </form>
      </div>

      <Card
        title={`OT ${fmtMonth(y, m)}`}
        subtitle="ยอดจากคำขอ OT ที่อนุมัติแล้ว — จ่ายพร้อมเงินเดือนงวดนี้"
        actions={<StepNav label={fmtMonth(y, m)} prev={`?m=${ym(y, m - 1)}`} next={`?m=${ym(y, m + 1)}`} />}
        padded={false}
        className="mb-5"
      >
        <div className="grid grid-cols-3 gap-3 px-5 pt-3">
          <Stat label="ค่า OT รวม" value={fmtMoney(monthTotal)} tone="good" />
          <Stat label="ชั่วโมงที่อนุมัติ" value={`${Number(monthHours)} ชม.`} />
          <Stat label="รออนุมัติ" value={`${Number(pendingHours)} ชม.`} tone={pendingHours.gt(0) ? "warn" : "default"} />
        </div>
        <Table flush head={["พนักงาน", "ค่าจ้าง/ชม.", "OT ที่อนุมัติ", "ค่า OT", "รออนุมัติ"]} empty={monthRows.length ? false : "เดือนนี้ยังไม่มีคำขอ OT"}>
          {monthRows.map(({ e, dept, detail, total, pending }) => (
            <tr key={e.id}>
              <td>
                <span className="block font-medium text-brand-900">{fullName(e)}</span>
                <span className="block text-xs text-stone-500">
                  {e.code}
                  {dept ? ` · ${dept}` : ""}
                </span>
              </td>
              <td className="tabular-nums">{fmtMoney(otPricer(e, s).hourly.toDecimalPlaces(2))}</td>
              <td className="tabular-nums">
                {detail.length ? detail.flatMap(otDetailLines).map((t) => <span key={t} className="block">{t}</span>) : "-"}
              </td>
              <td className="font-semibold text-brand-900 tabular-nums">{fmtMoney(total)}</td>
              <td>{pending.gt(0) ? <Badge tone="amber">{`${Number(pending)} ชม.`}</Badge> : <span className="text-stone-400">-</span>}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card
        title="ค่า OT ต่อชั่วโมงของแต่ละคน"
        subtitle="ทำ OT 1 ชั่วโมงในแต่ละช่วงเวลา จะได้เท่าไร · “ตั้งเอง” = ราคาเฉพาะคน (กดชื่อเพื่อแก้ที่หน้าข้อมูลพนักงาน หัวข้อ ราคา OT ของคนนี้)"
        padded={false}
      >
        <Table flush head={["พนักงาน", "เงินเดือน / ค่าแรง", "ค่าจ้าง/ชม.", ...enabled.map((o) => `${Number(o.rate)} เท่า`)]} empty={!emps.length}>
          {emps.map(({ e, dept }) => {
            const pr = otPricer(e, s);
            const h = pr.hourly;
            return (
              <tr key={e.id} data-href={`/personnel/${e.id}`}>
                <td>
                  <span className="block font-medium text-brand-900">{fullName(e)}</span>
                  <span className="block text-xs text-stone-500">
                    {e.code}
                    {dept ? ` · ${dept}` : ""}
                  </span>
                </td>
                <td className="tabular-nums">
                  {fmtMoney(e.baseSalary)} <span className="text-xs text-stone-500">{e.payType === "monthly" ? "/เดือน" : "/วัน"}</span>
                </td>
                <td className="tabular-nums">{fmtMoney(h.toDecimalPlaces(2))}</td>
                {enabled.map((o) => (
                  <td key={o.rate} className="font-medium text-brand-900 tabular-nums">
                    {fmtMoney(pr.price(o.rate).toDecimalPlaces(2))}
                    {pr.isCustom(o.rate) && <span className="ml-1.5 rounded-full bg-brand-100 px-2 py-0.5 align-middle text-[11px] font-medium text-brand-800">ตั้งเอง</span>}
                  </td>
                ))}
              </tr>
            );
          })}
        </Table>
      </Card>

      <IncomeCatalog cats={incomeCats} items={incomeList} />
    </>
  );
}
