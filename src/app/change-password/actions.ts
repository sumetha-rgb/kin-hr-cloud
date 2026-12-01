"use server";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth";
import { withMsg } from "@/lib/util";

/** ตั้งรหัสผ่านใหม่ครั้งแรก (ไม่ต้องใส่รหัสเดิม เพราะเพิ่งเข้าสู่ระบบด้วยรหัสชั่วคราว) */
export async function setFirstPassword(fd: FormData) {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  const P = "/change-password";
  const next = String(fd.get("next") ?? "");
  const confirm = String(fd.get("confirm") ?? "");
  if (next.length < 8) redirect(withMsg(P, { error: "รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร" }));
  if (next !== confirm) redirect(withMsg(P, { error: "รหัสผ่านทั้งสองช่องไม่ตรงกัน" }));
  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, u.id));
  if (row && (await bcrypt.compare(next, row.hash))) redirect(withMsg(P, { error: "ต้องตั้งรหัสใหม่ที่ไม่ใช่รหัสเดิม (5 ตัวท้ายบัตรประชาชน)" }));
  await db
    .update(users)
    .set({ passwordHash: await bcrypt.hash(next, 12), mustChangePassword: false })
    .where(eq(users.id, u.id));
  await audit(u.id, "change_password", "user", u.id, { first: true });
  redirect(withMsg("/", { ok: "ตั้งรหัสผ่านใหม่แล้ว — ครั้งต่อไปใช้รหัสนี้เข้าสู่ระบบ" }));
}
