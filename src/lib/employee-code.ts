import { isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { departments, employees, sheetCodes, users } from "@/db/schema";
import { bkkDateStr } from "@/lib/time";

/**
 * รหัสพนักงานรันต่อตามระบบเดิม: [คำนำหน้า-]ปป แผนก ลำดับ เช่น PT-6901050 = Part Time · ปี 69 · แผนก 01 · คนที่ 50
 *  แบบรหัสของตำแหน่ง = แบบที่คนตำแหน่งเดียวกันใช้มากที่สุด (คำนำหน้า + เลขแผนก) · ไม่มีใคร = ของแผนก
 *  ปี = พ.ศ. ปัจจุบัน 2 หลักท้าย (เวลาไทย) · ปีใหม่เริ่ม 001
 *  พนักงานประจำสำนักงานใหญ่ (ไม่มีคำนำหน้า แผนก 01–05) ใช้ลำดับชุดเดียวกันทุกแผนก เหมือนในชีต: 6902034 → 6903035 → 6901036
 *  แบบอื่น (Part Time, DT, RN, สาขา 06 08 09) รันแยกของตัวเอง: ลำดับสูงสุดของแบบเดียวกัน + 1
 *  นับทั้งรหัสใน HR และรหัสใน Google Sheet ทะเบียนพนักงาน (sheet_codes) — เลขที่ใช้แล้วที่ใดที่หนึ่งจะถูกข้าม
 *  คนลาออก: เลขไม่นำกลับมาใช้ และเลขของคนอื่นไม่ขยับ (28 29 30 31 · 29 30 ลาออก → คนใหม่ได้ 32)
 */
const PARTS = /^([A-Za-z]*-?)(\d{2})(\d{2})(\d{3})$/;
type Row = { code: string; positionId: number | null; departmentId: number | null };
type Pattern = { prefix: string; dept: string };

const HQ_DEPTS = ["01", "02", "03", "04", "05"];
const isShared = (pat: Pattern) => pat.prefix === "" && HQ_DEPTS.includes(pat.dept);

const yearBE = () => String((Number(bkkDateStr().slice(0, 4)) + 543) % 100).padStart(2, "0");

/**
 * เลขล่าสุดของชุดที่รันต่อกัน = ท้ายกลุ่มเลขติดกันกลุ่มหลังสุดที่มีอย่างน้อย 3 เลข (ต้นปียังไม่มีกลุ่มแบบนั้น = ท้ายกลุ่มแรก)
 * เลขโดด ๆ ข้างหน้า เช่น 6901039, 6904065 จึงไม่ดึงเลขให้กระโดดตาม แต่ถูกข้ามไม่แจกซ้ำ: 1–34, 39, 65 → 34
 */
export function endOfRun(numbers: Iterable<number>): number {
  const groups: { size: number; end: number }[] = [];
  for (const n of [...new Set(numbers)].sort((a, b) => a - b)) {
    const g = groups.at(-1);
    if (g && n === g.end + 1) {
      g.end = n;
      g.size++;
    } else groups.push({ size: 1, end: n });
  }
  return (groups.findLast((g) => g.size >= 3) ?? groups[0])?.end ?? 0;
}

/** รหัสแผนกอื่นที่ใช้ลำดับเดียวกัน (regex ของ Postgres) เช่น 6903035 → 69(01|02|03|04|05)035 · null = แบบที่รันแยก */
export function sharedNumberPattern(code: string): string | null {
  const m = PARTS.exec(code);
  return m && isShared({ prefix: m[1], dept: m[3] }) ? `^${m[2]}(${HQ_DEPTS.join("|")})${m[4]}$` : null;
}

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

/** RE-6901005 ในชีต = เลขเดิม 6901005 ที่เคยใช้แล้ว */
const baseCode = (code: string) => code.replace(/^RE-/i, "");

/** รหัสถัดไปของแต่ละตำแหน่ง (ใช้แสดงในหน้าสมัคร และตอนบันทึกจริง) · taken = รหัสที่มีอยู่แล้วทั้งหมด (ตัวเล็ก) */
export async function loadCodeBook() {
  const [rows, usernames, sheet, depts] = await Promise.all([
    db
      .select({ code: employees.code, positionId: employees.positionId, departmentId: employees.departmentId, isTest: employees.isTest })
      .from(employees)
      .where(isNotNull(employees.code)),
    db.select({ u: users.username }).from(users),
    db.select({ code: sheetCodes.code }).from(sheetCodes),
    db.select({ id: departments.id, name: departments.name }).from(departments),
  ]);
  const all = rows as (Row & { isTest: boolean })[];
  const real = all.filter((r) => !r.isTest);
  const used = [...all.map((r) => r.code), ...sheet.flatMap((r) => [r.code, baseCode(r.code)])];
  const taken = new Set([...used, ...usernames.map((x) => x.u)].map((c) => c.toLowerCase()));
  const yy = yearBE();

  const nextOf = (pat: Pattern): string => {
    const shared = isShared(pat);
    const numbers = new Set<number>();
    for (const code of used) {
      const m = PARTS.exec(code);
      if (m && m[1].toUpperCase() === pat.prefix.toUpperCase() && m[2] === yy && (shared ? HQ_DEPTS.includes(m[3]) : m[3] === pat.dept)) numbers.add(Number(m[4]));
    }
    const last = shared ? endOfRun(numbers) : Math.max(0, ...numbers);
    for (let n = last + 1; n < 1000; n++) {
      const code = `${pat.prefix}${yy}${pat.dept}${String(n).padStart(3, "0")}`;
      if (!numbers.has(n) && !taken.has(code.toLowerCase())) return code;
    }
    throw new Error("cannot allocate employee code");
  };

  const next = (positionId: number, departmentId: number) =>
    nextOf(commonPattern(real.filter((r) => r.positionId === positionId)) ?? commonPattern(real.filter((r) => r.departmentId === departmentId)) ?? { prefix: "", dept: "00" });

  /** รหัสถัดไปของทุกแบบที่พนักงานใน HR ใช้อยู่ พร้อมชื่อแผนก (ส่งกลับไปแสดงในชีต) */
  const nextAll = () => {
    const pats = new Map<string, Pattern & { rows: Row[] }>();
    for (const r of real) {
      const m = PARTS.exec(r.code);
      if (!m) continue;
      const k = `${m[1]}|${m[3]}`;
      if (!pats.has(k)) pats.set(k, { prefix: m[1], dept: m[3], rows: [] });
      pats.get(k)!.rows.push(r);
    }
    const deptName = new Map(depts.map((d) => [d.id, d.name]));
    return [...pats.values()]
      .map((p) => {
        const count = new Map<number, number>();
        for (const r of p.rows) if (r.departmentId) count.set(r.departmentId, (count.get(r.departmentId) ?? 0) + 1);
        const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        return { code: nextOf(p), pattern: `${p.prefix}${yy}${p.dept}`, department: (top && deptName.get(top)) || "" };
      })
      .sort((a, b) => a.pattern.localeCompare(b.pattern));
  };
  /** รหัสถัดไปแบบเดียวกับรหัสนี้ · null = รหัสไม่เข้าแบบ */
  const nextLike = (code: string) => {
    const m = PARTS.exec(code);
    return m ? nextOf({ prefix: m[1], dept: m[3] }) : null;
  };
  return { next, nextAll, nextLike };
}

/** รหัสถัดไปของตำแหน่งนี้ (ตรวจซ้ำกับรหัสพนักงานและชื่อผู้ใช้ทั้งหมดแล้ว) */
export async function nextEmployeeCode(positionId: number, departmentId: number) {
  return (await loadCodeBook()).next(positionId, departmentId);
}
