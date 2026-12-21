import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { employees, users } from "@/db/schema";

/**
 * รหัสพนักงานรันต่อตามระบบเดิม: [คำนำหน้า-]ปป แผนก ลำดับ เช่น PT-6901050 = Part Time · ปี 69 · แผนก 01 · คนที่ 50
 *  แบบรหัสของตำแหน่ง = แบบที่คนตำแหน่งเดียวกันใช้มากที่สุด (คำนำหน้า + เลขแผนก) · ไม่มีใคร = ของแผนก
 *  ปี = พ.ศ. ปัจจุบัน 2 หลักท้าย · ลำดับ = ลำดับสูงสุดของแบบเดียวกันในปีนี้ + 1 (ปีใหม่เริ่ม 001)
 */
const PARTS = /^([A-Za-z]*-?)(\d{2})(\d{2})(\d{3})$/;
type Row = { code: string; positionId: number | null; departmentId: number | null };
type Pattern = { prefix: string; dept: string };

const yearBE = () => String((new Date().getFullYear() + 543) % 100).padStart(2, "0");

function commonPattern(rows: Row[]): Pattern | null {
  const count = new Map<string, number>();
  for (const r of rows) {
    const m = PARTS.exec(r.code);
    if (m) count.set(`${m[1]}|${m[3]}`, (count.get(`${m[1]}|${m[3]}`) ?? 0) + 1);
  }
  const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!best) return null;
  const [prefix, dept] = best.split("|");
  return { prefix, dept };
}

/** รหัสถัดไปของแต่ละตำแหน่ง (ใช้แสดงในหน้าสมัคร และตอนบันทึกจริง) · taken = รหัสที่มีอยู่แล้วทั้งหมด (ตัวเล็ก) */
export async function loadCodeBook() {
  const all = (await db
    .select({ code: employees.code, positionId: employees.positionId, departmentId: employees.departmentId, isTest: employees.isTest })
    .from(employees)
    .where(isNotNull(employees.code))) as (Row & { isTest: boolean })[];
  const real = all.filter((r) => !r.isTest);
  const usernames = await db.select({ u: users.username }).from(users);
  const taken = new Set([...all.map((r) => r.code.toLowerCase()), ...usernames.map((x) => x.u.toLowerCase())]);
  const yy = yearBE();

  const next = (positionId: number, departmentId: number): string => {
    const pat = commonPattern(real.filter((r) => r.positionId === positionId)) ?? commonPattern(real.filter((r) => r.departmentId === departmentId)) ?? { prefix: "", dept: "00" };
    let max = 0;
    for (const r of all) {
      const m = PARTS.exec(r.code);
      if (m && m[1] === pat.prefix && m[2] === yy && m[3] === pat.dept) max = Math.max(max, Number(m[4]));
    }
    for (let n = max + 1; n < 1000; n++) {
      const code = `${pat.prefix}${yy}${pat.dept}${String(n).padStart(3, "0")}`;
      if (!taken.has(code.toLowerCase())) return code;
    }
    throw new Error("cannot allocate employee code");
  };
  return { next };
}

/** รหัสถัดไปของตำแหน่งนี้ (ตรวจซ้ำกับรหัสพนักงานและชื่อผู้ใช้ทั้งหมดแล้ว) */
export async function nextEmployeeCode(positionId: number, departmentId: number) {
  return (await loadCodeBook()).next(positionId, departmentId);
}

/** ยังไม่มีใครใช้รหัสนี้ (กันชนกันตอนสมัครพร้อมกัน) */
export async function codeFree(code: string) {
  const [e] = await db.select({ id: employees.id }).from(employees).where(eq(employees.code, code));
  const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.username, code.toLowerCase())));
  return !e && !u;
}
