import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { departments, employees, positions } from "@/db/schema";
import { inRosterDept } from "./approval";
import { loadTab, matchPeople, nameScore, parseRoster, sheetTabs, tabOfCycle, SheetError, type Match } from "./nurse-sheet";
import { loadPairRoster, loadRoster, shiftsById } from "./roster";
import { activeStaff } from "./staff";
import { eachDate } from "./time";
import { rosterName } from "./util";
import { loadLeaveDays, loadPairWards, loadRosterWards, loadWards } from "./ward";
import { packWard, resolveWard, shiftHalves, type Halves } from "./ward-rules";

export type SheetChange = { date: string; /** ค่าเดิม/ใหม่: "" ไม่มีเวร · "off" หยุด · id กะ */ was: string; now: string; wasW: string; nowW: string; leave?: string };
export type PersonPlan = { id: number; name: string; sheetName: string; pair: boolean; home: number | null; changes: SheetChange[]; unknown: string[]; /** เวรในชีตทุกวันที่อ่านได้: วันที่ → "เวร@วอร์ด" */ sheet: Record<string, string> };
export type SheetPlan = {
  tab: string;
  people: PersonPlan[];
  /** คนที่ตรงกับชีตแล้ว */
  same: number;
  /** แถวที่ยังไม่รู้ว่าเป็นใคร */
  open: Array<{ name: string; count: number; guess?: number; other?: string }>;
  skipped: string[];
  short: number;
  staff: Array<{ id: number; name: string }>;
  /** เวรในชีตของทุกคนที่จับคู่แล้ว (รวมคนที่ตรงกันแล้ว) */
  sheet: Array<{ id: number; v: Record<string, string> }>;
};

/** เทียบเวรในชีตกับเวรในระบบของแผนก-สาขานี้ ตั้งแต่ from ถึงสิ้นรอบ (ยังไม่บันทึกอะไร) */
export async function sheetPlan(o: { sheetId: string; names: Record<string, number>; deptId: number; branchId: number; year: number; month: number; start: string; end: string; from: string }): Promise<SheetPlan> {
  const tab = tabOfCycle(await sheetTabs(o.sheetId), o.year, o.month);
  if (!tab) throw new SheetError("ยังไม่มีแท็บของรอบเวรนี้ในชีต หรือแท็บถูกซ่อนไว้ (ชื่อแท็บต้องเป็นแบบ ม.ค.2570)");
  const dates = eachDate(o.start, o.end);
  const [rows, wards, staffRows, others, byId] = await Promise.all([
    loadTab(o.sheetId, tab.gid),
    loadWards([o.deptId], o.branchId),
    db
      .select({ e: employees, pos: positions.name })
      .from(employees)
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .where(and(activeStaff, eq(employees.branchId, o.branchId), await inRosterDept(o.deptId), or(isNull(positions.noClock), eq(positions.noClock, false)))),
    db
      .select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, nickname: employees.nickname, dept: departments.name })
      .from(employees)
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .where(and(activeStaff, eq(employees.branchId, o.branchId))),
    shiftsById(),
  ]);
  const live = wards.filter((w) => w.active);
  const { people, short } = parseRoster(rows, dates, live);
  const staff = staffRows.map(({ e, pos }) => ({ id: e.id, firstName: e.firstName, lastName: e.lastName, nickname: e.nickname, pos }));
  const info = new Map(staffRows.map(({ e }) => [e.id, { e, pair: e.departmentId !== o.deptId, home: live.find((w) => w.id === e.wardId)?.id ?? null }]));

  const shiftOf = (code: string, h: Halves) => {
    const all = [...byId.values()];
    const s = all.find((x) => x.code === code) ?? all.find((x) => shiftHalves(x).day === h.day && shiftHalves(x).night === h.night);
    if (!s) throw new SheetError(`ยังไม่มีกะ ${code} ในระบบ เพิ่มในหน้าตั้งค่ากะก่อน`);
    return String(s.id);
  };
  const [D, N, DN] = [shiftOf("D", { day: true, night: false }), shiftOf("N", { day: false, night: true }), shiftOf("D+N", { day: true, night: true })];

  const matches = matchPeople(people, staff, o.names);
  const hit = matches.filter((m): m is Match & { id: number } => !!m.id);
  const ownIds = hit.filter((m) => !info.get(m.id)!.pair).map((m) => m.id);
  const pairIds = hit.filter((m) => info.get(m.id)!.pair).map((m) => m.id);
  const [own, pair, ownW, pairW, leaves] = await Promise.all([
    loadRoster(o.start, o.end, ownIds),
    loadPairRoster(o.start, o.end, pairIds),
    loadRosterWards(o.start, o.end, ownIds),
    loadPairWards(o.start, o.end, pairIds),
    loadLeaveDays(o.start, o.end, [...ownIds, ...pairIds]),
  ]);

  const plans = hit.map((m): PersonPlan => {
    const { e, pair: isPair, home } = info.get(m.id)!;
    const cur = (isPair ? pair : own).get(m.id);
    const curW = (isPair ? pairW : ownW).get(m.id);
    // คนที่มีกะประจำ: ไม่มีเวรในชีต = วันหยุด (ไม่งั้นระบบใช้กะประจำแทน)
    const none = !isPair && e.attendanceMode === "shift" ? "off" : "";
    const changes: SheetChange[] = [];
    const unknown: string[] = [];
    const sheet: Record<string, string> = {};
    dates.forEach((date, i) => {
      if (date < o.from) return;
      const c = m.person.days[i];
      // รหัสที่ไม่รู้จัก: ไม่แตะช่องนั้น ให้คนดูเอง
      if (c.unknown) return void unknown.push(`${Number(date.slice(8))}: ${c.unknown}`);
      const h = { day: c.day, night: c.night };
      const now = c.day && c.night ? DN : c.day ? D : c.night ? N : none;
      const has = cur?.has(date);
      const was = !has ? "" : cur!.get(date) === null ? "off" : String(cur!.get(date));
      const nowW = c.day || c.night ? packWard({ d: c.dw ?? home, n: c.nw ?? home ?? c.dw }, home, h) : "";
      sheet[date] = `${now}@${nowW}`;
      const old = byId.get(Number(was));
      const wasW = old ? packWard(resolveWard(curW?.get(date), home, shiftHalves(old)), home, shiftHalves(old)) : "";
      const idle = (v: string) => v === "off" || (v === "" && none === "");
      if ((was === now || (idle(was) && idle(now))) && wasW === nowW) return;
      const leave = c.day || c.night ? leaves.get(m.id)?.get(date) : undefined;
      changes.push({ date, was, now, wasW, nowW, ...(leave?.full ? { leave: leave.name } : {}) });
    });
    return { id: m.id, name: rosterName(e), sheetName: m.person.name, pair: isPair, home, changes, unknown, sheet };
  });

  const known = new Set(staff.map((s) => s.id));
  return {
    tab: tab.name,
    people: plans.filter((p) => p.changes.length || p.unknown.length),
    same: plans.filter((p) => !p.changes.length && !p.unknown.length).length,
    open: matches
      .filter((m) => !m.id && !m.skip && m.person.count > 0)
      .map((m) => {
        // มีชื่อนี้ในระบบ แต่อยู่แผนกอื่น
        const x = m.guess ? undefined : others.filter((e) => !known.has(e.id)).map((e) => ({ e, s: nameScore(m.person.name, { ...e, pos: null }) })).sort((a, b) => b.s - a.s)[0];
        return { name: m.person.name, count: m.person.count, guess: m.guess, other: x && x.s >= 3 ? (x.e.dept ?? "ไม่ระบุแผนก") : undefined };
      }),
    skipped: matches.filter((m) => m.skip).map((m) => m.person.name),
    short,
    sheet: plans.map((p) => ({ id: p.id, v: p.sheet })),
    staff: staffRows
      .filter(({ e }) => !hit.some((m) => m.id === e.id))
      .map(({ e }) => ({ id: e.id, name: rosterName(e) }))
      .sort((a, b) => a.name.localeCompare(b.name, "th")),
  };
}
