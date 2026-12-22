import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { departments, employees, holidays, positions, shifts } from "@/db/schema";
import { inRosterDept, myRosterDept } from "@/lib/approval";
import { getCurrentUser } from "@/lib/auth";
import { csvResponse } from "@/lib/csv";
import { dayOffMap, loadDayOffs } from "@/lib/dayoff";
import { effectiveMode, loadRoster, rosterCells, rosterCycle } from "@/lib/roster";
import { activeStaff } from "@/lib/scope";
import { bkkDateStr, eachDate, fmtDate, isoWeekday, WEEKDAY_TH } from "@/lib/time";
import { rosterName } from "@/lib/util";

/**
 * ดาวน์โหลดตารางเวรทั้งแผนก (รอบที่เลือก) เป็น CSV แบบตาราง: แถว = คน · คอลัมน์ = วันที่ · ช่อง = รหัสเวร
 * เห็นเหมือนหน้า "ตารางเวร" (แผนกตัวเอง สาขาเดียวกัน · คนทำ 2 ฝ่ายเลือกได้ทั้งสองแผนก) · เปิดใน Excel ได้ ภาษาไทยไม่เพี้ยน
 */
export async function GET(req: Request) {
  const u = await getCurrentUser();
  if (!u?.employeeId) return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const cyc = rosterCycle(bkkDateStr(), sp.get("ym") ?? undefined);
  const dates = eachDate(cyc.start, cyc.end);

  const [[me], allShifts, hol] = await Promise.all([
    db.select().from(employees).where(eq(employees.id, u.employeeId)),
    db.select().from(shifts),
    db.select().from(holidays),
  ]);
  const { deptId } = await myRosterDept(me, Number(sp.get("dept")) || null);
  if (!deptId) return new Response("ไม่มีแผนก", { status: 400 });
  const [dept] = await db.select({ name: departments.name }).from(departments).where(eq(departments.id, deptId));
  const rows = (
    await db
      .select({ e: employees, pos: positions.name, noClock: positions.noClock })
      .from(employees)
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .where(and(await inRosterDept(deptId), activeStaff, me.branchId ? eq(employees.branchId, me.branchId) : undefined))
      .orderBy(asc(employees.attendanceMode), asc(employees.positionId), asc(employees.code))
  ).filter((x) => effectiveMode(x.e, x.noClock) !== "exempt");

  const ids = rows.map((x) => x.e.id);
  const [roster, offRows] = await Promise.all([loadRoster(cyc.start, cyc.end, ids), loadDayOffs(cyc.start, cyc.end, ids)]);
  const offs = dayOffMap(offRows);
  const byId = new Map(allShifts.map((s) => [s.id, s]));
  const holiday = new Map(hol.map((h) => [h.date, h.name]));

  // เฉพาะคนที่จัดเวรแล้ว (หรือขอหยุดดำ/เทา) ในรอบนี้ — กติกาเดียวกับหน้า "ตารางเวร"
  const planned = rows
    .map((x) => ({ ...x, cells: rosterCells(x.e, dates, roster, byId) }))
    .filter((x) => x.cells.some((c) => c.assigned) || offs.get(x.e.id)?.size);
  const body = planned.map(({ e, pos, cells }) => {
    const off = offs.get(e.id);
    const out = cells.map((c, i) => {
      // กะที่ไม่มีรหัส เขียนเวลาเต็ม — "09-18" Excel จะแปลงเป็นวันที่ 18-Sep
      if (c.shift) return c.shift.code || `${c.shift.startTime}-${c.shift.endTime}`;
      const k = off?.get(dates[i]);
      return k === "must" ? "หยุด (ดำ)" : k === "prefer" ? "หยุด (เทา)" : "หยุด";
    });
    return [e.code, rosterName(e), pos ?? "", ...out, cells.filter((c) => c.shift).length];
  });
  const perDay = dates.map((_, i) => body.filter((r) => !String(r[3 + i]).startsWith("หยุด")).length);

  // "26 พ.ย." ไม่ใช่ "26/11" — Excel จะสลับวัน/เดือนเอง
  const dayLabel = (d: string) => fmtDate(d).split(" ").slice(0, 2).join(" ");

  return csvResponse(`roster-${dept?.name ?? "dept"}-${cyc.ym}.csv`, [
    [`ตารางเวร ${dept?.name ?? ""} รอบ ${fmtDate(cyc.start)} ถึง ${fmtDate(cyc.end)} (เฉพาะคนที่จัดเวรแล้ว ${planned.length} คน)`],
    ["รหัส", "ชื่อ", "ตำแหน่ง", ...dates.map(dayLabel), "รวมวันทำงาน"],
    ["", "", "", ...dates.map((d) => WEEKDAY_TH[isoWeekday(d)] + (holiday.has(d) ? ` ${holiday.get(d)}` : "")), ""],
    ...body,
    ["", "จำนวนคนทำงาน", "", ...perDay, ""],
  ]);
}
