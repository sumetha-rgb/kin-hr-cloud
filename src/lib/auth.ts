import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { employeePhotos, employees, users, type Role } from "@/db/schema";
import { readSession } from "./session";
import { withMsg } from "./util";

/** ผู้ดูแลระบบเลือก "ดูในมุมมอง" ของบทบาท/คนอื่น: "hr" = บัญชีตัวเองในสิทธิ์ HR · "u:<userId>" = มุมมองของผู้ใช้คนนั้น */
export const VIEW_AS_COOKIE = "kin_view_as";

export type CurrentUser = {
  id: number;
  username: string;
  role: Role;
  employeeId: number | null;
  displayName: string;
  nickname: string | null;
  /** เวลาอัปเดตรูปโปรไฟล์ (ms) ใช้เป็น cache-buster · null = ยังไม่มีรูป */
  photoVersion: number | null;
  /** ต้องเปลี่ยนรหัสผ่านก่อนใช้งาน (เข้าสู่ระบบครั้งแรก หรือ HR ตั้งรหัสให้ใหม่) */
  mustChangePassword: boolean;
  /** สิทธิ์ดูการเงิน (ดู lib/finance.ts) */
  financeAccess: "none" | "branch" | "all";
  /** สาขาของพนักงานที่ผูกกับบัญชีนี้ */
  branchId: number | null;
  /** เคยติดตั้งแอป (PWA) แล้ว */
  appInstalled: boolean;
  /** กำลังดูในมุมมองผู้อื่น (ผู้ดูแลระบบเท่านั้น) — ดูได้อย่างเดียว บันทึก/แก้ไขไม่ได้ */
  viewAs?: { realId: number; realName: string; label: string };
};

async function loadUser(uid: number): Promise<CurrentUser | null> {
  const [row] = await db
    .select({
      id: users.id,
      username: users.username,
      role: users.role,
      active: users.active,
      mustChangePassword: users.mustChangePassword,
      financeAccess: users.financeAccess,
      appInstalledAt: users.appInstalledAt,
      employeeId: users.employeeId,
      branchId: employees.branchId,
      firstName: employees.firstName,
      lastName: employees.lastName,
      empStatus: employees.status,
      nickname: employees.nickname,
      photoAt: employeePhotos.updatedAt,
    })
    .from(users)
    .leftJoin(employees, eq(users.employeeId, employees.id))
    .leftJoin(employeePhotos, eq(employeePhotos.employeeId, employees.id))
    .where(eq(users.id, uid))
    .limit(1);
  if (!row || !row.active || row.empStatus === "resigned") return null;
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    employeeId: row.employeeId,
    displayName: row.firstName ? `${row.firstName} ${row.lastName}` : row.username,
    nickname: row.nickname,
    photoVersion: row.photoAt ? row.photoAt.getTime() : null,
    mustChangePassword: row.mustChangePassword,
    financeAccess: row.financeAccess,
    branchId: row.branchId,
    appInstalled: !!row.appInstalledAt,
  };
}

/** ผู้ใช้ที่เข้าสู่ระบบจริง (ไม่สนโหมดดูในมุมมอง) — ใช้กับสิ่งที่ผูกกับเครื่อง/บัญชีจริง เช่น ลงเวลา แจ้งเตือน */
export const getRealUser = cache(async (): Promise<CurrentUser | null> => {
  const s = await readSession();
  if (!s?.uid) return null;
  return loadUser(s.uid);
});

/**
 * ผู้ใช้ที่ใช้แสดงหน้าเว็บและตรวจสิทธิ์ (ดึงจาก DB ทุก request — role/สถานะล่าสุดเสมอ · cache() กันยิงซ้ำใน request เดียว)
 * ผู้ดูแลระบบที่เลือก "ดูในมุมมอง" ไว้ จะได้ผู้ใช้ตามมุมมองนั้น และถูกกันไม่ให้บันทึกอะไร (server action ทุกตัว)
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const real = await getRealUser();
  if (!real || real.role !== "admin") return real;
  const v = (await cookies()).get(VIEW_AS_COOKIE)?.value;
  if (!v) return real;
  let eff: CurrentUser | null = null;
  if (v === "hr") eff = { ...real, role: "hr" };
  else if (/^u:\d+$/.test(v) && Number(v.slice(2)) !== real.id) eff = await loadUser(Number(v.slice(2)));
  if (!eff) return real;
  const label = v === "hr" ? "HR" : eff.nickname ? `${eff.displayName} (${eff.nickname})` : eff.displayName;
  const viewing: CurrentUser = { ...eff, mustChangePassword: false, viewAs: { realId: real.id, realName: real.displayName, label } };
  // โหมดดูอย่างเดียว: กดบันทึก/อนุมัติ/แก้ไขใด ๆ (server action) → ไม่ทำ แล้วกลับหน้าเดิมพร้อมข้อความ
  const h = await headers();
  if (h.get("next-action")) {
    let back = "/";
    try {
      const r = new URL(h.get("referer") ?? "");
      back = r.pathname + r.search;
    } catch {}
    redirect(withMsg(back, { error: "กำลังดูในมุมมองผู้อื่น (ดูได้อย่างเดียว) — กด “กลับเป็นผู้ดูแลระบบ” ก่อนบันทึกหรือแก้ไขข้อมูล" }));
  }
  return viewing;
});

export async function requireUser(): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  if (u.mustChangePassword) redirect("/change-password");
  return u;
}

export async function requireRole(...roles: Role[]): Promise<CurrentUser> {
  const u = await requireUser();
  if (!roles.includes(u.role)) redirect("/?error=" + encodeURIComponent("คุณไม่มีสิทธิ์เข้าถึงหน้านี้"));
  return u;
}

export const isHR = (u: CurrentUser) => u.role === "admin" || u.role === "hr";
