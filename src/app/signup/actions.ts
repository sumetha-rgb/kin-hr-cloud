"use server";

import bcrypt from "bcryptjs";
import { and, eq, gt, ne, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { db } from "@/db";
import { auditLogs, branches, companySettings, departments, employees, positions, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { nextEmployeeCode, sharedNumberPattern } from "@/lib/employee-code";
import { hrUserIds, notify } from "@/lib/notify";
import { createSession } from "@/lib/session";
import { wakeSheet } from "@/lib/sheet-hook";
import { bkkDateStr } from "@/lib/time";
import { cleanPassport } from "@/lib/identity";
import { checkSignup, cleanPhone, type SignupProblem } from "@/lib/signup-check";

/** problem.field = ชื่อช่องที่ต้องแก้ (หน้าจอเลื่อนไปและขึ้นข้อความใต้ช่องนั้น) */
export type SignupState = { problem?: SignupProblem; values?: Record<string, string>; n: number };

const FIELDS = [
  "departmentId",
  "positionId",
  "branchId",
  "prefix",
  "firstName",
  "lastName",
  "nickname",
  "docType",
  "nationalId",
  "nationality",
  "nationalityOther",
  "birthDate",
  "phone",
  "email",
  "lineId",
  "emergencyName",
  "emergencyPhone",
  "address",
  "addrNo",
  "addrMoo",
  "addrVillage",
  "addrSoi",
  "addrRoad",
  "addrSubdistrict",
  "addrDistrict",
  "addrProvince",
  "addrZip",
  "bio",
] as const;

/** ค่าที่ใช้บ่อยที่สุดของคนตำแหน่งเดียวกัน (รูปแบบลงเวลา ประเภทการจ่าย กะ) — คนใหม่ได้ค่าเดียวกับเพื่อนร่วมตำแหน่ง */
async function defaultsFor(positionId: number, departmentId: number) {
  const pick = async (col: "position" | "department") => {
    const rows = await db
      .select({ mode: employees.attendanceMode, payType: employees.payType, shiftId: employees.shiftId, n: sql<number>`count(*)::int` })
      .from(employees)
      .where(and(col === "position" ? eq(employees.positionId, positionId) : eq(employees.departmentId, departmentId), ne(employees.status, "resigned"), eq(employees.isTest, false)))
      .groupBy(employees.attendanceMode, employees.payType, employees.shiftId)
      .orderBy(sql`count(*) desc`)
      .limit(1);
    return rows[0];
  };
  return (await pick("position")) ?? (await pick("department")) ?? { mode: "shift" as const, payType: "monthly" as const, shiftId: null };
}

export async function signup(prev: SignupState, fd: FormData): Promise<SignupState> {
  const v = Object.fromEntries(FIELDS.map((k) => [k, String(fd.get(k) ?? "").trim()])) as Record<(typeof FIELDS)[number], string>;
  const password = String(fd.get("password") ?? "");
  const password2 = String(fd.get("password2") ?? "");
  const n = prev.n + 1;
  const bad = (th: string, en: string, field?: string): SignupState => ({ problem: { msg: { th, en }, field }, values: v, n });

  const [s] = await db.select({ code: companySettings.signupCode }).from(companySettings).where(eq(companySettings.id, 1));
  // เปิด/ปิดรับสมัครที่ ดูแลระบบ → ตั้งค่าระบบ (signup_code มีค่า = เปิด · ไม่ต้องให้พนักงานกรอกรหัส)
  if (!s?.code) return bad("ตอนนี้ปิดรับสมัครใช้งาน — ติดต่อฝ่ายบุคคล", "Sign-up is closed right now. Contact HR");
  // กันบอท: ช่องกับดัก (คนมองไม่เห็น) · ทั้งระบบสมัครได้ไม่เกิน 30 คนต่อชั่วโมง
  if (String(fd.get("website") ?? "").trim()) return bad("ลองกดสมัครอีกครั้ง", "Press Sign up again");
  const [recent] = await db.select({ n: sql<number>`count(*)::int` }).from(auditLogs).where(and(eq(auditLogs.action, "signup"), gt(auditLogs.createdAt, sql`now() - interval '1 hour'`)));
  if ((recent?.n ?? 0) >= 30) return bad("มีคนสมัครจำนวนมากในชั่วโมงนี้ กรุณาลองใหม่ภายหลัง หรือติดต่อฝ่ายบุคคล", "Many people signed up this hour. Try again later or contact HR");

  const problem = checkSignup(v, password, password2);
  if (problem) return { problem, values: v, n };

  const departmentId = Number(v.departmentId);
  const positionId = Number(v.positionId);
  const branchId = Number(v.branchId);
  const [dept] = departmentId ? await db.select().from(departments).where(and(eq(departments.id, departmentId), eq(departments.selfSignup, true))) : [];
  if (!dept) return bad("เลือกแผนก", "Choose your department", "departmentId");
  const [pos] = positionId ? await db.select().from(positions).where(and(eq(positions.id, positionId), eq(positions.departmentId, departmentId))) : [];
  if (!pos) return bad("เลือกตำแหน่งของคุณ", "Choose your position", "positionId");
  const [br] = branchId ? await db.select().from(branches).where(and(eq(branches.id, branchId), eq(branches.active, true))) : [];
  if (!br) return bad("เลือกสาขาที่ทำงาน", "Choose your branch", "branchId");
  // ชาวต่างชาติ: เลขพาสปอร์ต + สัญชาติ · คนไทย: เลขบัตร 13 หลัก (ไม่บันทึกสัญชาติ)
  const passport = v.docType === "passport";
  const nid = passport ? cleanPassport(v.nationalId) : v.nationalId.replace(/\D/g, "");
  const nationality = passport ? (v.nationality === "other" ? v.nationalityOther : v.nationality).slice(0, 40) : null;
  const phone = cleanPhone(v.phone);
  const [dup] = await db.select({ id: employees.id }).from(employees).where(and(eq(sql`upper(${employees.nationalId})`, nid), ne(employees.status, "resigned")));
  if (dup)
    return passport
      ? bad("เลขพาสปอร์ตนี้มีในระบบแล้ว — ถ้าลืมรหัสผ่าน ติดต่อฝ่ายบุคคล", "This passport number is already registered. If you forgot your password, contact HR", "nationalId")
      : bad("เลขบัตรประชาชนนี้มีในระบบแล้ว — ถ้าลืมรหัสผ่าน ติดต่อฝ่ายบุคคล", "This Thai ID number is already registered. If you forgot your password, contact HR", "nationalId");

  const d = await defaultsFor(positionId, departmentId);
  const opt = (x: string) => x || null;
  const insertWith = async (code: string) => {
    const insert = db
      .insert(employees)
      .values({
        code,
        prefix: opt(v.prefix),
        firstName: v.firstName,
        lastName: v.lastName,
        nickname: v.nickname,
        nationalId: nid,
        nationality,
        phone,
        email: v.email.toLowerCase(),
        birthDate: opt(v.birthDate),
        startDate: bkkDateStr(),
        status: "probation",
        branchId,
        departmentId,
        positionId,
        shiftId: d.shiftId,
        payType: d.payType,
        attendanceMode: d.mode,
        lineId: opt(v.lineId),
        emergencyName: v.emergencyName,
        emergencyPhone: v.emergencyPhone,
        address: opt(v.address),
        addrNo: opt(v.addrNo),
        addrMoo: opt(v.addrMoo),
        addrVillage: opt(v.addrVillage),
        addrSoi: opt(v.addrSoi),
        addrRoad: opt(v.addrRoad),
        addrSubdistrict: opt(v.addrSubdistrict),
        addrDistrict: opt(v.addrDistrict),
        addrProvince: opt(v.addrProvince),
        addrZip: opt(v.addrZip),
        bio: opt(v.bio),
      })
      .onConflictDoNothing({ target: employees.code })
      .returning({ id: employees.id });
    const shared = sharedNumberPattern(code);
    if (!shared) return (await insert)[0];
    // แผนก 01–05 ใช้ลำดับชุดเดียวกัน: เข้าคิวทีละคน แล้วถ้ามีแผนกอื่นได้ลำดับนี้ไปก่อน ให้ยกเลิกทั้งชุด (หารด้วย 0) และลองเลขถัดไป
    try {
      const [, rows] = await db.batch([
        db.execute(sql`select pg_advisory_xact_lock(hashtext('employee-code'))`),
        insert,
        db.execute(sql`select 1 / (case when exists (select 1 from ${employees} where ${employees.code} ~ ${shared} and ${employees.code} <> ${code}) then 0 else 1 end)`),
      ]);
      return rows[0];
    } catch (e) {
      const err = e as { code?: string; cause?: { code?: string } };
      if ((err.code ?? err.cause?.code) === "22012") return undefined;
      throw e;
    }
  };
  // รหัสพนักงานรันต่อจากเลขล่าสุดของ HR และ Google Sheet (lib/employee-code) · มีคนได้เลขนี้ไปก่อน (สมัครพร้อมกัน) → ใช้เลขถัดไป
  let code = "";
  let emp: { id: number } | undefined;
  for (let i = 0; i < 5 && !emp; i++) {
    code = await nextEmployeeCode(positionId, departmentId);
    emp = await insertWith(code);
  }
  if (!emp) return bad("มีคนสมัครพร้อมกันหลายคน กรุณากดสมัครอีกครั้ง", "Several people signed up at the same time. Press Sign up again");
  const [user] = await db
    .insert(users)
    .values({ username: code.toLowerCase(), passwordHash: await bcrypt.hash(password, 12), role: "employee", employeeId: emp.id, active: true, mustChangePassword: false })
    .returning({ id: users.id });
  await audit(user.id, "signup", "employee", emp.id, { code, department: dept.name, position: pos.name, branch: br.name });

  // แจ้ง HR ให้ตรวจข้อมูล ตั้งเงินเดือน/บัญชีธนาคาร
  await notify(await hrUserIds(), {
    kind: "system",
    title: `พนักงานใหม่สมัครใช้งาน: ${v.firstName} ${v.lastName} (${v.nickname})`,
    body: `${pos.name} · ${dept.name} · ${br.name} · รหัส ${code}${nationality ? ` · พาสปอร์ต สัญชาติ${nationality}` : ""}\nตรวจข้อมูล ตั้งเงินเดือนและบัญชีธนาคาร`,
    href: `/personnel/${emp.id}`,
  });

  // ลง Google Sheet ทันที (ทำหลังตอบผู้สมัครแล้ว ไม่ทำให้หน้าสมัครช้า)
  after(wakeSheet);

  await createSession(user.id, true);
  redirect("/signup/done"); // หน้าแจ้งว่าสมัครสำเร็จ พร้อมรหัสพนักงาน
}
