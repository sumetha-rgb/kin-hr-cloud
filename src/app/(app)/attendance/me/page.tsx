import { and, asc, eq, inArray, sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { auditLogs, employees, users } from "@/db/schema";
import { EmployeePicker } from "@/components/employee-picker";
import { FilterBar, StepNav } from "@/components/filter-bar";
import { DesktopOnly, MobileCard, MobileList, SectionHeader, Stat, Table } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { loadAttendance } from "@/lib/attendance-data";
import { employeeView } from "@/lib/employee-view";
import { getSettings } from "@/lib/payroll-run";
import { canSeeEmployee, visibleEmployeeIds, activeStaff } from "@/lib/scope";
import { addDays, atBkk, bkkDateStr, bkkTimeStr, fmtMonth, isoWeekday, monthRange, WEEKDAY_TH } from "@/lib/time";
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

  const [[row], deletedRows] = await Promise.all([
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
  ]);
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
                  : `กะ ${row.shift ? row.shift.name : "08:00-17:00 (ค่าเริ่มต้น)"}`
            }
          />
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
                      {d.shift && row.mode !== "exempt" && <span className="ml-2 text-xs font-normal text-stone-500">เวร {shiftLabel(d.shift)}</span>}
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
          {u.employeeId === empId && (
            <p className="mt-3 text-sm text-stone-500">
              ลืมสแกนหรือเวลาไม่ถูกต้อง?{" "}
              <Link href="/requests/new?type=time_correction" className="text-brand-600 underline">
                ขอแก้เวลา
              </Link>
            </p>
          )}
        </>
      )}
    </>
  );
}
