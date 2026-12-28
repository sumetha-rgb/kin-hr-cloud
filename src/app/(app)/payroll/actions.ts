"use server";

import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { companySettings, employees, incomeCategories, incomeItems, payrollItems, payrollLines, payrollRuns, taxAllowanceClaims, taxOpeningBalances } from "@/db/schema";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { filterFinanceScope, inFinanceScope, requireFinanceAll, requireFinanceEdit } from "@/lib/finance";
import { notify, userIdsOfEmployees } from "@/lib/notify";
import { calculateRun, getSettings, setBonuses } from "@/lib/payroll-run";
import { DEFAULT_OT_OPTIONS, lineAmount, normRate, otPricer, type OtOption } from "@/lib/ot";
import { otDaysOfRun, planOtDayPrices, saveOtDayPrices } from "@/lib/ot-day-price";
import { bkkDateStr, fmtMonth } from "@/lib/time";
import { withMsg } from "@/lib/util";

const fail = (p: string, error: string): never => redirect(withMsg(p, { error }));

export async function createRun(fd: FormData) {
  const { u } = await requireFinanceEdit();
  const year = Number(fd.get("year"));
  const month = Number(fd.get("month"));
  if (!(year >= 2000 && year <= 2100 && month >= 1 && month <= 12)) return fail("/payroll", "งวดไม่ถูกต้อง");
  const [exists] = await db
    .select()
    .from(payrollRuns)
    .where(and(eq(payrollRuns.year, year), eq(payrollRuns.month, month)));
  if (exists) redirect(`/payroll/${exists.id}`);
  const [run] = await db.insert(payrollRuns).values({ year, month, createdBy: u.id }).returning();
  let n = 0;
  try {
    n = await calculateRun(run.id);
  } catch (e) {
    return fail(`/payroll/${run.id}`, (e as Error).message);
  }
  await audit(u.id, "create", "payroll_run", run.id, { year, month });
  redirect(withMsg(`/payroll/${run.id}`, { ok: `คำนวณเงินเดือน ${n} คนแล้ว` }));
}

export async function recalcRun(fd: FormData) {
  const { u } = await requireFinanceEdit();
  const id = Number(fd.get("id"));
  let n = 0;
  try {
    n = await calculateRun(id);
  } catch (e) {
    return fail(`/payroll/${id}`, (e as Error).message);
  }
  await audit(u.id, "recalculate", "payroll_run", id);
  redirect(withMsg(`/payroll/${id}`, { ok: `คำนวณใหม่ ${n} คนแล้ว` }));
}

export async function finalizeRun(fd: FormData) {
  const u = await requireFinanceAll();
  const id = Number(fd.get("id"));
  try {
    await calculateRun(id);
  } catch (e) {
    return fail(`/payroll/${id}`, (e as Error).message);
  }
  const [run] = await db.update(payrollRuns).set({ status: "finalized", finalizedAt: new Date() }).where(eq(payrollRuns.id, id)).returning();
  await audit(u.id, "finalize", "payroll_run", id);

  // แจ้งพนักงานทุกคนในงวดว่าสลิปออกแล้ว (ไม่ใส่ยอดเงินในข้อความ — ดูได้หลังเข้าสู่ระบบเท่านั้น)
  const empIds = (await db.select({ e: payrollItems.employeeId }).from(payrollItems).where(eq(payrollItems.runId, id))).map((r) => r.e);
  const userOf = await userIdsOfEmployees(empIds);
  const empOf = new Map([...userOf].map(([emp, user]) => [user, emp]));
  await notify([...userOf.values()], (userId) => ({
    kind: "payslip",
    title: `สลิปเงินเดือน ${fmtMonth(run.year, run.month)} ออกแล้ว`,
    body: "แตะเพื่อดูสลิปของคุณ",
    href: `/payroll/${id}/slip/${empOf.get(userId)}`,
  }));
  redirect(withMsg(`/payroll/${id}`, { ok: "ปิดงวดแล้ว พนักงานดูสลิปได้" }));
}

export async function reopenRun(fd: FormData) {
  const u = await requireRole("admin");
  const id = Number(fd.get("id"));
  await db.update(payrollRuns).set({ status: "draft", finalizedAt: null }).where(eq(payrollRuns.id, id));
  await audit(u.id, "reopen", "payroll_run", id);
  redirect(withMsg(`/payroll/${id}`, { ok: "เปิดงวดให้แก้ไขได้อีกครั้ง" }));
}

export async function deleteRun(fd: FormData) {
  const u = await requireFinanceAll();
  const id = Number(fd.get("id"));
  const [run] = await db.select().from(payrollRuns).where(eq(payrollRuns.id, id));
  if (run?.status === "finalized") return fail(`/payroll/${id}`, "ลบงวดที่ปิดแล้วไม่ได้");
  await db.delete(payrollRuns).where(eq(payrollRuns.id, id));
  await audit(u.id, "delete", "payroll_run", id);
  redirect(withMsg("/payroll", { ok: "ลบงวดแล้ว" }));
}

/** บันทึกยอดยกมาภาษีทั้งตาราง (ช่องว่าง/ศูนย์ทั้งแถว = ลบยอดยกมาของคนนั้น) */
export async function saveOpenings(fd: FormData) {
  const { u, scope } = await requireFinanceEdit();
  const year = Number(fd.get("year"));
  const P = `/payroll/tax?year=${year}`;
  if (!(year >= 2000 && year <= 2100)) return fail(P, "ปีไม่ถูกต้อง");
  const ids = await filterFinanceScope(scope, fd.getAll("emp").map(Number).filter(Boolean));
  const num = (k: string) => {
    const v = String(fd.get(k) ?? "")
      .replace(/,/g, "")
      .trim();
    const n = v === "" ? 0 : Number(v);
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  };
  let saved = 0;
  for (const id of ids) {
    const income = num(`income_${id}`);
    const sso = num(`sso_${id}`);
    const tax = num(`tax_${id}`);
    if ([income, sso, tax].some(Number.isNaN)) return fail(P, "กรอกตัวเลขไม่ถูกต้อง");
    if (!income && !sso && !tax) {
      await db.delete(taxOpeningBalances).where(and(eq(taxOpeningBalances.employeeId, id), eq(taxOpeningBalances.year, year)));
      continue;
    }
    const values = { income: income.toFixed(2), sso: sso.toFixed(2), tax: tax.toFixed(2), updatedAt: new Date() };
    await db
      .insert(taxOpeningBalances)
      .values({ employeeId: id, year, ...values })
      .onConflictDoUpdate({ target: [taxOpeningBalances.employeeId, taxOpeningBalances.year], set: values });
    saved++;
  }
  await audit(u.id, "update", "tax_opening", year, { saved });
  redirect(withMsg(P, { ok: `บันทึกยอดยกมา ${saved} คนแล้ว — กด "คำนวณใหม่" ในงวดที่ยังไม่ปิด เพื่อให้ภาษีใช้ยอดนี้` }));
}

/** ตั้งค่า OT: ตัวหารค่าจ้างต่อชั่วโมง และช่วงเวลา/อัตราที่ให้พนักงานเลือก */
export async function saveOtSettings(fd: FormData) {
  const u = await requireFinanceAll();
  const P = "/payroll/settings";
  if (fd.get("reset") === "1") {
    await db.update(companySettings).set({ otOptions: null, otDivisorDays: 30, otHoursPerDay: "8", updatedAt: new Date() }).where(eq(companySettings.id, 1));
    await audit(u.id, "update", "ot_settings", 1, { reset: true });
    redirect(withMsg(P, { ok: "คืนค่าตามกฎหมายแล้ว (เงินเดือน ÷ 30 ÷ 8)" }));
  }
  const days = Number(fd.get("otDivisorDays"));
  const hours = Number(fd.get("otHoursPerDay"));
  if (!(Number.isInteger(days) && days >= 20 && days <= 31)) return fail(P, "จำนวนวันที่ใช้หารต้องอยู่ระหว่าง 20–31 วัน");
  if (!(hours >= 1 && hours <= 12)) return fail(P, "ชั่วโมงทำงานต่อวันต้องอยู่ระหว่าง 1–12 ชั่วโมง");
  const opts: OtOption[] = [];
  for (let i = 0; i < 10; i++) {
    const label = String(fd.get(`label_${i}`) ?? "").trim().slice(0, 80);
    const rateRaw = String(fd.get(`rate_${i}`) ?? "").trim();
    if (!label && !rateRaw) continue;
    const rate = Number(rateRaw);
    if (!label) return fail(P, `กรอกชื่อช่วงเวลา OT ของอัตรา ${rateRaw} เท่า`);
    if (!(rate > 0 && rate <= 10)) return fail(P, `อัตราของ "${label}" ต้องมากกว่า 0 และไม่เกิน 10 เท่า`);
    if (opts.some((o) => o.rate === normRate(rate))) return fail(P, `อัตรา ${rate} เท่า ซ้ำกัน — แต่ละช่วงต้องมีอัตราไม่ซ้ำ`);
    opts.push({ rate: normRate(rate), label, enabled: fd.get(`enabled_${i}`) === "on" });
  }
  if (!opts.some((o) => o.enabled)) return fail(P, "ต้องเปิดอย่างน้อย 1 ช่วงเวลา ให้พนักงานเลือกได้");
  const same = JSON.stringify(opts) === JSON.stringify(DEFAULT_OT_OPTIONS);
  await db
    .update(companySettings)
    .set({ otDivisorDays: days, otHoursPerDay: hours.toFixed(2), otOptions: same ? null : opts, updatedAt: new Date() })
    .where(eq(companySettings.id, 1));
  await audit(u.id, "update", "ot_settings", 1, { days, hours, opts });
  redirect(withMsg(P, { ok: "บันทึกการตั้งค่า OT แล้ว — งวดที่ยังไม่ปิดจะใช้ค่าใหม่เมื่อกด \"คำนวณใหม่\"" }));
}

/** บันทึกโบนัสทั้งตารางในงวดที่ยังไม่ปิด */
export async function saveBonuses(fd: FormData) {
  const { u, scope } = await requireFinanceEdit();
  const runId = Number(fd.get("runId"));
  const P = `/payroll/bonus?run=${runId}`;
  const note = String(fd.get("note") ?? "").trim().slice(0, 100) || "โบนัส";
  const ids = await filterFinanceScope(scope, fd.getAll("emp").map(Number).filter(Boolean));
  const list: Array<{ employeeId: number; amount: string; note: string }> = [];
  for (const id of ids) {
    const raw = String(fd.get(`bonus_${id}`) ?? "").replace(/,/g, "").trim();
    const n = raw === "" ? 0 : Number(raw);
    if (!(Number.isFinite(n) && n >= 0 && n < 10_000_000)) return fail(P, "กรอกจำนวนโบนัสไม่ถูกต้อง");
    list.push({ employeeId: id, amount: n.toFixed(2), note });
  }
  try {
    await setBonuses(runId, list);
  } catch (e) {
    return fail(P, (e as Error).message);
  }
  const paid = list.filter((b) => Number(b.amount) > 0);
  const total = paid.reduce((a, b) => a + Number(b.amount), 0);
  await audit(u.id, "update", "payroll_bonus", runId, { count: paid.length, total, note });
  redirect(withMsg(P, { ok: paid.length ? `บันทึกโบนัส ${paid.length} คน รวม ${total.toLocaleString("th-TH", { minimumFractionDigits: 2 })} บาท และคำนวณภาษีใหม่แล้ว` : "ล้างโบนัสในงวดนี้แล้ว" }));
}

/** ประกันสังคม + วันจ่ายเงินเดือน (ย้ายมาจาก ตั้งค่าองค์กร) */
export async function savePaySettings(fd: FormData) {
  const u = await requireFinanceAll();
  const P = "/payroll/settings";
  const num = (k: string) => Number(String(fd.get(k) ?? "").replace(/,/g, ""));
  const ssoRate = num("ssoRate");
  const ssoMinBase = num("ssoMinBase");
  const ssoMaxBase = num("ssoMaxBase");
  const payDay = num("payDay");
  const digits = (k: string) => String(fd.get(k) ?? "").replace(/\D/g, "");
  if (!(ssoRate >= 0 && ssoRate <= 20)) return fail(P, "อัตราเงินสมทบต้องอยู่ระหว่าง 0–20%");
  if (!(ssoMinBase >= 0 && ssoMaxBase >= 0)) return fail(P, "ฐานค่าจ้างต้องไม่ติดลบ");
  if (ssoMaxBase > 0 && ssoMinBase > ssoMaxBase) return fail(P, "ฐานค่าจ้างต่ำสุดต้องไม่มากกว่าฐานสูงสุด");
  if (!(Number.isInteger(payDay) && payDay >= 1 && payDay <= 31)) return fail(P, "วันที่จ่ายเงินเดือนต้องอยู่ระหว่าง 1–31");
  const values = {
    ssoRate: ssoRate.toFixed(2),
    ssoMinBase: ssoMinBase.toFixed(2),
    ssoMaxBase: ssoMaxBase.toFixed(2),
    payDay,
    ssoEmployerNo: digits("ssoEmployerNo") || null,
    ssoBranchNo: digits("ssoBranchNo").padStart(6, "0").slice(-6),
    updatedAt: new Date(),
  };
  await db.update(companySettings).set(values).where(eq(companySettings.id, 1));
  await audit(u.id, "update", "settings", 1, values);
  redirect(withMsg(P, { ok: "บันทึกประกันสังคมและการจ่ายเงินแล้ว — งวดที่ยังไม่ปิดจะใช้ค่าใหม่เมื่อกด \"คำนวณใหม่\"" }));
}

/** ทำเครื่องหมายว่าแจ้งประกันสังคมแล้ว (เข้า = สปส.1-03 · ออก = สปส.6-09) */
export async function markSsoFiled(fd: FormData) {
  const { u, scope } = await requireFinanceEdit();
  const id = Number(fd.get("employeeId"));
  if (!(await inFinanceScope(scope, id))) return fail("/payroll/sso", "แก้ได้เฉพาะพนักงานในสาขาของคุณ");
  const kind = fd.get("kind") === "out" ? "out" : "in";
  const undo = fd.get("undo") === "1";
  const value = undo ? null : bkkDateStr();
  await db
    .update(employees)
    .set(kind === "in" ? { ssoInFiledAt: value } : { ssoOutFiledAt: value })
    .where(eq(employees.id, id));
  await audit(u.id, undo ? "sso_unfile" : "sso_file", "employee", id, { kind });
  const back = String(fd.get("back") ?? "");
  const P = back.startsWith("/payroll/sso") ? back : "/payroll/sso";
  redirect(withMsg(P, { ok: undo ? "ยกเลิกสถานะแจ้งแล้ว" : kind === "in" ? "บันทึกว่าแจ้งขึ้นทะเบียนแล้ว" : "บันทึกว่าแจ้งออกแล้ว" }));
}

/** HR ตรวจ ล.ย.01: อนุมัติ → ตั้งค่าลดหย่อนเพิ่มเติมของพนักงาน · ไม่อนุมัติ → แจ้งพนักงาน */
export async function decideAllowance(fd: FormData) {
  const { u, scope } = await requireFinanceEdit();
  const id = Number(fd.get("claimId"));
  const year = Number(fd.get("year"));
  const P = `/payroll/tax?year=${year}#allowance`;
  const decision = fd.get("decision") === "rejected" ? "rejected" : "approved";
  const total = Number(String(fd.get("total") ?? "").replace(/,/g, ""));
  const hrNote = String(fd.get("hrNote") ?? "").trim().slice(0, 300) || null;
  if (decision === "approved" && !(Number.isFinite(total) && total >= 0 && total < 5_000_000)) return fail(P, "ยอดที่อนุมัติไม่ถูกต้อง");
  const [c] = await db.select().from(taxAllowanceClaims).where(eq(taxAllowanceClaims.id, id));
  if (!c) return fail(P, "ไม่พบแบบแจ้งค่าลดหย่อน");
  if (!(await inFinanceScope(scope, c.employeeId))) return fail(P, "ตรวจได้เฉพาะพนักงานในสาขาของคุณ");
  await db
    .update(taxAllowanceClaims)
    .set({ status: decision, hrNote, decidedBy: u.id, decidedAt: new Date(), ...(decision === "approved" ? { total: total.toFixed(2) } : {}) })
    .where(eq(taxAllowanceClaims.id, id));
  if (decision === "approved") await db.update(employees).set({ extraTaxAllowance: total.toFixed(2) }).where(eq(employees.id, c.employeeId));
  await audit(u.id, decision === "approved" ? "approve" : "reject", "tax_allowance", id, { total, hrNote });
  const uid = (await userIdsOfEmployees([c.employeeId])).get(c.employeeId);
  if (uid)
    await notify([uid], {
      kind: "request_decided",
      title: decision === "approved" ? `ฝ่ายบุคคลอนุมัติค่าลดหย่อนภาษี ปี ${year + 543} แล้ว` : `แบบแจ้งค่าลดหย่อนภาษี ปี ${year + 543} ไม่ผ่าน`,
      body:
        decision === "approved"
          ? `ยอด ${total.toLocaleString("th-TH", { minimumFractionDigits: 2 })} บาท/ปี${hrNote ? ` · ${hrNote}` : ""}`
          : (hrNote ?? "ดูรายละเอียดและส่งใหม่ได้"),
      href: `/payroll/allowance?year=${year}`,
    });
  redirect(withMsg(P, { ok: decision === "approved" ? "อนุมัติแล้ว — กด คำนวณใหม่ ในงวดที่ยังไม่ปิด ให้ภาษีใช้ยอดใหม่" : "บันทึกว่าไม่อนุมัติ และแจ้งพนักงานแล้ว" }));
}

/* ---------------------- OT / รายได้เพิ่ม รายบรรทัดในงวด ---------------------- */

type LineIn = { kind?: string; label?: string; otRate?: string | number | null; itemId?: number | null; unitPrice?: string | number; qty?: string | number; unit?: string };
const num = (v: unknown) => Number(String(v ?? "").replace(/,/g, "").trim() || 0);

/** บันทึกรายการ OT / รายได้เพิ่ม / รายหัก ของพนักงาน 1 คนในงวด แล้วคำนวณงวดใหม่ */
export async function savePayLines(fd: FormData) {
  const { u, scope } = await requireFinanceEdit();
  const runId = Number(fd.get("runId"));
  const employeeId = Number(fd.get("employeeId"));
  // กลับหน้าเดิมพร้อมตัวกรอง (ค้นหา / แผนก) ที่เปิดไว้
  const bq = new URLSearchParams(String(fd.get("back") ?? ""));
  const keep = new URLSearchParams(["q", "dept"].flatMap((k) => (bq.get(k) ? [[k, bq.get(k)!.slice(0, 100)]] : [])));
  const P = `/payroll/${runId}${keep.size ? `?${keep}` : ""}`;
  const [run] = await db.select().from(payrollRuns).where(eq(payrollRuns.id, runId));
  if (!run) return fail("/payroll", "ไม่พบงวดเงินเดือน");
  if (run.status === "finalized") return fail(P, "งวดนี้ปิดแล้ว แก้ไขไม่ได้");
  if (!(await inFinanceScope(scope, employeeId))) return fail(P, "แก้ได้เฉพาะพนักงานในสาขาของคุณ");
  const [item] = await db.select({ id: payrollItems.id }).from(payrollItems).where(and(eq(payrollItems.runId, runId), eq(payrollItems.employeeId, employeeId)));
  if (!item) return fail(P, "ไม่พบพนักงานในงวดนี้");
  const [[emp], settings] = await Promise.all([db.select({ payType: employees.payType, baseSalary: employees.baseSalary, otPrices: employees.otPrices, otDayHours: employees.otDayHours }).from(employees).where(eq(employees.id, employeeId)), getSettings()]);
  const dayHours = emp?.otDayHours && Number(emp.otDayHours) > 0 ? emp.otDayHours : settings.otHoursPerDay;

  let raw: LineIn[];
  try {
    raw = JSON.parse(String(fd.get("lines") || "[]"));
    if (!Array.isArray(raw) || raw.length > 40) throw new Error();
  } catch {
    return fail(P, "ข้อมูลรายการไม่ถูกต้อง");
  }
  const rows: Array<typeof payrollLines.$inferInsert> = [];
  for (const [i, l] of raw.entries()) {
    const kind = l.kind === "ot" ? "ot" : "income";
    const label = String(l.label ?? "").trim().slice(0, 100);
    const unit = (["h", "d", "time", "amount"] as const).find((x) => x === l.unit) ?? "h";
    const unitPrice = num(l.unitPrice);
    const qty = unit === "amount" ? 1 : num(l.qty);
    if (!label) return fail(P, `บรรทัดที่ ${i + 1}: ใส่ชื่อรายการ`);
    if (!(unitPrice >= 0 && unitPrice <= 1_000_000)) return fail(P, `"${label}": ราคาไม่ถูกต้อง`);
    if (!(qty >= 0 && qty <= 1000)) return fail(P, `"${label}": จำนวนไม่ถูกต้อง`);
    let otRate: string | null = null;
    if (kind === "ot") {
      const r = num(l.otRate);
      if (!(r > 0 && r <= 10)) return fail(P, `"${label}": อัตรา OT ไม่ถูกต้อง`);
      if (unit !== "h" && unit !== "d") return fail(P, `"${label}": OT ใส่เป็นชั่วโมงหรือวันเท่านั้น`);
      otRate = normRate(r);
    }
    const hoursPerDay = unit === "d" ? String(dayHours) : null;
    const amount = lineAmount({ unitPrice, qty, unit, hoursPerDay });
    if (amount.lte(0)) continue; // บรรทัดที่ยังไม่ใส่จำนวน ไม่บันทึก
    rows.push({
      runId,
      employeeId,
      kind,
      label,
      otRate,
      itemId: Number(l.itemId) || null,
      unitPrice: unitPrice.toFixed(2),
      qty: qty.toFixed(2),
      unit,
      hoursPerDay,
      amount: amount.toFixed(2),
      sort: i,
    });
  }
  const otherDeduction = num(fd.get("otherDeduction"));
  if (!(otherDeduction >= 0)) return fail(P, "รายหักไม่ถูกต้อง");
  const deductionNote = otherDeduction > 0 ? String(fd.get("otherDeductionNote") ?? "").trim().slice(0, 100) || null : null;
  const income = rows.filter((r) => r.kind === "income").reduce((a, r) => a + Number(r.amount), 0);

  // ราคา OT เฉพาะวัน (คำขอในแอปที่อนุมัติแล้ว) — ตรวจให้ผ่านก่อนเขียนข้อมูลใดๆ
  let input: unknown;
  try {
    input = JSON.parse(String(fd.get("otDays") || "[]"));
  } catch {
    return fail(P, "ข้อมูลราคา OT ไม่ถูกต้อง");
  }
  const plan = planOtDayPrices(await otDaysOfRun(run, [employeeId]), input, otPricer(emp, settings));
  if ("error" in plan) return fail(P, plan.error);
  await saveOtDayPrices(employeeId, plan.changes);
  for (const c of plan.changes) await audit(u.id, "ot_day_price", "request", c.id, { employeeId, date: c.date, from: c.from, to: c.to, note: c.note });

  await db.delete(payrollLines).where(and(eq(payrollLines.runId, runId), eq(payrollLines.employeeId, employeeId)));
  if (rows.length) await db.insert(payrollLines).values(rows);
  // รายได้อื่นเดิม (ช่องพิมพ์ยอด) ถูกแทนด้วยบรรทัด — ไม่มีบรรทัดรายได้ = 0
  await db
    .update(payrollItems)
    .set({ otherIncome: income.toFixed(2), otherIncomeNote: null, otherDeduction: otherDeduction.toFixed(2), otherDeductionNote: deductionNote })
    .where(eq(payrollItems.id, item.id));
  try {
    await calculateRun(runId);
  } catch (e) {
    return fail(P, (e as Error).message);
  }
  await audit(u.id, "adjust", "payroll_item", item.id, { lines: rows.map((r) => ({ label: r.label, qty: r.qty, unit: r.unit, price: r.unitPrice, amount: r.amount })), otherDeduction });
  redirect(withMsg(P, { ok: "บันทึกรายการแล้ว คำนวณภาษีและยอดสุทธิใหม่แล้ว" }));
}

/* ------------------------- รายการรายได้เพิ่ม (ตั้งค่า) ------------------------- */
const INCOME_P = "/payroll/settings#income";

export async function saveIncomeCategory(fd: FormData) {
  const u = await requireFinanceAll();
  const id = Number(fd.get("id")) || null;
  const name = String(fd.get("name") ?? "").trim().slice(0, 80);
  if (!name) return fail(INCOME_P, "ใส่ชื่อหมวดหมู่");
  if (id) await db.update(incomeCategories).set({ name }).where(eq(incomeCategories.id, id));
  else await db.insert(incomeCategories).values({ name });
  await audit(u.id, id ? "update" : "create", "income_category", id ?? undefined, { name });
  redirect(withMsg(INCOME_P, { ok: `บันทึกหมวด "${name}" แล้ว` }));
}

export async function deleteIncomeCategory(fd: FormData) {
  const u = await requireFinanceAll();
  const id = Number(fd.get("id"));
  await db.delete(incomeCategories).where(eq(incomeCategories.id, id));
  await audit(u.id, "delete", "income_category", id);
  redirect(withMsg(INCOME_P, { ok: "ลบหมวดหมู่แล้ว (รายการที่ใส่ในงวดก่อนหน้ายังอยู่ครบ)" }));
}

export async function saveIncomeItem(fd: FormData) {
  const u = await requireFinanceAll();
  const id = Number(fd.get("id")) || null;
  const categoryId = Number(fd.get("categoryId"));
  const name = String(fd.get("name") ?? "").trim().slice(0, 80);
  const unit = (["hour", "time", "day", "amount"] as const).find((x) => x === fd.get("unit")) ?? "hour";
  const price = num(fd.get("price"));
  if (!name) return fail(INCOME_P, "ใส่ชื่อรายการ");
  if (!(price >= 0 && price <= 1_000_000)) return fail(INCOME_P, "ราคาไม่ถูกต้อง");
  const v = { name, unit, price: price.toFixed(2), active: id ? fd.get("active") === "on" : true };
  if (id) await db.update(incomeItems).set(v).where(eq(incomeItems.id, id));
  else {
    if (!categoryId) return fail(INCOME_P, "เลือกหมวดหมู่");
    await db.insert(incomeItems).values({ ...v, categoryId });
  }
  await audit(u.id, id ? "update" : "create", "income_item", id ?? undefined, v);
  redirect(withMsg(INCOME_P, { ok: `บันทึก "${name}" แล้ว` }));
}

export async function deleteIncomeItem(fd: FormData) {
  const u = await requireFinanceAll();
  const id = Number(fd.get("id"));
  await db.delete(incomeItems).where(eq(incomeItems.id, id));
  await audit(u.id, "delete", "income_item", id);
  redirect(withMsg(INCOME_P, { ok: "ลบรายการแล้ว (รายการที่ใส่ในงวดก่อนหน้ายังอยู่ครบ)" }));
}
