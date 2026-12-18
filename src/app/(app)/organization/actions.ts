"use server";

import { and, eq, inArray, ne } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { branches, companySettings, departments, employees, holidays, leaveTypes, positions, shifts, users } from "@/db/schema";
import { promoteHeads } from "@/lib/approval";
import { syncShiftName } from "@/lib/shift-name";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { parseForm, zBool, zDate, zOptInt, zTime } from "@/lib/form";
import { withMsg } from "@/lib/util";

const guard = () => requireRole("admin", "hr");

function done(path: string, ok: string): never {
  redirect(withMsg(path, { ok }));
}
function fail(path: string, error: string): never {
  redirect(withMsg(path, { error }));
}
/** แปลง error ของ Postgres ให้อ่านง่าย */
function dbError(e: unknown): string {
  const msg = String((e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.message ?? e);
  if (msg.includes("23505")) return "ข้อมูลซ้ำกับที่มีอยู่แล้ว (รหัส/วันที่ซ้ำ)";
  if (msg.includes("23503")) return "ลบไม่ได้ เพราะมีข้อมูลอื่นอ้างอิงอยู่";
  return "บันทึกไม่สำเร็จ: " + msg;
}

/* --------------------------------- สาขา --------------------------------- */
const branchSchema = z.object({
  id: zOptInt,
  code: z.string().min(1).max(20),
  name: z.string().min(1),
  address: z.string().optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  radiusM: z.coerce.number().int().min(20).max(5000).default(150),
  active: zBool,
});

export async function saveBranch(fd: FormData) {
  const u = await guard();
  const P = "/organization/branches";
  const r = parseForm(branchSchema, fd);
  if (!r.ok) fail(P, r.error);
  const { id, ...v } = r.data;
  const values = { ...v, address: v.address ?? null, latitude: v.latitude ?? null, longitude: v.longitude ?? null };
  try {
    if (id) await db.update(branches).set(values).where(eq(branches.id, id));
    else await db.insert(branches).values(values);
  } catch (e) {
    fail(P, dbError(e));
  }
  await audit(u.id, id ? "update" : "create", "branch", id, values);
  done(P, "บันทึกสาขาแล้ว");
}

/** ปรับเฉพาะรัศมีลงเวลา — จากหน้าต่างแผนที่ของสาขา (ลากแถบแล้วกดบันทึก) */
export async function saveBranchRadius(fd: FormData) {
  const u = await guard();
  const P = "/organization/branches";
  const id = Number(fd.get("id"));
  const radiusM = Number(fd.get("radiusM"));
  if (!id || !Number.isInteger(radiusM) || radiusM < 20 || radiusM > 5000) fail(P, "รัศมีต้องอยู่ระหว่าง 20–5,000 เมตร");
  try {
    await db.update(branches).set({ radiusM }).where(eq(branches.id, id));
  } catch (e) {
    fail(P, dbError(e));
  }
  await audit(u.id, "update", "branch", id, { radiusM });
  done(P, `บันทึกรัศมีลงเวลา ${radiusM} ม. แล้ว`);
}

export async function deleteBranch(fd: FormData) {
  const u = await guard();
  const id = Number(fd.get("id"));
  try {
    await db.delete(branches).where(eq(branches.id, id));
  } catch (e) {
    fail("/organization/branches", dbError(e));
  }
  await audit(u.id, "delete", "branch", id);
  done("/organization/branches", "ลบสาขาแล้ว");
}

/* ----------------------------- แผนก / ตำแหน่ง ---------------------------- */
export async function saveDepartment(fd: FormData) {
  const u = await guard();
  const back = String(fd.get("back") ?? "");
  const P = back.startsWith("/organization/departments/") ? back : "/organization/departments";
  const r = parseForm(z.object({ id: zOptInt, name: z.string().min(1), parentId: zOptInt, headEmployeeId: zOptInt }), fd);
  if (!r.ok) fail(P, r.error);
  const { id, name, parentId, headEmployeeId } = r.data;
  if (id && parentId === id) fail(P, "แผนกแม่ต้องไม่ใช่ตัวเอง");
  // คนขั้นต่ำต่อวัน: แก้เฉพาะจากหน้าตั้งค่าแผนก (ฟอร์มอื่นไม่ส่งช่องนี้มา = คงค่าเดิม)
  const minRaw = fd.has("minOnDuty") ? String(fd.get("minOnDuty") ?? "").trim() : null;
  const minOnDuty = minRaw === null ? undefined : minRaw === "" ? null : Math.max(0, Math.min(200, Math.floor(Number(minRaw)) || 0));
  const values = { name, parentId: parentId ?? null, headEmployeeId: headEmployeeId ?? null, ...(headEmployeeId ? { hrIsHead: false } : {}), ...(minOnDuty !== undefined ? { minOnDuty } : {}), ...(fd.has("dayOffMode") ? { dayOffPlanning: fd.get("dayOffMode") !== "none", dayOffSimple: fd.get("dayOffMode") === "simple" } : {}), ...(fd.has("offsiteRule") ? { offsiteAfterFirstRound: fd.get("offsiteAfterFirstRound") === "on" } : {}) };
  let deptId = id;
  if (id) await db.update(departments).set(values).where(eq(departments.id, id));
  else deptId = (await db.insert(departments).values(values).returning({ id: departments.id }))[0].id;

  // หัวหน้าแผนกต้องเห็นเมนูอนุมัติ → ปรับสิทธิ์ "พนักงาน" เป็น "หัวหน้างาน" ให้อัตโนมัติ (ไม่ลดสิทธิ์ใคร)
  let promoted = false;
  if (headEmployeeId) {
    promoted = (await promoteHeads([headEmployeeId])) > 0;
    await audit(u.id, "set_department_head", "department", deptId, { headEmployeeId, promoted });
  }
  done(P, promoted ? "บันทึกแผนกแล้ว — ปรับสิทธิ์หัวหน้าแผนกเป็น “หัวหน้างาน” ให้แล้ว" : "บันทึกแผนกแล้ว");
}

export async function deleteDepartment(fd: FormData) {
  await guard();
  const id = Number(fd.get("id"));
  const [m] = await db.select({ id: employees.id }).from(employees).where(and(eq(employees.departmentId, id), ne(employees.status, "resigned"))).limit(1);
  if (m) fail(`/organization/departments/${id}`, "แผนกนี้ยังมีพนักงาน — ย้ายทุกคนไปแผนกอื่นหรือนำออกจากแผนกก่อน แล้วจึงลบ");
  await db.delete(departments).where(eq(departments.id, id));
  done("/organization/departments", "ลบแผนกแล้ว");
}

export async function savePosition(fd: FormData) {
  await guard();
  const P = "/organization/departments";
  const r = parseForm(z.object({ id: zOptInt, name: z.string().min(1), departmentId: zOptInt, noClock: zBool }), fd);
  if (!r.ok) fail(P, r.error);
  const { id, name, departmentId, noClock } = r.data;
  if (id) await db.update(positions).set({ name, departmentId: departmentId ?? null, noClock }).where(eq(positions.id, id));
  else await db.insert(positions).values({ name, departmentId: departmentId ?? null, noClock });
  done(P, "บันทึกตำแหน่งแล้ว");
}

export async function deletePosition(fd: FormData) {
  await guard();
  await db.delete(positions).where(eq(positions.id, Number(fd.get("id"))));
  done("/organization/departments", "ลบตำแหน่งแล้ว");
}

/* --------------------------------- กะงาน --------------------------------- */
export async function saveShift(fd: FormData) {
  const u = await guard();
  const P = "/organization/shifts";
  const days = fd.getAll("workDays").map(String).filter(Boolean);
  fd.delete("workDays");
  const r = parseForm(
    z.object({
      id: zOptInt,
      name: z.string().min(1),
      code: z.string().trim().max(12).optional(),
      startTime: zTime,
      endTime: zTime,
      breakMinutes: z.coerce.number().int().min(0).max(600).default(60),
      lateGraceMinutes: z.coerce.number().int().min(0).max(240).default(0),
    }),
    fd,
  );
  if (!r.ok) fail(P, r.error);
  if (!days.length) fail(P, "เลือกวันทำงานอย่างน้อย 1 วัน");
  const { id, ...v } = r.data;
  // ชื่อกะที่มีเวลา/วันอยู่ในชื่อ → ให้ตรงกับเวลาจริงเสมอ
  const values = { ...v, code: v.code || null, name: syncShiftName(v.name, v.startTime, v.endTime, days.map(Number)), workDays: days.sort().join(",") };
  if (id) await db.update(shifts).set(values).where(eq(shifts.id, id));
  else await db.insert(shifts).values(values);
  await audit(u.id, id ? "update" : "create", "shift", id, values);
  done(P, "บันทึกกะการทำงานแล้ว");
}

export async function deleteShift(fd: FormData) {
  await guard();
  await db.delete(shifts).where(eq(shifts.id, Number(fd.get("id"))));
  done("/organization/shifts", "ลบกะแล้ว");
}

/* -------------------------------- วันหยุด -------------------------------- */
export async function saveHoliday(fd: FormData) {
  await guard();
  const P = "/organization/holidays";
  const r = parseForm(z.object({ date: zDate, name: z.string().min(1) }), fd);
  if (!r.ok) fail(P, r.error);
  await db.insert(holidays).values(r.data).onConflictDoUpdate({ target: holidays.date, set: { name: r.data.name } });
  done(P, "บันทึกวันหยุดแล้ว");
}

export async function deleteHoliday(fd: FormData) {
  await guard();
  await db.delete(holidays).where(eq(holidays.id, Number(fd.get("id"))));
  done("/organization/holidays", "ลบวันหยุดแล้ว");
}

/* ------------------------- สิทธิ์วันหยุดนักขัตฤกษ์ ------------------------- */
const HQ = (year: string) => `/organization/holidays?tab=quota${/^\d{4}$/.test(year) ? `&year=${year}` : ""}`;
const zHolQuota = z.coerce.number().int().min(0, "จำนวนครั้งต้องไม่ติดลบ").max(60, "จำนวนครั้งมากเกินไป");

/** ตั้งวิธีหยุดนักขัตฤกษ์ของแผนก: ตามปฏิทินบริษัท / ได้สิทธิ์ตามจำนวน (ครั้ง/ปี) */
export async function saveDeptHoliday(fd: FormData) {
  const u = await guard();
  const P = HQ(String(fd.get("year") ?? ""));
  const id = Number(fd.get("id"));
  const mode = fd.get("holidayMode") === "quota" ? "quota" : "cal";
  const q = zHolQuota.safeParse(fd.get("holidayQuota") || 13);
  if (!q.success) fail(P, q.error.issues[0].message);
  const values = { holidayMode: mode, holidayQuota: mode === "quota" ? q.data! : null };
  const [d] = await db.update(departments).set(values).where(eq(departments.id, id)).returning({ name: departments.name });
  if (!d) fail(P, "ไม่พบแผนก");
  await audit(u.id, "update_holiday", "department", id, values);
  done(P, `บันทึกสิทธิ์วันหยุดของแผนก${d.name}แล้ว`);
}

/** ตั้งสิทธิ์วันหยุดเฉพาะคน · mode "dept" = กลับไปใช้ตามแผนก */
export async function saveEmpHoliday(fd: FormData) {
  const u = await guard();
  const P = HQ(String(fd.get("year") ?? ""));
  const id = Number(fd.get("employeeId"));
  const m = String(fd.get("mode"));
  const mode = m === "quota" || m === "cal" ? m : null;
  const q = zHolQuota.safeParse(fd.get("holidayQuota") || 0);
  if (mode === "quota" && !q.success) fail(P, q.error!.issues[0].message);
  const note = String(fd.get("holidayNote") ?? "").trim().slice(0, 120) || null;
  const values = { holidayMode: mode, holidayQuota: mode === "quota" ? q.data! : null, holidayNote: mode ? note : null };
  const [e] = await db.update(employees).set(values).where(eq(employees.id, id)).returning({ firstName: employees.firstName, lastName: employees.lastName });
  if (!e) fail(P, "ไม่พบพนักงาน");
  await audit(u.id, mode ? "update_holiday" : "reset_holiday", "employee", id, values);
  done(P, mode ? `บันทึกสิทธิ์วันหยุดของ ${e.firstName} ${e.lastName} แล้ว` : `${e.firstName} ${e.lastName} กลับไปใช้สิทธิ์ตามแผนกแล้ว`);
}

/* ------------------------------ ประเภทการลา ------------------------------ */
export async function saveLeaveType(fd: FormData) {
  await guard();
  const P = "/organization/leave-types";
  const r = parseForm(
    z.object({
      id: zOptInt,
      code: z
        .string()
        .min(1)
        .max(4, "ตัวย่อยาวไม่เกิน 4 ตัวอักษร")
        .transform((s) => s.toUpperCase()),
      name: z.string().min(1),
      paid: zBool,
      daysPerYear: z.coerce.number().int().min(0).default(0),
    }),
    fd,
  );
  if (!r.ok) fail(P, r.error);
  const { id, ...v } = r.data;
  // ประเภท PH (ใช้สิทธิ์วันหยุดนักขัตฤกษ์) ระบบใช้ตามรหัส — ห้ามเปลี่ยนรหัส
  const [old] = id ? await db.select({ code: leaveTypes.code }).from(leaveTypes).where(eq(leaveTypes.id, id)) : [];
  if (old?.code === "PH" && v.code.toUpperCase() !== "PH") fail(P, "ประเภทนี้ระบบใช้กับสิทธิ์วันหยุดนักขัตฤกษ์ — เปลี่ยนชื่อได้ แต่ห้ามเปลี่ยนตัวย่อ PH");
  try {
    if (id) await db.update(leaveTypes).set({ ...v, code: v.code.toUpperCase() }).where(eq(leaveTypes.id, id));
    else await db.insert(leaveTypes).values({ ...v, code: v.code.toUpperCase() });
  } catch (e) {
    fail(P, dbError(e));
  }
  done(P, "บันทึกประเภทการลาแล้ว");
}

export async function deleteLeaveType(fd: FormData) {
  await guard();
  try {
    // PH ระบบใช้กับสิทธิ์วันหยุดนักขัตฤกษ์ — ลบไม่ได้
    await db.delete(leaveTypes).where(and(eq(leaveTypes.id, Number(fd.get("id"))), ne(leaveTypes.code, "PH")));
  } catch (e) {
    fail("/organization/leave-types", dbError(e));
  }
  done("/organization/leave-types", "ลบประเภทการลาแล้ว");
}

/* ------------------------------ ตั้งค่าบริษัท ----------------------------- */
export async function saveSettings(fd: FormData) {
  const u = await guard();
  const P = "/organization/settings";
  const r = parseForm(
    z.object({
      name: z.string().min(1),
      taxId: z.string().optional(),
      address: z.string().optional(),
      maxGpsAccuracyM: z.coerce.number().int().min(10).max(2000),
    }),
    fd,
  );
  if (!r.ok) fail(P, r.error);
  const values = { ...r.data, taxId: r.data.taxId ?? null, address: r.data.address ?? null, deductLate: false, updatedAt: new Date() };
  await db.insert(companySettings).values({ id: 1, ...values }).onConflictDoUpdate({ target: companySettings.id, set: values });
  await audit(u.id, "update", "settings", 1, values);
  done(P, "บันทึกการตั้งค่าแล้ว");
}

/* ----------------------------- สายการอนุมัติ ----------------------------- */
/** มอบหัวหน้าให้พนักงานหลายคนพร้อมกัน · ไม่เลือกหัวหน้า = ล้างหัวหน้ารายคน (กลับไปใช้หัวหน้าแผนก) */
export async function assignHeads(fd: FormData) {
  const u = await guard();
  const back = String(fd.get("back") ?? "");
  const P = back.startsWith("/organization/approvals") ? back : "/organization/approvals";
  const ids = [...new Set(fd.getAll("ids").map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const noHead = fd.get("noHead") === "on";
  const managerId = noHead ? null : Number(fd.get("managerId")) || null;
  if (!ids.length) fail(P, "เลือกพนักงานอย่างน้อย 1 คน (ติ๊กช่องหน้าชื่อ)");
  if (managerId) {
    const [m] = await db.select({ status: employees.status }).from(employees).where(eq(employees.id, managerId));
    if (!m || m.status === "resigned") fail(P, "หัวหน้าที่เลือกพ้นสภาพแล้ว");
  }
  // หัวหน้าเป็นหัวหน้าตัวเองไม่ได้ → ข้ามคนนั้น
  const targets = managerId ? ids.filter((id) => id !== managerId) : ids;
  if (!targets.length) fail(P, "หัวหน้าเป็นหัวหน้าของตัวเองไม่ได้");
  await db
    .update(employees)
    .set({ managerId, noHead })
    .where(and(inArray(employees.id, targets), ne(employees.status, "resigned")));
  const promoted = managerId ? (await promoteHeads([managerId])) > 0 : false;
  await audit(u.id, "assign_head", "employee", managerId ?? 0, { ids: targets, managerId, promoted });
  const skipped = ids.length - targets.length;
  done(
    P,
    (noHead ? `ตั้ง ${targets.length} คนเป็นไม่มีหัวหน้าแล้ว — คำขอส่งตรงถึง HR` : managerId ? `มอบหัวหน้าให้ ${targets.length} คนแล้ว` : `ล้างหัวหน้ารายคน ${targets.length} คนแล้ว — กลับไปใช้หัวหน้าแผนก`) +
      (skipped ? " (ข้ามตัวหัวหน้าเอง)" : "") +
      (promoted ? " · ปรับสิทธิ์หัวหน้าเป็น “หัวหน้างาน” ให้เห็นเมนูอนุมัติแล้ว" : ""),
  );
}

/** หัวหน้าที่ให้ HR อนุมัติคำขอ ลา/OT/แก้เวลา ของลูกทีมแทน (ติ๊ก = ส่งตรง HR) */
export async function saveHrApprovesTeam(fd: FormData) {
  const u = await guard();
  const P = "/organization/approvals";
  const shown = [...new Set(fd.getAll("heads").map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const on = new Set(fd.getAll("hr").map(Number));
  if (!shown.length) fail(P, "ไม่มีหัวหน้าให้ตั้งค่า");
  const yes = shown.filter((id) => on.has(id));
  const no = shown.filter((id) => !on.has(id));
  if (yes.length) await db.update(employees).set({ hrApprovesTeam: true }).where(inArray(employees.id, yes));
  if (no.length) await db.update(employees).set({ hrApprovesTeam: false }).where(inArray(employees.id, no));
  await audit(u.id, "update", "approval_chain", 0, { hrApprovesTeam: yes });
  done(P, yes.length ? `บันทึกแล้ว · ลูกทีมของหัวหน้า ${yes.length} คน ส่งคำขอตรงถึง HR` : "บันทึกแล้ว · หัวหน้าทุกคนอนุมัติคำขอเองตามปกติ");
}

/* ------------------------- จัดการแผนก (หน้ารายละเอียด) ------------------------- */
/** ลดสิทธิ์ "หัวหน้า" กลับเป็น "พนักงาน" เมื่อไม่ได้เป็นหัวหน้าแผนกไหน และไม่มีลูกทีมรายคนแล้ว (ไม่แตะ HR/admin) */
async function demoteIfNoTeam(employeeId: number) {
  const [dept] = await db.select({ id: departments.id }).from(departments).where(eq(departments.headEmployeeId, employeeId)).limit(1);
  const [member] = await db.select({ id: employees.id }).from(employees).where(eq(employees.managerId, employeeId)).limit(1);
  if (dept || member) return false;
  const r = await db
    .update(users)
    .set({ role: "employee" })
    .where(and(eq(users.employeeId, employeeId), eq(users.role, "manager")))
    .returning({ id: users.id });
  return r.length > 0;
}

/** เปลี่ยน / ลบหัวหน้าแผนก */
export async function setDepartmentHead(fd: FormData) {
  const u = await guard();
  const id = Number(fd.get("deptId"));
  const P = `/organization/departments/${id}`;
  // hr=1 → ให้ฝ่ายบุคคล (HR) เป็นหัวหน้าแผนก · remove=1 → ไม่มีหัวหน้า · อื่นๆ → ตั้งพนักงานคนนั้น
  const toHr = fd.get("hr") === "1";
  const headId = fd.get("remove") === "1" || toHr ? null : Number(fd.get("headEmployeeId")) || null;
  const [d] = await db.select().from(departments).where(eq(departments.id, id));
  if (!d) fail("/organization/departments", "ไม่พบแผนก");
  if (fd.get("remove") !== "1" && !toHr && !headId) fail(P, "เลือกพนักงานที่จะเป็นหัวหน้าแผนก");
  await db.update(departments).set({ headEmployeeId: headId, hrIsHead: toHr }).where(eq(departments.id, id));
  const promoted = headId ? (await promoteHeads([headId])) > 0 : false;
  // ให้ HR เป็นหัวหน้าแทน: ไม่ลดสิทธิ์หัวหน้าคนเดิม (มักเป็นผู้จัดการสาขาที่ยังต้องดูภาพรวม)
  const demoted = !toHr && d.headEmployeeId && d.headEmployeeId !== headId ? await demoteIfNoTeam(d.headEmployeeId) : false;
  await audit(u.id, "set_department_head", "department", id, { from: d.headEmployeeId, to: headId, hrIsHead: toHr, promoted, demoted });
  if (toHr) done(P, "ตั้งฝ่ายบุคคล (HR) เป็นหัวหน้าแผนกแล้ว — คำขอของคนในแผนกนี้ HR อนุมัติขั้นเดียว");
  done(
    P,
    headId
      ? `ตั้งหัวหน้าแผนกแล้ว${promoted ? " — ปรับสิทธิ์เป็น “หัวหน้า” ให้แล้ว" : ""}${demoted ? " · หัวหน้าคนเดิมกลับเป็นสิทธิ์พนักงาน" : ""}`
      : `นำหัวหน้าแผนกออกแล้ว — คำขอของแผนกนี้จะส่งตรงถึงฝ่ายบุคคล${demoted ? " · หัวหน้าคนเดิมกลับเป็นสิทธิ์พนักงาน" : ""}`,
  );
}

/** ย้ายพนักงาน (หลายคน) เข้าแผนกนี้ / ไปแผนกอื่น / นำออกจากแผนก */
export async function moveEmployeesDept(fd: FormData) {
  const u = await guard();
  const from = Number(fd.get("deptId"));
  const P = `/organization/departments/${from}`;
  const ids = [...new Set(fd.getAll("ids").map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const raw = String(fd.get("toDept") ?? "");
  const to = raw === "none" ? null : Number(raw) || null;
  if (!ids.length) fail(P, "เลือกพนักงานอย่างน้อย 1 คน");
  if (raw !== "none" && !to) fail(P, "เลือกแผนกปลายทาง");
  // ตำแหน่งที่ผูกกับแผนกเดิม → ล้างออกเมื่อย้ายแผนก (ตำแหน่งที่ไม่ผูกแผนกคงไว้)
  const moving = await db.select({ id: employees.id, positionId: employees.positionId }).from(employees).where(inArray(employees.id, ids));
  const posDept = new Map((await db.select({ id: positions.id, departmentId: positions.departmentId }).from(positions)).map((p) => [p.id, p.departmentId]));
  for (const m of moving) {
    const keepPos = !m.positionId || !posDept.get(m.positionId) || posDept.get(m.positionId) === to;
    await db
      .update(employees)
      .set({ departmentId: to, ...(keepPos ? {} : { positionId: null }) })
      .where(eq(employees.id, m.id));
  }
  await audit(u.id, "move_department", "employee", ids.join(","), { from, to });
  const [toName] = to ? await db.select({ name: departments.name }).from(departments).where(eq(departments.id, to)) : [];
  done(P, to === from ? `เพิ่ม ${ids.length} คนเข้าแผนกแล้ว` : to ? `ย้าย ${ids.length} คนไปแผนก ${toName?.name ?? ""} แล้ว` : `นำ ${ids.length} คนออกจากแผนกแล้ว (ยังไม่มีแผนก)`);
}
