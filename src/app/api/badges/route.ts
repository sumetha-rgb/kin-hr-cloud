import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { badgesByHref, navCounts } from "@/lib/nav-badges";

/**
 * ตัวเลขบนเมนู (แจ้งเตือน / คำขอรออนุมัติ ฯลฯ) สำหรับหน้าจอเช็กซ้ำทุก 2 นาที
 * ส่งกลับแค่ตัวเลข (<1 KB) · ดึงสดทุกครั้ง ไม่ cache
 */
export async function GET() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  const c = await navCounts(u);
  return NextResponse.json(
    { unread: c.unread, byHref: badgesByHref(c) },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
