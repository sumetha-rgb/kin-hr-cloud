import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, companySettings, employees, sheetCodes } from "@/db/schema";
import { audit } from "./audit";
import { hrUserIds, notify } from "./notify";

/**
 * รหัสพนักงานจาก Google Sheet ทะเบียนพนักงาน
 * ชีตเป็นฝ่ายส่งมาเอง (สคริปต์ใน lib/sheet-script) → HR ไม่ต้องเปิดอ่านชีต ชีตจึงตั้งเป็นส่วนตัวได้ และหน้าสมัครไม่ช้าลง
 * รับเฉพาะรหัสกับลายนิ้วมือของชื่อ (hash) — ไม่รับชื่อ เลขบัตร เบอร์โทร
 */
export const SHEET_CODE = /^(?:[A-Za-z]+-)*[A-Za-z]*\d{7}$/;
const HASH = /^[0-9a-f]{16}$/;
/** ชีตไม่ส่งมานานเกินนี้ (วัน) → เตือน HR */
export const SHEET_STALE_DAYS = 2;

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
  const rows = await db.select().from(sheetCodes).where(inArray(sheetCodes.code, emps.map((e) => e.code!.toUpperCase())));
  const byCode = new Map(rows.map((r) => [r.code, r.nameHashes]));
  return emps
    .filter((e) => {
      const h = byCode.get(e.code!.toUpperCase());
      return !!h?.length && h.some((x) => x !== nameHash(e.code!, `${e.firstName} ${e.lastName}`));
    })
    .map((e) => ({ id: e.id, code: e.code!, name: `${e.firstName} ${e.lastName}` }));
}

/** บันทึกเฉพาะส่วนที่ต่างจากเดิม · refused = จำนวนรหัสหายไปผิดปกติ (แท็บถูกลบ/หัวตารางเปลี่ยน) จึงไม่บันทึก */
export async function applySheetRows(rows: SheetRow[]) {
  const old = new Map((await db.select().from(sheetCodes)).map((r) => [r.code, r.nameHashes.join()]));
  if (!rows.length || (old.size > 20 && rows.length < old.size * 0.7)) return { refused: true as const, had: old.size, got: rows.length };

  const seen = new Set(rows.map((r) => r.code));
  const changed = rows.filter((r) => old.get(r.code) !== r.hashes.join());
  const added = changed.filter((r) => !old.has(r.code)).length;
  const gone = [...old.keys()].filter((c) => !seen.has(c));
  for (const r of chunk(changed.filter((r) => !old.has(r.code)), 500))
    await db.insert(sheetCodes).values(r.map((x) => ({ code: x.code, nameHashes: x.hashes }))).onConflictDoNothing();
  for (const r of changed.filter((x) => old.has(x.code))) await db.update(sheetCodes).set({ nameHashes: r.hashes }).where(eq(sheetCodes.code, r.code));
  if (gone.length) await db.delete(sheetCodes).where(inArray(sheetCodes.code, gone));
  await db.update(companySettings).set({ sheetSyncedAt: new Date() }).where(eq(companySettings.id, 1));

  const conflicts = await sheetConflicts();
  if (added || gone.length) await audit(null, "sheet_sync", "settings", 1, { added, removed: gone.length, total: rows.length });
  // แจ้งเฉพาะรหัสที่เพิ่งเปลี่ยนในรอบนี้ ไม่แจ้งซ้ำทุกชั่วโมง
  const touched = new Set(changed.map((r) => r.code));
  const fresh = conflicts.filter((c) => touched.has(c.code.toUpperCase()));
  if (fresh.length)
    await notify(await hrUserIds(), {
      kind: "system",
      title: `รหัสพนักงานซ้ำกับใน Google Sheet ${fresh.length} รหัส`,
      body: fresh.map((c) => `${c.code} ใน HR คือ ${c.name} แต่ในชีตเป็นชื่ออื่น`).join("\n") + "\nแก้เลขในชีต หรือแก้ชื่อให้ตรงกัน",
      href: "/admin/settings",
    });
  return { refused: false as const, added, removed: gone.length, total: rows.length, conflicts };
}

/** รหัสใน HR ที่ยังไม่มีในชีต (เช่น เพิ่งสมัครผ่านเว็บ) */
export async function notInSheet() {
  const [emps, rows] = await Promise.all([
    db.select({ code: employees.code }).from(employees).where(and(isNotNull(employees.code), eq(employees.isTest, false))),
    db.select({ code: sheetCodes.code }).from(sheetCodes),
  ]);
  const has = new Set(rows.map((r) => r.code));
  return emps.map((e) => e.code!).filter((c) => SHEET_CODE.test(c) && !has.has(c.toUpperCase())).sort();
}

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
