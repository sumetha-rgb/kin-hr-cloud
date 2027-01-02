import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_SHIFT, summarizeDays, totals, type Punch } from "../src/lib/attendance";
import { describeRun, isOpenPunch, punchSummary, rosterRuns, runAtEntry, type Roster } from "../src/lib/shift-runs";
import { addDays, atBkk, bkkTimeStr } from "../src/lib/time";

const night = { ...DEFAULT_SHIFT, startTime: "20:00", endTime: "08:00", lateGraceMinutes: 16 };
const full = { ...night, startTime: "08:00" };
const dates = Array.from({ length: 5 }, (_, i) => addDays("2026-12-30", i));
const roster: Roster = new Map([[dates[0], night], [dates[1], full], [dates[2], full], [dates[3], night], [dates[4], full]]);
const punch = (type: Punch["type"], d: number, time: string): Punch => ({ type, punchedAt: atBkk(dates[d], time) });
const entry = punch("in", 0, "20:02:12.492");
const exit = punch("out", 3, "08:24:36.067");
const duplicate = punch("in", 3, "08:24:23.905");
const schedule = [{ date: dates[3], ...night, code: "N" }, { date: dates[4], ...full, code: "D+N" }];

test("08:24 duplicate and checkout do not complete the next night shift", () => {
  const rows = [entry, duplicate, exit];
  const before = punchSummary(rows, schedule, null, atBkk(dates[3], "15:59"));
  assert.equal(before.state, "done");
  assert.equal(before.refreshAt, +atBkk(dates[3], "16:00"));
  assert.equal(before.upcoming?.code, "N");
  for (const time of ["16:00", "19:18:51", "20:15"]) {
    const view = punchSummary(rows, schedule, null, atBkk(dates[3], time));
    assert.equal(view.state, "in");
    assert.notEqual(view.windowKey, before.windowKey);
    assert.equal(view.pending?.code, "N");
    assert.deepEqual(view.logs, [duplicate, exit]);
    assert.deepEqual(view.rounds, []);
    assert.equal(view.firstIn, undefined);
    assert.equal(view.lastOut, undefined);
  }
});

test("a new scan starts a separate round, without moving the morning checkout", () => {
  const evening = punch("in", 3, "19:18:51");
  const rows = [entry, duplicate, exit, evening];
  const active = punchSummary(rows, schedule, evening, atBkk(dates[3], "20:10"));
  assert.equal(active.state, "out");
  assert.deepEqual(active.rounds, [evening]);
  assert.equal(active.pending, null);
  const final = punch("out", 3, "23:00");
  const closed = punchSummary([...rows, final], schedule, null, atBkk(dates[3], "23:01"));
  assert.equal(closed.state, "done");
  assert.deepEqual(closed.rounds, [evening, final]);
  const days = report([...rows, punch("out", 4, "08:00")], { end: dates[3], now: atBkk(dates[4], "08:01") });
  assert.equal(days[2].lastOut, exit.punchedAt);
  assert.equal(days[3].firstIn, evening.punchedAt);
  assert.equal(days[3].lateMinutes, 0);
});

test("an open shift has priority, and a non-roster employee retains all rounds", () => {
  const now = atBkk(dates[3], "19:18");
  const active = punchSummary([entry], schedule, entry, now);
  assert.equal(active.state, "out");
  assert.equal(active.pending, null);
  const rows = [duplicate, exit, punch("in", 3, "12:00"), punch("out", 3, "18:00")];
  const ordinary = punchSummary(rows, [], null, now);
  assert.equal(ordinary.state, "done");
  assert.deepEqual(ordinary.rounds, rows);
});

test("a shift starting shortly after midnight can be scanned the evening before", () => {
  const shifts = [{ date: dates[4], ...night, startTime: "01:00" }];
  const view = punchSummary([duplicate, exit], shifts, null, atBkk(dates[3], "21:00"));
  assert.equal(view.state, "in");
  assert.equal(view.pending?.date, dates[4]);
});

function report(punches: Punch[], changes: Partial<Parameters<typeof summarizeDays>[0]> = {}) {
  return summarizeDays({
    mode: "roster", roster, start: dates[0], end: dates[2], punches, shift: null, holidays: new Map(),
    leaves: [], now: atBkk(dates[3], "21:00"), ...changes,
  });
}

test("60h cross-year run stays open through checkout grace, not the next night", () => {
  const run = runAtEntry(roster, entry.punchedAt)!;
  assert.deepEqual(describeRun(run, entry.punchedAt), { count: 3, minutes: 3600, end: atBkk(dates[3], "08:00") });
  assert.equal(isOpenPunch(entry.punchedAt, exit.punchedAt, run), true);
  assert.equal(isOpenPunch(entry.punchedAt, atBkk(dates[3], "14:00"), run), true);
  assert.equal(isOpenPunch(entry.punchedAt, atBkk(dates[3], "14:00:01"), run), false);
  assert.deepEqual(rosterRuns(roster).map((r) => r.length), [3, 2]);
});

test("actual entry and exit are used once, breaks are applied per shift, no synthetic log writes", () => {
  const logs = [exit, duplicate, entry];
  const original = structuredClone(logs);
  const days = report(logs);
  assert.deepEqual(logs, original);
  assert.deepEqual(days.map((d) => [bkkTimeStr(d.firstIn!), bkkTimeStr(d.lastOut!), d.workedMinutes]), [
    ["20:02", "08:00", 657], ["08:00", "08:00", 1380], ["08:00", "08:24", 1404],
  ]);
  assert.deepEqual(days.map((d) => [!!d.continuedIn, !!d.continuedOut]), [[false, true], [true, true], [true, false]]);
  assert.equal(days[2].repeatedIn, duplicate.punchedAt);
  assert.equal(totals(days).worked, 3);
  assert.equal(totals(days).lateMinutes, 0);
  assert.equal(totals(days).absent, 0);
  assert.equal(totals(days).incomplete, 0);
  assert.deepEqual(report(logs, { start: dates[2] }), [days[2]]);
  assert.deepEqual(report(logs, { end: dates[1] }), days.slice(0, 2));
});

test("late entry counts only on first shift, early exit only on final shift", () => {
  const days = report([punch("in", 0, "20:17"), punch("out", 3, "07:36")]);
  assert.deepEqual(days.map((d) => [d.lateMinutes, d.earlyMinutes]), [[17, 0], [0, 0], [0, 24]]);
  assert.equal(totals(report([punch("in", 0, "20:16"), exit])).lateCount, 0);
});

test("active run crosses midnight without marking future dates as worked", () => {
  const days = report([entry], { now: atBkk(dates[1], "16:00") });
  assert.deepEqual(days.map((d) => d.status), ["present", "present", "future"]);
  assert.equal(days[1].activeRun, true);
  assert.equal(days[1].lastOut, undefined);
  assert.equal(days[2].firstIn, undefined);
  const last = report([entry], { now: atBkk(dates[3], "08:23") })[2];
  assert.equal(last.status, "present");
  assert.equal(last.activeRun, true);
  assert.equal(last.lastOut, undefined);
  assert.equal(report([entry])[0].status, "incomplete");
});

test("actual checkout stops continuation even if roster keeps going", () => {
  const days = report([entry, punch("out", 1, "08:00"), punch("in", 1, "08:23"), exit]);
  assert.deepEqual(days.map((d) => d.lateMinutes), [0, 23, 0]);
  assert.equal(days[0].continuedOut, false);
  assert.equal(days[1].continuedIn, false);
  assert.equal(report([entry, punch("out", 1, "08:00")])[1].status, "absent");
});

test("off days, exemptions, full leave and employment boundaries break a run", () => {
  const off = new Map(roster).set(dates[1], null);
  const leave = { startDate: dates[1], endDate: dates[1], days: 1, name: "leave", paid: true };
  for (const changes of [{ roster: off }, { leaves: [leave] }, { exemptions: [{ ...leave, reason: "offsite" }] }, { employedFrom: dates[2] }]) {
    const days = report([entry, exit], changes);
    assert.equal(days[2].firstIn, undefined);
    assert.equal(days[2].status, "incomplete");
    assert.equal(days[2].lateMinutes, 0);
  }
});

test("ordinary shift with both scans after closing needs correction, normal late arrivals still count", () => {
  const options = { mode: "shift" as const, roster: undefined, shift: { ...full, startTime: "09:00", endTime: "18:00" }, start: dates[2] };
  const [bad] = report([punch("in", 2, "19:01:39"), punch("out", 2, "19:01:54")], options);
  assert.deepEqual([bad.status, bad.firstIn, bad.lateMinutes], ["incomplete", undefined, 0]);
  const [ok] = report([punch("in", 2, "09:30"), punch("out", 2, "19:01")], options);
  assert.deepEqual([ok.status, ok.lateMinutes, ok.workedMinutes], ["late", 30, 511]);
  assert.equal(isOpenPunch(entry.punchedAt, exit.punchedAt), false);
});

test("longer than 72 hours and early check-in on previous date", () => {
  const shifts: Roster = new Map(dates.map((d) => [d, { ...full, startTime: "01:00", endTime: "01:00" }]));
  const early = atBkk(addDays(dates[0], -1), "23:15");
  const run = runAtEntry(shifts, early)!;
  assert.equal(isOpenPunch(early, atBkk(dates[4], "22:00"), run), true);
  assert.equal(describeRun(run, early).minutes, 120 * 60);
});

test("a one-hour gap separates punches even when grace windows overlap", () => {
  const shifts: Roster = new Map([[dates[0], night], [dates[1], { ...full, startTime: "09:00", endTime: "18:00" }]]);
  const run = runAtEntry(shifts, entry.punchedAt);
  assert.equal(isOpenPunch(entry.punchedAt, atBkk(dates[1], "09:00"), run), false);
  const days = report([entry, punch("out", 1, "08:10"), punch("in", 1, "08:45"), punch("out", 1, "18:00")],
    { roster: shifts, end: dates[1] });
  assert.deepEqual(days.map((d) => [bkkTimeStr(d.firstIn!), bkkTimeStr(d.lastOut!), !!d.repeatedIn]), [
    ["20:02", "08:10", false], ["08:45", "18:00", false],
  ]);
});
