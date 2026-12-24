/**
 * สร้างบัญชีผู้ดูแลระบบที่ไม่ผูกกับพนักงาน (หน้าเว็บสร้างได้เฉพาะบัญชีของพนักงาน)
 * ใช้: npx tsx scripts/create-admin.ts <ชื่อผู้ใช้>  — พิมพ์รหัสผ่านเองตอนรัน (ไม่แสดงบนจอ ไม่เก็บลงไฟล์)
 * เข้าระบบครั้งแรกต้องตั้งรหัสผ่านใหม่
 */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import bcrypt from "bcryptjs";
import { config } from "dotenv";
import { eq } from "drizzle-orm";

config({ path: ".env.local", quiet: true });

(async () => {
  const username = (process.argv[2] ?? "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,}$/.test(username)) throw new Error("ใส่ชื่อผู้ใช้ เช่น npx tsx scripts/create-admin.ts somchai (a-z 0-9 . _ - อย่างน้อย 3 ตัว)");
  const { db } = await import("../src/db/index.js");
  const { auditLogs, users } = await import("../src/db/schema.js");
  const [dup] = await db.select({ id: users.id }).from(users).where(eq(users.username, username));
  if (dup) throw new Error(`มีชื่อผู้ใช้ ${username} อยู่แล้ว ไม่ได้แก้อะไร`);

  const silent = new Writable({ write: (_c, _e, done) => done() });
  const rl = createInterface({ input: process.stdin, output: silent, terminal: true });
  rl.on("SIGINT", () => process.exit(1));
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (label: string) => {
    process.stdout.write(label);
    const v = (await lines.next()).value ?? "";
    process.stdout.write("\n");
    return v;
  };
  console.log(`สร้างบัญชีผู้ดูแลระบบ: ${username} (เห็นและแก้ได้ทุกอย่าง) · พิมพ์แล้วตัวอักษรจะไม่ขึ้นบนจอ`);
  const pw = await ask("รหัสผ่าน (อย่างน้อย 8 ตัว): ");
  const again = await ask("พิมพ์อีกครั้ง: ");
  rl.close();
  if (pw.length < 8) throw new Error("รหัสผ่านสั้นกว่า 8 ตัว ยังไม่ได้สร้างบัญชี");
  if (pw !== again) throw new Error("รหัสผ่านสองครั้งไม่ตรงกัน ยังไม่ได้สร้างบัญชี");

  const [row] = await db
    .insert(users)
    .values({ username, role: "admin", passwordHash: await bcrypt.hash(pw, 12), mustChangePassword: true })
    .returning({ id: users.id });
  await db.insert(auditLogs).values({ userId: null, action: "create", entity: "user", entityId: String(row.id), detail: { role: "admin", username, via: "scripts/create-admin" } });
  console.log(`สร้างบัญชี ${username} แล้ว · เข้าระบบครั้งแรกจะให้ตั้งรหัสผ่านใหม่`);
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
