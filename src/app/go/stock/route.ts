import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { SignJWT } from "jose";
import { db } from "@/db";
import { branches, departments, employees, positions } from "@/db/schema";
import { requireUser } from "@/lib/auth";

/**
 * เมนู "คลังสินค้า" → เปิด KIN Stock
 *  - ยังไม่ตั้ง STOCK_SSO_SECRET: เปิดหน้าแรกของ Stock เฉย ๆ (ต้องเข้าระบบที่ Stock เอง)
 *  - ตั้งแล้ว: ส่งบัตรผ่าน (JWT HS256 อายุ 60 วินาที ใช้ครั้งเดียว) แบบ POST ไปที่ {STOCK_URL}/sso
 *    Stock ตรวจลายเซ็นด้วยรหัสลับเดียวกัน แล้วเปิด session ของ Stock เอง — ไม่ต้องพิมพ์รหัสซ้ำ
 *    ส่งแบบ POST (ไม่ใส่ใน URL) เพื่อไม่ให้ชื่อพนักงานไปค้างใน log / ประวัติเบราว์เซอร์
 */
const STOCK_URL = (process.env.STOCK_URL || "https://kin-stock.vercel.app").replace(/\/+$/, "");

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function GET() {
  const u = await requireUser();
  const secret = process.env.STOCK_SSO_SECRET;
  if (!secret || secret.length < 32) return Response.redirect(`${STOCK_URL}/`, 302);

  const [e] = u.employeeId
    ? await db
        .select({
          code: employees.code,
          firstName: employees.firstName,
          lastName: employees.lastName,
          nickname: employees.nickname,
          departmentId: employees.departmentId,
          department: departments.name,
          position: positions.name,
          branch: branches.name,
        })
        .from(employees)
        .leftJoin(departments, eq(employees.departmentId, departments.id))
        .leftJoin(positions, eq(employees.positionId, positions.id))
        .leftJoin(branches, eq(employees.branchId, branches.id))
        .where(eq(employees.id, u.employeeId))
    : [];

  // ข้อมูลเท่าที่ Stock ต้องใช้ระบุตัวและสิทธิ์ — ไม่มีเลขบัตร เงินเดือน หรือข้อมูลส่วนตัวอื่น
  const token = await new SignJWT({
    name: e ? `${e.firstName} ${e.lastName}` : u.displayName,
    nickname: e?.nickname ?? null,
    role: u.role, // admin | hr | manager (หัวหน้างาน) | employee
    departmentId: e?.departmentId ?? null,
    department: e?.department ?? null,
    position: e?.position ?? null,
    branch: e?.branch ?? null,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(e?.code ?? u.username) // รหัสพนักงาน = ตัวระบุคนเดียวกันทั้งสองระบบ
    .setIssuer("kin-hr-cloud")
    .setAudience("kin-stock")
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime("60s")
    .sign(new TextEncoder().encode(secret));

  const action = `${STOCK_URL}/sso`;
  const html = `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>กำลังเปิด KIN Stock…</title>
<style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;color:#2c1e0f;background:#faf7f4}button{font:inherit;padding:.7em 1.4em;border:0;border-radius:1em;background:#8b6a42;color:#fff}</style></head>
<body><form id="f" method="post" action="${esc(action)}"><input type="hidden" name="token" value="${esc(token)}"><p>กำลังเปิด KIN Stock…</p><noscript><button>ไปต่อ</button></noscript></form>
<script>document.getElementById("f").submit()</script></body></html>`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" },
  });
}
