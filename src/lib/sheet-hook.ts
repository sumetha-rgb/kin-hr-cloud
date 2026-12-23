import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companySettings } from "@/db/schema";

/** ลิงก์เว็บแอปของสคริปต์ในชีต — รับเฉพาะ script.google.com */
export const SHEET_HOOK = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/[\w-]{20,200}\/exec$/;

export type HookResult = { ok: boolean; put?: number; miss?: number; error?: string };

/**
 * ปลุกสคริปต์ในชีตให้มาดึงคนสมัครใหม่ทันที (ไม่ส่งข้อมูลพนักงานไปในคำขอนี้ — ชีตมาขอเองด้วยกุญแจ)
 * ยืนยันตัวด้วย hash ของกุญแจ: สคริปต์มีกุญแจจึงคำนวณเทียบได้ คนอื่นที่รู้ลิงก์สั่งไม่ได้
 */
export async function callSheet(url: string, keyHash: string): Promise<HookResult> {
  if (!SHEET_HOOK.test(url)) return { ok: false, error: "ลิงก์ไม่ถูกต้อง" };
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ t: keyHash }), cache: "no-store", signal: AbortSignal.timeout(50_000) });
    const r = (await res.json().catch(() => null)) as HookResult | null;
    return r && typeof r.ok === "boolean" ? r : { ok: false, error: "ชีตไม่ตอบกลับตามที่คาด ตรวจว่าตอนทำให้ใช้งานได้เลือกผู้มีสิทธิ์เข้าถึงเป็น ทุกคน" };
  } catch (e) {
    return { ok: false, error: (e as Error).name === "TimeoutError" ? "ชีตใช้เวลานานเกินไป" : "ติดต่อชีตไม่ได้" };
  }
}

/** เรียกหลังมีคนสมัคร · ยังไม่ตั้งลิงก์ หรือปลุกไม่สำเร็จ = ชีตมาดึงเองรอบทุกชั่วโมง */
export async function wakeSheet() {
  try {
    const [s] = await db.select({ hash: companySettings.sheetKeyHash, url: companySettings.sheetHookUrl }).from(companySettings).where(eq(companySettings.id, 1));
    if (!s?.hash || !s.url) return;
    const r = await callSheet(s.url, s.hash);
    if (!r.ok) console.error("[sheet] wake failed", r.error);
  } catch (e) {
    console.error("[sheet] wake failed", e);
  }
}
