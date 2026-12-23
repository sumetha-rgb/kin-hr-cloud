import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companySettings } from "@/db/schema";
import { loadCodeBook } from "@/lib/employee-code";
import { applySheetRows, keyMatches, newcomers, notInSheet, parseSheetRows } from "@/lib/sheet-codes";

const MAX_BYTES = 1_000_000;
const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status });

/**
 * Google Sheet ทะเบียนพนักงานส่งรหัสที่มีอยู่มาให้ (สคริปต์ใน lib/sheet-script)
 * ต้องมี Authorization: Bearer <กุญแจจาก ดูแลระบบ → ตั้งค่าระบบ> · ตอบกลับเฉพาะรหัส
 * ถ้าส่ง add: true (สคริปต์รุ่นที่เพิ่มแถวได้) ตอบรายชื่อคนที่สมัครผ่านเว็บและยังไม่อยู่ในชีตด้วย (รหัส ชื่อ ตำแหน่ง สาขา วันเริ่มงาน)
 */
export async function POST(req: Request) {
  const key = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!key) return fail(401, "ไม่มีกุญแจเชื่อมต่อ");
  const [s] = await db.select({ hash: companySettings.sheetKeyHash }).from(companySettings).where(eq(companySettings.id, 1));
  if (!s?.hash || !keyMatches(key, s.hash)) return fail(401, "กุญแจเชื่อมต่อไม่ถูกต้องหรือถูกยกเลิกแล้ว");

  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return fail(413, "ข้อมูลใหญ่เกินไป");
  const text = await req.text();
  if (text.length > MAX_BYTES) return fail(413, "ข้อมูลใหญ่เกินไป");
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {}
  const rows = parseSheetRows(body);
  if (!rows) return fail(400, "รูปแบบข้อมูลไม่ถูกต้อง");

  const r = await applySheetRows(rows);
  if (r.refused) return fail(409, `รหัสในชีตหายไปผิดปกติ (เดิม ${r.had} เหลือ ${r.got}) จึงยังไม่บันทึก ตรวจว่ามีแท็บถูกลบหรือหัวคอลัมน์ "รหัสพนักงาน" เปลี่ยนไปหรือไม่`);
  const canAdd = (body as { add?: unknown }).add === true;
  const [book, pending, people] = await Promise.all([loadCodeBook(), notInSheet(), canAdd ? newcomers() : []]);
  return Response.json({ ok: true, total: r.total, added: r.added, removed: r.removed, next: book.nextAll(), pending, conflicts: r.conflicts.map((c) => c.code), newcomers: people });
}
