import { asc, eq, ne } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { departments, employeeLicenses, employees } from "@/db/schema";
import { EmployeePicker } from "@/components/employee-picker";
import { FilterSelect } from "@/components/filter-bar";
import { Badge, Card, Flash, PageHeader, Stat, Table } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { licenseStatus } from "@/lib/license";
import { fmtDate } from "@/lib/time";
import { fullName } from "@/lib/util";
import { LicenseForm } from "./license-ui";
import { activeStaff } from "@/lib/scope";

export const metadata = { title: "ใบอนุญาต / ใบรับรอง" };

const FILTERS = [
  { value: "due", label: "หมดอายุ / ใกล้หมด (60 วัน)" },
  { value: "expired", label: "หมดอายุแล้ว" },
  { value: "all", label: "ทั้งหมด" },
];

export default async function LicensesPage({ searchParams }: { searchParams: Promise<{ show?: string; ok?: string; error?: string }> }) {
  await requireRole("admin", "hr");
  const sp = await searchParams;
  const show = sp.show ?? "due";
  const [rows, emps] = await Promise.all([
    db
      .select({ l: employeeLicenses, e: employees, dept: departments.name })
      .from(employeeLicenses)
      .innerJoin(employees, eq(employeeLicenses.employeeId, employees.id))
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .where(activeStaff)
      .orderBy(asc(employeeLicenses.expiresAt), asc(employees.code)),
    db.select().from(employees).where(activeStaff).orderBy(asc(employees.code)),
  ]);
  const withStatus = rows.map((x) => ({ ...x, st: licenseStatus(x.l.expiresAt) }));
  const shown = withStatus.filter(({ st }) => (show === "all" ? true : show === "expired" ? st.key === "expired" : ["expired", "urgent", "soon"].includes(st.key)));
  const count = (k: string[]) => withStatus.filter(({ st }) => k.includes(st.key)).length;

  return (
    <>
      <PageHeader title="ใบอนุญาต / ใบรับรอง" subtitle="ใบประกอบวิชาชีพ CPR การอบรม — ระบบแจ้งเตือนพนักงานและ HR ก่อนหมดอายุ 60 / 30 / 7 วัน" />
      <Flash ok={sp.ok} error={sp.error} />
      <div className="mb-5 grid grid-cols-3 gap-3">
        <Stat label="หมดอายุแล้ว" value={count(["expired"])} tone={count(["expired"]) ? "bad" : "good"} />
        <Stat label="เหลือไม่เกิน 7 วัน" value={count(["urgent"])} tone={count(["urgent"]) ? "bad" : "good"} />
        <Stat label="เหลือ 8–60 วัน" value={count(["soon"])} tone={count(["soon"]) ? "warn" : "good"} hint={`ทั้งหมด ${withStatus.length} ใบ`} />
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <Card
          title={`${FILTERS.find((f) => f.value === show)?.label ?? "ใบอนุญาต"} · ${shown.length} ใบ`}
          subtitle="แถวสีแดง = หมดอายุแล้ว หรือเหลือไม่เกิน 7 วัน · สีส้ม = เหลือไม่เกิน 60 วัน"
          padded={false}
          actions={<FilterSelect param="show" value={show === "due" ? "" : show} label="แสดง" placeholder={FILTERS[0].label} options={FILTERS.slice(1)} className="min-w-56" />}
        >
          <Table flush head={["พนักงาน", "ใบอนุญาต", "หมดอายุ", "สถานะ"]} empty={!shown.length}>
            {shown.map(({ l, e, dept, st }) => (
              <tr key={l.id} data-href={`/personnel/${e.id}#licenses`} className={st.tone === "red" ? "bg-rose-50/70" : st.tone === "amber" ? "bg-amber-50/60" : undefined}>
                <td>
                  <Link href={`/personnel/${e.id}#licenses`} className="block font-medium text-brand-900">
                    {fullName(e)}
                  </Link>
                  <span className="text-xs text-stone-500">
                    {e.code}
                    {dept ? ` · ${dept}` : ""}
                  </span>
                </td>
                <td>
                  {l.name}
                  {l.licenseNo && <span className="block text-xs text-stone-500">เลขที่ {l.licenseNo}</span>}
                </td>
                <td className="whitespace-nowrap">{l.expiresAt ? fmtDate(l.expiresAt) : "-"}</td>
                <td>
                  <Badge tone={st.tone}>{st.label}</Badge>
                </td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="เพิ่มใบอนุญาต">
          <LicenseForm
            back="/personnel/licenses"
            picker={
              <>
                <span className="mb-1 block text-sm font-medium text-brand-800">พนักงาน</span>
                <EmployeePicker name="employeeId" options={emps.map((e) => ({ id: e.id, code: e.code, name: fullName(e), nickname: e.nickname }))} />
              </>
            }
          />
        </Card>
      </div>
    </>
  );
}
