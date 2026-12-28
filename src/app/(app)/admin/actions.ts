"use server";

import { TUTORIAL_KEYS, TUTORIAL_LABEL, youtubeId } from "@/lib/tutorial-videos";
import { and, eq, isNotNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { companySettings, sheetCodes, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { EMPLOYEE_VIEW } from "@/lib/employee-view";
import { requireRole } from "@/lib/auth";
import { parseForm } from "@/lib/form";
import { notify } from "@/lib/notify";
import { getSettings } from "@/lib/payroll-run";
import { newSheetKey } from "@/lib/sheet-codes";
import { callSheet, SHEET_HOOK } from "@/lib/sheet-hook";
import { withMsg } from "@/lib/util";

const back = (fd: FormData, fallback: string) => {
  const b = String(fd.get("back") ?? "");
  return b.startsWith("/admin") ? b : fallback;
};

/**
 * ประกาศถึงพนักงาน: ขึ้นแถบประกาศที่หน้าหลักทุกคน + ส่งแจ้งเตือน (ในระบบและเด้งบนมือถือ) ถึงทุกบัญชีที่ใช้งานอยู่
 */
export async function publishAnnouncement(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const P = "/admin/settings";
  const r = parseForm(z.object({ announcement: z.string().min(1, "พิมพ์ข้อความประกาศก่อน").max(500, "ประกาศยาวได้ไม่เกิน 500 ตัวอักษร") }), fd);
  if (!r.ok) redirect(withMsg(P, { error: r.error }));
  const text = r.data.announcement;
  await getSettings(); // ให้มีแถว id=1 ก่อน
  await db.update(companySettings).set({ announcement: text, updatedAt: new Date() }).where(eq(companySettings.id, 1));
  const everyone = (await db.select({ id: users.id }).from(users).where(eq(users.active, true))).map((x) => x.id);
  await notify(everyone, { kind: "system", title: "ประกาศจากฝ่ายบุคคล", body: text.length > 140 ? text.slice(0, 137) + "..." : text, href: "/" });
  await audit(u.id, "announce", "system", 1, { announcement: text, recipients: everyone.length });
  revalidatePath("/", "layout");
  redirect(withMsg(P, { ok: `ประกาศแล้ว ส่งแจ้งเตือนถึง ${everyone.length} คน` }));
}

/** เอาประกาศออกจากหน้าหลัก (ไม่ลบแจ้งเตือนที่ส่งไปแล้ว) */
export async function clearAnnouncement() {
  const u = await requireRole("admin", "hr");
  await db.update(companySettings).set({ announcement: null, updatedAt: new Date() }).where(eq(companySettings.id, 1));
  await audit(u.id, "update_system", "system", 1, { announcement: null });
  revalidatePath("/", "layout");
  redirect(withMsg("/admin/settings", { ok: "เอาประกาศออกจากหน้าหลักแล้ว" }));
}

/** เปิด/ระงับบัญชี — ระงับแล้วออกจากระบบทันที (getCurrentUser ตรวจ active ทุก request) */
export async function setUserActive(fd: FormData) {
  const me = await requireRole("admin", "hr");
  const id = Number(fd.get("userId"));
  const active = fd.get("active") === "1";
  const P = back(fd, "/admin/users");
  if (id === me.id) redirect(withMsg(P, { error: "ระงับบัญชีของตัวเองไม่ได้" }));
  const [target] = await db.select().from(users).where(eq(users.id, id));
  if (!target) redirect(withMsg(P, { error: "ไม่พบบัญชี" }));
  if (target.role === "admin" && me.role !== "admin") redirect(withMsg(P, { error: "แก้ไขบัญชีผู้ดูแลระบบไม่ได้" }));
  await db.update(users).set({ active }).where(eq(users.id, id));
  await audit(me.id, active ? "enable_user" : "disable_user", "user", target.username);
  redirect(withMsg(P, { ok: `${active ? "เปิดใช้งาน" : "ระงับ"}บัญชี ${target.username} แล้ว`, tone: active ? undefined : "off" }));
}

/** ปลดล็อกบัญชีที่ใส่รหัสผิดเกินกำหนด (บันทึกเป็นประวัติ ไม่ลบประวัติเดิม) */
export async function unlockUser(fd: FormData) {
  const me = await requireRole("admin", "hr");
  const username = String(fd.get("username") ?? "");
  const P = back(fd, "/admin/users");
  if (!username) redirect(withMsg(P, { error: "ไม่พบบัญชี" }));
  const [target] = await db.select({ id: users.id }).from(users).where(eq(users.username, username));
  await audit(me.id, "unlock", "user", username, { userId: target?.id ?? null });
  redirect(withMsg(P, { ok: `ปลดล็อก ${username} แล้ว` }));
}

/** ลิงก์ YouTube ของคลิปสอนใช้งานแต่ละตัว (ฝังในหน้า /help/video) */
export async function saveTutorialVideos(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const P = "/admin/settings";
  const out: Record<string, string> = {};
  for (const k of TUTORIAL_KEYS) {
    const raw = String(fd.get(`v_${k}`) ?? "").trim();
    if (!raw) continue;
    if (!youtubeId(raw)) redirect(withMsg(P, { error: `ลิงก์คลิป "${TUTORIAL_LABEL[k]}" ไม่ใช่ลิงก์ YouTube — คัดลอกจากปุ่ม แชร์ ใน YouTube` }));
    out[k] = raw;
  }
  await db.update(companySettings).set({ tutorialVideos: out, updatedAt: new Date() }).where(eq(companySettings.id, 1));
  await audit(u.id, "update", "settings", 1, { tutorialVideos: out });
  revalidatePath("/help/video");
  redirect(withMsg(P, { ok: "บันทึกลิงก์คลิปสอนใช้งานแล้ว" }));
}

/** หน้าเข้าสู่ระบบ: ลิงก์วิดีโอสอนใช้งาน + เปิด/ปิดปุ่มบัญชีทดลอง */
/** รหัสสมัครใช้งาน (หน้า /signup) — เว้นว่าง = ปิดรับสมัคร */
/** เปิด/ปิดรับสมัครใช้งานเอง (signup_code มีค่า = เปิด · พนักงานไม่ต้องกรอกรหัส · รหัสพนักงานระบบออกให้) */
export async function saveSignupCode(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const P = "/admin/settings";
  const open = fd.get("open") === "1";
  await db.update(companySettings).set({ signupCode: open ? "open" : null, updatedAt: new Date() }).where(eq(companySettings.id, 1));
  await audit(u.id, "update", "settings", 1, { signupOpen: open });
  revalidatePath("/login");
  revalidatePath("/signup");
  redirect(withMsg(P, { ok: open ? "เปิดรับสมัครใช้งานแล้ว พนักงานกดปุ่ม สมัครใช้งาน ที่หน้าเข้าสู่ระบบได้เลย" : "ปิดรับสมัครใช้งานแล้ว" }));
}

/** สร้างกุญแจให้ Google Sheet ส่งรหัสพนักงานเข้ามา — ตอบกุญแจกลับไปแสดงครั้งเดียว ในฐานข้อมูลเก็บเฉพาะ hash */
export async function createSheetKey(): Promise<{ key?: string; error?: string }> {
  const u = await requireRole("admin");
  await getSettings(); // ให้มีแถว id=1 ก่อน
  const { key, hash } = newSheetKey();
  await db.update(companySettings).set({ sheetKeyHash: hash, updatedAt: new Date() }).where(eq(companySettings.id, 1));
  await audit(u.id, "sheet_key", "settings", 1);
  return { key };
}

/** ลิงก์เว็บแอปของสคริปต์ในชีต: ลองเรียกจริงก่อนบันทึก · เว้นว่าง = กลับไปรอรอบทุกชั่วโมง */
export async function saveSheetHook(_prev: { ok?: string; error?: string }, fd: FormData): Promise<{ ok?: string; error?: string }> {
  const u = await requireRole("admin");
  const url = String(fd.get("url") ?? "").trim();
  const s = await getSettings();
  let put = 0;
  if (url) {
    if (!SHEET_HOOK.test(url)) return { error: "ลิงก์ต้องขึ้นต้นด้วย https://script.google.com/macros/s/ และลงท้ายด้วย /exec" };
    if (!s.sheetKeyHash) return { error: "สร้างกุญแจและเชื่อมต่อชีตก่อน" };
    const r = await callSheet(url, s.sheetKeyHash);
    if (!r.ok) return { error: `เรียกชีตไม่สำเร็จ: ${r.error ?? "ไม่ทราบสาเหตุ"}` };
    put = r.put ?? 0;
  }
  await db.update(companySettings).set({ sheetHookUrl: url || null, updatedAt: new Date() }).where(eq(companySettings.id, 1));
  await audit(u.id, "sheet_hook", "settings", 1, { on: !!url });
  revalidatePath("/admin/settings");
  return { ok: url ? `ใช้งานได้แล้ว คนที่สมัครใหม่จะลงชีตทันที${put ? ` · เพิ่งเพิ่มให้ ${put} คน` : ""}` : "ปิดแล้ว ชีตจะมาดึงเองทุกชั่วโมง" };
}

/** ปล่อยเลขที่กันไว้ (หายจากชีตเพราะพิมพ์ผิด ไม่ใช่คนลาออก) ให้แจกใหม่ได้ */
export async function releaseSheetCode(fd: FormData) {
  const u = await requireRole("admin");
  const code = String(fd.get("code") ?? "");
  const [row] = await db.delete(sheetCodes).where(and(eq(sheetCodes.code, code), isNotNull(sheetCodes.goneAt))).returning({ code: sheetCodes.code });
  if (!row) redirect(withMsg("/admin/settings", { error: "ไม่พบเลขนี้ หรือเลขกลับมาอยู่ในชีตแล้ว" }));
  await audit(u.id, "sheet_release", "settings", 1, { code });
  revalidatePath("/admin/settings");
  redirect(withMsg("/admin/settings", { ok: `ปล่อยเลข ${code} แล้ว ระบบนำไปแจกใหม่ได้` }));
}

/** เลิกเชื่อมต่อ Google Sheet — กุญแจใช้ไม่ได้ทันที · รหัสที่เคยส่งมาแล้วยังเก็บไว้ข้ามเลขต่อ */
export async function disconnectSheet() {
  const u = await requireRole("admin");
  await db.update(companySettings).set({ sheetKeyHash: null, updatedAt: new Date() }).where(eq(companySettings.id, 1));
  await audit(u.id, "sheet_disconnect", "settings", 1);
  revalidatePath("/admin/settings");
  redirect(withMsg("/admin/settings", { ok: "เลิกเชื่อมต่อ Google Sheet แล้ว" }));
}

/** สิ่งที่พนักงานเห็น: เปิด/ปิดตัวเลขทีละข้อ (lib/employee-view.ts) */
export async function saveEmployeeView(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const employeeView = Object.fromEntries(EMPLOYEE_VIEW.map((v) => [v.key, fd.get(v.key) === "on"]));
  await db.update(companySettings).set({ employeeView }).where(eq(companySettings.id, 1));
  await audit(u.id, "update", "settings", 1, { employeeView });
  redirect(withMsg("/admin/settings", { ok: "บันทึกสิ่งที่พนักงานเห็นแล้ว มีผลทันที" }));
}

export async function saveLoginSettings(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const P = "/admin/settings";
  const raw = String(fd.get("tutorialVideoUrl") ?? "").trim();
  let tutorialVideoUrl: string | null = null;
  if (raw) {
    try {
      const url = new URL(raw);
      if (url.protocol !== "https:") throw new Error();
      tutorialVideoUrl = url.toString();
    } catch {
      redirect(withMsg(P, { error: "ลิงก์วิดีโอไม่ถูกต้อง — คัดลอกลิงก์จากปุ่ม แชร์ ใน YouTube (ขึ้นต้นด้วย https://)" }));
    }
  }
  const demoLogin = fd.get("demoLogin") === "on";
  const loginLock = fd.get("loginLock") === "on";
  await db.update(companySettings).set({ tutorialVideoUrl, demoLogin, loginLock, updatedAt: new Date() }).where(eq(companySettings.id, 1));
  await audit(u.id, "update", "settings", 1, { tutorialVideoUrl, demoLogin, loginLock });
  revalidatePath("/login");
  redirect(withMsg(P, { ok: "บันทึกการตั้งค่าหน้าเข้าสู่ระบบแล้ว" }));
}

/** วันเปิดใช้ระบบลงเวลาจริง — ก่อนวันนี้ วันที่ไม่มีเวลาลงไว้จะแสดง "-" ไม่นับขาดงาน (ไม่หักเงิน) · เว้นว่าง = นับทุกวัน */
export async function saveAttendanceFrom(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const P = "/admin/settings";
  const raw = String(fd.get("attendanceFrom") ?? "").trim();
  if (raw && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) redirect(withMsg(P, { error: "วันที่ไม่ถูกต้อง" }));
  const attendanceFrom = raw || null;
  await db.update(companySettings).set({ attendanceFrom, updatedAt: new Date() }).where(eq(companySettings.id, 1));
  await audit(u.id, "update", "settings", 1, { attendanceFrom });
  revalidatePath("/", "layout");
  redirect(withMsg(P, { ok: attendanceFrom ? "บันทึกวันเริ่มนับเวลาแล้ว" : "ล้างวันเริ่มนับแล้ว (นับขาดงานทุกวัน)" }));
}
