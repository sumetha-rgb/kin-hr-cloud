import { and, asc, eq, gte, ilike, lte, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, branches, departments, employees, leaveTypes, payrollItems, payrollRuns, positions, requests } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { loadAttendance } from "@/lib/attendance-data";
import { continuationLabel } from "@/lib/attendance";
import { csvResponse } from "@/lib/csv";
import { annualTaxSummary, getSettings } from "@/lib/payroll-run";
import { addressLine, annualWages, ssoInDue, ssoOutDue, WCF_ANNUAL_CAP } from "@/lib/tax-docs";
import { bkkDateStr, fmtDateTime, monthRange } from "@/lib/time";
import { fullName, STATUS_LABEL } from "@/lib/util";
import { branchVisible } from "@/lib/staff";
import { isFinanceAll } from "@/lib/finance";
import { countsReal } from "@/lib/trial";

/** รายงานที่มีตัวเงิน: เฉพาะคนที่มีสิทธิ์การเงินทุกสาขา */
const MONEY_REPORTS = new Set(["payroll", "bank", "pnd1", "sso", "pnd1k", "wcf", "sso-movement"]);

const isDate = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function GET(req: Request, ctx: { params: Promise<{ type: string }> }) {
  const u = await getCurrentUser();
  if (!u || (u.role !== "admin" && u.role !== "hr")) return new Response("Forbidden", { status: 403 });
  const { type } = await ctx.params;
  const money = isFinanceAll(u);
  if (MONEY_REPORTS.has(type) && !money) return new Response("Forbidden", { status: 403 });
  const q = new URL(req.url).searchParams;

  switch (type) {
    case "employees": {
      // ตัวกรองเดียวกับหน้าพนักงาน (ค้นหา สาขา แผนก สถานะ) · ไม่ใส่ = ทั้งหมด
      const conds: SQL[] = [branchVisible];
      for (const w of (q.get("q") ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
        const like = `%${w}%`;
        conds.push(or(ilike(employees.code, like), ilike(employees.firstName, like), ilike(employees.lastName, like), ilike(employees.nickname, like))!);
      }
      if (Number(q.get("branch"))) conds.push(eq(employees.branchId, Number(q.get("branch"))));
      if (Number(q.get("dept"))) conds.push(eq(employees.departmentId, Number(q.get("dept"))));
      if (q.get("status")) conds.push(eq(employees.status, q.get("status") as "active"));
      // คนที่สมัครใช้งานเอง (ข้อมูลบางส่วน HR ต้องกรอกต่อ)
      const selfIds = new Set((await db.select({ id: auditLogs.entityId }).from(auditLogs).where(and(eq(auditLogs.action, "signup"), eq(auditLogs.entity, "employee")))).map((r) => r.id));
      const rows = await db
        .select({ e: employees, branch: branches.name, dept: departments.name, pos: positions.name })
        .from(employees)
        .leftJoin(branches, eq(employees.branchId, branches.id))
        .leftJoin(departments, eq(employees.departmentId, departments.id))
        .leftJoin(positions, eq(employees.positionId, positions.id))
        .where(and(...conds))
        .orderBy(asc(employees.code));
      return csvResponse(`employees-${bkkDateStr()}.csv`, [
        ["รหัส", "คำนำหน้า", "ชื่อ", "นามสกุล", "ชื่อเล่น", "เลขบัตรประชาชน", "โทร", "อีเมล", "สาขา", "แผนก", "ตำแหน่ง", "วันเริ่มงาน", "สถานะ", "ประเภทจ่าย", "ที่มา", ...(money ? ["เงินเดือน/ค่าแรง"] : [])],
        ...rows.map(({ e, branch, dept, pos }) => [
          e.code,
          e.prefix,
          e.firstName,
          e.lastName,
          e.nickname,
          e.nationalId,
          e.phone,
          e.email,
          branch,
          dept,
          pos,
          e.startDate,
          STATUS_LABEL[e.status],
          e.payType === "monthly" ? "รายเดือน" : "รายวัน",
          selfIds.has(String(e.id)) ? "สมัครเอง" : "HR เพิ่ม",
          ...(money ? [e.baseSalary] : []),
        ]),
      ]);
    }

    case "attendance": {
      const start = q.get("start");
      const end = q.get("end");
      if (!isDate(start) || !isDate(end) || end < start) return new Response("ช่วงวันที่ไม่ถูกต้อง", { status: 400 });
      const rows = await loadAttendance({ start, end, includeResigned: true });
      return csvResponse(`attendance-${start}-${end}.csv`, [
        ["รหัส", "ชื่อ-สกุล", "วันทำงาน", "มาทำงาน", "มาสาย(ครั้ง)", "สาย(นาที)", "ขาด", "ลา(รับเงิน)", "ลา(ไม่รับเงิน)", "ลงเวลาไม่ครบ"],
        ...rows.map(({ employee: e, totals: t }) => [
          e.code,
          fullName(e),
          t.scheduled,
          t.worked,
          t.lateCount,
          t.lateMinutes,
          t.absent,
          t.paidLeave,
          t.unpaidLeave,
          t.incomplete,
        ]),
      ]);
    }

    case "attendance-daily": {
      const start = q.get("start");
      const end = q.get("end");
      if (!isDate(start) || !isDate(end) || end < start) return new Response("ช่วงวันที่ไม่ถูกต้อง", { status: 400 });
      const rows = await loadAttendance({ start, end, includeResigned: true });
      const hhmm = (d?: Date) => (d ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" }).format(d) : "");
      return csvResponse(`attendance-daily-${start}-${end}.csv`, [
        ["วันที่", "รหัส", "ชื่อ-สกุล", "เข้า", "ออก", "ชั่วโมงงาน", "สาย(นาที)", "ออกก่อน(นาที)", "สถานะ", "หมายเหตุ"],
        ...rows.flatMap(({ employee: e, days }) =>
          days
            .filter((d) => d.status !== "not_employed")
            .map((d) => [
              d.date,
              e.code,
              fullName(e),
              hhmm(d.firstIn),
              hhmm(d.lastOut),
              (d.workedMinutes / 60).toFixed(2),
              d.lateMinutes,
              d.earlyMinutes,
              d.leave?.name ?? d.holiday ?? d.status,
              [continuationLabel(d), d.repeatedIn && `ตรวจสอบสแกนเข้าหลังจบกะ ${fmtDateTime(d.repeatedIn)}`].filter(Boolean).join(" · "),
            ]),
        ),
      ]);
    }

    case "leave": {
      const year = Number(q.get("year")) || Number(bkkDateStr().slice(0, 4));
      const rows = await db
        .select({
          code: employees.code,
          prefix: employees.prefix,
          firstName: employees.firstName,
          lastName: employees.lastName,
          leave: leaveTypes.name,
          days: sql<string>`sum(${requests.days})`,
        })
        .from(requests)
        .innerJoin(employees, eq(requests.employeeId, employees.id))
        .innerJoin(leaveTypes, eq(requests.leaveTypeId, leaveTypes.id))
        .where(and(eq(requests.type, "leave"), eq(requests.status, "approved"), gte(requests.startDate, `${year}-01-01`), lte(requests.startDate, `${year}-12-31`), countsReal))
        .groupBy(employees.id, leaveTypes.id)
        .orderBy(asc(employees.code));
      return csvResponse(`leave-${year}.csv`, [["รหัส", "ชื่อ-สกุล", "ประเภทการลา", "จำนวนวัน"], ...rows.map((r) => [r.code, fullName(r), r.leave, Number(r.days)])]);
    }

    case "payroll":
    case "bank":
    case "pnd1":
    case "sso": {
      const runId = Number(q.get("runId"));
      const [run] = await db.select().from(payrollRuns).where(eq(payrollRuns.id, runId));
      if (!run) return new Response("ไม่พบงวด", { status: 404 });
      const items = await db
        .select({ i: payrollItems, e: employees })
        .from(payrollItems)
        .innerJoin(employees, eq(payrollItems.employeeId, employees.id))
        // บัญชีทดสอบไม่ออกในไฟล์ส่งธนาคาร/สรรพากร/ประกันสังคม
        .where(and(eq(payrollItems.runId, runId), eq(employees.isTest, false)))
        .orderBy(asc(employees.code));
      const period = `${run.year}-${String(run.month).padStart(2, "0")}`;

      if (type === "payroll") {
        return csvResponse(`payroll-${period}.csv`, [
          [
            "รหัส",
            "ชื่อ-สกุล",
            "ประเภท",
            "ฐาน",
            "วันทำงาน",
            "ขาด",
            "สาย(นาที)",
            "OT(ชม.)",
            "เงินได้",
            "OT",
            "เงินเพิ่ม",
            "โบนัส",
            "รายได้อื่น",
            "หมายเหตุรายได้",
            "รวมรายได้",
            "หักสาย",
            "ประกันสังคม",
            "ภาษี",
            "รายหักอื่น",
            "หมายเหตุรายหัก",
            "สุทธิ",
          ],
          ...items.map(({ i, e }) => [
            e.code,
            fullName(e),
            i.payType === "monthly" ? "รายเดือน" : "รายวัน",
            i.baseSalary,
            i.workedDays,
            i.absentDays,
            i.lateMinutes,
            i.otHours,
            i.earnedSalary,
            i.otAmount,
            i.allowance,
            i.bonus,
            i.otherIncome,
            [i.bonusNote, i.otherIncomeNote].filter(Boolean).join(" / "),
            i.gross,
            i.lateDeduction,
            i.sso,
            i.tax,
            i.otherDeduction,
            i.otherDeductionNote ?? "",
            i.net,
          ]),
        ]);
      }
      if (type === "bank") {
        return csvResponse(`bank-transfer-${period}.csv`, [
          ["ลำดับ", "รหัส", "ชื่อบัญชี", "ธนาคาร", "เลขบัญชี", "จำนวนเงิน"],
          ...items.map(({ i, e }, n) => [n + 1, e.code, fullName(e), e.bankName, e.bankAccount, i.net]),
        ]);
      }
      if (type === "pnd1") {
        // ภ.ง.ด.1 (ใบแนบ) — เงินได้ตามมาตรา 40(1) ที่จ่ายในเดือน และภาษีที่หัก ณ ที่จ่าย
        const s = await getSettings();
        const payDate = `${String(Math.min(s.payDay, 28)).padStart(2, "0")}/${String(run.month).padStart(2, "0")}/${run.year + 543}`;
        const paid = items.filter(({ i }) => Number(i.gross) - Number(i.lateDeduction) > 0);
        const totalIncome = paid.reduce((a, { i }) => a + Number(i.gross) - Number(i.lateDeduction), 0);
        const totalTax = paid.reduce((a, { i }) => a + Number(i.tax), 0);
        return csvResponse(`pnd1-${period}.csv`, [
          ["ลำดับ", "เลขประจำตัวผู้เสียภาษี", "คำนำหน้า", "ชื่อ", "นามสกุล", "วันเดือนปีที่จ่าย", "จำนวนเงินได้ที่จ่าย", "ภาษีที่หักและนำส่ง", "เงื่อนไข"],
          ...paid.map(({ i, e }, n) => [
            n + 1,
            e.nationalId,
            e.prefix,
            e.firstName,
            e.lastName,
            payDate,
            (Number(i.gross) - Number(i.lateDeduction)).toFixed(2),
            i.tax,
            1,
          ]),
          [],
          ["", "", "", "", "รวม", `${paid.length} ราย`, totalIncome.toFixed(2), totalTax.toFixed(2), ""],
          ["", "เงื่อนไข 1 = หัก ณ ที่จ่าย · นำไปกรอกในโปรแกรมยื่นแบบ (RD Prep) หรือแนบกับ ภ.ง.ด.1 ภายในวันที่ 7 ของเดือนถัดไป"],
        ]);
      }
      // ข้อมูลสำหรับยื่นเงินสมทบประกันสังคม (สปส.1-10) — นำไปกรอก/แปลงตามรูปแบบไฟล์ของ e-Service
      const ssoRows = items.filter(({ i }) => Number(i.sso) > 0);
      return csvResponse(`sso-${period}.csv`, [
        ["ลำดับ", "เลขประจำตัวประชาชน", "คำนำหน้า", "ชื่อ", "นามสกุล", "ค่าจ้าง", "เงินสมทบลูกจ้าง", "เงินสมทบนายจ้าง"],
        ...ssoRows.map(({ i, e }, n) => [
          n + 1,
          e.nationalId,
          e.prefix,
          e.firstName,
          e.lastName,
          (Number(i.earnedSalary) - Number(i.lateDeduction)).toFixed(2),
          i.sso,
          i.sso,
        ]),
      ]);
    }

    case "pnd1k": {
      // ภ.ง.ด.1ก (ใบแนบ) — สรุปเงินได้ตามมาตรา 40(1) และภาษีที่หักทั้งปี ยื่นภายในสิ้นเดือน ก.พ. ของปีถัดไป
      const year = Number(q.get("year")) || Number(bkkDateStr().slice(0, 4)) - 1;
      const [sum, emps] = await Promise.all([annualTaxSummary(year), db.select().from(employees).where(eq(employees.isTest, false)).orderBy(asc(employees.code))]);
      const list = emps.filter((e) => Number(sum.get(e.id)?.total.income ?? 0) > 0);
      const totalIncome = list.reduce((a, e) => a + Number(sum.get(e.id)!.total.income), 0);
      const totalTax = list.reduce((a, e) => a + Number(sum.get(e.id)!.total.tax), 0);
      const missingId = list.filter((e) => !e.nationalId).length;
      const missingAddr = list.filter((e) => !addressLine(e)).length;
      return csvResponse(`pnd1k-${year}.csv`, [
        ["ลำดับ", "เลขประจำตัวผู้เสียภาษี", "คำนำหน้า", "ชื่อ", "นามสกุล", "ที่อยู่", "จำนวนเงินได้ทั้งปี", "ภาษีที่หักและนำส่งทั้งปี", "เงื่อนไข"],
        ...list.map((e, n) => {
          const t = sum.get(e.id)!.total;
          return [n + 1, e.nationalId, e.prefix, e.firstName, e.lastName, addressLine(e), t.income.toFixed(2), t.tax.toFixed(2), 1];
        }),
        [],
        ["", "", "", "", "รวม", `${list.length} ราย`, totalIncome.toFixed(2), totalTax.toFixed(2), ""],
        ["", `ภ.ง.ด.1ก ปีภาษี ${year + 543} · เงื่อนไข 1 = หัก ณ ที่จ่าย · ยื่นภายในสิ้นเดือน ก.พ. ${year + 544} · รวมงวดที่ปิดแล้วและยอดยกมา`],
        ...(missingId ? [["", `คำเตือน: ไม่มีเลขประจำตัวผู้เสียภาษี ${missingId} คน — กรอกในข้อมูลพนักงานก่อนยื่น`]] : []),
        ...(missingAddr ? [["", `คำเตือน: ไม่มีที่อยู่ ${missingAddr} คน — กรอกที่อยู่ในข้อมูลพนักงานก่อนยื่น`]] : []),
      ]);
    }

    case "wcf": {
      // ค่าจ้างทั้งปีสำหรับแบบ กท.20ก (กองทุนเงินทดแทน) ยื่นภายใน 28 ก.พ. ของปีถัดไป
      const year = Number(q.get("year")) || Number(bkkDateStr().slice(0, 4)) - 1;
      const [rows, emps] = await Promise.all([annualWages(year), db.select().from(employees).where(eq(employees.isTest, false))]);
      const byId = new Map(emps.map((e) => [e.id, e]));
      const list = rows.filter((r) => r.wage.gt(0) && byId.has(r.employeeId)).sort((a, b) => byId.get(a.employeeId)!.code.localeCompare(byId.get(b.employeeId)!.code));
      const total = list.reduce((a, r) => a + r.wage.toNumber(), 0);
      const totalCapped = list.reduce((a, r) => a + r.capped.toNumber(), 0);
      return csvResponse(`wcf-kt20k-${year}.csv`, [
        ["ลำดับ", "รหัส", "เลขประจำตัวประชาชน", "ชื่อ-สกุล", "จำนวนเดือน", "ค่าจ้างทั้งปี", `ค่าจ้างที่ใช้คำนวณ (ไม่เกิน ${WCF_ANNUAL_CAP.toLocaleString()})`, "OT (แยกไว้ดู)", "โบนัส/รายได้อื่น (แยกไว้ดู)"],
        ...list.map((r, n) => {
          const e = byId.get(r.employeeId)!;
          return [n + 1, e.code, e.nationalId, fullName(e), r.months, r.wage.toFixed(2), r.capped.toFixed(2), r.ot.toFixed(2), r.extra.toFixed(2)];
        }),
        [],
        ["", "", "", "รวม", `${list.length} คน`, total.toFixed(2), totalCapped.toFixed(2), "", ""],
        ["", `ใช้กรอกแบบ กท.20ก ปี ${year + 543} (ยื่นภายใน 28 ก.พ. ${year + 544}) · ค่าจ้าง = เงินเดือน + เงินเพิ่มประจำ จากงวดที่ปิดแล้ว · ตรวจเพดานและนิยามค่าจ้างกับสำนักงานประกันสังคมก่อนยื่น`],
      ]);
    }

    case "sso-movement": {
      // รายชื่อแจ้งเข้า (สปส.1-03) / แจ้งออก (สปส.6-09) ของเดือน
      const m = q.get("m") ?? "";
      if (!/^\d{4}-\d{2}$/.test(m)) return new Response("เดือนไม่ถูกต้อง", { status: 400 });
      const [y, mm] = m.split("-").map(Number);
      const { start, end } = monthRange(y, mm);
      const emps = await db.select().from(employees).where(and(branchVisible, eq(employees.isTest, false))).orderBy(asc(employees.code));
      const ins = emps.filter((e) => e.ssoEnabled && e.startDate >= start && e.startDate <= end);
      const outs = emps.filter((e) => e.endDate && e.endDate >= start && e.endDate <= end);
      return csvResponse(`sso-movement-${m}.csv`, [
        ["ประเภท", "เลขประจำตัวประชาชน", "คำนำหน้า", "ชื่อ", "นามสกุล", "วันเกิด", "วันเริ่มงาน", "วันสิ้นสุด", "ค่าจ้าง", "กำหนดแจ้ง", "แจ้งแล้วเมื่อ"],
        ...ins.map((e) => ["แจ้งเข้า (สปส.1-03)", e.nationalId, e.prefix, e.firstName, e.lastName, e.birthDate, e.startDate, "", e.baseSalary, ssoInDue(e.startDate), e.ssoInFiledAt ?? ""]),
        ...outs.map((e) => ["แจ้งออก (สปส.6-09)", e.nationalId, e.prefix, e.firstName, e.lastName, e.birthDate, e.startDate, e.endDate, e.baseSalary, ssoOutDue(e.endDate!), e.ssoOutFiledAt ?? ""]),
      ]);
    }
  }
  return new Response("ไม่พบรายงาน", { status: 404 });
}
