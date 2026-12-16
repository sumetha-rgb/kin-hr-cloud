import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, ne } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { employees, trustedDevices, users } from "@/db/schema";

/**
 * มือถือที่ผูกกับบัญชี (สแกนหน้าได้โดยไม่ต้องยืนยันกับเครื่องทุกครั้ง)
 *  - ผูกอัตโนมัติตอนสแกนหน้าลงเวลาสำเร็จครั้งแรกบนเครื่องนั้น (ไม่ต้องยืนยันกับเครื่อง)
 *  - token จริงอยู่ใน cookie httpOnly ของมือถือ · ฐานข้อมูลเก็บแค่ sha256
 *  - ออกจากระบบแล้ว cookie ยังอยู่ จึงเข้าสู่ระบบด้วยการสแกนหน้าได้
 */
const DEVICE_COOKIE = "hr_dev";
const MAX_AGE = 60 * 60 * 24 * 400; // เบราว์เซอร์จำ cookie ได้นานสุด ~400 วัน
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

export type BoundDevice = { id: number; userId: number; firstName: string | null; nickname: string | null };

export async function bindDevice(userId: number, deviceName: string | null) {
  const jar = await cookies();
  // เครื่องนี้เคยผูกกับบัญชีอื่น (มือถือใช้ร่วมกัน) → ยกเลิกรายการเดิม เครื่องจำได้ทีละบัญชี
  const old = jar.get(DEVICE_COOKIE)?.value;
  if (old) await db.update(trustedDevices).set({ revokedAt: new Date() }).where(and(eq(trustedDevices.tokenHash, hash(old)), isNull(trustedDevices.revokedAt)));
  const token = randomBytes(32).toString("base64url");
  await db.insert(trustedDevices).values({ userId, tokenHash: hash(token), deviceName: deviceName?.slice(0, 100) || null });
  jar.set(DEVICE_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: MAX_AGE });
}

/** เครื่องนี้ผูกกับบัญชีไหน (บัญชีต้องยังใช้งานอยู่) · ไม่มี/ถูกยกเลิก = null */
export async function currentDevice(): Promise<BoundDevice | null> {
  const token = (await cookies()).get(DEVICE_COOKIE)?.value;
  if (!token || token.length < 20) return null;
  const [row] = await db
    .select({
      id: trustedDevices.id,
      userId: trustedDevices.userId,
      firstName: employees.firstName,
      nickname: employees.nickname,
    })
    .from(trustedDevices)
    .innerJoin(users, eq(users.id, trustedDevices.userId))
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .where(and(eq(trustedDevices.tokenHash, hash(token)), isNull(trustedDevices.revokedAt), eq(users.active, true), ne(employees.status, "resigned")))
    .limit(1);
  return row ?? null;
}

export async function touchDevice(id: number) {
  await db.update(trustedDevices).set({ lastUsedAt: new Date() }).where(eq(trustedDevices.id, id));
}

/** เลิกจำเครื่องนี้ (กด "ไม่ใช่เครื่องของฉัน" ที่หน้าเข้าสู่ระบบ) */
export async function forgetDevice() {
  const jar = await cookies();
  const token = jar.get(DEVICE_COOKIE)?.value;
  if (token) await db.update(trustedDevices).set({ revokedAt: new Date() }).where(eq(trustedDevices.tokenHash, hash(token)));
  jar.delete(DEVICE_COOKIE);
}

/** รูปสแกนหน้า: data URL ของ JPEG เท่านั้น ไม่เกิน ~150 KB → คืน base64 · ผิดรูปแบบ = null */
export function parsePunchPhoto(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = v.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m || m[1].length > 200_000) return null;
  return m[1];
}

/** เก็บรูปสแกนหน้ากี่วัน (ลบในงานประจำวัน) */
export const PUNCH_PHOTO_DAYS = 60;
