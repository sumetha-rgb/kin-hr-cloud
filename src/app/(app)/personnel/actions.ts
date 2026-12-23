"use server";

import bcrypt from "bcryptjs";
import { and, eq, ne } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { employeeLicenses, employees, trustedDevices, users } from "@/db/schema";
import { promoteHeads } from "@/lib/approval";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { isFinanceAll } from "@/lib/finance";
import { normRate } from "@/lib/ot";
import { parseForm, zBool, zDate, zMoney, zOptInt } from "@/lib/form";
import { withMsg } from "@/lib/util";
import { cleanPassport, isPassport } from "@/lib/identity";
import { passportProblem } from "@/lib/signup-check";

const fail = (p: string, error: string): never => redirect(withMsg(p, { error }));

const employeeSchema = z.object({
  id: zOptInt,
  code: z.string().min(1).max(30),
  prefix: z.string().optional(),
  firstName: z.string().min(1, "กรอกชื่อ"),
  lastName: z.string().min(1, "กรอกนามสกุล"),
  nickname: z.string().optional(),
  nationalId: z.string().transform(cleanPassport).optional(),
  nationality: z.string().max(40).optional(),
  phone: z.string().optional(),
  email: z.email("อีเมลไม่ถูกต้อง").optional(),
  birthDate: zDate.optional(),
  startDate: zDate,
  endDate: zDate.optional(),
  status: z.enum(["probation", "active", "resigned"]),
  branchId: zOptInt,
  departmentId: zOptInt,
  positionId: zOptInt,
  shiftId: zOptInt,
  attendanceMode: z.enum(["shift", "roster", "exempt"]).default("shift"),
  managerId: zOptInt,
  noHead: zBool,
  endNote: z.string().max(200).optional(),
  payType: z.enum(["monthly", "daily"]),
  baseSalary: zMoney,
  monthlyAllowance: zMoney,
  extraTaxAllowance: zMoney,
  ssoEnabled: zBool,
  isTest: zBool,
  // "" = ขั้นบันได 40(1) · "3" = หัก ณ ที่จ่าย 3%
  whtRate: z.enum(["", "1", "3", "5"]).optional().transform((x) => (x ? x : undefined)),
  bankName: z.string().optional(),
  bankAccount: z.string().optional(),
  allowRemoteCheckin: zBool,
  // ทำงานได้ทั้ง 2 ฝ่าย (การพยาบาล + ทีมฟื้นฟู) · ตารางเวรทั้งสองแผนก · KIN Care ลงข้อมูลได้ทั้งสองฝ่าย
  dualTeam: zBool,
  lineId: z.string().max(60).optional(),
  address: z.string().max(500).optional(),
  // ที่อยู่แยกช่อง (ใช้ในสัญญาจ้าง)
  addrNo: z.string().max(50).optional(),
  addrMoo: z.string().max(20).optional(),
  addrVillage: z.string().max(100).optional(),
  addrSoi: z.string().max(100).optional(),
  addrRoad: z.string().max(100).optional(),
  addrSubdistrict: z.string().max(100).optional(),
  addrDistrict: z.string().max(100).optional(),
  addrProvince: z.string().max(100).optional(),
  addrZip: z.string().max(10).optional(),
  emergencyName: z.string().max(100).optional(),
  emergencyPhone: z.string().max(30).optional(),
  bio: z.string().max(300).optional(),
});

export async function saveEmployee(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const id = Number(fd.get("id")) || undefined;
  const P = id ? `/personnel/${id}` : "/personnel/new";
  const r = parseForm(employeeSchema, fd);
  if (!r.ok) return fail(P, r.error);
  const { id: _id, ...v } = r.data;
  if (v.nationalId && !/^\d{13}$/.test(v.nationalId)) {
    if (!isPassport(v.nationalId, v.nationality)) return fail(P, "เลขบัตรประชาชนต้องเป็นตัวเลข 13 หลัก — ถ้าเป็นเลขพาสปอร์ต ให้กรอกสัญชาติด้วย");
    if (passportProblem(v.nationalId)) return fail(P, "เลขพาสปอร์ตไม่ถูกต้อง ตรวจกับเล่มอีกครั้ง");
  }
  if (id && v.managerId === id) return fail(P, "หัวหน้างานต้องไม่ใช่ตัวเอง");
  if (v.noHead) v.managerId = undefined; // ไม่มีหัวหน้า → ไม่ใช้หัวหน้ารายคนด้วย
  if (v.status === "resigned" && !v.endDate) return fail(P, "กรุณาระบุวันที่พ้นสภาพ");

  // ราคา OT เฉพาะคน (ช่อง otPrice_<อัตรา>) · ว่าง = คิดจากเงินเดือน
  const ot: { otPrices?: Record<string, string> | null; otDayHours?: string | null } = {};
  if (fd.get("otPriceForm") === "1") {
    const prices: Record<string, string> = {};
    for (const [k, raw] of fd.entries()) {
      if (!k.startsWith("otPrice_")) continue;
      const t = String(raw).replace(/,/g, "").trim();
      if (!t) continue;
      const n = Number(t);
      if (!(n > 0 && n <= 100_000)) return fail(P, `ราคา OT ${k.slice(8)} เท่า ไม่ถูกต้อง`);
      prices[normRate(k.slice(8))] = n.toFixed(2);
    }
    const dh = String(fd.get("otDayHours") ?? "").trim();
    if (dh && !(Number(dh) >= 1 && Number(dh) <= 24)) return fail(P, "ชั่วโมงต่อ 1 วัน (OT) ต้องอยู่ระหว่าง 1–24");
    ot.otPrices = Object.keys(prices).length ? prices : null;
    ot.otDayHours = dh ? Number(dh).toFixed(2) : null;
  }
  // สิทธิ์วันหยุดนักขัตฤกษ์เฉพาะคน + วันทำงานต่อสัปดาห์เฉพาะคน (การ์ด วันหยุด)
  const hol: { holidayMode?: string | null; holidayQuota?: number | null; holidayNote?: string | null; workDays?: string | null } = {};
  if (fd.get("holidayForm") === "1") {
    const hm = String(fd.get("holidayMode") ?? "");
    hol.holidayMode = hm === "cal" || hm === "quota" ? hm : null;
    const hq = Number(fd.get("holidayQuota"));
    if (hol.holidayMode === "quota" && !(Number.isInteger(hq) && hq >= 0 && hq <= 60)) return fail(P, "จำนวนครั้งวันหยุดต่อปี ต้องเป็นจำนวนเต็ม 0–60");
    hol.holidayQuota = hol.holidayMode === "quota" ? hq : null;
    hol.holidayNote = hol.holidayMode ? String(fd.get("holidayNote") ?? "").trim().slice(0, 120) || null : null;
    if (fd.get("workDaysMode") === "custom") {
      const wd = [...new Set(fd.getAll("workDay").map(Number))].filter((n) => n >= 1 && n <= 7).sort();
      if (!wd.length) return fail(P, "เลือกวันทำงานอย่างน้อย 1 วัน หรือเลือก ตามกะ");
      hol.workDays = wd.join(",");
    } else hol.workDays = null;
  }
  const values = { ...(Object.fromEntries(Object.entries(v).map(([k, val]) => [k, val === undefined ? null : val])) as typeof v), ...ot, ...hol };
  let savedId = id;
  try {
    if (id) {
      const [before] = await db.select().from(employees).where(eq(employees.id, id));
      await db.update(employees).set(values).where(eq(employees.id, id));
      if (before && (before.baseSalary !== values.baseSalary || before.payType !== values.payType)) {
        await audit(u.id, "salary_change", "employee", id, { from: before.baseSalary, to: values.baseSalary, payType: values.payType });
      }
      if (before && "otPrices" in ot && (JSON.stringify(before.otPrices ?? null) !== JSON.stringify(ot.otPrices) || (before.otDayHours ?? null) !== ot.otDayHours)) {
        await audit(u.id, "ot_price_change", "employee", id, { from: before.otPrices, to: ot.otPrices, dayHours: ot.otDayHours });
      }
      if (before && "holidayMode" in hol && (before.holidayMode !== hol.holidayMode || before.holidayQuota !== hol.holidayQuota)) {
        await audit(u.id, hol.holidayMode ? "update_holiday" : "reset_holiday", "employee", id, { from: { mode: before.holidayMode, quota: before.holidayQuota }, to: { mode: hol.holidayMode, quota: hol.holidayQuota } });
      }
      if (before && "workDays" in hol && (before.workDays ?? null) !== hol.workDays) {
        await audit(u.id, "work_days_change", "employee", id, { from: before.workDays, to: hol.workDays });
      }
    } else {
      const [row] = await db.insert(employees).values(values).returning({ id: employees.id });
      savedId = row.id;
    }
  } catch (e) {
    const code = (e as { cause?: { code?: string } })?.cause?.code;
    return fail(P, code === "23505" ? "รหัสพนักงานนี้มีอยู่แล้ว" : "บันทึกไม่สำเร็จ: " + (e as Error).message);
  }
  await audit(u.id, id ? "update" : "create", "employee", savedId);
  // หัวหน้างานที่ตั้งรายคนต้องเห็นเมนูอนุมัติ (เหมือนตั้งหัวหน้าแผนก)
  const promoted = (await promoteHeads([values.managerId])) > 0;
  redirect(withMsg(`/personnel/${savedId}`, { ok: promoted ? "บันทึกข้อมูลพนักงานแล้ว · ปรับสิทธิ์หัวหน้างานให้เห็นเมนูอนุมัติแล้ว" : "บันทึกข้อมูลพนักงานแล้ว" }));
}

const accountSchema = z.object({
  employeeId: z.coerce.number().int(),
  username: z
    .string()
    .min(3, "ชื่อผู้ใช้อย่างน้อย 3 ตัวอักษร")
    .regex(/^[a-z0-9._-]+$/i, "ชื่อผู้ใช้ใช้ได้เฉพาะ a-z 0-9 . _ -")
    .transform((s) => s.toLowerCase()),
  role: z.enum(["admin", "hr", "manager", "employee"]),
  password: z.string().min(8, "รหัสผ่านอย่างน้อย 8 ตัวอักษร").optional(),
  active: zBool,
});

export async function saveAccount(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const empId = Number(fd.get("employeeId"));
  const P = `/personnel/${empId}`;
  const r = parseForm(accountSchema, fd);
  if (!r.ok) return fail(P, r.error);
  const v = r.data;
  if (v.role === "admin" && u.role !== "admin") return fail(P, "เฉพาะผู้ดูแลระบบเท่านั้นที่กำหนดสิทธิ์ admin ได้");

  const [existing] = await db.select().from(users).where(eq(users.employeeId, empId));
  if (existing?.role === "admin" && u.role !== "admin") return fail(P, "แก้ไขบัญชีผู้ดูแลระบบไม่ได้");
  // สิทธิ์ดูการเงิน: แก้ได้เฉพาะคนที่มีสิทธิ์การเงินทุกสาขา (คนอื่นส่งค่ามาก็ไม่สนใจ)
  const fa = String(fd.get("financeAccess") ?? "");
  const financeAccess = isFinanceAll(u) && (fa === "none" || fa === "branch" || fa === "all") ? fa : undefined;
  if (financeAccess && existing && existing.id === u.id && financeAccess !== "all" && u.role !== "admin") return fail(P, "ลดสิทธิ์การเงินของตัวเองไม่ได้ — ให้คนอื่นที่มีสิทธิ์ทุกสาขาทำ");
  const [dup] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.username, v.username), existing ? ne(users.id, existing.id) : undefined));
  if (dup) return fail(P, "ชื่อผู้ใช้นี้ถูกใช้แล้ว");

  if (existing) {
    await db
      .update(users)
      .set({
        username: v.username,
        role: v.role,
        active: v.active,
        ...(financeAccess ? { financeAccess } : {}),
        ...(v.password ? { passwordHash: await bcrypt.hash(v.password, 12), mustChangePassword: true } : {}),
      })
      .where(eq(users.id, existing.id));
    await audit(u.id, v.password ? "update_with_password" : "update", "user", existing.id, { role: v.role, active: v.active, financeAccess });
  } else {
    if (!v.password) return fail(P, "กรุณาตั้งรหัสผ่านเริ่มต้น");
    const [row] = await db
      .insert(users)
      .values({ username: v.username, role: v.role, active: v.active, employeeId: empId, ...(financeAccess ? { financeAccess } : {}), passwordHash: await bcrypt.hash(v.password, 12), mustChangePassword: true })
      .returning({ id: users.id });
    await audit(u.id, "create", "user", row.id, { role: v.role });
  }
  redirect(withMsg(P, { ok: "บันทึกบัญชีผู้ใช้แล้ว" }));
}

/** เลิกจำมือถือ (หาย/ส่งต่อ) → ลบออกจากรายการมือถือที่ใช้ลงเวลาของพนักงาน */
export async function removeDevice(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const empId = Number(fd.get("employeeId"));
  const deviceId = Number(fd.get("deviceId"));
  await db.update(trustedDevices).set({ revokedAt: new Date() }).where(eq(trustedDevices.id, deviceId));
  await audit(u.id, "reset_device", "employee", empId, { deviceId });
  redirect(withMsg(`/personnel/${empId}`, { ok: "เลิกจำมือถือเครื่องนั้นแล้ว" }));
}

/* ------------------------- ใบอนุญาต / ใบรับรอง ------------------------- */
export async function saveLicense(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const back = String(fd.get("back") || "/personnel/licenses");
  const r = parseForm(
    z.object({
      id: zOptInt,
      employeeId: z.coerce.number().int().positive("เลือกพนักงาน"),
      name: z.string().min(1, "กรอกชื่อใบอนุญาต"),
      licenseNo: z.string().optional(),
      issuedAt: zDate.optional(),
      expiresAt: zDate.optional(),
      note: z.string().optional(),
    }),
    fd,
  );
  if (!r.ok) return fail(back, r.error);
  const { id, ...v } = r.data;
  const values = { ...v, licenseNo: v.licenseNo ?? null, issuedAt: v.issuedAt ?? null, expiresAt: v.expiresAt ?? null, note: v.note ?? null };
  if (id) await db.update(employeeLicenses).set(values).where(eq(employeeLicenses.id, id));
  else await db.insert(employeeLicenses).values(values);
  await audit(u.id, id ? "update" : "create", "license", id ?? v.employeeId, values);
  redirect(withMsg(back, { ok: "บันทึกใบอนุญาตแล้ว" }));
}

export async function deleteLicense(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const back = String(fd.get("back") || "/personnel/licenses");
  const id = Number(fd.get("id"));
  await db.delete(employeeLicenses).where(eq(employeeLicenses.id, id));
  await audit(u.id, "delete", "license", id);
  redirect(withMsg(back, { ok: "ลบใบอนุญาตแล้ว" }));
}

/** รีเซ็ตรหัสผ่านเป็น 5 ตัวท้ายบัตรประชาชน (หรือพาสปอร์ต) + บังคับเปลี่ยนตอนเข้าครั้งถัดไป + ปลดล็อกถ้าถูกล็อกอยู่ */
export async function resetPasswordToId(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const empId = Number(fd.get("employeeId"));
  const P = `/personnel/${empId}`;
  const [row] = await db
    .select({ userId: users.id, username: users.username, nationalId: employees.nationalId })
    .from(employees)
    .leftJoin(users, eq(users.employeeId, employees.id))
    .where(eq(employees.id, empId));
  if (!row?.userId) return fail(P, "พนักงานคนนี้ยังไม่มีบัญชีเข้าใช้งาน — สร้างบัญชีก่อน");
  const last5 = String(row.nationalId ?? "").replace(/[^0-9A-Za-z]/g, "").slice(-5).toUpperCase();
  if (last5.length < 5) return fail(P, "ยังไม่มีเลขบัตรประชาชนในข้อมูลพนักงาน — กรอกเลขบัตรก่อน หรือตั้งรหัสชั่วคราวเอง");
  await db
    .update(users)
    .set({ passwordHash: await bcrypt.hash(last5, 12), mustChangePassword: true })
    .where(eq(users.id, row.userId));
  // ปลดล็อก (ถ้าใส่ผิดจนถูกล็อก) — ระบบล็อกนับจากบันทึกล่าสุด
  await audit(u.id, "unlock", "user", row.username!, { userId: row.userId, reason: "reset_password" });
  await audit(u.id, "reset_password", "user", row.userId);
  redirect(withMsg(P, { ok: `รีเซ็ตรหัสผ่านแล้ว — บอกพนักงานให้เข้าด้วยชื่อผู้ใช้ ${row.username} และรหัส 5 ตัวท้ายบัตรประชาชนหรือพาสปอร์ต (ตัวพิมพ์ใหญ่) ระบบจะให้ตั้งรหัสใหม่ทันที` }));
}

/** ปิดการใช้งานระบบ (ลาออก / เลิกจ้าง / หมดสัญญา): สถานะพ้นสภาพ + วันที่ + หมายเหตุ + ระงับบัญชีเข้าใช้ทันที */
export async function deactivateEmployee(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const empId = Number(fd.get("employeeId"));
  const P = `/personnel/${empId}`;
  const endDate = String(fd.get("endDate") ?? "").trim();
  const note = String(fd.get("endNote") ?? "").trim().slice(0, 200) || null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return fail(P, "กรุณาระบุวันที่พ้นสภาพ");
  if (u.employeeId === empId) return fail(P, "ปิดการใช้งานบัญชีของตัวเองไม่ได้");
  const [e] = await db.select({ id: employees.id, startDate: employees.startDate }).from(employees).where(eq(employees.id, empId));
  if (!e) return fail("/personnel", "ไม่พบพนักงาน");
  if (endDate < e.startDate) return fail(P, "วันที่พ้นสภาพต้องไม่ก่อนวันเริ่มงาน");
  await db.update(employees).set({ status: "resigned", endDate, endNote: note }).where(eq(employees.id, empId));
  await db.update(users).set({ active: false }).where(eq(users.employeeId, empId));
  await audit(u.id, "deactivate", "employee", empId, { endDate, note });
  redirect(withMsg(P, { ok: "ปิดการใช้งานแล้ว — พนักงานเข้าระบบไม่ได้ตั้งแต่ตอนนี้" }));
}

/** เปิดใช้งานอีกครั้ง (ปิดผิดคน / กลับมาทำงาน) */
export async function reactivateEmployee(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const empId = Number(fd.get("employeeId"));
  const P = `/personnel/${empId}`;
  await db.update(employees).set({ status: "active", endDate: null, endNote: null }).where(eq(employees.id, empId));
  await db.update(users).set({ active: true }).where(eq(users.employeeId, empId));
  await audit(u.id, "reactivate", "employee", empId);
  redirect(withMsg(P, { ok: "เปิดใช้งานอีกครั้งแล้ว — สถานะเป็นพนักงานประจำ ตรวจสถานะอีกครั้งถ้ายังทดลองงานอยู่" }));
}
