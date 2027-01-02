import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { auditLogs, employees, requests, users } from "@/db/schema";
import { EmployeePicker } from "@/components/employee-picker";
import { FilterBar, StepNav } from "@/components/filter-bar";
import { Icon } from "@/components/icons";
import { DesktopOnly, MobileCard, MobileList, SectionHeader, Stat, Table } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { isOvernight } from "@/lib/attendance";
import { loadAttendance } from "@/lib/attendance-data";
import { employeeView } from "@/lib/employee-view";
import { getSettings } from "@/lib/payroll-run";
import { canSeeEmployee, visibleEmployeeIds, activeStaff } from "@/lib/scope";
import { addDays, atBkk, bkkDateStr, bkkTimeStr, fmtDateTime, fmtMonth, isoWeekday, monthRange, WEEKDAY_TH } from "@/lib/time";
import { fullName } from "@/lib/util";
import { DayStatusBadge } from "../status-badge";
import { AttendanceBar, AttendanceBarLegend, Frac, parts } from "../summary-bar";

export const metadata = { title: "เวลาทำงานรายเดือน" };

const shiftLabel = (s: { code?: string | null; startTime: string; endTime: string }) => `${s.code ? `${s.code} ` : ""}${s.startTime}-${s.endTime}`;

function shiftMonth(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export default async function MyAttendance({ searchParams }: { searchParams: Promise<{ employee?: string; month?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const empId = Number(sp.employee) || u.employeeId;
  if (!empId) redirect("/attendance/summary");
  if (!(await canSeeEmployee(u, empId))) redirect("/attendance/me");

  const ym = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : bkkDateStr().slice(0, 7);
  const [y, m] = ym.split("-").map(Number);
  const { start, end } = monthRange(y, m);

  const ids = await visibleEmployeeIds(u);
  const pickable =
    u.role === "employee"
      ? []
      : await db
          .select()
          .from(employees)
          .where(ids ? inArray(employees.id, ids) : activeStaff)
          .orderBy(asc(employees.code));

  const own = u.employeeId === empId;
  const [[row], deletedRows, fixes] = await Promise.all([
    loadAttendance({ start, end, employeeIds: [empId], includeResigned: true }),
    // เวลาที่ HR ลบไป (เก็บใน audit log) — แสดงในตารางรายวัน ให้รู้ว่าวันนั้นเคยมีเวลาแล้วถูกลบ
    db
      .select({ detail: auditLogs.detail, at: auditLogs.createdAt, by: users.username })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.userId, users.id))
      .where(
        and(
          eq(auditLogs.action, "delete_punch"),
          sql`(${auditLogs.detail}->>'employeeId')::int = ${empId}`,
          sql`(${auditLogs.detail}->>'punchedAt')::timestamptz >= ${atBkk(start).toISOString()}::timestamptz`,
          sql`(${auditLogs.detail}->>'punchedAt')::timestamptz < ${atBkk(addDays(end, 1)).toISOString()}::timestamptz`,
        ),
      ),
    // คำขอแก้เวลาที่ส่งแล้ว: วันนั้นไม่ต้องชวนให้ขอซ้ำ
    own
      ? db
          .select({ at: requests.correctionAt })
          .from(requests)
          .where(and(eq(requests.employeeId, empId), eq(requests.type, "time_correction"), eq(requests.status, "pending"), gte(requests.correctionAt, atBkk(start)), lt(requests.correctionAt, atBkk(addDays(end, 2)))))
      : Promise.resolve([]),
  ]);
  const fixing = new Set(fixes.flatMap((f) => (f.at ? [bkkDateStr(f.at)] : [])));
  // วันที่ต้องแก้ (ของตัวเอง): ขาดงาน หรือลงเวลาไม่ครบ — รวมไว้บนสุดพร้อมปุ่ม · เวรข้ามคืนออกงานวันถัดไป
  const problems = (own && row?.mode !== "exempt" ? (row?.days ?? []) : [])
    .filter((d) => d.status === "absent" || d.status === "incomplete")
    .map((d) => {
      const kind = d.firstIn ? "out" : "in";
      const date = kind === "out" && d.shift && isOvernight(d.shift) ? addDays(d.date, 1) : d.date;
      return { d, sent: fixing.has(date), href: `/requests/new?type=time_correction&kind=${kind}&date=${date}` };
    })
    .reverse();
  // พนักงานดูของตัวเอง: จำนวนนาทีที่สายแสดงตามที่ตั้งไว้ · หัวหน้า/HR เห็นเสมอ
  const minutes = u.role !== "employee" || employeeView(await getSettings()).lateMinutes;
  const hrView = u.role === "hr" || u.role === "admin";
  const deletedByDay = new Map<string, string[]>();
  for (const d of deletedRows) {
    const p = d.detail as { punchedAt: string; type: "in" | "out"; deleteReason?: string };
    const t = new Date(p.punchedAt);
    const text = `${p.type === "in" ? "เข้า" : "ออก"} ${bkkTimeStr(t)} ถูกลบ${hrView && d.by ? ` โดย ${d.by}` : " โดย HR"} · ${p.deleteReason ?? "ไม่ได้ระบุเหตุผล"}`;
    const k = bkkDateStr(t);
    deletedByDay.set(k, [...(deletedByDay.get(k) ?? []), text]);
  }
  // วันก่อนเปิดใช้ระบบจริง (แสดง "-") ไม่ต้องแสดงรายการที่ลบไปตอนทดลอง
  const Deleted = ({ date, status }: { date: string; status: string }) =>
    status === "untracked"
      ? null
      : (deletedByDay.get(date)?.map((t) => (
          <span key={t} className="mt-1 block text-xs font-normal text-rose-700">
            {t}
          </span>
        )) ?? null);
  const q = (o: Record<string, string>) => "?" + new URLSearchParams({ ...(sp.employee ? { employee: sp.employee } : {}), ...o }).toString();
  const rest = row && row.mode !== "exempt" ? parts(row.totals).rest : 0;

  return (
    <>
      <FilterBar>
        <StepNav label={fmtMonth(y, m)} prev={q({ month: shiftMonth(ym, -1) })} next={q({ month: shiftMonth(ym, 1) })} />
        {pickable.length > 0 && (
          <EmployeePicker
            key={empId}
            variant="filter"
            syncParam="employee"
            allowClear={u.employeeId ? "ตัวฉันเอง" : undefined}
            defaultValue={empId}
            options={pickable.map((e) => ({ id: e.id, code: e.code, name: fullName(e), nickname: e.nickname }))}
            className="min-w-60 flex-1 sm:max-w-80"
          />
        )}
      </FilterBar>

      {!row ? (
        <p className="text-stone-500">ไม่มีข้อมูลการจ้างงานในเดือนนี้</p>
      ) : (
        <>
          <SectionHeader
            title={
              <>
                {fullName(row.employee)} <span className="text-sm font-normal text-stone-400">{row.employee.code}</span>
              </>
            }
            subtitle={
              row.mode === "exempt"
                ? "ไม่ต้องลงเวลา (ไม่นับขาดงานและมาสาย)"
                : row.mode === "roster"
                  ? "ทำงานตามตารางเวร — นับเฉพาะวันที่มีเวร วันอื่นถือว่าหยุด"
                  : row.shift?.name.startsWith("กะ")
                    ? row.shift.name
                    : `กะ ${row.shift ? row.shift.name : "08:00-17:00 (ค่าเริ่มต้น)"}`
            }
          />
          {problems.length > 0 && (
            <section className="mb-4 rounded-3xl border border-amber-300 bg-amber-50 p-4">
              <h2 className="font-semibold text-amber-900">มี {problems.length} วันที่ควรตรวจสอบ</h2>
              <p className="text-sm text-amber-900/80">ถ้ามาทำงานแต่ลืมสแกน กดขอแก้เวลาได้เลย</p>
              <ul className="mt-3 space-y-2">
                {problems.map(({ d, sent, href }) => (
                  <li key={d.date} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-white p-3 ring-1 ring-amber-200">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-brand-900">
                        {WEEKDAY_TH[isoWeekday(d.date)]} {Number(d.date.slice(8))} {fmtMonth(y, m).split(" ")[0]}
                      </span>
                      <span className={d.status === "absent" ? "block text-sm text-rose-700" : "block text-sm text-amber-800"}>
                        {d.status === "absent" ? "ไม่มีเวลาเข้า-ออก" : d.firstIn ? `เข้า ${bkkTimeStr(d.firstIn)} · ไม่ได้สแกนออก` : d.repeatedIn ? `พบสแกนเข้าหลังจบกะ ${fmtDateTime(d.repeatedIn)} · กรุณาตรวจสอบเวลาเข้า` : `ไม่ได้สแกนเข้า · ออก ${d.lastOut ? bkkTimeStr(d.lastOut) : "-"}`}
                      </span>
                    </span>
                    {sent ? (
                      <span className="shrink-0 text-sm font-medium text-stone-600">ส่งคำขอแล้ว รออนุมัติ</span>
                    ) : (
                      <span className="flex shrink-0 gap-2">
                        {d.status === "absent" && (
                          <Link href={`/requests/new?type=leave&date=${d.date}`} className="rounded-xl border border-brand-200 bg-white px-3 py-2 text-sm font-medium text-brand-800 hover:bg-brand-50">
                            ยื่นลา
                          </Link>
                        )}
                        <Link href={href} className="rounded-xl bg-brand-700 px-3 py-2 text-sm font-medium text-white hover:bg-brand-800">
                          ขอแก้เวลา
                        </Link>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-6">
            <Stat label="วันทำงานทั้งเดือน" value={`${row.totals.scheduled} วัน`} hint={rest ? `ยังไม่ถึง / ยังไม่นับ ${rest} วัน` : undefined} />
            <Stat label="มาทำงาน" value={<Frac n={row.totals.worked} d={row.totals.scheduled} />} tone="good" />
            <Stat label="สาย" value={<Frac n={row.totals.lateCount} d={row.totals.scheduled} />} hint={minutes ? `รวม ${row.totals.lateMinutes} นาที` : undefined} tone="warn" />
            <Stat label="ขาด" value={<Frac n={row.totals.absent} d={row.totals.scheduled} />} tone="bad" />
            <Stat label="ลา" value={<Frac n={row.totals.paidLeave + row.totals.unpaidLeave} d={row.totals.scheduled} />} />
            <Stat label="ลงเวลาไม่ครบ" value={<Frac n={row.totals.incomplete} d={row.totals.scheduled} />} tone="warn" />
          </div>
          {row.mode !== "exempt" && row.totals.scheduled > 0 && (
            <div className="mb-4 rounded-3xl border border-brand-200/80 bg-white p-4 shadow-card">
              <AttendanceBar t={row.totals} className="h-3" />
              <AttendanceBarLegend className="mt-2.5" />
            </div>
          )}
          <MobileList>
            {row.days
              .filter((d) => d.status !== "not_employed" && d.status !== "future" && d.status !== "untracked")
              .reverse()
              .map((d) => (
                <MobileCard key={d.date} className={!d.scheduled ? "bg-brand-50/60" : ""}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-brand-900">
                      {WEEKDAY_TH[isoWeekday(d.date)]} {Number(d.date.slice(8))}
                      {d.shift && row.mode !== "exempt" && <span className="ml-2 text-xs font-normal text-stone-500">{row.mode === "roster" ? "เวร" : "กะ"} {shiftLabel(d.shift)}</span>}
                    </div>
                    <DayStatusBadge d={d} minutes={minutes} />
                  </div>
                  <Deleted date={d.date} status={d.status} />
                  {(d.firstIn || d.lastOut) && (
                    <div className="mt-1.5 flex gap-4 text-[15px] tabular-nums text-stone-700">
                      <span>เข้า {d.firstIn ? bkkTimeStr(d.firstIn) : "-"}</span>
                      <span>ออก {d.lastOut ? bkkTimeStr(d.lastOut) : "-"}</span>
                      {minutes && d.lateMinutes > 0 && <span className="text-amber-700">สาย {d.lateMinutes} นาที</span>}
                    </div>
                  )}
                </MobileCard>
              ))}
          </MobileList>
          <DesktopOnly>
            <Table head={["วันที่", "เวร", "เข้า", "ออก", "ชั่วโมงงาน", "สาย", "ออกก่อน", "สถานะ"]}>
              {row.days.map((d) => (
                <tr key={d.date} className={!d.scheduled ? "bg-stone-50/60 text-stone-400" : ""}>
                  <td className="whitespace-nowrap">
                    {WEEKDAY_TH[isoWeekday(d.date)]} {Number(d.date.slice(8))}
                  </td>
                  <td className="text-xs whitespace-nowrap">{row.mode === "exempt" ? "-" : d.shift ? shiftLabel(d.shift) : "หยุด"}</td>
                  <td className="tabular-nums">{d.firstIn ? bkkTimeStr(d.firstIn) : "-"}</td>
                  <td className="tabular-nums">{d.lastOut ? bkkTimeStr(d.lastOut) : "-"}</td>
                  <td>{d.workedMinutes ? `${Math.floor(d.workedMinutes / 60)}:${String(d.workedMinutes % 60).padStart(2, "0")}` : "-"}</td>
                  <td>{d.lateMinutes ? (minutes ? `${d.lateMinutes} นาที` : "สาย") : "-"}</td>
                  <td>{d.earlyMinutes ? `${d.earlyMinutes} นาที` : "-"}</td>
                  <td>
                    <DayStatusBadge d={d} minutes={minutes} />
                    <Deleted date={d.date} status={d.status} />
                  </td>
                </tr>
              ))}
            </Table>
          </DesktopOnly>
          {own && (
            <Link href="/requests/new?type=time_correction" className="mt-4 flex items-center gap-3 rounded-2xl border border-brand-200 bg-white p-4 text-brand-900 hover:bg-brand-50">
              <Icon name="pencil" className="size-5 shrink-0 text-brand-600" />
              <span className="flex-1 text-[15px]">เวลาวันอื่นไม่ถูกต้อง ขอแก้เวลา</span>
              <Icon name="chevronRight" className="size-5 shrink-0 text-brand-400" />
            </Link>
          )}
        </>
      )}
    </>
  );
}
