import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import { cookies } from "next/headers";

const SESSION_COOKIE = "hr_session";
const isProd = process.env.NODE_ENV === "production";

function key() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AUTH_SECRET is not set");
  return new TextEncoder().encode(s);
}

async function sign(payload: JWTPayload, exp: string) {
  return new SignJWT(payload).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(exp).sign(key());
}

async function verify<T>(token: string | undefined): Promise<T | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    return payload as T;
  } catch {
    return null;
  }
}

/* --------------------------------- Session -------------------------------- */
/**
 * remember = จดจำการเข้าสู่ระบบ 90 วัน (ปิดเบราว์เซอร์/แอปแล้วยังอยู่)
 * ไม่จดจำ = ออกจากระบบเมื่อปิดเบราว์เซอร์ และหมดอายุใน 12 ชม. (เหมาะกับเครื่องที่ใช้ร่วมกัน)
 */
export async function createSession(uid: number, remember = true) {
  (await cookies()).delete("kin_view_as"); // เข้าระบบใหม่ = เริ่มที่มุมมองของตัวเองเสมอ
  const token = await sign({ uid }, remember ? "90d" : "12h");
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    ...(remember ? { maxAge: 60 * 60 * 24 * 90 } : {}),
  });
}

export async function readSession(): Promise<{ uid: number } | null> {
  return verify<{ uid: number }>((await cookies()).get(SESSION_COOKIE)?.value);
}

export async function destroySession() {
  (await cookies()).delete(SESSION_COOKIE);
  (await cookies()).delete("kin_view_as");
}

export const SESSION_COOKIE_NAME = SESSION_COOKIE;
