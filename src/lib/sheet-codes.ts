import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, branches, companySettings, departments, employees, positions, sheetCodes } from "@/db/schema";
import { audit } from "./audit";
import { hrUserIds, notify } from "./notify";
import { fullName } from "./util";

/**
 * รหัสพนักงานจาก Google Sheet ทะเบียนพนักงาน
 * ชีตเป็นฝ่ายส่งมาเอง (สคริปต์ใน lib/sheet-script) → HR ไม่ต้องเปิดอ่านชีต ชีตจึงตั้งเป็นส่วนตัวได้ และหน้าสมัครไม่ช้าลง
 * รับเฉพาะรหัสกับลายนิ้วมือของชื่อ (hash) — ไม่รับชื่อ เลขบัตร เบอร์โทร
 */
export const SHEET_CODE = /^(?:[A-Za-z]+-)*[A-Za-z]*\d{7}$/;
const HASH = /^[0-9a-f]{16}$/;
/** ชีตไม่ส่งมานานเกินนี้ (วัน) → เตือนผู้ดูแลระบบ */
export const SHEET_STALE_DAYS = 2;

/** รหัสที่หายจากชีตภายในเวลานี้หลังพิมพ์ = พิมพ์ผิดแล้วแก้ → คืนเลข · นานกว่านี้ = เคยใช้จริง (คนลาออก) → กันเลขไว้ถาวร */
const TYPO_MS = 24 * 3_600_000;

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
export const newSheetKey = () => {
  const key = randomBytes(32).toString("base64url");
  return { key, hash: sha256(key) };
};
export function keyMatches(key: string, hash: string) {
  const a = Buffer.from(sha256(key));
  const b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** ตัดคำนำหน้า วงเล็บ ช่องว่าง จุด ก่อนเทียบชื่อ — ต้องเหมือน nameKey_ ใน lib/sheet-script ทุกขั้น */
export const nameKey = (name: string) =>
  name
    .replace(/\(.*?\)/g, "")
    .replace(/[\s.\u200b\u00a0]/g, "")
    .toLowerCase()
    .replace(/^(นางสาว|นาย|นาง|นส|miss|mrs|mr|ms)/, "");
export const nameHash = (code: string, name: string) => sha256(`${code.toUpperCase()}|${nameKey(name)}`).slice(0, 16);

export type SheetRow = { code: string; hashes: string[] };

/** ตรวจข้อความที่ชีตส่งมา: { rows: [[รหัส, hash], ...] } → รวมรหัสซ้ำ (คนเดียวกันอยู่หลายแท็บ) */
export function parseSheetRows(body: unknown): SheetRow[] | null {
  const rows = (body as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows) || rows.length > 20000) return null;
  const map = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!Array.isArray(r) || typeof r[0] !== "string") return null;
    const code = r[0].trim().toUpperCase();
    if (!SHEET_CODE.test(code) || code.length > 20) continue;
    if (!map.has(code)) map.set(code, new Set());
    if (typeof r[1] === "string" && HASH.test(r[1])) map.get(code)!.add(r[1]);
  }
  return [...map.entries()].map(([code, h]) => ({ code, hashes: [...h].sort() }));
}

const signedUpIds = async () =>
  (await db.select({ id: auditLogs.entityId }).from(auditLogs).where(and(eq(auditLogs.action, "signup"), eq(auditLogs.entity, "employee")))).map((r) => Number(r.id)).filter(Boolean);

/** รหัสที่ระบบออกให้คนสมัครเอง แต่ในชีตเป็นชื่อคนอื่น (มีคนพิมพ์เลขเดียวกันลงชีต) */
export async function sheetConflicts(employeeIds?: number[]) {
  const signed = employeeIds ?? (await signedUpIds());
  if (!signed.length) return [];
  const emps = await db
    .select({ id: employees.id, code: employees.code, firstName: employees.firstName, lastName: employees.lastName })
    .from(employees)
    .where(and(inArray(employees.id, signed), isNotNull(employees.code)));
  if (!emps.length) return [];
  const rows = await db.select().from(sheetCodes).where(and(isNull(sheetCodes.goneAt), inArray(sheetCodes.code, emps.map((e) => e.code!.toUpperCase()))));
  const byCode = new Map(rows.map((r) => [r.code, r.nameHashes]));
  return emps
    .filter((e) => {
      const h = byCode.get(e.code!.toUpperCase());
      return !!h?.length && h.some((x) => x !== nameHash(e.code!, `${e.firstName} ${e.lastName}`));
    })
    .map((e) => ({ id: e.id, code: e.code!, name: `${e.firstName} ${e.lastName}` }));
}

type Stored = { code: string; nameHashes: string[]; createdAt: Date; goneAt: Date | null };
/** เทียบของเดิมกับที่ชีตส่งมา (ไม่แตะฐานข้อมูล) · keep = หายจากชีตแต่กันเลขไว้ · free = พิมพ์ผิดแล้วแก้ คืนเลขได้
 *  inHr = รหัสที่มีเจ้าของใน HR → ไม่ใช่พิมพ์ผิด กันไว้เสมอ (HR ลบแถวที่ระบบเพิ่มให้ จะได้ไม่ถูกเพิ่มกลับ) */
export function diffSheet(stored: Stored[], rows: SheetRow[], inHr: Set<string> = new Set(), now = Date.now()) {
  const old = new Map(stored.map((r) => [r.code, r]));
  const live = stored.filter((r) => !r.goneAt);
  const seen = new Set(rows.map((r) => r.code));
  const gone = live.filter((r) => !seen.has(r.code));
  const typo = (r: Stored) => now - r.createdAt.getTime() < TYPO_MS && !inHr.has(r.code);
  return {
    had: live.length,
    refused: !rows.length || (live.length > 20 && rows.length < live.length * 0.7),
    added: rows.filter((r) => !old.has(r.code)),
    updated: rows.filter((r) => {
      const o = old.get(r.code);
      return !!o && (!!o.goneAt || o.nameHashes.join() !== r.hashes.join());
    }),
    keep: gone.filter((r) => !typo(r)).map((r) => r.code),
    free: gone.filter(typo).map((r) => r.code),
  };
}

/** บันทึกเฉพาะส่วนที่ต่างจากเดิม · refused = จำนวนรหัสหายไปผิดปกติ (แท็บถูกลบ/หัวตารางเปลี่ยน) จึงไม่บันทึก */
export async function applySheetRows(rows: SheetRow[]) {
  const [stored, emps] = await Promise.all([db.select().from(sheetCodes), db.select({ code: employees.code }).from(employees).where(isNotNull(employees.code))]);
  const d = diffSheet(stored, rows, new Set(emps.map((e) => e.code!.toUpperCase())));
  if (d.refused) return { refused: true as const, had: d.had, got: rows.length };
  const added = d.added.length;
  const removed = d.keep.length + d.free.length;

  for (const r of chunk(d.added, 500))
    await db.insert(sheetCodes).values(r.map((x) => ({ code: x.code, nameHashes: x.hashes }))).onConflictDoNothing();
  for (const r of d.updated) await db.update(sheetCodes).set({ nameHashes: r.hashes, goneAt: null }).where(eq(sheetCodes.code, r.code));
  if (d.keep.length) await db.update(sheetCodes).set({ goneAt: new Date() }).where(inArray(sheetCodes.code, d.keep));
  if (d.free.length) await db.delete(sheetCodes).where(inArray(sheetCodes.code, d.free));
  await db.update(companySettings).set({ sheetSyncedAt: new Date() }).where(eq(companySettings.id, 1));

  const conflicts = await sheetConflicts();
  if (added || removed) await audit(null, "sheet_sync", "settings", 1, { added, kept: d.keep, freed: d.free, total: rows.length });
  // แจ้งเฉพาะรหัสที่เพิ่งเปลี่ยนในรอบนี้ ไม่แจ้งซ้ำทุกชั่วโมง
  const touched = new Set([...d.added, ...d.updated].map((r) => r.code));
  const fresh = conflicts.filter((c) => touched.has(c.code.toUpperCase()));
  if (fresh.length)
    await notify(await hrUserIds(), {
      kind: "system",
      title: `รหัสพนักงานซ้ำกับใน Google Sheet ${fresh.length} รหัส`,
      body: fresh.map((c) => `${c.code} ใน HR คือ ${c.name} แต่ในชีตเป็นชื่ออื่น`).join("\n") + "\nแก้เลขในชีต หรือแก้ชื่อให้ตรงกัน",
      href: `/personnel/${fresh[0].id}`,
    });
  return { refused: false as const, added, removed, total: rows.length, conflicts };
}

/** ข้อความที่จะลงช่องในชีต: ชื่อมาจากหน้าสมัครที่ใครก็กรอกได้ → ตัดเครื่องหมายขึ้นต้นที่ชีตจะอ่านเป็นสูตร */
export const cellText = (s: string) =>
  s
    .replace(/[\u0000-\u001f\u200b\ufeff]/g, " ")
    .replace(/^[\s=+\-@']+/, "")
    .trim()
    .slice(0, 120);
/** ชื่อสาขาแบบที่ใช้ในชีต: "KIN ลาดพร้าว 71 (สำนักงานใหญ่)" → "สำนักงานใหญ่" · "KIN บางบัวทอง" → "บางบัวทอง" */
export const sheetBranch = (name: string) => (/สำนักงานใหญ่/.test(name) ? "สำนักงานใหญ่" : cellText(name.replace(/^KIN\s*/i, "").replace(/\(.*?\)/g, "")));

export type Newcomer = { code: string; name: string; nickname: string; position: string; department: string; branch: string; start: string };
/**
 * คนที่สมัครผ่านเว็บและรหัสยังไม่เคยอยู่ในชีต → สคริปต์ในชีตเพิ่มแถวให้ (เรียกหลัง applySheetRows)
 * ส่งเฉพาะ รหัส ชื่อ ชื่อเล่น ตำแหน่ง ฝ่าย สาขา วันเริ่มงาน — ไม่ส่งเลขบัตร เบอร์โทร ที่อยู่ อีเมล
 * รหัสที่เคยอยู่ในชีตแล้วถูกลบออก (goneAt) ไม่ส่งซ้ำ
 */
export async function newcomers(): Promise<Newcomer[]> {
  const ids = await signedUpIds();
  if (!ids.length) return [];
  const [emps, known] = await Promise.all([
    db
      .select({ code: employees.code, prefix: employees.prefix, firstName: employees.firstName, lastName: employees.lastName, nickname: employees.nickname, start: employees.startDate, position: positions.name, department: departments.name, branch: branches.name })
      .from(employees)
      .leftJoin(positions, eq(positions.id, employees.positionId))
      .leftJoin(departments, eq(departments.id, employees.departmentId))
      .leftJoin(branches, eq(branches.id, employees.branchId))
      .where(and(inArray(employees.id, ids), isNotNull(employees.code), eq(employees.isTest, false), ne(employees.status, "resigned")))
      .orderBy(asc(employees.id)),
    db.select({ code: sheetCodes.code }).from(sheetCodes),
  ]);
  const has = new Set(known.map((k) => k.code));
  return emps
    .filter((e) => SHEET_CODE.test(e.code!) && !has.has(e.code!.toUpperCase()))
    .slice(0, 50)
    .map((e) => {
      const [y, m, d] = (e.start ?? "").split("-");
      return {
        code: e.code!.toUpperCase(),
        name: cellText(fullName(e)),
        nickname: cellText(e.nickname ?? ""),
        position: cellText(e.position ?? ""),
        department: cellText(e.department ?? ""),
        branch: sheetBranch(e.branch ?? ""),
        start: d ? `${d}/${m}/${Number(y) + 543}` : "",
      };
    });
}

/** เลขที่หายจากชีตแต่ยังกันไว้ และไม่มีใน HR — ผู้ดูแลระบบปล่อยเลขได้ถ้าเป็นการพิมพ์ผิด */
export async function heldCodes() {
  const [held, emps] = await Promise.all([
    db.select({ code: sheetCodes.code, goneAt: sheetCodes.goneAt }).from(sheetCodes).where(isNotNull(sheetCodes.goneAt)).orderBy(asc(sheetCodes.code)),
    db.select({ code: employees.code }).from(employees).where(isNotNull(employees.code)),
  ]);
  const inHr = new Set(emps.map((e) => e.code!.toUpperCase()));
  return held.filter((h) => !inHr.has(h.code));
}

/** รหัสใน HR ที่ยังไม่มีในชีต (เช่น เพิ่งสมัครผ่านเว็บ) */
export async function notInSheet() {
  const [emps, rows] = await Promise.all([
    db.select({ code: employees.code }).from(employees).where(and(isNotNull(employees.code), eq(employees.isTest, false))),
    db.select({ code: sheetCodes.code }).from(sheetCodes).where(isNull(sheetCodes.goneAt)),
  ]);
  const has = new Set(rows.map((r) => r.code));
  return emps.map((e) => e.code!).filter((c) => SHEET_CODE.test(c) && !has.has(c.toUpperCase())).sort();
}

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
