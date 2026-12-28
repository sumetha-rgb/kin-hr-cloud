import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { rosterSheetAuto, rosterSheets, type SheetAutoResult } from "@/db/schema";
import { SheetError } from "./nurse-sheet";
import { addPending, looksWiped, pickCells, type Held, type Seen } from "./nurse-sheet-auto-pick";
import { sheetPlan } from "./nurse-sheet-plan";
import { rosterCycle } from "./roster";
import { notifyPending, saveCells, type RosterCell } from "./roster-save";
import { bkkDateStr } from "./time";

/**
 * เวรเปลี่ยนตามชีตเอง: สคริปต์แจ้งว่าชีตเปลี่ยน → อ่านชีต → เปลี่ยนเฉพาะช่องที่ชีตเพิ่งแก้ ตั้งแต่วันนี้ → แจ้งพนักงานที่เวรเปลี่ยน
 * ไม่แจ้งหัวหน้า ไม่ต้องยืนยัน · อ่านชีตอย่างเดียว
 */
const EDITOR = { id: 0, displayName: "ชีตตารางเวร" };
type Link = typeof rosterSheets.$inferSelect;
const hash = (k: string) => createHash("sha256").update(k).digest("hex");
const at = (b: number, d: number) => and(eq(rosterSheetAuto.branchId, b), eq(rosterSheetAuto.departmentId, d));
/** ยังไม่ได้เพิ่มตารางในฐานข้อมูล (42P01) */
const noTable = (e: unknown): boolean => !!e && typeof e === "object" && ((e as { code?: string }).code === "42P01" || noTable((e as { cause?: unknown }).cause));

/** รอบนี้ + รอบหน้า (ถ้ามีแท็บแล้ว) */
async function plansOf(link: Link) {
  const today = bkkDateStr(), cur = rosterCycle(today), next = rosterCycle(today, cur.next);
  const of = (c: typeof cur) => sheetPlan({ sheetId: link.sheetId, names: link.names, deptId: link.departmentId, branchId: link.branchId, year: c.year, month: c.month, start: c.start, end: c.end, from: today });
  const list = [await of(cur)];
  try {
    list.push(await of(next));
  } catch (e) {
    if (!(e instanceof SheetError) || !e.message.startsWith("ยังไม่มีแท็บ")) throw e;
  }
  return { today, list };
}

/** สถานะสำหรับหน้าเว็บ · undefined = ยังใช้ไม่ได้ (ไม่มีตาราง) · null = ยังไม่เปิด */
export async function sheetAutoOf(branchId: number, deptId: number) {
  try {
    const [r] = await db.select({ isOn: rosterSheetAuto.isOn, lastAt: rosterSheetAuto.lastAt, lastResult: rosterSheetAuto.lastResult }).from(rosterSheetAuto).where(at(branchId, deptId));
    return r?.isOn ? r : null;
  } catch (e) {
    if (noTable(e)) return undefined;
    throw e;
  }
}

/** เปิดใช้: จำเวรในชีตตอนนี้เป็นจุดเริ่ม (ที่ต่างกันอยู่แล้วให้กดอัพเดทเองครั้งแรก) · คืนสคริปต์พร้อมรหัสใหม่ */
export async function enableSheetAuto(link: Link) {
  const { today, list } = await plansOf(link);
  let seen: Seen = {};
  for (const p of list) seen = pickCells(seen, { sheet: p.sheet, people: [] }, today).seen;
  const key = randomBytes(24).toString("base64url");
  const v = { isOn: true, keyHash: hash(key), seen, pending: {}, runningAt: null, lastAt: null, lastResult: null };
  await db.insert(rosterSheetAuto).values({ branchId: link.branchId, departmentId: link.departmentId, ...v }).onConflictDoUpdate({ target: [rosterSheetAuto.branchId, rosterSheetAuto.departmentId], set: v });
  const origin = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000";
  return sheetScript(origin, key, link.sheetId);
}
export async function stopSheetAuto(branchId: number, deptId: number) {
  try {
    const [r] = await db.update(rosterSheetAuto).set({ isOn: false }).where(at(branchId, deptId)).returning({ pending: rosterSheetAuto.pending });
    // เวรที่เปลี่ยนไปแล้วแต่ยังไม่ได้แจ้ง = แจ้งก่อนหยุด
    if (r && Object.keys(r.pending).length) {
      await notifyPending(EDITOR, r.pending);
      await db.update(rosterSheetAuto).set({ pending: {} }).where(at(branchId, deptId));
    }
  } catch (e) {
    if (!noTable(e)) throw e;
  }
}

/** สคริปต์เรียก (quiet = หยุดแก้ชีตแล้ว แจ้งพนักงานได้) · คืน HTTP status (ไม่ส่งชื่อหรือเวรกลับไป) */
export async function syncByKey(key: string, quiet: boolean): Promise<200 | 401 | 409 | 422 | 500> {
  // จองงานในคำสั่งเดียว กันสองคำขอทำพร้อมกัน (ค้างเกิน 2 นาที = ถือว่าหลุด)
  const [row] = await db
    .update(rosterSheetAuto)
    .set({ runningAt: new Date() })
    .where(and(eq(rosterSheetAuto.keyHash, hash(key)), eq(rosterSheetAuto.isOn, true), or(isNull(rosterSheetAuto.runningAt), lt(rosterSheetAuto.runningAt, new Date(Date.now() - 120_000)))))
    .returning();
  if (!row) {
    const [on] = await db.select({ isOn: rosterSheetAuto.isOn }).from(rosterSheetAuto).where(eq(rosterSheetAuto.keyHash, hash(key)));
    return on?.isOn ? 409 : 401;
  }
  const where = at(row.branchId, row.departmentId);
  const done = (lastResult: SheetAutoResult, seen = row.seen) => db.update(rosterSheetAuto).set({ runningAt: null, lastAt: new Date(), lastResult, seen }).where(where);
  let pending = row.pending;
  const tell = async () => {
    if (!quiet || !Object.keys(pending).length) return 0;
    const n = await notifyPending(EDITOR, pending);
    pending = {};
    await db.update(rosterSheetAuto).set({ pending }).where(where);
    return n;
  };
  try {
    const [link] = await db.select().from(rosterSheets).where(and(eq(rosterSheets.branchId, row.branchId), eq(rosterSheets.departmentId, row.departmentId)));
    if (!link) throw new SheetError("ยังไม่ได้ตั้งลิงก์ชีต");
    const { today, list } = await plansOf(link);
    let seen = row.seen;
    const cells: RosterCell[] = [], held: Held[] = [];
    for (const plan of list) {
      const x = pickCells(seen, plan, today);
      if (looksWiped(plan, x.cells)) throw new SheetError(`เวรในแท็บ ${plan.tab} หายไปพร้อมกันจำนวนมาก ระบบจึงยังไม่เปลี่ยนตาม ตรวจชีตแล้วแก้ หรือกดอัพเดทเองที่หน้านี้`);
      seen = x.seen;
      cells.push(...x.cells);
      held.push(...x.held);
    }
    // เก็บเวรก่อนแก้ลงฐานข้อมูลก่อนบันทึกเสมอ ระบบสะดุดกลางทางก็ยังแจ้งครบ
    if (cells.length)
      await saveCells(EDITOR, cells, undefined, async (old) => {
        pending = addPending(pending, old);
        await db.update(rosterSheetAuto).set({ pending }).where(where);
      });
    if (cells.length) await db.update(rosterSheets).set({ syncedAt: new Date() }).where(and(eq(rosterSheets.branchId, row.branchId), eq(rosterSheets.departmentId, row.departmentId)));
    const waiting = Object.keys(pending).length;
    const told = await tell();
    const tail = told ? `แจ้งพนักงาน ${told} คน` : waiting && !quiet ? "แจ้งพนักงานหลังหยุดแก้ชีต" : "";
    const n = new Set(cells.map((c) => c.employeeId)).size;
    await done({ ok: true, text: [cells.length ? `เปลี่ยนตามชีต ${n} คน ${cells.length} ช่อง` : told ? "" : "ไม่มีเวรที่ต้องเปลี่ยน", tail].filter(Boolean).join(" · "), ...(held.length ? { held: held.slice(0, 40) } : {}) }, seen);
    return 200;
  } catch (e) {
    if (!(e instanceof SheetError)) console.error("[roster-sheet]", e);
    // อ่านชีตไม่ได้รอบนี้ แต่เวรที่เปลี่ยนไปแล้วต้องแจ้ง
    if (e instanceof SheetError) await tell().catch((x) => console.error("[roster-sheet]", x));
    await done({ ok: false, text: e instanceof SheetError ? e.message : "ทำตามชีตไม่สำเร็จ ระบบจะลองใหม่เอง" });
    return e instanceof SheetError ? 422 : 500;
  }
}

/** วางในโปรเจกต์แยกที่ script.google.com (ไม่วางในชีต) · แค่แจ้งว่าชีตเปลี่ยน ไม่ส่งข้อมูลในชีต · รอหยุดแก้ 10 นาทีก่อนแจ้ง */
const sheetScript = (origin: string, key: string, sheetId: string) => `/** แจ้ง KIN HR เมื่อชีตตารางเวรเปลี่ยน (ไม่แก้อะไรในชีต) · อย่าส่งต่อโค้ดนี้ มีรหัสอยู่ข้างใน */
var KIN_URL = ${JSON.stringify(`${origin}/api/roster-sheet`)};
var KIN_KEY = ${JSON.stringify(key)};
var KIN_SHEET = ${JSON.stringify(sheetId)};
var WAIT = 10 * 60 * 1000;

/** กดเรียกใช้ฟังก์ชันนี้ครั้งเดียวตอนติดตั้ง */
function kinSetup() {
  var ss = SpreadsheetApp.openById(KIN_SHEET);
  ScriptApp.getProjectTriggers().forEach(function (t) { if (/^kin/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("kinMark").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("kinMark").forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger("kinTick").timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger("kinDaily").timeBased().everyDays(1).atHour(5).create();
  kinMark();
}

function kinMark() { PropertiesService.getScriptProperties().setProperty("edited", String(Date.now())); }
function kinDaily() { PropertiesService.getScriptProperties().setProperty("edited", "1"); kinTick(); }

/** ทุก 5 นาที: มีการแก้และหยุดแก้ครบ 10 นาทีแล้ว = แจ้ง 1 ครั้ง (ไม่มีการแก้ = ไม่เรียก KIN HR) */
function kinTick() {
  var p = PropertiesService.getScriptProperties(), at = p.getProperty("edited");
  if (!at || Date.now() - Number(at) < WAIT) return;
  var code = 0;
  try {
    code = UrlFetchApp.fetch(KIN_URL, { method: "post", contentType: "application/json", payload: JSON.stringify({ key: KIN_KEY, quiet: true }), muteHttpExceptions: true }).getResponseCode();
  } catch (err) { console.log("KIN HR: " + err); return; }
  // ไม่ว่างหรือระบบขัดข้อง = เก็บไว้แจ้งใหม่รอบหน้า · แก้ชีตเพิ่มระหว่างนี้ = ไม่ล้าง
  if (code !== 409 && code < 500 && p.getProperty("edited") === at) p.deleteProperty("edited");
}
`;
