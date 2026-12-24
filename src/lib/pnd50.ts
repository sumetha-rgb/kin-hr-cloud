import { asc } from "drizzle-orm";
import { db } from "@/db";
import { employees } from "@/db/schema";
import type { Pnd50Data } from "@/components/pnd50-form";
import { annualTaxSummary, getSettings } from "./payroll-run";
import { addressLine } from "./tax-docs";
import { bkkDateStr } from "./time";
import { fullName } from "./util";

const MONTH_TH = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

/**
 * ข้อมูล 50 ทวิ ของทั้งปี: คนที่มีเงินได้ เรียงตามรหัสพนักงาน ไม่รวมบัญชีทดสอบ
 * (ชุดและลำดับเดียวกับไฟล์ ภ.ง.ด.1ก เพื่อให้ "ลำดับที่" ในหนังสือรับรองตรงกับแบบที่ยื่น)
 */
export async function pnd50Year(year: number) {
  const [company, sum, all] = await Promise.all([getSettings(), annualTaxSummary(year), db.select().from(employees).orderBy(asc(employees.code))]);
  const staff = all.filter((e) => !e.isTest && Number(sum.get(e.id)?.total.income ?? 0) > 0);
  const orderOf = new Map(staff.map((e, i) => [e.id, i + 1]));
  const thisYear = Number(bkkDateStr().slice(0, 4));
  const [iy, im, id] = (year < thisYear ? `${year + 1}-01-31` : bkkDateStr()).split("-").map(Number);
  const dataOf = (e: typeof employees.$inferSelect): Pnd50Data => {
    const t = sum.get(e.id)?.total;
    const order = orderOf.get(e.id);
    return {
      bookNo: String(year + 543),
      docNo: String(order ?? e.id).padStart(5, "0"),
      seq: order ? String(order) : "-",
      company: { name: company.name, taxId: company.taxId, address: company.address },
      person: { name: fullName(e), taxId: e.nationalId, address: addressLine(e) },
      yearBE: year + 543,
      income: Number(t?.income ?? 0),
      tax: Number(t?.tax ?? 0),
      sso: Number(t?.sso ?? 0),
      issued: { d: String(id), m: MONTH_TH[im - 1], y: String(iy + 543) },
    };
  };
  return { staff, dataOf, isThisYear: year === thisYear };
}
