import { and, asc, eq, ilike, isNotNull, lte, ne, or, type SQL } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { branches, departments, employeeLicenses, employeePhotos, employees, positions, users } from "@/db/schema";
import { Avatar } from "@/components/avatar";
import { CsvIcon, Icon } from "@/components/icons";
import { deptOptions } from "@/lib/dept-options";
import { licenseStatus, type LicenseStatus } from "@/lib/license";
import { FilterSheet, SearchBox, SheetField } from "@/components/filter-sheet";
import { Badge, DesktopOnly, Flash, Input, LinkButton, MobileCard, MobileList, PageHeader, Select, Table, btn } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { addDays, bkkDateStr, fmtDate } from "@/lib/time";
import { cn, fullName, ROLE_LABEL, STATUS_LABEL } from "@/lib/util";
import { activeStaff, branchVisible } from "@/lib/scope";

export const metadata = { title: "พนักงาน" };

export default async function PersonnelPage({ searchParams }: { searchParams: Promise<{ q?: string; branch?: string; dept?: string; status?: string; ok?: string; error?: string }> }) {
  await requireRole("admin", "hr");
  const sp = await searchParams;
  const conds: SQL[] = [branchVisible]; // ซ่อนพนักงานสาขาที่ปิดใช้งาน
  if (sp.q) {
    // พิมพ์หลายคำได้ เช่น "ชื่อ นามสกุล" — ทุกคำต้องเจอในรหัส ชื่อ นามสกุล หรือชื่อเล่น
    for (const w of sp.q.trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
      const q = `%${w}%`;
      conds.push(or(ilike(employees.code, q), ilike(employees.firstName, q), ilike(employees.lastName, q), ilike(employees.nickname, q))!);
    }
  }
  if (sp.branch) conds.push(eq(employees.branchId, Number(sp.branch)));
  if (sp.dept) conds.push(eq(employees.departmentId, Number(sp.dept)));
  if (sp.status) conds.push(eq(employees.status, sp.status as "active"));

  const [rows, br, dueLicenses, dp] = await Promise.all([
    db
      .select({ e: employees, branch: branches.name, dept: departments.name, pos: positions.name, role: users.role, photoAt: employeePhotos.updatedAt })
      .from(employees)
      .leftJoin(employeePhotos, eq(employeePhotos.employeeId, employees.id))
      .leftJoin(branches, eq(employees.branchId, branches.id))
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .leftJoin(users, eq(users.employeeId, employees.id))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(asc(employees.code))
      .limit(500),
    db.select().from(branches).orderBy(asc(branches.code)),
    // ใบอนุญาตที่หมดแล้ว / เหลือไม่เกิน 30 วัน (เกณฑ์เดียวกับตัวเลขบนเมนู)
    db
      .select({ employeeId: employeeLicenses.employeeId, name: employeeLicenses.name, expiresAt: employeeLicenses.expiresAt })
      .from(employeeLicenses)
      .innerJoin(employees, eq(employeeLicenses.employeeId, employees.id))
      .where(and(isNotNull(employeeLicenses.expiresAt), lte(employeeLicenses.expiresAt, addDays(bkkDateStr(), 30)), activeStaff)),
    db.select({ id: departments.id, name: departments.name }).from(departments).orderBy(asc(departments.name)),
  ]);
  // ต่อคน เก็บใบที่ใกล้หมด/หมดก่อนที่สุด
  const licenseAlert = new Map<number, { name: string; st: LicenseStatus }>();
  for (const l of dueLicenses) {
    const st = licenseStatus(l.expiresAt);
    const cur = licenseAlert.get(l.employeeId);
    if (!cur || (st.days ?? 0) < (cur.st.days ?? 0)) licenseAlert.set(l.employeeId, { name: l.name, st });
  }
  const rowTone = (id: number) => {
    const a = licenseAlert.get(id);
    return a ? (a.st.tone === "red" ? "bg-rose-50/70" : "bg-amber-50/60") : undefined;
  };
  const LicenseFlag = ({ id }: { id: number }) => {
    const a = licenseAlert.get(id);
    if (!a) return null;
    return (
      <span className="mt-0.5 block text-xs font-medium text-rose-700" title={a.name}>
        ใบอนุญาต{a.st.key === "expired" ? "หมดอายุแล้ว" : a.st.days === 0 ? "หมดอายุวันนี้" : ` เหลือ ${a.st.days} วัน`}
      </span>
    );
  };

  /** สถานะ: พ้นสภาพแสดงหมายเหตุ + วันที่สีเทา (สีแดงทำให้เข้าใจว่ามีปัญหาต้องแก้) */
  const StatusTag = ({ e }: { e: (typeof rows)[number]["e"] }) =>
    e.status === "resigned" ? (
      <span className="inline-flex flex-col items-start gap-0.5">
        <Badge>{e.endNote || STATUS_LABEL.resigned}</Badge>
        <span className="text-xs whitespace-nowrap text-stone-500">{e.endDate ? fmtDate(e.endDate) : "ไม่ระบุวันที่"}</span>
      </span>
    ) : (
      <Badge tone={e.status === "active" ? "green" : "blue"}>{STATUS_LABEL[e.status]}</Badge>
    );

  // ดาวน์โหลด CSV ตามตัวกรองที่เลือกอยู่ (เปิดใน Excel ได้ ภาษาไทยไม่เพี้ยน)
  const csvHref = `/api/reports/employees?${new URLSearchParams(Object.entries({ q: sp.q ?? "", branch: sp.branch ?? "", dept: sp.dept ?? "", status: sp.status ?? "" }).filter(([, v]) => v)).toString()}`;

  return (
    <>
      <PageHeader
        title="พนักงาน"
        subtitle={`ข้อมูลพนักงานทั้งหมด ${rows.length} คน`}
        actions={
          <>
            <a href={csvHref} download className={btn.secondary}>
              <CsvIcon className="size-5" /> ดาวน์โหลด CSV
            </a>
            <LinkButton href="/personnel/licenses" variant="secondary">
              ใบอนุญาต / ใบรับรอง
            </LinkButton>
            <LinkButton href="/personnel/new">+ เพิ่มพนักงาน</LinkButton>
          </>
        }
      />
      <Flash ok={sp.ok} error={sp.error} />
      {licenseAlert.size > 0 && (
        <Link
          href="/personnel/licenses"
          className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[15px] text-rose-800 shadow-card hover:bg-rose-100/70 sm:text-sm"
        >
          <Icon name="alert" className="size-5 shrink-0" />
          <span className="flex-1">
            ใบอนุญาตหมดอายุ / ใกล้หมด (ภายใน 30 วัน) {dueLicenses.length} ใบ ของพนักงาน {licenseAlert.size} คน — แถวสีแดงในตารางด้านล่าง
          </span>
          <span className="inline-flex items-center gap-0.5 font-medium">
            ดูรายการ <Icon name="chevronRight" className="size-4" />
          </span>
        </Link>
      )}
      <form className="mb-4 flex gap-2 sm:grid sm:grid-cols-2 lg:grid-cols-[1fr_190px_190px_170px_auto]">
        <SearchBox>
          <Input name="q" enterKeyHint="search" placeholder="ค้นหาชื่อ ชื่อเล่น รหัส" defaultValue={sp.q} className="pl-11 sm:pl-3.5" />
        </SearchBox>
        <FilterSheet submit done="ดูรายชื่อ" count={[sp.branch, sp.dept, sp.status].filter(Boolean).length} clearHref={sp.q ? `/personnel?q=${encodeURIComponent(sp.q)}` : "/personnel"}>
          <SheetField label="สาขา">
            <Select name="branch" placeholder="ทุกสาขา" defaultValue={sp.branch ?? ""} options={br.filter((b) => b.active || String(b.id) === sp.branch).map((b) => ({ value: b.id, label: b.name }))} />
          </SheetField>
          <SheetField label="แผนก">
            <Select name="dept" placeholder="ทุกแผนก" defaultValue={sp.dept ?? ""} options={deptOptions(dp)} />
          </SheetField>
          <SheetField label="สถานะ">
            <Select name="status" placeholder="ทุกสถานะ" defaultValue={sp.status ?? ""} options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
          </SheetField>
        </FilterSheet>
        <button className={cn(btn.secondary, "max-sm:hidden")}>ค้นหา</button>
      </form>
      <MobileList empty={!rows.length}>
        {rows.map(({ e, branch, pos, photoAt }) => (
          <MobileCard key={e.id} href={`/personnel/${e.id}`} className={licenseAlert.get(e.id) ? (licenseAlert.get(e.id)!.st.tone === "red" ? "border-rose-200! bg-rose-50!" : "border-amber-200! bg-amber-50!") : undefined}>
            <div className="flex items-center gap-3">
              <Avatar name={fullName(e)} employeeId={e.id} version={photoAt?.getTime()} size={48} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-base font-semibold text-brand-900">
                  {fullName(e)}
                  {e.nickname && <span className="font-normal text-stone-500"> ({e.nickname})</span>}
                  {e.isTest && <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 align-middle text-[11px] font-medium text-amber-800">ทดสอบ</span>}
                </div>
                <div className="text-sm text-stone-600">
                  {e.code} · {pos ?? "-"}
                </div>
                <div className="text-sm text-stone-500">{branch ?? "-"}</div>
                <LicenseFlag id={e.id} />
              </div>
              <StatusTag e={e} />
            </div>
          </MobileCard>
        ))}
      </MobileList>
      <DesktopOnly>
        <Table head={["รหัส", "ชื่อ-สกุล", "สาขา", "แผนก / ตำแหน่ง", "เริ่มงาน", "สถานะ", "บัญชีผู้ใช้"]} empty={!rows.length}>
          {rows.map(({ e, branch, dept, pos, role, photoAt }) => (
            <tr key={e.id} data-href={`/personnel/${e.id}`} className={e.status === "resigned" ? undefined : rowTone(e.id)}>
              <td>
                <Link href={`/personnel/${e.id}`} className="font-medium text-brand-600">
                  {e.code}
                </Link>
              </td>
              <td>
                <Link href={`/personnel/${e.id}`} className="flex items-center gap-2.5">
                  <Avatar name={fullName(e)} employeeId={e.id} version={photoAt?.getTime()} size={32} />
                  <span>
                    {fullName(e)}
                    {e.nickname && <span className="text-stone-400"> ({e.nickname})</span>}
                    {e.isTest && <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 align-middle text-[11px] font-medium text-amber-800">ทดสอบ</span>}
                    <LicenseFlag id={e.id} />
                  </span>
                </Link>
              </td>
              <td>{branch ?? "-"}</td>
              <td>
                {dept ?? "-"}
                <div className="text-xs text-stone-400">{pos}</div>
              </td>
              <td>{fmtDate(e.startDate)}</td>
              <td>
                <StatusTag e={e} />
              </td>
              <td>{role ? ROLE_LABEL[role] : <span className="text-xs text-amber-600">ยังไม่มี</span>}</td>
            </tr>
          ))}
        </Table>
      </DesktopOnly>
    </>
  );
}
