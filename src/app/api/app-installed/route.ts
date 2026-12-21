import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getRealUser as getCurrentUser } from "@/lib/auth"; // ผูกกับเครื่อง/บัญชีจริง (ไม่ใช้มุมมองที่ผู้ดูแลเลือกดู)

/**
 * บันทึกว่าผู้ใช้ติดตั้งแอปแล้ว (เรียกจากหน้าจอ: เปิดจากแอปที่ติดตั้ง วันละครั้ง หรือกดติดตั้งสำเร็จ)
 * เก็บแค่เวลาและชนิดเครื่อง (ios / android / pc) ไม่เก็บข้อมูลเครื่องอื่น
 */
export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { platform?: string; opened?: boolean };
  const platform = body.platform === "ios" || body.platform === "android" || body.platform === "pc" ? body.platform : null;
  await db
    .update(users)
    .set({
      appInstalledAt: sql`coalesce(${users.appInstalledAt}, now())`,
      ...(platform ? { appPlatform: platform } : {}),
      ...(body.opened ? { appOpenedAt: new Date() } : {}),
    })
    .where(eq(users.id, u.id));
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
