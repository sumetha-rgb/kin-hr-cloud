import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { employees, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { getRealUser, VIEW_AS_COOKIE } from "@/lib/auth";

/**
 * ผู้ดูแลระบบเลือกมุมมอง: ?to=self (ตัวเอง) · hr · u:<userId>
 * เป็นลิงก์ธรรมดา (GET) ไม่ใช่ server action เพราะโหมดดูในมุมมองกัน server action ทั้งหมด
 * &next=/path = เปิดหน้านั้นต่อเลย (เฉพาะหน้าในเว็บนี้) ไม่ใส่ = หน้าหลัก
 * ตรวจสิทธิ์จากบัญชีจริงทุกครั้ง — คนที่ไม่ใช่ผู้ดูแลระบบตั้งค่านี้ไม่ได้ (และ getCurrentUser ไม่สนค่านี้ถ้าไม่ใช่ admin)
 */
export async function GET(req: Request) {
  const real = await getRealUser();
  if (!real) return NextResponse.redirect(new URL("/login", req.url));
  if (real.role !== "admin") return NextResponse.redirect(new URL("/", req.url));
  const params = new URL(req.url).searchParams;
  const to = params.get("to") ?? "self";
  const next = samePage(params.get("next"), req.url);
  const jar = await cookies();
  const prev = jar.get(VIEW_AS_COOKIE)?.value;

  if (to === "self") {
    jar.delete(VIEW_AS_COOKIE);
    if (prev) await audit(real.id, "view_as_end", "user", real.id, { from: prev });
    return NextResponse.redirect(next);
  }
  if (to !== "hr") {
    const m = /^u:(\d+)$/.exec(to);
    const id = m ? Number(m[1]) : 0;
    const [t] = id
      ? await db
          .select({ id: users.id, active: users.active, empStatus: employees.status })
          .from(users)
          .leftJoin(employees, eq(users.employeeId, employees.id))
          .where(eq(users.id, id))
      : [];
    if (!t || !t.active || t.empStatus === "resigned" || t.id === real.id) return NextResponse.redirect(new URL("/", req.url));
  }
  // หมดอายุเองใน 8 ชม. (ลืมกลับ ก็กลับมุมมองตัวเองให้เอง)
  jar.set(VIEW_AS_COOKIE, to, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 8 });
  // เปลี่ยนหน้าในมุมมองเดิม ไม่ต้องจดซ้ำ
  if (prev !== to) await audit(real.id, "view_as", "user", to === "hr" ? real.id : to.slice(2), { view: to });
  return NextResponse.redirect(next);
}

/** หน้าที่จะเปิดต่อ: รับเฉพาะ path ในเว็บนี้ (กันลิงก์พาออกไปเว็บอื่น และกันวนกลับมาที่ /api) */
function samePage(next: string | null, base: string): URL {
  const home = new URL("/", base);
  if (!next?.startsWith("/")) return home;
  try {
    const u = new URL(next, base);
    return u.origin === home.origin && !u.pathname.startsWith("/api/") ? u : home;
  } catch {
    return home;
  }
}
