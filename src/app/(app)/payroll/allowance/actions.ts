"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { employees, taxAllowanceClaims } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { hrUserIds, notify } from "@/lib/notify";
import { ALLOWANCE_ITEMS, computeAllowance } from "@/lib/tax-allowance";
import { bkkDateStr } from "@/lib/time";
import { fullName, withMsg } from "@/lib/util";

/** พนักงานส่ง ล.ย.01 ของปี (ส่งซ้ำ = แทนที่ของเดิมและรอตรวจใหม่) */
export async function submitAllowance(fd: FormData) {
  const u = await requireUser();
  const year = Number(fd.get("year"));
  const P = `/payroll/allowance?year=${year}`;
  const thisYear = Number(bkkDateStr().slice(0, 4));
  if (!u.employeeId) redirect(withMsg("/payroll/allowance", { error: "บัญชีนี้ไม่ได้ผูกกับพนักงาน" }));
  if (!(year === thisYear || year === thisYear + 1)) redirect(withMsg(P, { error: "ปีภาษีไม่ถูกต้อง" }));

  const items: Record<string, number> = {};
  for (const it of ALLOWANCE_ITEMS) {
    const n = Number(String(fd.get(`item_${it.key}`) ?? "").replace(/,/g, ""));
    if (!Number.isFinite(n) || n < 0) redirect(withMsg(P, { error: `จำนวนของ "${it.label}" ไม่ถูกต้อง` }));
    if (n > 0) items[it.key] = it.unit === "count" ? Math.floor(n) : Math.round(n * 100) / 100;
  }
  const [e] = await db.select().from(employees).where(eq(employees.id, u.employeeId!));
  const monthly = e.payType === "monthly" ? Number(e.baseSalary) : Number(e.baseSalary) * 26;
  const { total } = computeAllowance(items, (monthly + Number(e.monthlyAllowance)) * 12);
  const otherNote = String(fd.get("otherNote") ?? "").trim().slice(0, 500) || null;
  const values = { items, otherNote, total: total.toFixed(2), status: "pending", hrNote: null, submittedAt: new Date(), decidedBy: null, decidedAt: null };
  await db
    .insert(taxAllowanceClaims)
    .values({ employeeId: e.id, year, ...values })
    .onConflictDoUpdate({ target: [taxAllowanceClaims.employeeId, taxAllowanceClaims.year], set: values });
  const [claim] = await db
    .select({ id: taxAllowanceClaims.id })
    .from(taxAllowanceClaims)
    .where(and(eq(taxAllowanceClaims.employeeId, e.id), eq(taxAllowanceClaims.year, year)));
  await audit(u.id, "submit", "tax_allowance", claim.id, { year, total });
  await notify(await hrUserIds(u.id), {
    kind: "request_new",
    title: `${fullName(e)} แจ้งค่าลดหย่อนภาษี ปี ${year + 543}`,
    body: `รวม ${total.toLocaleString("th-TH", { minimumFractionDigits: 2 })} บาท · รอตรวจหลักฐาน`,
    href: `/payroll/tax?year=${year}#allowance`,
  });
  redirect(withMsg(P, { ok: "ส่งให้ฝ่ายบุคคลแล้ว — ระบบจะแจ้งเตือนเมื่อตรวจเสร็จ" }));
}
