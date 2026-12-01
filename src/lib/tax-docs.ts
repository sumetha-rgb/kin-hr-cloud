import { and, eq, sql } from "drizzle-orm";
import Decimal from "decimal.js";
import { db } from "@/db";
import { employees, payrollItems, payrollRuns } from "@/db/schema";
import { addDays } from "./time";

/** เพดานค่าจ้างที่ใช้คำนวณเงินสมทบกองทุนเงินทดแทน (ต่อคนต่อปี) — ตรวจกับประกาศสำนักงานประกันสังคมทุกปี */
export const WCF_ANNUAL_CAP = 240_000;

/** ที่อยู่บรรทัดเดียวจากช่องแยก (ถ้าไม่มี ใช้ช่องที่อยู่เดิม) */
export function addressLine(e: typeof employees.$inferSelect) {
  const bkk = (e.addrProvince ?? "").includes("กรุงเทพ");
  const parts = [
    e.addrNo && `เลขที่ ${e.addrNo}`,
    e.addrMoo && `หมู่ ${e.addrMoo}`,
    e.addrVillage,
    e.addrSoi && `ซอย${e.addrSoi}`,
    e.addrRoad && `ถนน${e.addrRoad}`,
    e.addrSubdistrict && `${bkk ? "แขวง" : "ตำบล"}${e.addrSubdistrict}`,
    e.addrDistrict && `${bkk ? "เขต" : "อำเภอ"}${e.addrDistrict}`,
    e.addrProvince && (bkk ? e.addrProvince : `จังหวัด${e.addrProvince}`),
    e.addrZip,
  ].filter(Boolean);
  return parts.length >= 3 ? parts.join(" ") : (e.address ?? parts.join(" "));
}

/** ค่าจ้างทั้งปีรายคนจากงวดที่ปิดแล้ว (สำหรับ กท.20ก) — แยกค่าจ้าง (เงินเดือน + เงินเพิ่มประจำ) กับ OT/โบนัส/รายได้อื่น */
export async function annualWages(year: number) {
  const rows = await db
    .select({
      employeeId: payrollItems.employeeId,
      wage: sql<string>`coalesce(sum(${payrollItems.earnedSalary} + ${payrollItems.allowance} - ${payrollItems.lateDeduction}), 0)`,
      ot: sql<string>`coalesce(sum(${payrollItems.otAmount}), 0)`,
      extra: sql<string>`coalesce(sum(${payrollItems.bonus} + ${payrollItems.otherIncome}), 0)`,
      months: sql<number>`count(*)::int`,
    })
    .from(payrollItems)
    .innerJoin(payrollRuns, eq(payrollItems.runId, payrollRuns.id))
    .where(and(eq(payrollRuns.year, year), eq(payrollRuns.status, "finalized")))
    .groupBy(payrollItems.employeeId);
  return rows.map((r) => {
    const wage = new Decimal(r.wage);
    return { ...r, wage, ot: new Decimal(r.ot), extra: new Decimal(r.extra), capped: Decimal.min(wage, WCF_ANNUAL_CAP) };
  });
}

/** กำหนดส่งแจ้งประกันสังคม: เข้าใหม่ = ภายใน 30 วันนับจากวันเริ่มงาน · ลาออก = วันที่ 15 ของเดือนถัดไป */
export function ssoInDue(startDate: string) {
  return addDays(startDate, 30);
}
export function ssoOutDue(endDate: string) {
  const [y, m] = endDate.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return `${ny}-${String(nm).padStart(2, "0")}-15`;
}
