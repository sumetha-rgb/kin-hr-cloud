"use server";

import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { attendanceLogs, departments, employees, holidays, leaveTypes, requests, shifts } from "@/db/schema";
import { DEFAULT_SHIFT, isWorkDay } from "@/lib/attendance";
import { audit } from "@/lib/audit";
import { approversOf, canDecide, HEAD_IS_FINAL, stageOf } from "@/lib/approval";
import { loadRoster } from "@/lib/roster";
import { holidayBalance, holidayModeOf, PH_CODE, withWorkDays } from "@/lib/holiday-entitlement";
import { requireUser } from "@/lib/auth";
import { parseForm, zBool, zDate, zTime } from "@/lib/form";
import { hrUserIds, notify, userIdsOfEmployees } from "@/lib/notify";
import { atBkk, eachDate, fmtDate } from "@/lib/time";
import { REQUEST_TYPE_LABEL, withMsg } from "@/lib/util";
import { otPricer, otSplit } from "@/lib/ot";
import { otDayKinds } from "@/lib/ot-day";
import { getSettings } from "@/lib/payroll-run";
import { countsReal } from "@/lib/trial";

const fail = (p: string, error: string): never => redirect(withMsg(p, { error }));

const leaveSchema = z.object({
  type: z.literal("leave"),
  leaveTypeId: z.coerce.number().int(),
  startDate: zDate,
  endDate: zDate,
  halfDay: zBool,
  reason: z.string().optional(),
});
const otSchema = z.object({
  type: z.literal("ot"),
  otDate: zDate,
  otHours: z.coerce.number().min(0.5).max(16),
  reason: z.string().min(1, "กรุณาระบุงานที่ทำ"),
});
const correctionSchema = z.object({
  type: z.literal("time_correction"),
  date: zDate,
  time: zTime,
  correctionType: z.enum(["in", "out"]),
  reason: z.string().min(3, "กรุณาระบุเหตุผล"),
});

export async function createRequest(fd: FormData) {
  const u = await requireUser();
  const type = String(fd.get("type"));
  const P = `/requests/new?type=${type}`;
  if (!u.employeeId) return fail(P, "บัญชีนี้ไม่ได้ผูกกับพนักงาน");
  const empId = u.employeeId;

  if (type === "leave") {
    const r = parseForm(leaveSchema, fd);
    if (!r.ok) return fail(P, r.error);
    const v = r.data;
    if (v.endDate < v.startDate) return fail(P, "วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม");
    if (v.halfDay && v.startDate !== v.endDate) return fail(P, "ลาครึ่งวันได้เฉพาะวันเดียว");

    const [[lt], [emp], hol, roster] = await Promise.all([
      db.select().from(leaveTypes).where(eq(leaveTypes.id, v.leaveTypeId)),
      db
        .select({ shift: shifts, mode: employees.attendanceMode, workDays: employees.workDays, holidayMode: employees.holidayMode, deptHolidayMode: departments.holidayMode })
        .from(employees)
        .leftJoin(shifts, eq(employees.shiftId, shifts.id))
        .leftJoin(departments, eq(employees.departmentId, departments.id))
        .where(eq(employees.id, empId)),
      db
        .select({ date: holidays.date })
        .from(holidays)
        .where(and(gte(holidays.date, v.startDate), lte(holidays.date, v.endDate))),
      loadRoster(v.startDate, v.endDate, [empId]),
    ]);
    if (!lt) return fail(P, "ไม่พบประเภทการลา");
    // ลาอื่นๆ (ลาบวช อบรม ฯลฯ) ต้องบอกเหตุผล ให้หัวหน้า/HR รู้ว่าลาเรื่องอะไร
    if (lt.code === "OL" && !String(fd.get("reason") ?? "").trim()) return fail(P, "ลาอื่นๆ กรุณาระบุเหตุผล เช่น ลาบวช ไปอบรม");
    // ได้สิทธิ์วันหยุดตามจำนวน (เลือกวันเอง): วันหยุดบริษัทไม่ใช่วันหยุดของคนนี้ · คนหยุดตามปฏิทินไม่ต้องใช้สิทธิ์ PH
    const holMode = emp ? holidayModeOf(emp, emp.deptHolidayMode ? { holidayMode: emp.deptHolidayMode, holidayQuota: null } : null) : "cal";
    if (lt.code === PH_CODE) {
      if (holMode !== "quota") return fail(P, "คุณหยุดตามปฏิทินวันหยุดบริษัทอยู่แล้ว ไม่ต้องยื่นใช้สิทธิ์วันหยุดนักขัตฤกษ์");
      if (v.halfDay) return fail(P, "ใช้สิทธิ์วันหยุดนักขัตฤกษ์ได้ครั้งละเต็มวัน");
    }
    const myRoster = roster.get(empId);
    const holSet = new Set(holMode === "quota" ? [] : hol.map((h) => h.date));
    const shift = withWorkDays(emp?.shift ?? null, emp?.workDays) ?? DEFAULT_SHIFT;
    // ตามตารางเวรถ้ามี · คนที่ทำงานตามตารางเวร: วันที่ยังไม่ได้จัดเวร นับเป็นวันลา (ยังไม่รู้ว่าจะได้เวรไหม)
    const workDays = eachDate(v.startDate, v.endDate).filter(
      // วันนักขัตฤกษ์ไม่นับ ยกเว้นวันที่จัดเวรไว้ (ต้องมาทำงานวันนั้น)
      (d) => (myRoster?.get(d) ? true : !holSet.has(d) && (myRoster?.has(d) ? false : emp?.mode === "roster" || isWorkDay(d, shift))),
    ).length;
    if (workDays === 0) return fail(P, "ช่วงวันที่เลือกเป็นวันหยุดทั้งหมด ไม่ต้องยื่นลา");
    const days = v.halfDay ? 0.5 : workDays;

    const overlap = await db
      .select({ id: requests.id })
      .from(requests)
      .where(
        and(
          eq(requests.employeeId, empId),
          eq(requests.type, "leave"),
          inArray(requests.status, ["pending", "approved"]),
          lte(requests.startDate, v.endDate),
          gte(requests.endDate, v.startDate),
          countsReal,
        ),
      );
    if (overlap.length) return fail(P, "ช่วงวันนี้มีใบลาอยู่แล้ว — ถ้าต้องการเปลี่ยน ให้ยกเลิกใบเดิมในหน้าคำขอของฉันก่อน");

    if (lt.code === PH_CODE) {
      // สิทธิ์เฉพาะคน/แผนก (คิดตามสัดส่วนถ้าเริ่มงานกลางปี) · ใช้ครบแล้วยื่นเพิ่มไม่ได้
      const b = await holidayBalance(empId, Number(v.startDate.slice(0, 4)));
      if (!b || b.quota <= 0) return fail(P, "ปีนี้คุณไม่มีสิทธิ์วันหยุดนักขัตฤกษ์แบบเลือกวันเอง — สอบถาม HR");
      if (b.used + b.pending + days > b.quota)
        return fail(P, `สิทธิ์วันหยุดนักขัตฤกษ์เหลือ ${Math.max(0, b.quota - b.used - b.pending)} ครั้ง (ขอ ${days} วัน)${b.pending ? ` · มีรออนุมัติ ${b.pending} วัน` : ""}`);
    } else if (lt.daysPerYear > 0) {
      const year = v.startDate.slice(0, 4);
      const [{ used }] = await db
        .select({ used: sql<string>`coalesce(sum(${requests.days}), 0)` })
        .from(requests)
        .where(
          and(
            eq(requests.employeeId, empId),
            eq(requests.leaveTypeId, lt.id),
            inArray(requests.status, ["pending", "approved"]),
            gte(requests.startDate, `${year}-01-01`),
            lte(requests.startDate, `${year}-12-31`),
            countsReal,
          ),
        );
      if (Number(used) + days > lt.daysPerYear) return fail(P, `สิทธิ์${lt.name}เหลือ ${lt.daysPerYear - Number(used)} วัน (ขอ ${days} วัน) — ลดจำนวนวัน หรือเลือกประเภทการลาอื่น`);
    }

    await db.insert(requests).values({
      type: "leave",
      employeeId: empId,
      leaveTypeId: lt.id,
      startDate: v.startDate,
      endDate: v.endDate,
      days: String(days),
      reason: v.reason ?? null,
    });
  } else if (type === "ot") {
    const r = parseForm(otSchema, fd);
    if (!r.ok) return fail(P, r.error);
    const v = r.data;
    // อัตราเลือกให้อัตโนมัติจากวันที่ (วันทำงาน/วันหยุดตามกะ ตารางเวร วันหยุดบริษัท) — วันหยุดที่ทำเกินชั่วโมงปกติ แยกเป็น 2 คำขอ (ปกติ + 3 เท่า)
    const [[me], settings, kinds] = await Promise.all([
      db.select({ payType: employees.payType, baseSalary: employees.baseSalary, otDayHours: employees.otDayHours }).from(employees).where(eq(employees.id, empId)),
      getSettings(),
      otDayKinds(empId, v.otDate, v.otDate),
    ]);
    const kind = kinds[v.otDate];
    if (!me || !kind) return fail(P, "วันที่นี้อยู่นอกช่วงที่เป็นพนักงาน");
    // กันเงินเบิ้ล: วันเดียวกันขอ OT ได้ใบเดียว (ใบที่ไม่อนุมัติหรือยกเลิกแล้ว ขอใหม่ได้)
    const dup = await db
      .select({ hours: requests.otHours, status: requests.status })
      .from(requests)
      .where(and(eq(requests.employeeId, empId), eq(requests.type, "ot"), eq(requests.otDate, v.otDate), inArray(requests.status, ["pending", "approved"]), countsReal));
    if (dup.length) {
      const total = dup.reduce((a, x) => a + Number(x.hours), 0);
      const pending = dup.every((x) => x.status === "pending");
      return fail(P, `วันที่ ${fmtDate(v.otDate)} คุณขอ OT ไว้แล้ว ${total} ชั่วโมง — ${pending ? "ถ้าจะแก้จำนวนชั่วโมง ให้ยกเลิกใบเดิมในหน้าคำขอของฉันก่อน" : "หัวหน้าอนุมัติแล้ว ถ้าจำนวนชั่วโมงไม่ถูกต้อง ให้แจ้งฝ่ายบุคคล"}`);
    }
    const lines = otSplit(kind, v.otHours, me.payType, otPricer(me, settings).dayHours.toNumber());
    await db.insert(requests).values(lines.map((l) => ({ type: "ot" as const, employeeId: empId, otDate: v.otDate, otHours: l.hours.toFixed(2), otRate: l.rate, reason: v.reason })));
  } else if (type === "time_correction") {
    const r = parseForm(correctionSchema, fd);
    if (!r.ok) return fail(P, r.error);
    const v = r.data;
    const at = atBkk(v.date, v.time);
    if (at > new Date()) return fail(P, "เวลาที่ขอแก้ต้องเป็นเวลาที่ผ่านมาแล้ว");
    await db.insert(requests).values({ type: "time_correction", employeeId: empId, correctionAt: at, correctionType: v.correctionType, reason: v.reason });
  } else {
    return fail("/requests/new", "ประเภทคำขอไม่ถูกต้อง");
  }

  // แจ้งผู้อนุมัติขั้นแรก: หัวหน้า (รายคน/หัวหน้าแผนก) — ถ้าไม่มีหัวหน้า ส่งตรงถึง HR
  // หัวหน้า + ผู้อนุมัติแทน (ถ้าหัวหน้าลาอยู่) ได้รับแจ้งทั้งคู่
  const { headId, actingId } = await approversOf(empId, true);
  const approvers = headId ? [...(await userIdsOfEmployees([headId, ...(actingId ? [actingId] : [])])).values()] : await hrUserIds(u.id);
  await notify(approvers, {
    kind: "request_new",
    title: `คำขอใหม่รออนุมัติ: ${REQUEST_TYPE_LABEL[type as keyof typeof REQUEST_TYPE_LABEL] ?? ""}`,
    body: `จาก ${u.displayName}`,
    href: "/requests/inbox",
  });
  redirect(withMsg("/requests", { ok: headId ? "ส่งคำขอแล้ว รอหัวหน้าอนุมัติ" : "ส่งคำขอแล้ว รอฝ่ายบุคคลอนุมัติ" }));
}

export async function cancelRequest(fd: FormData) {
  const u = await requireUser();
  const id = Number(fd.get("id"));
  const [r] = await db.select().from(requests).where(eq(requests.id, id));
  if (!r || r.employeeId !== u.employeeId) return fail("/requests", "ไม่พบคำขอ");
  if (r.status !== "pending") return fail("/requests", "ยกเลิกได้เฉพาะคำขอที่รออนุมัติ");
  await db.update(requests).set({ status: "cancelled" }).where(eq(requests.id, id));
  redirect(withMsg("/requests", { ok: "ยกเลิกคำขอแล้ว" }));
}

export async function decideRequest(fd: FormData) {
  const u = await requireUser();
  const P = "/requests/inbox";
  const id = Number(fd.get("id"));
  const decision = String(fd.get("decision"));
  const note = String(fd.get("note") ?? "").trim() || null;
  if (decision !== "approved" && decision !== "rejected") return fail(P, "คำสั่งไม่ถูกต้อง");

  const [r] = await db.select().from(requests).where(eq(requests.id, id));
  if (!r || r.status !== "pending") return fail(P, "คำขอนี้ถูกดำเนินการไปแล้ว");
  const { headId, actingId } = await approversOf(r.employeeId, true);
  const stage = stageOf(r, headId);
  if (!canDecide(u, r, headId, actingId)) {
    return fail(P, stage === "head" ? "คำขอนี้ต้องให้หัวหน้าของพนักงานอนุมัติก่อน" : "คุณไม่มีสิทธิ์อนุมัติคำขอนี้");
  }
  const typeLabel = REQUEST_TYPE_LABEL[r.type];
  const [emp] = await db.select({ firstName: employees.firstName, lastName: employees.lastName }).from(employees).where(eq(employees.id, r.employeeId));
  const empName = emp ? `${emp.firstName} ${emp.lastName}` : "";
  const requester = [...(await userIdsOfEmployees([r.employeeId])).values()];

  // ---------- ขั้นที่ 1: หัวหน้าอนุมัติ (ลา/แก้เวลา → ส่งต่อ HR) ----------
  if (stage === "head" && decision === "approved" && !HEAD_IS_FINAL.has(r.type)) {
    const done = await db
      .update(requests)
      .set({ headApprovedBy: u.id, headApprovedAt: new Date(), headNote: note })
      .where(and(eq(requests.id, id), eq(requests.status, "pending"), isNull(requests.headApprovedAt)))
      .returning({ id: requests.id });
    if (!done.length) return fail(P, "คำขอนี้ถูกดำเนินการไปแล้ว");
    await audit(u.id, "head_approved", "request", id, { type: r.type, note });
    await notify(await hrUserIds(u.id), {
      kind: "request_new",
      title: `รอ HR อนุมัติ: ${typeLabel}ของ ${empName}`,
      body: `หัวหน้า (${u.displayName}) อนุมัติแล้ว${note ? ` · ${note}` : ""}`,
      href: "/requests/inbox",
    });
    await notify(requester, { kind: "request_decided", title: `หัวหน้าอนุมัติคำขอ (${typeLabel}) แล้ว`, body: "รอฝ่ายบุคคลอนุมัติขั้นสุดท้าย", href: "/requests/mine" });
    redirect(withMsg(P, { ok: "อนุมัติแล้ว ส่งต่อให้ฝ่ายบุคคลอนุมัติขั้นสุดท้าย" }));
  }

  // ---------- ผลสุดท้าย (HR / หัวหน้ากรณี OT / ไม่อนุมัติในขั้นใดก็ได้) ----------
  // อัปเดตแบบมีเงื่อนไข status = pending กันการกดอนุมัติซ้อนกัน 2 คน
  const now = new Date();
  const updated = await db
    .update(requests)
    .set({
      status: decision,
      decidedBy: u.id,
      decidedAt: now,
      decisionNote: note,
      ...(stage === "head" ? { headApprovedBy: u.id, headApprovedAt: now, headNote: note } : {}),
    })
    .where(and(eq(requests.id, id), eq(requests.status, "pending")))
    .returning({ id: requests.id });
  if (!updated.length) return fail(P, "คำขอนี้ถูกดำเนินการไปแล้ว");

  // OT ที่หัวหน้าอนุมัติ: แจ้ง HR ให้ทราบรายละเอียด
  if (decision === "approved" && r.type === "ot" && stage === "head") {
    await notify(await hrUserIds(u.id), {
      kind: "request_decided",
      title: `OT อนุมัติแล้ว: ${empName}`,
      body: `วันที่ ${fmtDate(r.otDate)} · ${Number(r.otHours)} ชม. × ${Number(r.otRate)} เท่า · อนุมัติโดย ${u.displayName}`,
      href: "/requests/history",
    });
  }

  if (decision === "approved" && r.type === "time_correction" && r.correctionAt && r.correctionType) {
    await db.insert(attendanceLogs).values({
      employeeId: r.employeeId,
      type: r.correctionType,
      punchedAt: r.correctionAt,
      method: "correction",
      note: `อนุมัติคำขอ #${r.id}: ${r.reason ?? ""}`.slice(0, 300),
      createdBy: u.id,
    });
  }
  await audit(u.id, decision, "request", id, { type: r.type, note });

  // แจ้งผู้ยื่นคำขอ
  await notify(requester, {
    kind: "request_decided",
    title: `คำขอของคุณ (${REQUEST_TYPE_LABEL[r.type]}) ${decision === "approved" ? "ได้รับการอนุมัติแล้ว" : "ไม่ได้รับการอนุมัติ"}`,
    body: note ? `หมายเหตุ: ${note}` : undefined,
    href: "/requests/mine",
  });
  redirect(withMsg(P, { ok: decision === "approved" ? "อนุมัติแล้ว" : "ไม่อนุมัติแล้ว" }));
}
