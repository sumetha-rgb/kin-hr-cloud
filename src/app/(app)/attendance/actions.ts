"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { attendanceExemptions, attendanceLogs } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { parseForm, zDate, zTime } from "@/lib/form";
import { addDays, atBkk, bkkDateStr } from "@/lib/time";
import { withMsg } from "@/lib/util";

/** HR บันทึกเวลาแทนพนักงาน (เช่น มือถือเสีย) — ต้องระบุเหตุผล และถูกเก็บใน audit log */
export async function addManualPunch(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const P = "/attendance/logs";
  const r = parseForm(
    z.object({ employeeId: z.coerce.number().int(), type: z.enum(["in", "out"]), date: zDate, time: zTime, note: z.string().min(3, "กรุณาระบุเหตุผล") }),
    fd,
  );
  if (!r.ok) redirect(withMsg(P, { error: r.error }));
  const v = r.data;
  const [row] = await db
    .insert(attendanceLogs)
    .values({ employeeId: v.employeeId, type: v.type, punchedAt: atBkk(v.date, v.time), method: "manual", note: v.note, createdBy: u.id })
    .returning({ id: attendanceLogs.id });
  await audit(u.id, "manual_punch", "attendance", row.id, v);
  redirect(withMsg(`${P}?date=${v.date}`, { ok: "บันทึกเวลาแล้ว" }));
}

/** ลบเวลา — ต้องระบุเหตุผล (เก็บใน audit log และแสดงในตารางรายวันของพนักงาน ว่าวันนั้นเคยมีเวลาที่ถูกลบ) */
export async function deletePunch(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const id = Number(fd.get("id"));
  const back = String(fd.get("back") || "/attendance/logs");
  if (!back.startsWith("/attendance/")) redirect("/attendance/logs");
  const reason = String(fd.get("reason") ?? "").trim();
  if (reason.length < 3) redirect(withMsg(back, { error: "กรุณาระบุเหตุผลที่ลบ" }));
  const [row] = await db.delete(attendanceLogs).where(eq(attendanceLogs.id, id)).returning();
  if (!row) redirect(withMsg(back, { error: "ไม่พบรายการนี้ (อาจถูกลบไปแล้ว)" }));
  await audit(u.id, "delete_punch", "attendance", id, { ...row, deleteReason: reason });
  redirect(withMsg(back, { ok: "ลบรายการแล้ว" }));
}

/* ------------------- ไม่ต้องลงเวลาเป็นช่วงวัน (รายคน) ------------------- */
const EXEMPT_PATH = "/attendance/exempt";

/** HR ตั้งว่าพนักงานไม่ต้องลงเวลาช่วงหนึ่ง (เช่น ปฏิบัติงานนอกสถานที่) — วันในช่วงนับเป็นมาทำงาน ไม่คิดขาด/สาย */
export async function addExemption(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const r = parseForm(
    z.object({
      employeeId: z.coerce.number().int().positive("กรุณาเลือกพนักงาน"),
      startDate: zDate,
      endDate: z.union([zDate, z.literal("")]).optional(),
      reason: z.string().trim().min(2, "กรุณาระบุเหตุผล").max(120),
    }),
    fd,
  );
  if (!r.ok) redirect(withMsg(EXEMPT_PATH, { error: r.error }));
  const v = { ...r.data, endDate: r.data.endDate || null };
  if (v.endDate && v.endDate < v.startDate) redirect(withMsg(EXEMPT_PATH, { error: "วันสิ้นสุดต้องไม่ก่อนวันเริ่ม" }));
  const [row] = await db.insert(attendanceExemptions).values({ ...v, createdBy: u.id }).returning({ id: attendanceExemptions.id });
  await audit(u.id, "exempt_add", "attendance_exemption", row.id, v);
  redirect(withMsg(EXEMPT_PATH, { ok: "บันทึกแล้ว — ช่วงนี้พนักงานไม่ต้องลงเวลา" }));
}

/** ยกเลิก: ช่วงที่เริ่มไปแล้ว = สิ้นสุดเมื่อวาน (วันนี้ต้องลงเวลา) · ช่วงที่ยังไม่เริ่ม หรือ mode=delete = ลบทิ้ง */
export async function endExemption(fd: FormData) {
  const u = await requireRole("admin", "hr");
  const id = Number(fd.get("id"));
  const del = fd.get("mode") === "delete";
  const [x] = await db.select().from(attendanceExemptions).where(eq(attendanceExemptions.id, id));
  if (!x) redirect(withMsg(EXEMPT_PATH, { error: "ไม่พบรายการนี้ (อาจถูกลบไปแล้ว)" }));
  const today = bkkDateStr();
  if (del || x.startDate >= today) {
    await db.delete(attendanceExemptions).where(eq(attendanceExemptions.id, id));
    await audit(u.id, "exempt_delete", "attendance_exemption", id, x);
    redirect(withMsg(EXEMPT_PATH, { ok: "ลบแล้ว" }));
  }
  const endDate = addDays(today, -1);
  await db.update(attendanceExemptions).set({ endDate }).where(eq(attendanceExemptions.id, id));
  await audit(u.id, "exempt_stop", "attendance_exemption", id, { ...x, newEndDate: endDate });
  redirect(withMsg(EXEMPT_PATH, { ok: "ยกเลิกแล้ว — ตั้งแต่วันนี้ต้องลงเวลาตามปกติ" }));
}
