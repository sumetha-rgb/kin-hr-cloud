"use server";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { employees, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { failedAttempts, lockEnabled, LOCK_MAX, LOCK_MIN } from "@/lib/lockout";
import { createSession, destroySession } from "@/lib/session";

let dummyHash: string | null = null;

export async function login(_prev: { error?: string } | undefined, fd: FormData): Promise<{ error?: string }> {
  const username = String(fd.get("username") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const next = String(fd.get("next") ?? "/");
  if (!username || !password) return { error: "กรุณากรอกรหัสพนักงานและรหัสผ่าน" };

  // ปัญหาฝั่งเซิร์ฟเวอร์: พนักงานเห็นข้อความกลาง ๆ · รายละเอียดทางเทคนิคอยู่ใน log (Vercel → Logs)
  const SYSTEM_DOWN = "ระบบขัดข้องชั่วคราว กรุณาลองใหม่ในอีกสักครู่ — ถ้ายังเข้าไม่ได้ ให้แจ้งฝ่ายบุคคล";
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 16) {
    console.error("[login] AUTH_SECRET is missing or too short — set it in Vercel env and redeploy");
    return { error: SYSTEM_DOWN };
  }

  let u: { id: number; hash: string; active: boolean; mustChange: boolean; empStatus: string | null } | undefined;
  try {
    [u] = await db
      .select({ id: users.id, hash: users.passwordHash, active: users.active, mustChange: users.mustChangePassword, empStatus: employees.status })
      .from(users)
      .leftJoin(employees, eq(users.employeeId, employees.id))
      .where(eq(users.username, username))
      .limit(1);
  } catch (e) {
    // ตรวจสาเหตุจาก log: does not exist = ยังไม่ได้ migrate · authentication failed = DATABASE_URL ผิด
    console.error("[login] database error", e);
    return { error: SYSTEM_DOWN };
  }
  // กันเดารหัสผ่าน: ผิดครบ LOCK_MAX ครั้งใน LOCK_MIN นาที → ล็อกชื่อผู้ใช้นี้ชั่วคราว (HR ปลดล็อกได้ที่ ดูแลระบบ → บัญชีผู้ใช้)
  const lockOn = await lockEnabled();
  const fails = lockOn ? await failedAttempts(username) : 0;
  if (lockOn && fails >= LOCK_MAX) {
    await audit(u?.id ?? null, "login_locked", "user", username);
    return { error: `ใส่รหัสผ่านผิดเกิน ${LOCK_MAX} ครั้ง บัญชีนี้ถูกล็อกชั่วคราว ${LOCK_MIN} นาที — ลองใหม่ภายหลังหรือติดต่อฝ่ายบุคคล` };
  }

  // เทียบ hash เสมอแม้ไม่พบผู้ใช้ เพื่อไม่ให้เดาชื่อผู้ใช้จากเวลาตอบกลับ
  const ok = await bcrypt.compare(password, u?.hash ?? (dummyHash ??= await bcrypt.hash("dummy-password", 12)));
  if (!u || !ok) {
    await audit(u?.id ?? null, "login_failed", "user", username);
    if (!lockOn) return { error: "รหัสพนักงานหรือรหัสผ่านไม่ถูกต้อง" };
    const left = LOCK_MAX - fails - 1;
    if (left <= 0) return { error: `ใส่รหัสผ่านผิดครบ ${LOCK_MAX} ครั้ง บัญชีนี้ถูกล็อกชั่วคราว ${LOCK_MIN} นาที — ลองใหม่ภายหลังหรือติดต่อฝ่ายบุคคล` };
    return { error: left <= 2 ? `รหัสพนักงานหรือรหัสผ่านไม่ถูกต้อง (ลองได้อีก ${left} ครั้งก่อนถูกล็อกชั่วคราว)` : "รหัสพนักงานหรือรหัสผ่านไม่ถูกต้อง" };
  }
  if (!u.active || u.empStatus === "resigned") return { error: "บัญชีนี้ถูกระงับการใช้งาน — ติดต่อฝ่ายบุคคล" };

  await createSession(u.id, fd.get("remember") === "on");
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, u.id));
  await audit(u.id, "login", "user", username);
  if (u.mustChange) redirect("/change-password");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
