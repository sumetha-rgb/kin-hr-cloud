import type { Punch, ShiftLike } from "./attendance";
import { addDays, atBkk, bkkDateStr, minutesBetween } from "./time";

export const isOvernight = (shift: Pick<ShiftLike, "startTime" | "endTime">) => shift.endTime <= shift.startTime;

export function shiftWindow(date: string, shift: Pick<ShiftLike, "startTime" | "endTime">) {
  const start = atBkk(date, shift.startTime);
  const end = atBkk(isOvernight(shift) ? addDays(date, 1) : date, shift.endTime);
  return { start, end, from: new Date(+start - 4 * 3600_000), to: new Date(+end + 6 * 3600_000) };
}

type ScheduledShift = Pick<ShiftLike, "startTime" | "endTime" | "code"> & { date: string };

/** ปุ่มลงเวลาใช้เฉพาะรอบของเวรปัจจุบัน ส่วนประวัติยังแสดงทุกรายการของวันนี้ */
export function punchSummary<T extends Punch>(rows: T[], shifts: ScheduledShift[], open: T | null, now: Date) {
  const today = bkkDateStr(now);
  const dayStart = atBkk(today);
  const windows = shifts.map((s) => ({ ...s, ...shiftWindow(s.date, s) })).sort((a, b) => +a.start - +b.start);
  const current = windows.findLast((s) => s.from <= now);
  const upcoming = windows.find((s) => s.from > now);
  const logs = rows.filter((p) => p.punchedAt >= dayStart || p === open);
  // เวรที่ยังไม่ได้ออกมีสิทธิ์ก่อนเสมอ แม้เข้าช่วงสแกนของเวรถัดไปแล้ว
  const rounds = current && (!open || open.punchedAt >= current.from)
    ? logs.filter((p) => p.punchedAt >= current.from)
    : logs;
  const firstIn = rounds.find((p) => p.type === "in");
  const lastOut = rounds.findLast((p) => p.type === "out");
  const complete = !!firstIn && !!lastOut && rounds.at(-1)?.type === "out" && lastOut.punchedAt > firstIn.punchedAt;
  const state = open ? "out" as const : complete ? "done" as const : "in" as const;
  const pending = state === "in" && current && now < current.end && !firstIn ? current : null;
  const midnight = atBkk(addDays(today, 1));
  const refreshAt = Math.min(+midnight, upcoming ? +upcoming.from : Infinity,
    pending ? +(now < pending.start ? pending.start : pending.end) : Infinity);
  return { logs, rounds, firstIn, lastOut, state, pending, upcoming, refreshAt, windowKey: +(current?.start ?? dayStart) };
}

type Slot = ReturnType<typeof shiftWindow> & { date: string; nextStart?: Date };
export type Roster = Map<string, ShiftLike | null>;

/** ต่อเฉพาะเวลาตามตารางที่ชนกันพอดี ไม่ใช้ช่วงเผื่อสแกนเข้า/ออกเป็นเวลาเวร */
export function rosterRuns(roster: Roster) {
  const runs: Slot[][] = [];
  for (const [date, shift] of [...roster].sort(([a], [b]) => a.localeCompare(b))) {
    if (!shift) continue;
    const slot = { date, ...shiftWindow(date, shift) };
    const prev = runs.at(-1);
    if (prev && +prev.at(-1)!.end === +slot.start) prev.push(slot);
    else runs.push([slot]);
  }
  // ถ้ามีช่องว่างสั้นกว่าเวลาผ่อนผัน หยุดรับออกเมื่อกะใหม่เริ่มแล้ว
  for (const [i, run] of runs.entries()) {
    const prev = runs[i - 1]?.at(-1);
    if (prev && prev.end < run[0].start) {
      prev.nextStart = run[0].start;
      if (prev.to >= run[0].start) prev.to = new Date(+run[0].start - 1);
    }
  }
  return runs;
}

/** เลือกเวรที่กำลังทำอยู่ก่อนเวรที่ยังไม่ถึงเวลาเริ่ม */
export function runAtEntry(roster: Roster, entry: Date) {
  const candidates = rosterRuns(roster).filter((r) => entry >= r[0].from && entry < r.at(-1)!.end);
  return candidates.findLast((r) => entry >= r[0].start) ?? candidates[0];
}

export const OPEN_HOURS = 18;
export function isOpenPunch(entry: Date, now: Date, run?: Slot[]) {
  if (entry > now) return false;
  const last = run?.at(-1);
  if (last?.nextStart && now >= last.nextStart) return false;
  if (run && last && (run.length > 1 || +last.end - +run[0].start > OPEN_HOURS * 3600_000)) {
    return entry >= run[0].from && entry < last.end && now <= last.to;
  }
  return +now - +entry <= OPEN_HOURS * 3600_000;
}

export type ShiftTimes = {
  firstIn?: Date;
  lastOut?: Date;
  /** ขอบเขตสำหรับคำนวณเท่านั้น ไม่ใช่การสแกนจริง */
  continuedIn?: boolean;
  continuedOut?: boolean;
  activeRun?: boolean;
  repeatedIn?: Date;
};

/** กระจายรอบเข้า–ออกลงแต่ละเวร โดยไม่สร้างรายการลงเวลาในฐานข้อมูล */
export function splitRuns(roster: Roster, punches: Punch[], now: Date) {
  const byDate = new Map<string, ShiftTimes>();
  const sorted = [...punches].sort((a, b) => +a.punchedAt - +b.punchedAt);
  const runs = rosterRuns(roster);
  for (const [index, run] of runs.entries()) {
    const prev = runs[index - 1]?.at(-1);
    const next = runs[index + 1]?.[0];
    const last = run.at(-1)!;
    const rows = sorted.filter(({ punchedAt: at, type }) => {
      if (at < run[0].from || at > last.to || at > now) return false;
      // ระหว่างสองกะที่มีช่วงพัก: ออกเป็นของกะก่อน เข้าเป็นของกะถัดไป
      if (prev && at < run[0].start && at <= prev.to && (type === "out" || at < prev.end)) return false;
      if (next && type === "in" && at >= last.end && at >= next.from) return false;
      return true;
    });
    if (run.length === 1) {
      byDate.set(last.date, singleShiftTimes(rows, last));
      continue;
    }
    const times = run.map(({ date }) => {
      const day: ShiftTimes = {};
      byDate.set(date, day);
      return day;
    });
    let entry: Date | undefined;
    let start = 0;
    function finish(out?: Date, nextIn?: Date) {
      if (!entry) return;
      const active = !out && !nextIn && isOpenPunch(entry, now, run);
      // หากหมดช่วงลงเวลาแล้วยังไม่มีออก ไม่อนุมานว่าทำงานครบทุกเวร
      const until = out ?? (active ? now : entry);
      let end = start;
      while (end + 1 < run.length && run[end].end < until) end++;
      // มีออกแล้วเข้าใหม่ที่รอยต่อ ให้เก็บเวลาจริงของแต่ละเวร
      if (out && nextIn && end > start && nextIn <= run[end - 1].to) end--;
      for (let i = start; i <= end; i++) {
        const day = times[i];
        if (!day.firstIn) {
          day.firstIn = i === start ? entry : run[i].start;
          day.continuedIn = i > start;
        }
        day.lastOut = i === end ? out : run[i].end;
        day.continuedOut = i < end;
        day.activeRun = active && i === end;
      }
    }
    for (const [j, p] of rows.entries()) {
      const at = p.punchedAt;
      if (p.type === "in") {
        // ระบบเก่าบังคับสแกนเข้าซ้ำหลังจบเวรก่อนจะสแกนออกได้
        if (at >= last.end) {
          times.at(-1)!.repeatedIn = at;
          continue;
        }
        if (entry) finish(undefined, at);
        start = Math.max(0, run.findLastIndex((s) => s.start <= at));
        if (times[start].lastOut && run[start + 1] && at >= run[start + 1].from) start++;
        entry = at;
      } else {
        const next = rows[j + 1];
        if (entry) finish(at, next?.type === "in" ? next.punchedAt : undefined);
        else {
          const i = run.findIndex((s) => at <= s.end);
          times[i < 0 ? times.length - 1 : i].lastOut = at;
        }
        entry = undefined;
      }
    }
    if (entry) finish();
  }
  return byDate;
}

export function singleShiftTimes(rows: Punch[], w: ReturnType<typeof shiftWindow>, scheduled = true) {
  const times: ShiftTimes = {};
  for (const { punchedAt: at, type } of rows) {
    if (at < w.from || at > w.to) continue;
    if (type === "out") {
      if (!times.lastOut || at > times.lastOut) times.lastOut = at;
    } else if (scheduled && at >= w.end) {
      if (!times.repeatedIn || at < times.repeatedIn) times.repeatedIn = at;
    } else if (!times.firstIn || at < times.firstIn) times.firstIn = at;
  }
  return times;
}

export function describeRun(run: Slot[], entry: Date) {
  const first = Math.max(0, run.findLastIndex((s) => s.start <= entry));
  const end = run.at(-1)!.end;
  return { count: run.length - first, end, minutes: minutesBetween(run[first].start, end) };
}
