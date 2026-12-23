import { addDays, atBkk, bkkDateStr, eachDate, isoWeekday, minutesBetween } from "./time";

export type ShiftLike = {
  startTime: string;
  endTime: string;
  breakMinutes: number;
  lateGraceMinutes: number;
  workDays: string;
  /** รหัสในตารางเวร เช่น D, N, Kn3 */
  code?: string | null;
};

export const DEFAULT_SHIFT: ShiftLike = { startTime: "08:00", endTime: "17:00", breakMinutes: 60, lateGraceMinutes: 0, workDays: "1,2,3,4,5" };

export type Punch = { type: "in" | "out"; punchedAt: Date };
export type LeaveSpan = { startDate: string; endDate: string; days: number; paid: boolean; name: string };
/** ช่วงที่ HR ตั้งว่าไม่ต้องลงเวลา (เช่น ปฏิบัติงานนอกสถานที่) · endDate null = ไม่มีกำหนดสิ้นสุด */
export type ExemptSpan = { startDate: string; endDate: string | null; reason: string };

export type DayStatus = "present" | "late" | "incomplete" | "absent" | "leave" | "holiday" | "off" | "future" | "not_employed" | "untracked" | "exempt";

export type DayRecord = {
  date: string;
  /** กะที่ต้องทำวันนั้น (ตามตารางเวร/กะประจำ) — ไม่มี = หยุด */
  shift?: ShiftLike;
  /** ตรงกับวันทำงานของกะ (ไม่สนวันหยุดนักขัตฯ) */
  workDay: boolean;
  /** วันที่ต้องมาทำงานจริง = วันทำงานของกะ และไม่ใช่วันหยุดนักขัตฯ */
  scheduled: boolean;
  holiday?: string;
  leave?: { name: string; paid: boolean; portion: number };
  /** เหตุผลที่วันนี้ไม่ต้องลงเวลา (HR ตั้งเป็นช่วงวัน เช่น ปฏิบัติงานนอกสถานที่) */
  exemptReason?: string;
  firstIn?: Date;
  lastOut?: Date;
  lateMinutes: number;
  earlyMinutes: number;
  workedMinutes: number;
  status: DayStatus;
};

/** กะข้ามคืน: เลิกงานวันถัดไป (N, D+N) */
export const isOvernight = (shift: Pick<ShiftLike, "startTime" | "endTime">) => shift.endTime <= shift.startTime;

export function shiftWindow(date: string, shift: ShiftLike) {
  const start = atBkk(date, shift.startTime);
  const end = atBkk(isOvernight(shift) ? addDays(date, 1) : date, shift.endTime);
  // หน้าต่างที่นับว่าเป็นการลงเวลาของกะนี้: ก่อนเข้างาน 4 ชม. ถึงหลังเลิกงาน 6 ชม.
  return { start, end, from: new Date(start.getTime() - 4 * 3600_000), to: new Date(end.getTime() + 6 * 3600_000) };
}

export function isWorkDay(date: string, shift: ShiftLike) {
  return shift.workDays.split(",").map(Number).includes(isoWeekday(date));
}

/** สรุปเวลารายวันของพนักงาน 1 คน */
export function summarizeDays(opts: {
  start: string;
  end: string;
  shift: ShiftLike | null;
  punches: Punch[];
  holidays: Map<string, string>;
  leaves: LeaveSpan[];
  employedFrom?: string | null;
  employedTo?: string | null;
  now?: Date;
  /** ตารางเวรรายวัน: มีวันนั้น = ใช้กะนี้ (null = หยุด) แทนกะประจำ */
  roster?: Map<string, ShiftLike | null>;
  /** วันเปิดใช้ระบบลงเวลาจริง: วันก่อนหน้านี้ที่ไม่มีเวลาลงไว้ = "untracked" (ไม่นับขาดงาน) */
  trackFrom?: string | null;
  /** shift = กะประจำ (ตารางเวรทับได้) · roster = ทำงานเฉพาะวันที่จัดเวรไว้ · exempt = ไม่ต้องลงเวลา */
  mode?: "shift" | "roster" | "exempt";
  /** ช่วงวันที่ไม่ต้องลงเวลา (รายคน) — วันทำงานในช่วงนี้นับเป็นมาทำงาน */
  exemptions?: ExemptSpan[];
}): DayRecord[] {
  const baseShift = opts.shift ?? DEFAULT_SHIFT;
  const mode = opts.mode ?? "shift";
  // วันที่จัดเวรไว้ชัด ๆ (มีกะ) ต้องมาทำงานแม้เป็นวันนักขัตฤกษ์ (เช่น พยาบาลที่มีเวรวันหยุด)
  const rostered = (d: string) => !!opts.roster?.get(d);
  const shiftOn = (d: string): ShiftLike | null =>
    opts.roster?.has(d) ? (opts.roster.get(d) ?? null) : mode === "roster" ? null : isWorkDay(d, baseShift) ? baseShift : null;
  const now = opts.now ?? new Date();
  const today = bkkDateStr(now);

  // คิดสัดส่วนวันลาต่อวัน (เช่น ลาครึ่งวัน 0.5)
  const leaveByDate = new Map<string, { name: string; paid: boolean; portion: number }>();
  for (const l of opts.leaves) {
    const dates = eachDate(l.startDate, l.endDate).filter((d) => shiftOn(d) && (!opts.holidays.has(d) || rostered(d)));
    if (!dates.length) continue;
    const portion = Math.min(1, l.days / dates.length);
    for (const d of dates) leaveByDate.set(d, { name: l.name, paid: l.paid, portion });
  }

  return eachDate(opts.start, opts.end).map((date): DayRecord => {
    const today_ = shiftOn(date);
    const shift = today_ ?? baseShift;
    const base: DayRecord = { date, shift: today_ ?? undefined, workDay: !!today_, scheduled: false, lateMinutes: 0, earlyMinutes: 0, workedMinutes: 0, status: "off" };
    if ((opts.employedFrom && date < opts.employedFrom) || (opts.employedTo && date > opts.employedTo)) {
      return { ...base, status: "not_employed" };
    }
    const w = shiftWindow(date, shift);
    const inWin = opts.punches.filter((p) => p.punchedAt >= w.from && p.punchedAt <= w.to);
    const ins = inWin.filter((p) => p.type === "in").map((p) => p.punchedAt);
    const outs = inWin.filter((p) => p.type === "out").map((p) => p.punchedAt);
    const firstIn = ins.length ? new Date(Math.min(...ins.map(Number))) : undefined;
    const lastOut = outs.length ? new Date(Math.max(...outs.map(Number))) : undefined;

    const holiday = opts.holidays.get(date);
    const scheduled = base.workDay && (!holiday || rostered(date));
    const leave = leaveByDate.get(date);
    const exemptReason = opts.exemptions?.find((x) => x.startDate <= date && (!x.endDate || date <= x.endDate))?.reason;
    const rec: DayRecord = { ...base, scheduled, holiday, leave, firstIn, lastOut, exemptReason };

    if (firstIn && lastOut && lastOut > firstIn) {
      rec.workedMinutes = Math.max(0, minutesBetween(firstIn, lastOut) - shift.breakMinutes);
    }
    if (!scheduled) {
      rec.status = holiday ? "holiday" : "off";
      return rec;
    }
    if (leave && leave.portion >= 1) {
      rec.status = "leave";
      return rec;
    }
    if (mode === "exempt" || exemptReason) {
      // ไม่ต้องลงเวลา: ไม่คิดสาย/ออกก่อน/ขาด (ถ้าสแกนไว้ก็ยังแสดงเวลา)
      rec.status = date > today ? "future" : "exempt";
      return rec;
    }
    if (firstIn) {
      const late = minutesBetween(w.start, firstIn);
      if (late > shift.lateGraceMinutes && !(leave && leave.portion > 0)) rec.lateMinutes = late;
    }
    if (lastOut && lastOut < w.end && !(leave && leave.portion > 0)) {
      rec.earlyMinutes = minutesBetween(lastOut, w.end);
    }
    if (!firstIn && !lastOut) {
      rec.status = date > today || (date === today && now < w.end) ? "future" : leave ? "leave" : opts.trackFrom && date < opts.trackFrom ? "untracked" : "absent";
      return rec;
    }
    if (!firstIn || !lastOut) rec.status = date === today && now < w.to ? (rec.lateMinutes ? "late" : "present") : "incomplete";
    else rec.status = rec.lateMinutes ? "late" : "present";
    return rec;
  });
}

export const DAY_STATUS_LABEL: Record<DayStatus, string> = {
  present: "มาทำงาน",
  late: "มาสาย",
  incomplete: "ลงเวลาไม่ครบ",
  absent: "ขาดงาน",
  leave: "ลา",
  holiday: "วันหยุดประจำปี",
  off: "วันหยุด",
  future: "-",
  not_employed: "-",
  untracked: "-",
  exempt: "ไม่ต้องลงเวลา",
};

export function totals(days: DayRecord[]) {
  let scheduled = 0,
    worked = 0,
    absent = 0,
    lateCount = 0,
    lateMinutes = 0,
    paidLeave = 0,
    unpaidLeave = 0,
    paidHolidays = 0,
    incomplete = 0;
  for (const d of days) {
    if (d.status === "not_employed") continue;
    if (d.holiday && d.workDay) paidHolidays++;
    if (!d.scheduled) continue;
    scheduled++;
    if (d.leave) d.leave.paid ? (paidLeave += d.leave.portion) : (unpaidLeave += d.leave.portion);
    if (d.status === "present" || d.status === "late" || d.status === "incomplete" || d.status === "exempt") worked++;
    if (d.status === "incomplete") incomplete++;
    if (d.status === "absent") absent++;
    if (d.lateMinutes > 0) {
      lateCount++;
      lateMinutes += d.lateMinutes;
    }
  }
  return { scheduled, worked, absent, lateCount, lateMinutes, paidLeave, unpaidLeave, paidHolidays, incomplete };
}
