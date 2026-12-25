"use server";

import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { dayOffRequests, departments, employees, pairShiftAssignments, rosterSheets, shiftAssignments, shiftSwaps, wards } from "@/db/schema";
import { dayOffDeadline, dayOffDeadlineInfo, dayOffQuota, dayOffTeam, loadDayOffs, maxOffPerDay, type DayOffKind } from "@/lib/dayoff";
import { approversOf, deptSide, rosterTeamOf } from "@/lib/approval";
import { audit } from "@/lib/audit";
import { isHR, requireUser, type CurrentUser } from "@/lib/auth";
import { hrUserIds, notify, userIdsOfEmployees, type Notice } from "@/lib/notify";
import { effectiveShiftId, loadPairRoster, loadRoster, rosterCycle, shiftsById, shiftShort, type RosterMap } from "@/lib/roster";
import { bkkDateStr, eachDate, fmtDate, fmtMonth } from "@/lib/time";
import type { Shift } from "@/db/schema";
import { fullName, withMsg } from "@/lib/util";
import { nameKey, SheetError, sheetIdOf, sheetTabs } from "@/lib/nurse-sheet";
import { loadPairWards, loadRosterWards, wardScopes, type WardMap } from "@/lib/ward";
import { carryWard, parseWard, resolveWard, shiftHalves, WARD_RE } from "@/lib/ward-rules";

const back = (fd: FormData, def: string) => String(fd.get("back") || def);
const fail = (p: string, error: string): never => redirect(withMsg(p, { error }));

/** พนักงานที่ผู้ใช้จัดเวรได้: HR = ทุกคน · หัวหน้า = ลูกทีม เวรของตัวเอง และแผนก×สาขาที่ได้สิทธิ์จัดเวรเพิ่ม (roster_editors) */
async function canManage(u: CurrentUser, employeeIds: number[]) {
  if (isHR(u)) return true;
  if (!u.employeeId || u.role === "employee") return false;
  const team = new Set([...(await rosterTeamOf(u.employeeId)), u.employeeId]);
  return employeeIds.every((id) => team.has(id));
}

/** เวรที่ทำให้อีกฝ่าย จัดได้เฉพาะคนที่ติ๊ก "ทำงานได้ทั้ง 2 ฝ่าย" */
async function allDual(ids: number[]) {
  if (!ids.length) return true;
  const rows = await db.select({ id: employees.id }).from(employees).where(and(inArray(employees.id, ids), eq(employees.dualTeam, true)));
  return rows.length === new Set(ids).size;
}

/** วอร์ดที่เลือกต้องเป็นวอร์ดของแผนกการพยาบาล สาขาเดียวกับพนักงานคนนั้น */
async function wardsOk(cells: Array<{ employeeId: number; w: string }>) {
  const used = cells.map((c) => ({ e: c.employeeId, ...parseWard(c.w) })).filter((c) => c.d || c.n);
  if (!used.length) return true;
  const [emps, list] = await Promise.all([
    db.select({ id: employees.id, branchId: employees.branchId }).from(employees).where(inArray(employees.id, [...new Set(used.map((c) => c.e))])),
    db.select({ id: wards.id, branchId: wards.branchId, dept: departments.name }).from(wards).innerJoin(departments, eq(departments.id, wards.departmentId)),
  ]);
  const branchOf = new Map(emps.map((e) => [e.id, e.branchId]));
  const byId = new Map(list.map((w) => [w.id, w]));
  return used.every((c) => [c.d, c.n].every((id) => !id || (byId.get(id)?.branchId === branchOf.get(c.e) && deptSide(byId.get(id)?.dept) === "nurse")));
}
const wardCols = (w: string) => ({ wardId: parseWard(w).d, nightWardId: parseWard(w).n });

/* ------------------------------ จัดตารางเวร ------------------------------ */
export async function saveRoster(fd: FormData) {
  if (fd.get("mode") === "delta") return saveRosterDelta(fd);
  const u = await requireUser();
  const P = back(fd, "/roster");
  const start = String(fd.get("start"));
  const end = String(fd.get("end"));
  const empIds = fd.getAll("emp").map(Number).filter(Boolean);
  // คนทำ 2 ฝ่ายจากแผนกคู่: ช่อง pc_ = เวรที่ทำให้แผนกนี้ (เก็บแยก ไม่ทับเวรแผนกตัวเอง)
  const pairIds = fd.getAll("pemp").map(Number).filter((id) => id && !empIds.includes(id));
  const allIds = [...empIds, ...pairIds];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || !allIds.length) return fail(P, "ข้อมูลไม่ครบ");
  if (!(await canManage(u, allIds)) || !(await allDual(pairIds))) return fail(P, "จัดเวรได้เฉพาะลูกทีมของคุณ");

  // วอร์ดของแต่ละช่อง: cw_ / pcw_ (หน้าที่ไม่มีวอร์ดไม่ส่งมา → ใช้ค่าที่บันทึกไว้เดิม ไม่ให้หาย)
  const [ownWards, pairWards] = await Promise.all([loadRosterWards(start, end, empIds), loadPairWards(start, end, pairIds)]);
  const wardOf = (id: number, date: string, pair: boolean) => {
    const v = fd.get(`${pair ? "pcw" : "cw"}_${id}_${date}`);
    return typeof v === "string" && WARD_RE.test(v) ? v : ((pair ? pairWards : ownWards).get(id)?.get(date) ?? "");
  };
  const wardsAfter: WardMap = new Map();
  const keepWard = (id: number, date: string, w: string) => {
    if (!wardsAfter.has(id)) wardsAfter.set(id, new Map());
    wardsAfter.get(id)!.set(date, w);
    return wardCols(w);
  };
  const rows: Array<typeof shiftAssignments.$inferInsert> = [];
  const pairRows: Array<typeof pairShiftAssignments.$inferInsert> = [];
  for (const [k, v] of fd.entries()) {
    const pm = /^pc_(\d+)_(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (pm) {
      if (pairIds.includes(Number(pm[1])) && pm[2] >= start && pm[2] <= end && /^\d+$/.test(String(v)))
        pairRows.push({ employeeId: Number(pm[1]), date: pm[2], shiftId: Number(v), ...keepWard(Number(pm[1]), pm[2], wardOf(Number(pm[1]), pm[2], true)), updatedBy: u.id, updatedAt: new Date() });
      continue;
    }
    const m = /^c_(\d+)_(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (!m || v === "") continue; // ว่าง = ตามกะประจำ
    const employeeId = Number(m[1]);
    if (!empIds.includes(employeeId) || m[2] < start || m[2] > end) continue;
    rows.push({ employeeId, date: m[2], shiftId: v === "off" ? null : Number(v), ...keepWard(employeeId, m[2], v === "off" ? "" : wardOf(employeeId, m[2], false)), updatedBy: u.id, updatedAt: new Date() });
  }
  if (!(await wardsOk([...wardsAfter].flatMap(([employeeId, m]) => [...m.values()].map((w) => ({ employeeId, w })))))) return fail(P, "วอร์ดที่เลือกไม่ตรงกับสาขาของพนักงาน ลองโหลดหน้าใหม่");
  // เวรก่อนแก้ (เทียบหาคนที่เวรเปลี่ยน เพื่อแจ้งเตือน)
  const { emps, before, byId } = await loadBefore(start, end, empIds, pairIds);

  if (empIds.length) await db.delete(shiftAssignments).where(and(inArray(shiftAssignments.employeeId, empIds), gte(shiftAssignments.date, start), lte(shiftAssignments.date, end)));
  if (pairIds.length) await db.delete(pairShiftAssignments).where(and(inArray(pairShiftAssignments.employeeId, pairIds), gte(pairShiftAssignments.date, start), lte(pairShiftAssignments.date, end)));
  if (pairRows.length) await db.insert(pairShiftAssignments).values(pairRows);
  for (let i = 0; i < rows.length; i += 200) await db.insert(shiftAssignments).values(rows.slice(i, i + 200));
  await audit(u.id, "update", "roster", undefined, { start, end, employees: allIds.length, cells: rows.length + pairRows.length });

  const after: RosterMap = new Map();
  for (const r of [...rows, ...pairRows]) {
    if (!after.has(r.employeeId)) after.set(r.employeeId, new Map());
    after.get(r.employeeId)!.set(r.date, r.shiftId ?? null);
  }
  const notified = await notifyRosterChanges(u, emps, before, after, byId, start, end, { before: new Map([...ownWards, ...pairWards]), after: wardsAfter });
  redirect(withMsg(P, { ok: `บันทึกตารางเวรแล้ว (${rows.length + pairRows.length} ช่องที่จัดไว้)${notified ? ` · แจ้งพนักงานที่เวรเปลี่ยน ${notified} คน` : ""}` }));
}

/**
 * พนักงาน + เวรก่อนแก้ — pairIds = คนที่กำลังแก้ "เวรที่ทำให้อีกฝ่าย" (ใช้เวรชุดนั้นเทียบ และไม่มีกะประจำ ไม่จัด = ไม่มีเวร)
 * คนหนึ่งคนแก้ได้ทีละชุดต่อการบันทึกหนึ่งครั้ง จึงรวมเป็นแผนที่เดียวได้
 */
async function loadBefore(start: string, end: string, ids: number[], pairIds: number[]) {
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
async function notifyRosterChanges(
  u: CurrentUser,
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

/** บันทึกเฉพาะช่องที่แก้ (ตารางทั้งรอบบนคอม) — x_<employeeId>_<date> = "" (ตามกะประจำ/หยุด) · "off" · id กะ · px_ = เวรที่ทำให้อีกฝ่าย (คนทำ 2 ฝ่าย) */
async function saveRosterDelta(fd: FormData) {
  const u = await requireUser();
  const P = back(fd, "/roster");
  // w = วอร์ดของช่องนั้น (w_<employeeId>_<date>) · หน้าที่ไม่มีวอร์ดไม่ส่งมา = คงวอร์ดเดิม
  const cells: Array<{ employeeId: number; date: string; v: string; pair: boolean; w?: string }> = [];
  for (const [k, v] of fd.entries()) {
    const m = /^p?x_(\d+)_(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (!m || typeof v !== "string" || (v !== "" && v !== "off" && !/^\d+$/.test(v))) continue;
    const pair = k.startsWith("p");
    const w = fd.get(`w_${m[1]}_${m[2]}`);
    const none = v === "" || v === "off";
    cells.push({ employeeId: Number(m[1]), date: m[2], v: pair && v === "off" ? "" : v, pair, ...(none ? { w: "" } : typeof w === "string" && WARD_RE.test(w) ? { w } : {}) });
  }
  // วันหยุดที่หัวหน้าใส่ให้ (ดำ/เทา/ล้าง): o_<employeeId>_<date> = must | prefer | none
  const offs: Array<{ employeeId: number; date: string; kind: DayOffKind | "none" }> = [];
  for (const [k, v] of fd.entries()) {
    const m = /^o_(\d+)_(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (m && (v === "must" || v === "prefer" || v === "none")) offs.push({ employeeId: Number(m[1]), date: m[2], kind: v });
  }
  if (!cells.length && !offs.length) return fail(P, "ยังไม่ได้แก้ช่องไหน");
  if (!cells.length) {
    if (!(await canManage(u, [...new Set(offs.map((o) => o.employeeId))]))) return fail(P, "จัดเวรได้เฉพาะลูกทีมของคุณ");
    const n = await saveHeadDayOffs(u, offs);
    redirect(withMsg(P, { ok: `บันทึกวันหยุดดำ/เทาแล้ว ${offs.length} ช่อง${n ? ` · แจ้งพนักงาน ${n} คน` : ""}` }));
  }
  const empIds = [...new Set([...cells.map((c) => c.employeeId), ...offs.map((o) => o.employeeId)])];
  const pairIds = [...new Set(cells.filter((c) => c.pair).map((c) => c.employeeId))];
  if (cells.some((c) => !c.pair && pairIds.includes(c.employeeId))) return fail(P, "ข้อมูลไม่ถูกต้อง ลองโหลดหน้าใหม่");
  if (!(await canManage(u, empIds)) || !(await allDual(pairIds))) return fail(P, "จัดเวรได้เฉพาะลูกทีมของคุณ");
  if (!(await wardsOk(cells.map((c) => ({ employeeId: c.employeeId, w: c.w ?? "" }))))) return fail(P, "วอร์ดที่เลือกไม่ตรงกับสาขาของพนักงาน ลองโหลดหน้าใหม่");
  const dates = cells.map((c) => c.date).sort();
  const start = dates[0];
  const end = dates.at(-1)!;

  const ownIds = empIds.filter((id) => !pairIds.includes(id));
  const [{ emps, before, byId }, ownWards, pairWards] = await Promise.all([loadBefore(start, end, ownIds, pairIds), loadRosterWards(start, end, ownIds), loadPairWards(start, end, pairIds)]);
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
        .values(setPair.map((c) => ({ employeeId: c.employeeId, date: c.date, shiftId: Number(c.v), ...wardCols(c.w ?? ""), updatedBy: u.id })))
        .onConflictDoUpdate({ target: [pairShiftAssignments.employeeId, pairShiftAssignments.date], set: { shiftId: sql`excluded.shift_id`, ...wardSet, updatedBy: u.id, updatedAt: new Date() } });
    if (setOwn.length)
      await db
        .insert(shiftAssignments)
        .values(setOwn.map((c) => ({ employeeId: c.employeeId, date: c.date, shiftId: c.v === "off" ? null : Number(c.v), ...wardCols(c.w ?? ""), updatedBy: u.id })))
        .onConflictDoUpdate({ target: [shiftAssignments.employeeId, shiftAssignments.date], set: { shiftId: sql`excluded.shift_id`, ...wardSet, updatedBy: u.id, updatedAt: new Date() } });
  }
  await audit(u.id, "update", "roster", undefined, { start, end, employees: empIds.length, changed: cells.length });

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
  const notified = await notifyRosterChanges(u, emps, before, after, byId, start, end, { before: wardsBefore, after: wardsAfter });
  const offNotified = offs.length ? await saveHeadDayOffs(u, offs) : 0;
  redirect(
    withMsg(P, {
      ok: `บันทึกตารางเวรแล้ว (แก้ ${cells.length} ช่อง${offs.length ? ` · วันหยุดดำ/เทา ${offs.length} ช่อง` : ""})${notified || offNotified ? ` · แจ้งพนักงาน ${Math.max(notified, offNotified)} คน` : ""}`,
    }),
  );
}

/* ------------------------------ อัพเดทตามชีต ------------------------------ */
/** แผนก-สาขาที่กำลังอัพเดท (สิทธิ์เดียวกับการตั้งวอร์ด) */
async function sheetScope(fd: FormData) {
  const u = await requireUser();
  const deptId = Number(fd.get("dept"));
  const branchId = Number(fd.get("branch"));
  if (!(await wardScopes(u)).some((s) => s.deptId === deptId && s.branchId === branchId)) return fail("/roster", "คุณไม่มีสิทธิ์จัดเวรของแผนกหรือสาขานี้");
  const ym = /^\d{4}-\d{2}$/.test(String(fd.get("ym"))) ? String(fd.get("ym")) : "";
  const where = and(eq(rosterSheets.branchId, branchId), eq(rosterSheets.departmentId, deptId));
  return { u, deptId, branchId, where, P: `/roster/sheet?dept=${deptId}&branch=${branchId}&ym=${ym}${fd.get("all") ? "&all=1" : ""}`, R: `/roster?dept=${deptId}&ym=${ym}${isHR(u) ? `&branch=${branchId}` : ""}` };
}

/** ตั้ง/เปลี่ยนลิงก์ชีตตารางเวร (ตรวจว่าเปิดได้ก่อนบันทึก) */
export async function saveRosterSheet(fd: FormData) {
  const { u, deptId, branchId, P } = await sheetScope(fd);
  const id = sheetIdOf(String(fd.get("url") ?? ""));
  if (!id) return fail(P, "วางลิงก์ Google Sheet ทั้งลิงก์ (ขึ้นต้นด้วย https://docs.google.com/spreadsheets/)");
  try {
    if (!(await sheetTabs(id)).length) throw new SheetError("อ่านรายชื่อแท็บในชีตไม่ได้");
  } catch (e) {
    if (e instanceof SheetError) return fail(P, e.message);
    throw e;
  }
  await db.insert(rosterSheets).values({ branchId, departmentId: deptId, sheetId: id }).onConflictDoUpdate({ target: [rosterSheets.branchId, rosterSheets.departmentId], set: { sheetId: id } });
  await audit(u.id, "update", "roster_sheet", undefined, { branchId, deptId });
  redirect(withMsg(P, { ok: "บันทึกลิงก์ชีตแล้ว" }));
}

/** จำว่าชื่อในชีตคือพนักงานคนไหน: n_<i> = ชื่อในชีต · e_<i> = id พนักงาน (0 = ข้าม · ว่าง = ยังไม่เลือก) */
export async function saveSheetNames(fd: FormData) {
  const { where, P } = await sheetScope(fd);
  const [row] = await db.select().from(rosterSheets).where(where);
  if (!row) return fail(P, "ยังไม่ได้ตั้งลิงก์ชีต");
  const names = { ...row.names };
  for (const [k, v] of fd.entries()) {
    const m = /^n_(\d+)$/.exec(k);
    const to = m ? String(fd.get(`e_${m[1]}`) ?? "") : "";
    if (m && /^\d+$/.test(to) && typeof v === "string") names[nameKey(v)] = Number(to);
  }
  if (Object.keys(names).length > 500) return fail(P, "จับคู่ไว้มากเกินไป");
  await db.update(rosterSheets).set({ names }).where(where);
  redirect(withMsg(P, { ok: "จำชื่อที่เลือกไว้แล้ว" }));
}

/** ล้างการจับคู่ชื่อหนึ่งแถว */
export async function clearSheetName(fd: FormData) {
  const { where, P } = await sheetScope(fd);
  const [row] = await db.select().from(rosterSheets).where(where);
  if (row) {
    const { [nameKey(String(fd.get("name") ?? ""))]: _gone, ...names } = row.names;
    await db.update(rosterSheets).set({ names }).where(where);
  }
  redirect(P);
}

/** บันทึกเวรตามชีตของคนที่ติ๊ก: emp = id · c_<id> = "2027-01-03=4@5-3,…" (วันที่=กะ@วอร์ด) · pair = คนที่มาช่วยจากอีกฝ่าย */
export async function applyRosterSheet(fd: FormData) {
  const { where, P, R } = await sheetScope(fd);
  const out = new FormData();
  out.set("back", R);
  const pair = new Set(fd.getAll("pair").map(String));
  for (const id of fd.getAll("emp").map(String)) {
    if (!/^\d+$/.test(id)) continue;
    for (const part of String(fd.get(`c_${id}`) ?? "").split(",")) {
      const m = /^(\d{4}-\d{2}-\d{2})=(\d+|off|)@([\d-]*)$/.exec(part);
      if (!m) continue;
      out.set(`${pair.has(id) ? "px" : "x"}_${id}_${m[1]}`, m[2]);
      out.set(`w_${id}_${m[1]}`, m[3]);
    }
  }
  if (![...out.keys()].some((k) => /^p?x_/.test(k))) return fail(P, "ติ๊กเลือกคนที่จะอัพเดทก่อน");
  await db.update(rosterSheets).set({ syncedAt: new Date() }).where(where);
  return saveRosterDelta(out);
}

/**
 * หัวหน้าใส่/เปลี่ยน/ล้าง วันหยุดดำ/เทา ให้ลูกทีม — นับเป็นอนุมัติแล้ว (พนักงานเห็นในหน้าขอวันหยุดของตัวเองทันที)
 * แจ้งพนักงานทีละคน ว่าวันไหนเปลี่ยนเป็นอะไร · คืนจำนวนคนที่ได้รับแจ้ง
 */
async function saveHeadDayOffs(u: CurrentUser, offs: Array<{ employeeId: number; date: string; kind: DayOffKind | "none" }>) {
  const ids = [...new Set(offs.map((o) => o.employeeId))];
  const dates = offs.map((o) => o.date).sort();
  const before = await loadDayOffs(dates[0], dates.at(-1)!, ids);
  const was = new Map(before.filter((r) => r.status !== "rejected").map((r) => [`${r.employeeId}_${r.date}`, r.kind]));
  const lines = new Map<number, string[]>();
  const firstDate = new Map<number, string>();
  for (const o of offs) {
    const prev = was.get(`${o.employeeId}_${o.date}`);
    if (o.kind === "none") {
      if (!prev) continue;
      await db.delete(dayOffRequests).where(and(eq(dayOffRequests.employeeId, o.employeeId), eq(dayOffRequests.date, o.date)));
    } else {
      await db
        .insert(dayOffRequests)
        .values({ employeeId: o.employeeId, date: o.date, kind: o.kind, status: "approved", note: "หัวหน้ากำหนด", decidedBy: u.id, decidedAt: new Date() })
        .onConflictDoUpdate({
          target: [dayOffRequests.employeeId, dayOffRequests.date],
          set: { kind: o.kind, status: "approved", note: "หัวหน้ากำหนด", decidedBy: u.id, decidedAt: new Date() },
        });
      if (prev === o.kind) continue;
    }
    const label = (k?: DayOffKind | "none") => (k === "must" ? "ดำ (หยุดแน่นอน)" : k === "prefer" ? "เทา (สลับได้)" : "ไม่หยุด");
    lines.set(o.employeeId, [...(lines.get(o.employeeId) ?? []), `${fmtDate(o.date)}: ${prev ? label(prev) : "ไม่ได้ขอ"} → ${label(o.kind)}`]);
    if (!firstDate.has(o.employeeId) || o.date < firstDate.get(o.employeeId)!) firstDate.set(o.employeeId, o.date);
  }
  await audit(u.id, "update", "day_off", undefined, { byHead: true, cells: offs.length, employees: ids.length });
  if (!lines.size) return 0;
  const userOf = await userIdsOfEmployees([...lines.keys()]);
  const notices = new Map<number, Notice>();
  for (const [empId, ls] of lines) {
    const uid = userOf.get(empId);
    if (!uid || uid === u.id) continue;
    notices.set(uid, {
      kind: "system",
      title: `หัวหน้าปรับวันหยุดของคุณ ${ls.length} วัน`,
      body: [...ls.slice(0, 6), ...(ls.length > 6 ? [`และอีก ${ls.length - 6} วัน`] : []), `โดย ${u.displayName}`].join("\n"),
      href: `/roster/dayoff?ym=${rosterCycle(firstDate.get(empId)!).ym}`,
    });
  }
  if (notices.size) await notify([...notices.keys()], (uid) => notices.get(uid)!);
  return notices.size;
}

/** หัวหน้า/HR ตั้งวันปิดรับขอวันหยุด (ดำ/เทา) ของแผนก — แจ้งพนักงานในแผนกที่ทำงานตามตารางเวร */
export async function saveDayOffCutoff(fd: FormData) {
  const u = await requireUser();
  const P = back(fd, "/roster");
  const deptId = Number(fd.get("departmentId"));
  const raw = String(fd.get("cutoffDay") ?? "").trim();
  const day = raw ? Number(raw) : null;
  if (day !== null && (!Number.isInteger(day) || day < 1 || day > 25)) return fail(P, "วันปิดรับต้องเป็นวันที่ 1–25");
  const [dept] = deptId ? await db.select().from(departments).where(eq(departments.id, deptId)) : [];
  if (!dept) return fail(P, "ไม่พบแผนก");
  if (!isHR(u) && !(u.employeeId && dept.headEmployeeId === u.employeeId)) return fail(P, "ตั้งได้เฉพาะหัวหน้าแผนกนี้หรือ HR");
  await db.update(departments).set({ dayOffCutoffDay: day }).where(eq(departments.id, deptId));
  await audit(u.id, "update", "department", deptId, { dayOffCutoffDay: day });

  let sent = 0;
  if (day) {
    const cyc = rosterCycle(bkkDateStr(), rosterCycle(bkkDateStr()).next);
    const dl = dayOffDeadline(cyc.start, day)!;
    const staff = await db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.departmentId, deptId), eq(employees.attendanceMode, "roster"), sql`${employees.status} <> 'resigned'`));
    const uids = [...(await userIdsOfEmployees(staff.map((x) => x.id))).values()].filter((id) => id !== u.id);
    if (uids.length)
      await notify(uids, {
        kind: "system",
        title: `ปิดรับขอวันหยุดรอบ ${fmtMonth(cyc.year, cyc.month)} วันที่ ${fmtDate(dl)}`,
        body: `ส่งวันหยุดดำ/เทาก่อนวันที่ ${fmtDate(dl)} — หลังจากนั้นเลือกไม่ได้ ต้องแจ้งหัวหน้า`,
        href: `/roster/dayoff?ym=${cyc.ym}`,
      });
    sent = uids.length;
  }
  redirect(withMsg(P, { ok: day ? `ตั้งปิดรับขอวันหยุดทุกรอบวันที่ ${day} แล้ว${sent ? ` · แจ้งพนักงาน ${sent} คน` : ""}` : "ยกเลิกวันปิดรับแล้ว (ขอวันหยุดได้จนกว่ารอบจะเริ่ม)" }));
}

/* -------------------------------- แลกเวร -------------------------------- */
export async function requestSwap(fd: FormData) {
  const u = await requireUser();
  const P = "/roster/me";
  if (!u.employeeId) return fail(P, "บัญชีนี้ไม่ได้ผูกกับพนักงาน");
  const partnerId = Number(fd.get("partnerId"));
  const requesterDate = String(fd.get("requesterDate") ?? "");
  const partnerDate = String(fd.get("partnerDate") || requesterDate);
  const reason = String(fd.get("reason") ?? "").trim() || null;
  const today = bkkDateStr();
  if (!partnerId || partnerId === u.employeeId) return fail(P, "เลือกเพื่อนที่จะแลกเวรด้วย");
  if (requesterDate < today || partnerDate < today) return fail(P, "แลกได้เฉพาะเวรตั้งแต่วันนี้เป็นต้นไป");
  const [me, partner] = await Promise.all([
    db.select().from(employees).where(eq(employees.id, u.employeeId)),
    db.select().from(employees).where(eq(employees.id, partnerId)),
  ]).then((r) => r.map((x) => x[0]));
  if (!partner || partner.departmentId !== me.departmentId || partner.branchId !== me.branchId) return fail(P, "แลกเวรได้เฉพาะคนในแผนกและสาขาเดียวกัน");

  const [roster, byId] = await Promise.all([
    loadRoster(requesterDate < partnerDate ? requesterDate : partnerDate, requesterDate > partnerDate ? requesterDate : partnerDate, [me.id, partner.id]),
    shiftsById(),
  ]);
  const mine = effectiveShiftId(me, requesterDate, roster, byId);
  const theirs = effectiveShiftId(partner, partnerDate, roster, byId);
  if (requesterDate === partnerDate && mine === theirs) return fail(P, "วันนั้นทั้งสองคนเข้ากะเดียวกันอยู่แล้ว");

  const [row] = await db.insert(shiftSwaps).values({ requesterId: me.id, partnerId, requesterDate, partnerDate, reason }).returning({ id: shiftSwaps.id });
  await audit(u.id, "create", "shift_swap", row.id, { partnerId, requesterDate, partnerDate });
  const pu = (await userIdsOfEmployees([partnerId])).get(partnerId);
  if (pu)
    await notify([pu], {
      kind: "request_new",
      title: `${fullName(me)} ขอแลกเวรกับคุณ`,
      body:
        requesterDate === partnerDate
          ? `วันที่ ${fmtDate(requesterDate)}: เขา ${shiftShort(mine ? byId.get(mine) : null)} ↔ คุณ ${shiftShort(theirs ? byId.get(theirs) : null)}`
          : `คุณทำแทนเขา ${fmtDate(requesterDate)} · เขาทำแทนคุณ ${fmtDate(partnerDate)}`,
      href: P,
    });
  redirect(withMsg(P, { ok: "ส่งคำขอแลกเวรแล้ว รอเพื่อนตอบรับ แล้วหัวหน้าอนุมัติ" }));
}

/** เพื่อนตอบรับ / ปฏิเสธ */
export async function respondSwap(fd: FormData) {
  const u = await requireUser();
  const P = "/roster/me";
  const id = Number(fd.get("id"));
  const accept = fd.get("decision") === "accept";
  const [s] = await db.select().from(shiftSwaps).where(eq(shiftSwaps.id, id));
  if (!s || s.partnerId !== u.employeeId || s.status !== "pending_partner") return fail(P, "คำขอนี้ไม่อยู่ในสถานะที่ตอบได้");
  await db
    .update(shiftSwaps)
    .set({ status: accept ? "pending_head" : "rejected", partnerAt: new Date(), ...(accept ? {} : { decisionNote: "เพื่อนปฏิเสธ" }) })
    .where(eq(shiftSwaps.id, id));
  const ru = (await userIdsOfEmployees([s.requesterId])).get(s.requesterId);
  if (ru) await notify([ru], { kind: "request_decided", title: accept ? `${u.displayName} ตอบรับแลกเวรแล้ว · รอหัวหน้าอนุมัติ` : `${u.displayName} ปฏิเสธการแลกเวร`, href: P });
  if (accept) {
    const { headId, actingId } = await approversOf(s.requesterId);
    const approvers = headId ? [...(await userIdsOfEmployees([headId, ...(actingId ? [actingId] : [])])).values()] : await hrUserIds();
    await notify(approvers, {
      kind: "request_new",
      title: "คำขอแลกเวรรออนุมัติ",
      body: `${fmtDate(s.requesterDate)}${s.partnerDate !== s.requesterDate ? ` ↔ ${fmtDate(s.partnerDate)}` : ""}`,
      href: "/roster",
    });
  }
  redirect(withMsg(P, { ok: accept ? "ตอบรับแล้ว รอหัวหน้าอนุมัติ" : "ปฏิเสธแล้ว" }));
}

/** หัวหน้า (หรือผู้อนุมัติแทน / HR ถ้าไม่มีหัวหน้า) อนุมัติ → สลับเวรในตารางทันที */
export async function decideSwap(fd: FormData) {
  const u = await requireUser();
  const P = back(fd, "/roster");
  const id = Number(fd.get("id"));
  const approve = fd.get("decision") === "approved";
  const note = String(fd.get("note") ?? "").trim() || null;
  const [s] = await db.select().from(shiftSwaps).where(eq(shiftSwaps.id, id));
  if (!s || s.status !== "pending_head") return fail(P, "คำขอนี้ถูกดำเนินการไปแล้ว");
  const { headId, actingId } = await approversOf(s.requesterId);
  const allowed = headId ? u.employeeId === headId || u.employeeId === actingId : isHR(u);
  if (!allowed || u.employeeId === s.requesterId || u.employeeId === s.partnerId) return fail(P, "คำขอนี้ต้องให้หัวหน้าของผู้ขออนุมัติ");

  const done = await db
    .update(shiftSwaps)
    .set({ status: approve ? "approved" : "rejected", decidedBy: u.id, decidedAt: new Date(), decisionNote: note })
    .where(and(eq(shiftSwaps.id, id), eq(shiftSwaps.status, "pending_head")))
    .returning({ id: shiftSwaps.id });
  if (!done.length) return fail(P, "คำขอนี้ถูกดำเนินการไปแล้ว");

  if (approve) {
    // สลับกะของทั้งสองคนในวันที่เกี่ยวข้อง (วันเดียว = สลับกะ, สองวัน = ทำแทนกัน)
    const dates = [...new Set([s.requesterDate, s.partnerDate])];
    const [first, last] = [dates.reduce((a, b) => (a < b ? a : b)), dates.reduce((a, b) => (a > b ? a : b))];
    const [emps, roster, byId, wardMap] = await Promise.all([
      db
        .select()
        .from(employees)
        .where(inArray(employees.id, [s.requesterId, s.partnerId])),
      loadRoster(first, last, [s.requesterId, s.partnerId]),
      shiftsById(),
      loadRosterWards(first, last, [s.requesterId, s.partnerId]),
    ]);
    // วอร์ดตามเวรไป: คนรับเวรไปลงวอร์ดเดียวกับเจ้าของเวรเดิม
    const wardFor = (from: (typeof emps)[number], to: (typeof emps)[number], d: string, sid: number | null) => {
      const sh = sid ? byId.get(sid) : undefined;
      return wardCols(sh ? carryWard(wardMap.get(from.id)?.get(d), from.wardId, to.wardId, shiftHalves(sh)) : "");
    };
    const a = emps.find((e) => e.id === s.requesterId)!;
    const b = emps.find((e) => e.id === s.partnerId)!;
    for (const d of dates) {
      const sa = effectiveShiftId(a, d, roster, byId);
      const sb = effectiveShiftId(b, d, roster, byId);
      for (const [emp, shiftId, ward] of [
        [a.id, sb, wardFor(b, a, d, sb)],
        [b.id, sa, wardFor(a, b, d, sa)],
      ] as const)
        await db
          .insert(shiftAssignments)
          .values({ employeeId: emp, date: d, shiftId, ...ward, updatedBy: u.id })
          .onConflictDoUpdate({ target: [shiftAssignments.employeeId, shiftAssignments.date], set: { shiftId, ...ward, updatedBy: u.id, updatedAt: new Date() } });
    }
  }
  await audit(u.id, approve ? "approved" : "rejected", "shift_swap", id, { note });
  const users = [...(await userIdsOfEmployees([s.requesterId, s.partnerId])).values()];
  await notify(users, {
    kind: "request_decided",
    title: approve ? "หัวหน้าอนุมัติการแลกเวรแล้ว" : "หัวหน้าไม่อนุมัติการแลกเวร",
    body: note ?? `${fmtDate(s.requesterDate)}${s.partnerDate !== s.requesterDate ? ` ↔ ${fmtDate(s.partnerDate)}` : ""}`,
    href: "/roster/me",
  });
  if (approve && headId)
    await notify(await hrUserIds(u.id), {
      kind: "system",
      title: "มีการแลกเวร (หัวหน้าอนุมัติแล้ว)",
      body: `${fmtDate(s.requesterDate)}${s.partnerDate !== s.requesterDate ? ` ↔ ${fmtDate(s.partnerDate)}` : ""} · อนุมัติโดย ${u.displayName}`,
      href: "/roster",
    });
  redirect(withMsg(P, { ok: approve ? "อนุมัติแล้ว ตารางเวรอัปเดตให้อัตโนมัติ" : "บันทึกผลแล้ว" }));
}

export async function cancelSwap(fd: FormData) {
  const u = await requireUser();
  const id = Number(fd.get("id"));
  const done = await db
    .update(shiftSwaps)
    .set({ status: "cancelled" })
    .where(and(eq(shiftSwaps.id, id), eq(shiftSwaps.requesterId, u.employeeId ?? -1), inArray(shiftSwaps.status, ["pending_partner", "pending_head"])))
    .returning({ id: shiftSwaps.id });
  redirect(withMsg("/roster/me", done.length ? { ok: "ยกเลิกคำขอแลกเวรแล้ว" } : { error: "ยกเลิกไม่ได้" }));
}

/* ---------------------------- ขอวันหยุดล่วงหน้า ---------------------------- */
/** พนักงานส่งวันหยุดที่ต้องการของรอบเวร (ดำ/เทา) — แทนที่ชุดเดิมที่ยังไม่อนุมัติ แล้วแจ้งหัวหน้า */
export async function saveDayOff(fd: FormData) {
  const u = await requireUser();
  const today = bkkDateStr();
  const cyc = rosterCycle(today, String(fd.get("ym") ?? ""));
  const P = `/roster/dayoff?ym=${cyc.ym}`;
  if (!u.employeeId) return fail(P, "บัญชีนี้ไม่ได้ผูกกับพนักงาน");
  const [me] = await db.select().from(employees).where(eq(employees.id, u.employeeId));
  if (!me) return fail(P, "ไม่พบข้อมูลพนักงาน");
  if (me.attendanceMode !== "roster") return fail(P, "คุณทำงานตามกะประจำ จึงไม่ต้องขอวันหยุดผ่านตารางเวร");

  const picks = new Map<string, DayOffKind>();
  for (const [k, v] of fd.entries()) {
    const m = /^d_(\d{4}-\d{2}-\d{2})$/.exec(k);
    if (!m || (v !== "must" && v !== "prefer")) continue;
    if (m[1] < cyc.start || m[1] > cyc.end || m[1] < today) continue;
    picks.set(m[1], v);
  }
  const q = dayOffQuota(me);
  // แบบธรรมดา (พยาบาล): ไม่แบ่งดำ/เทา — ทุกวันที่ขอเก็บเป็น "ขอหยุด" (must) โควตารวม
  const team0 = await dayOffTeam(me);
  if (team0.simple) for (const d of picks.keys()) picks.set(d, "must");
  const must = [...picks.values()].filter((k) => k === "must").length;
  const prefer = picks.size - must;
  if (team0.simple) {
    if (picks.size > q.must + q.prefer) return fail(P, `ขอวันหยุดได้ไม่เกิน ${q.must + q.prefer} วันต่อรอบ`);
  } else {
    if (must > q.must) return fail(P, `วันหยุดดำเลือกได้ไม่เกิน ${q.must} วัน`);
    if (prefer > q.prefer) return fail(P, `วันหยุดเทาเลือกได้ไม่เกิน ${q.prefer} วัน`);
  }

  const mine = await loadDayOffs(cyc.start, cyc.end, [me.id]);
  if (mine.some((r) => r.status === "approved")) return fail(P, "หัวหน้าอนุมัติวันหยุดรอบนี้แล้ว ถ้าต้องการเปลี่ยน ติดต่อหัวหน้า หรือยื่นขอแลกเวร");

  // ห้ามหยุดตรงกันจนคนอยู่เวรไม่พอ (ตามคนขั้นต่ำต่อวันของแผนก)
  const team = team0;
  if (!team.planning) return fail(P, "แผนกของคุณไม่ได้ใช้การขอวันหยุดล่วงหน้า หัวหน้าเป็นคนจัดวันหยุดให้");
  const dl = dayOffDeadlineInfo(cyc.start, team.cutoffDay, today);
  if (dl?.closed) return fail(P, `ปิดรับขอวันหยุดรอบนี้แล้ว (ปิดรับวันที่ ${fmtDate(dl.date)}) — ถ้าต้องการหยุด ติดต่อหัวหน้า`);
  const maxOff = maxOffPerDay(team.members.length, team.minOnDuty);
  if (maxOff !== null) {
    const others = (await loadDayOffs(cyc.start, cyc.end, team.members.map((m) => m.id).filter((id) => id !== me.id))).filter((r) => r.status !== "rejected");
    const full = [...picks.keys()].filter((d) => others.filter((r) => r.date === d).length >= maxOff);
    if (full.length) return fail(P, `วันที่ ${full.map((d) => fmtDate(d)).join(", ")} มีคนขอหยุดเต็มแล้ว (ต้องมีคนอยู่เวรอย่างน้อย ${team.minOnDuty} คน) กรุณาเลือกวันอื่น`);
  }

  await db.delete(dayOffRequests).where(and(eq(dayOffRequests.employeeId, me.id), gte(dayOffRequests.date, cyc.start), lte(dayOffRequests.date, cyc.end)));
  if (picks.size) await db.insert(dayOffRequests).values([...picks].map(([date, kind]) => ({ employeeId: me.id, date, kind })));
  await audit(u.id, "update", "day_off", me.id, { ym: cyc.ym, must, prefer });

  if (picks.size) {
    const { headId, actingId } = await approversOf(me.id);
    const approvers = headId ? [...(await userIdsOfEmployees([headId, ...(actingId ? [actingId] : [])])).values()] : await hrUserIds();
    await notify(approvers, {
      kind: "request_new",
      title: `${fullName(me)} ส่งวันหยุดรอบ ${fmtMonth(cyc.year, cyc.month)}`,
      body: team.simple ? `ขอหยุด ${must} วัน · รอคุณอนุมัติ` : `ดำ ${must} วัน · เทา ${prefer} วัน · รอคุณอนุมัติ`,
      href: `/roster?ym=${cyc.ym}#dayoff`,
    });
  }
  redirect(withMsg(P, { ok: picks.size ? "ส่งวันหยุดแล้ว รอหัวหน้าอนุมัติ" : "ล้างวันหยุดที่เลือกไว้แล้ว" }));
}

/** หัวหน้า/HR อนุมัติ หรือส่งกลับให้แก้ วันหยุดที่ขอมาของพนักงาน 1 คนในรอบนั้น */
export async function decideDayOff(fd: FormData) {
  const u = await requireUser();
  const today = bkkDateStr();
  const cyc = rosterCycle(today, String(fd.get("ym") ?? ""));
  const P = `/roster?ym=${cyc.ym}`;
  const empId = Number(fd.get("employeeId"));
  const approve = fd.get("decision") === "approved";
  const note = String(fd.get("note") ?? "").trim() || null;
  if (!empId || !(await canManage(u, [empId]))) return fail(P, "อนุมัติได้เฉพาะลูกทีมของคุณ");
  if (!approve && !note) return fail(`${P}#dayoff`, "ใส่เหตุผลที่ส่งกลับให้แก้ เช่น วันที่ 12 คนไม่พอ");
  const done = await db
    .update(dayOffRequests)
    .set({ status: approve ? "approved" : "rejected", note, decidedBy: u.id, decidedAt: new Date() })
    .where(and(eq(dayOffRequests.employeeId, empId), gte(dayOffRequests.date, cyc.start), lte(dayOffRequests.date, cyc.end), eq(dayOffRequests.status, "pending")))
    .returning({ id: dayOffRequests.id });
  if (!done.length) return fail(P, "คำขอนี้ถูกดำเนินการไปแล้ว");
  // อนุมัติ: วัน "ดำ" เป็นวันหยุดในตารางเวรทันที (ถ้าเคยจัดเวรไว้ เอาออก) · วัน "เทา" หัวหน้าจัดเองต่อ
  let cleared = 0;
  if (approve) {
    const must = (await loadDayOffs(cyc.start, cyc.end, [empId])).filter((r) => r.kind === "must" && r.status === "approved").map((r) => r.date);
    if (must.length) {
      const res = await db
        .insert(shiftAssignments)
        .values(must.map((date) => ({ employeeId: empId, date, shiftId: null, updatedBy: u.id })))
        .onConflictDoUpdate({ target: [shiftAssignments.employeeId, shiftAssignments.date], set: { shiftId: null, updatedBy: u.id, updatedAt: new Date() } })
        .returning({ id: shiftAssignments.id });
      cleared = res.length;
    }
  }
  await audit(u.id, approve ? "approved" : "rejected", "day_off", empId, { ym: cyc.ym, note, mustDaysOff: cleared });
  const uid = (await userIdsOfEmployees([empId])).get(empId);
  if (uid)
    await notify([uid], {
      kind: "request_decided",
      title: approve ? `หัวหน้าอนุมัติวันหยุดรอบ ${fmtMonth(cyc.year, cyc.month)} แล้ว` : `หัวหน้าส่งวันหยุดรอบ ${fmtMonth(cyc.year, cyc.month)} กลับให้แก้`,
      body: note ?? undefined,
      href: `/roster/dayoff?ym=${cyc.ym}`,
    });
  redirect(withMsg(`${P}#dayoff`, { ok: approve ? "อนุมัติวันหยุดแล้ว" : "ส่งกลับให้แก้แล้ว พนักงานได้รับแจ้ง" }));
}
