import { and, eq, gte, inArray, lte, ne, or, isNull } from "drizzle-orm";
import { db } from "@/db";
import { attendanceExemptions, attendanceLogs, companySettings, departments, employees, holidays, leaveTypes, positions, requests, shifts, type Employee, type Shift } from "@/db/schema";
import { effectiveMode, loadRosterSpan, type AttendanceMode } from "./roster";
import { branchVisible } from "./staff";
import { summarizeDays, totals, type DayRecord, type ExemptSpan, type LeaveSpan, type Punch } from "./attendance";
import { addDays, atBkk } from "./time";
import { countsReal } from "./trial";
import { calendarApplies, holidayModeOf, holidayOverrides, withWorkDays } from "./holiday-entitlement";

export type EmployeeAttendance = {
  employee: Employee;
  shift: Shift | null;
  /** วิธีนับวันทำงานจริง (รวมกฎของตำแหน่ง เช่น ผู้จัดการไม่ต้องลงเวลา) */
  mode: AttendanceMode;
  days: DayRecord[];
  totals: ReturnType<typeof totals>;
};

/** โหลดและสรุปเวลาทำงานของพนักงาน (ทั้งหมด หรือเฉพาะ id ที่ระบุ) ในช่วงวันที่ */
export async function loadAttendance(opts: { start: string; end: string; employeeIds?: number[]; includeResigned?: boolean }) {
  const { start, end, employeeIds } = opts;
  if (employeeIds && employeeIds.length === 0) return [];
  const empFilter = employeeIds ? inArray(employees.id, employeeIds) : undefined;
  const activeFilter = opts.includeResigned ? undefined : or(ne(employees.status, "resigned"), gte(employees.endDate, start));

  const { roster, from, to } = await loadRosterSpan(start, end, employeeIds);
  const [annual, emps, hol, lv, logs, [cfg], exm] = await Promise.all([
    holidayOverrides(from, to, employeeIds),
    db
      .select({ e: employees, shift: shifts, noClock: positions.noClock, deptHolidayMode: departments.holidayMode })
      .from(employees)
      .leftJoin(shifts, eq(employees.shiftId, shifts.id))
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .where(and(empFilter, activeFilter, branchVisible, lte(employees.startDate, end), or(isNull(employees.endDate), gte(employees.endDate, start))))
      .orderBy(employees.code),
    db
      .select()
      .from(holidays)
      .where(and(gte(holidays.date, from), lte(holidays.date, to))),
    db
      .select({
        employeeId: requests.employeeId,
        startDate: requests.startDate,
        endDate: requests.endDate,
        days: requests.days,
        paid: leaveTypes.paid,
        name: leaveTypes.name,
      })
      .from(requests)
      .innerJoin(leaveTypes, eq(requests.leaveTypeId, leaveTypes.id))
      .where(
        and(
          eq(requests.type, "leave"),
          eq(requests.status, "approved"),
          lte(requests.startDate, to),
          gte(requests.endDate, from),
          countsReal,
          employeeIds ? inArray(requests.employeeId, employeeIds) : undefined,
        ),
      ),
    db
      .select({ employeeId: attendanceLogs.employeeId, type: attendanceLogs.type, punchedAt: attendanceLogs.punchedAt })
      .from(attendanceLogs)
      .where(
        and(
          gte(attendanceLogs.punchedAt, atBkk(addDays(from, -1))),
          lte(attendanceLogs.punchedAt, atBkk(addDays(to, 3))),
          employeeIds ? inArray(attendanceLogs.employeeId, employeeIds) : undefined,
        ),
      ),
    db.select({ attendanceFrom: companySettings.attendanceFrom }).from(companySettings).where(eq(companySettings.id, 1)),
    db
      .select({ employeeId: attendanceExemptions.employeeId, startDate: attendanceExemptions.startDate, endDate: attendanceExemptions.endDate, reason: attendanceExemptions.reason })
      .from(attendanceExemptions)
      .where(
        and(
          lte(attendanceExemptions.startDate, to),
          or(isNull(attendanceExemptions.endDate), gte(attendanceExemptions.endDate, from)),
          employeeIds ? inArray(attendanceExemptions.employeeId, employeeIds) : undefined,
        ),
      ),
  ]);

  const holidayMap = new Map(hol.map((h) => [h.date, h.name]));
  const leavesBy = new Map<number, LeaveSpan[]>();
  for (const l of lv) {
    if (!l.startDate || !l.endDate) continue;
    const arr = leavesBy.get(l.employeeId) ?? [];
    arr.push({ startDate: l.startDate, endDate: l.endDate, days: Number(l.days ?? 1), paid: l.paid, name: l.name });
    leavesBy.set(l.employeeId, arr);
  }
  const exemptBy = new Map<number, ExemptSpan[]>();
  for (const x of exm) exemptBy.set(x.employeeId, [...(exemptBy.get(x.employeeId) ?? []), x]);
  const punchesBy = new Map<number, Punch[]>();
  for (const p of logs) {
    const arr = punchesBy.get(p.employeeId) ?? [];
    arr.push({ type: p.type, punchedAt: p.punchedAt });
    punchesBy.set(p.employeeId, arr);
  }

  const noHolidays = new Map<string, string>();
  return emps.map(({ e, shift, noClock, deptHolidayMode }): EmployeeAttendance => {
    const mode = effectiveMode(e, noClock);
    const fallback = holidayModeOf(e, deptHolidayMode ? { holidayMode: deptHolidayMode, holidayQuota: null } : null);
    const yearly = annual.get(e.id);
    const calendar = yearly ? new Map([...holidayMap].filter(([date]) => calendarApplies(date, fallback, yearly)))
      : fallback === "cal" ? holidayMap : noHolidays;
    const days = summarizeDays({
      mode,
      start,
      end,
      // วันทำงานต่อสัปดาห์เฉพาะคน (ถ้าตั้งไว้) แทนวันทำงานของกะ
      shift: withWorkDays(shift, e.workDays),
      punches: punchesBy.get(e.id) ?? [],
      // ได้สิทธิ์วันหยุดตามจำนวน (เลือกวันเอง) → วันหยุดบริษัทไม่หยุดอัตโนมัติ ใช้สิทธิ์ผ่านคำขอ PH ที่อนุมัติแล้วแทน
      holidays: calendar,
      leaves: leavesBy.get(e.id) ?? [],
      employedFrom: e.startDate,
      employedTo: e.endDate,
      trackFrom: cfg?.attendanceFrom,
      exemptions: exemptBy.get(e.id),
      // ตารางเวร (ถ้าจัดไว้) แทนกะประจำรายวัน
      roster: roster.get(e.id),
    });
    return { employee: e, shift, mode, days, totals: totals(days) };
  });
}
