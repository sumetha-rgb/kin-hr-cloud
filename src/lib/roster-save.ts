import { inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { employees, pairShiftAssignments, shiftAssignments, wards, type SheetPending, type Shift } from "@/db/schema";
import { audit } from "./audit";
import { notify, userIdsOfEmployees, type Notice } from "./notify";
import { effectiveShiftId, loadPairRoster, loadRoster, rosterCycle, shiftsById, shiftShort, type RosterMap } from "./roster";
import { bkkDateStr, eachDate, fmtDate } from "./time";
import { loadPairWards, loadRosterWards, type WardMap } from "./ward";
import { parseWard, resolveWard, shiftHalves } from "./ward-rules";

/** บันทึกเวรและแจ้งพนักงานที่เวรเปลี่ยน — ใช้ร่วมกันระหว่างหน้าจัดเวรกับเวรที่ตามชีตเอง · ผู้เรียกตรวจสิทธิ์ก่อนเสมอ */

/** คนที่แก้ · id 0 = ระบบ (เวรตามชีต) */
export type Editor = { id: number; displayName: string };
/** v = "" (ตามกะประจำ/หยุด) · "off" · id กะ — pair = เวรที่ทำให้อีกฝ่าย · ไม่ส่ง w = คงวอร์ดเดิม */
export type RosterCell = { employeeId: number; date: string; v: string; pair: boolean; w?: string };

export const wardCols = (w: string) => ({ wardId: parseWard(w).d, nightWardId: parseWard(w).n });


/**
 * พนักงาน + เวรก่อนแก้ — pairIds = คนที่กำลังแก้ "เวรที่ทำให้อีกฝ่าย" (ใช้เวรชุดนั้นเทียบ และไม่มีกะประจำ ไม่จัด = ไม่มีเวร)
 * คนหนึ่งคนแก้ได้ทีละชุดต่อการบันทึกหนึ่งครั้ง จึงรวมเป็นแผนที่เดียวได้
 */
export async function loadBefore(start: string, end: string, ids: number[], pairIds: number[]) {
  const [rows, own, pair, byId] = await Promise.all([
    db
      .select({ id: employees.id, shiftId: employees.shiftId, attendanceMode: employees.attendanceMode, workDays: employees.workDays, firstName: employees.firstName, nickname: employees.nickname, wardId: employees.wardId })
      .from(employees)
      .where(inArray(employees.id, [...ids, ...pairIds])),
    loadRoster(start, end, ids),
    loadPairRoster(start, end, pairIds),
    shiftsById(),
  ]);
  const emps = rows.map((e) => (pairIds.includes(e.id) ? { ...e, attendanceMode: "roster" as const } : e));
  return { emps, before: new Map([...own, ...pair]) as RosterMap, byId };
}

/** ลิงก์หน้าเวรของฉันที่ไฮไลต์วันที่เปลี่ยน (รอบของวันแรกที่เปลี่ยน · ไม่เกิน 20 วัน) */
function myRosterHref(marks: string[]) {
  if (!marks.length) return "/roster/me";
  const o = new URLSearchParams({ ym: rosterCycle(marks[0].slice(0, 10)).ym, chg: marks.slice(0, 20).join("|") });
  return `/roster/me?${o.toString()}`;
}

/**
 * แจ้งพนักงานที่เวรเปลี่ยน (เฉพาะวันนี้เป็นต้นไป) — คนที่เวรถูกเอาออกรู้ว่าใครทำแทน · คนที่ได้เวรเพิ่มรู้ว่าทำแทนใคร
 * คืนจำนวนคนที่ได้รับแจ้ง
 */
export async function notifyRosterChanges(
  u: Editor,
  emps: Array<{ id: number; shiftId: number | null; attendanceMode: "shift" | "roster" | "exempt"; workDays?: string | null; firstName: string; nickname: string | null; wardId: number | null }>,
  before: RosterMap,
  after: RosterMap,
  byId: Map<number, Shift>,
  start: string,
  end: string,
  /** วอร์ดของแต่ละช่องก่อน/หลังแก้ — เวรเดิมแต่ย้ายวอร์ดก็ต้องแจ้ง */
  wardMaps: { before: WardMap; after: WardMap },
) {
  const today = bkkDateStr();
  const from = start > today ? start : today;
  if (from > end) return 0;
  const nameOf = (e: (typeof emps)[number]) => e.nickname || e.firstName;
  const wardName = new Map((await db.select({ id: wards.id, name: wards.name }).from(wards)).map((w) => [w.id, w.name]));
  /** ชื่อวอร์ดของเวรนั้น เช่น "Ward 3" · เวร 24 ชม. คนละวอร์ด = "เช้า Ward 3 ดึก Ward 4" · ไม่มีวอร์ด = "" */
  const wardText = (e: (typeof emps)[number], date: string, sid: number | null, map: WardMap) => {
    const s = sid ? byId.get(sid) : undefined;
    if (!s) return "";
    const r = resolveWard(map.get(e.id)?.get(date), e.wardId, shiftHalves(s));
    const [d, n] = [r.d, r.n].map((id) => (id ? wardName.get(id) : undefined));
    return d && n && d !== n ? `เช้า ${d} ดึก ${n}` : (d ?? n ?? "");
  };
  const label = (sid: number | null, ward: string) => (sid ? shiftShort(byId.get(sid)) + (ward ? ` (${ward})` : "") : "หยุด");
  type Change = { emp: (typeof emps)[number]; date: string; was: number | null; now: number | null; wasW: string; nowW: string };
  const changes: Change[] = [];
  for (const d of eachDate(from, end))
    for (const e of emps) {
      const was = effectiveShiftId(e, d, before, byId);
      const now = effectiveShiftId(e, d, after, byId);
      const wasW = wardText(e, d, was, wardMaps.before);
      const nowW = wardText(e, d, now, wardMaps.after);
      if (was !== now || (now && wasW !== nowW)) changes.push({ emp: e, date: d, was, now, wasW, nowW });
    }
  if (!changes.length) return 0;

  // จับคู่ "ใครทำแทนใคร": วันเดียวกัน คนหนึ่งเสียเวร X อีกคนได้เวร X
  const coverFor = new Map<Change, Change>(); // คนที่ได้เวร → คนที่เสียเวร
  const coveredBy = new Map<Change, Change[]>(); // คนที่เสียเวร → คนที่ทำแทน
  for (const g of changes.filter((c) => c.now !== null && c.now !== c.was)) {
    const lost = changes.find((c) => c.date === g.date && c.was === g.now && c.emp.id !== g.emp.id && !coverFor.has(g) && c.now !== g.now);
    if (lost) {
      coverFor.set(g, lost);
      coveredBy.set(lost, [...(coveredBy.get(lost) ?? []), g]);
    }
  }

  const lines = new Map<number, string[]>();
  /** วันที่เปลี่ยนของแต่ละคน (ส่งไปกับลิงก์ → หน้าเวรของฉันใส่กรอบสีส้มที่วันนั้น พร้อมเวรเดิม): "YYYY-MM-DD~เดิม D · ทำแทน นภา" */
  const marks = new Map<number, string[]>();
  for (const c of changes) {
    let t = `${fmtDate(c.date)}: ${label(c.was, c.wasW)} → ${label(c.now, c.nowW)}`;
    let m = `เดิม ${label(c.was, c.wasW)}`;
    const src = coverFor.get(c);
    if (src) (t += ` (ทำแทน ${nameOf(src.emp)})`), (m += ` · ทำแทน ${nameOf(src.emp)}`);
    const subs = coveredBy.get(c);
    if (subs?.length) (t += ` · ${subs.map((x) => nameOf(x.emp)).join(", ")} ทำแทน`), (m += ` · ${subs.map((x) => nameOf(x.emp)).join(", ")} ทำแทน`);
    lines.set(c.emp.id, [...(lines.get(c.emp.id) ?? []), t]);
    marks.set(c.emp.id, [...(marks.get(c.emp.id) ?? []), `${c.date}~${m.replace(/[|~]/g, " ")}`]);
  }

  const userOf = await userIdsOfEmployees([...lines.keys()]);
  // ส่งแจ้งเตือนทุกคนในครั้งเดียว (ข้อความเฉพาะของแต่ละคน)
  const notices = new Map<number, Notice>();
  for (const [empId, ls] of lines) {
    const uid = userOf.get(empId);
    if (!uid || uid === u.id) continue; // คนที่แก้เองไม่ต้องแจ้งตัวเอง
    const covering = changes.some((c) => c.emp.id === empId && coverFor.has(c));
    notices.set(uid, {
      kind: "system",
      title: covering ? "คุณได้รับเวรแทนเพื่อน — ตารางเวรของคุณเปลี่ยน" : `ตารางเวรของคุณเปลี่ยน ${ls.length} วัน`,
      body: [...ls.slice(0, 6), ...(ls.length > 6 ? [`และอีก ${ls.length - 6} วัน`] : []), `แก้โดย ${u.displayName}`].join("\n"),
      href: myRosterHref(marks.get(empId) ?? []),
    });
  }
  if (notices.size) await notify([...notices.keys()], (uid) => notices.get(uid)!);
  return notices.size;
}

/** แจ้งเวรที่ค้างไว้: เทียบเวรก่อนแก้กับเวรตอนนี้ (แก้ไปแก้มาจนกลับเหมือนเดิม = ไม่แจ้ง) */
export async function notifyPending(u: Editor, pending: SheetPending) {
  const all = Object.entries(pending);
  const dates = all.flatMap(([, p]) => Object.keys(p.d)).sort();
  if (!dates.length) return 0;
  const start = dates[0], end = dates.at(-1)!;
  const ids = (pair: boolean) => all.filter(([, p]) => p.pair === pair).map(([id]) => Number(id));
  const [{ emps, before: after, byId }, ownWards, pairWards] = await Promise.all([loadBefore(start, end, ids(false), ids(true)), loadRosterWards(start, end, ids(false)), loadPairWards(start, end, ids(true))]);
  const wardsAfter: WardMap = new Map([...ownWards, ...pairWards]);
  const before: RosterMap = new Map([...after].map(([id, m]) => [id, new Map(m)]));
  const wardsBefore: WardMap = new Map([...wardsAfter].map(([id, m]) => [id, new Map(m)]));
  for (const [key, p] of all) {
    const id = Number(key);
    if (!before.has(id)) before.set(id, new Map());
    if (!wardsBefore.has(id)) wardsBefore.set(id, new Map());
    for (const [date, [v, w]] of Object.entries(p.d)) {
      if (v === "") before.get(id)!.delete(date);
      else before.get(id)!.set(date, v === "off" ? null : Number(v));
      wardsBefore.get(id)!.set(date, w);
    }
  }
  return notifyRosterChanges(u, emps, before, after, byId, start, end, { before: wardsBefore, after: wardsAfter });
}

/**
 * บันทึกช่องที่แก้ แล้วแจ้งพนักงานที่เวรเปลี่ยน · คืนจำนวนคนที่ได้รับแจ้ง
 * hold = ยังไม่แจ้ง: ส่งเวรก่อนแก้ให้ผู้เรียกเก็บไว้ก่อนบันทึก แล้วค่อยเรียก notifyPending
 */
export async function saveCells(u: Editor, cells: RosterCell[], empIds = [...new Set(cells.map((c) => c.employeeId))], hold?: (before: SheetPending) => Promise<unknown>) {
  const pairIds = [...new Set(cells.filter((c) => c.pair).map((c) => c.employeeId))];
  const dates = cells.map((c) => c.date).sort();
  const start = dates[0];
  const end = dates.at(-1)!;

  const ownIds = empIds.filter((id) => !pairIds.includes(id));
  const [{ emps, before, byId }, ownWards, pairWards] = await Promise.all([loadBefore(start, end, ownIds, pairIds), loadRosterWards(start, end, ownIds), loadPairWards(start, end, pairIds)]);
  if (hold) {
    const old: SheetPending = {};
    for (const c of cells) {
      const v = before.get(c.employeeId)?.get(c.date);
      (old[c.employeeId] ??= { pair: c.pair, d: {} }).d[c.date] = [v === undefined ? "" : v === null ? "off" : String(v), (c.pair ? pairWards : ownWards).get(c.employeeId)?.get(c.date) ?? ""];
    }
    await hold(old);
  }
  const clear = cells.filter((c) => c.v === "");
  const set = cells.filter((c) => c.v === "off" || (c.v !== "" && byId.has(Number(c.v))));
  for (const pair of [false, true]) {
    const t = pair ? pairShiftAssignments : shiftAssignments;
    const gone = clear.filter((c) => c.pair === pair);
    if (gone.length) await db.delete(t).where(sql`(${t.employeeId}, ${t.date}) in (${sql.join(gone.map((c) => sql`(${c.employeeId}::int, ${c.date}::date)`), sql`, `)})`);
  }
  // ช่องที่ไม่ได้ส่งวอร์ดมา: เปลี่ยนแค่เวร ไม่แตะวอร์ดที่บันทึกไว้
  for (const withWard of [true, false]) {
    const part = set.filter((c) => (c.w !== undefined) === withWard);
    const setPair = part.filter((c) => c.pair);
    const setOwn = part.filter((c) => !c.pair);
    const wardSet = withWard ? { wardId: sql`excluded.ward_id`, nightWardId: sql`excluded.night_ward_id` } : {};
    if (setPair.length)
      await db
        .insert(pairShiftAssignments)
        .values(setPair.map((c) => ({ employeeId: c.employeeId, date: c.date, shiftId: Number(c.v), ...wardCols(c.w ?? ""), updatedBy: u.id || null })))
        .onConflictDoUpdate({ target: [pairShiftAssignments.employeeId, pairShiftAssignments.date], set: { shiftId: sql`excluded.shift_id`, ...wardSet, updatedBy: u.id || null, updatedAt: new Date() } });
    if (setOwn.length)
      await db
        .insert(shiftAssignments)
        .values(setOwn.map((c) => ({ employeeId: c.employeeId, date: c.date, shiftId: c.v === "off" ? null : Number(c.v), ...wardCols(c.w ?? ""), updatedBy: u.id || null })))
        .onConflictDoUpdate({ target: [shiftAssignments.employeeId, shiftAssignments.date], set: { shiftId: sql`excluded.shift_id`, ...wardSet, updatedBy: u.id || null, updatedAt: new Date() } });
  }
  await audit(u.id || null, "update", "roster", undefined, { start, end, employees: empIds.length, changed: cells.length, ...(u.id ? {} : { by: u.displayName }) });

  if (hold) return 0;

  // เวรหลังแก้ = เวรเดิม + ช่องที่แก้
  const after: RosterMap = new Map([...before].map(([id, m]) => [id, new Map(m)]));
  for (const c of [...clear, ...set]) {
    if (!after.has(c.employeeId)) after.set(c.employeeId, new Map());
    if (c.v === "") after.get(c.employeeId)!.delete(c.date);
    else after.get(c.employeeId)!.set(c.date, c.v === "off" ? null : Number(c.v));
  }
  const wardsBefore: WardMap = new Map([...ownWards, ...pairWards]);
  const wardsAfter: WardMap = new Map([...wardsBefore].map(([id, m]) => [id, new Map(m)]));
  for (const c of cells) {
    if (c.w === undefined) continue;
    if (!wardsAfter.has(c.employeeId)) wardsAfter.set(c.employeeId, new Map());
    wardsAfter.get(c.employeeId)!.set(c.date, c.w);
  }
  return notifyRosterChanges(u, emps, before, after, byId, start, end, { before: wardsBefore, after: wardsAfter });
}
