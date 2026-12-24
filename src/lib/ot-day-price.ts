import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "@/db";
import { requests } from "@/db/schema";
import { normRate, type OtPricer } from "./ot";
import { fmtDate, monthRange } from "./time";
import { countsReal } from "./trial";

/** คำขอ OT ที่อนุมัติแล้วและนับในงวด ทีละวัน (เงื่อนไขเดียวกับ calculateRun) */
export async function otDaysOfRun(run: { year: number; month: number }, employeeIds: number[]) {
  if (!employeeIds.length) return [];
  const { start, end } = monthRange(run.year, run.month);
  return db
    .select({ id: requests.id, employeeId: requests.employeeId, date: requests.otDate, hours: requests.otHours, rate: requests.otRate, price: requests.otPrice, note: requests.otPriceNote, reason: requests.reason })
    .from(requests)
    .where(and(eq(requests.type, "ot"), eq(requests.status, "approved"), inArray(requests.employeeId, employeeIds), gte(requests.otDate, start), lte(requests.otDate, end), countsReal))
    .orderBy(asc(requests.otDate), asc(requests.id));
}
export type OtDayRow = Awaited<ReturnType<typeof otDaysOfRun>>[number];
export type OtDayChange = { id: number; date: string; price: string | null; note: string | null; from: string; to: string };

/**
 * ตรวจราคาเฉพาะวันที่ HR ส่งมา → รายการที่ต้องบันทึก (ยังไม่เขียนฐานข้อมูล)
 * เว้นว่าง หรือเท่ากับราคาปกติ = กลับไปใช้ราคาปกติ · แก้ราคาแล้วต้องมีเหตุผล
 */
export function planOtDayPrices(rows: OtDayRow[], input: unknown, pricer: OtPricer): { error: string } | { changes: OtDayChange[] } {
  if (!Array.isArray(input) || input.length > 100) return { error: "ข้อมูลราคา OT ไม่ถูกต้อง" };
  const byId = new Map(rows.map((r) => [r.id, r]));
  const changes = new Map<number, OtDayChange>();
  for (const x of input as Array<{ id?: unknown; price?: unknown; note?: unknown }>) {
    const r = byId.get(Number(x?.id));
    if (!r) return { error: "รายการ OT เปลี่ยนไปแล้ว เปิดหน้านี้ใหม่แล้วลองอีกครั้ง" };
    const day = fmtDate(r.date);
    const normal = pricer.price(normRate(r.rate ?? "1.5")).toFixed(2);
    const raw = String(x.price ?? "").replace(/,/g, "").trim();
    let price: string | null = null;
    if (raw !== "") {
      const n = Number(raw);
      if (!(n > 0 && n <= 100_000)) return { error: `OT วันที่ ${day}: ราคาต่อชั่วโมงไม่ถูกต้อง` };
      price = n.toFixed(2) === normal ? null : n.toFixed(2);
    }
    const note = price ? String(x.note ?? "").trim().slice(0, 200) : null;
    if (price && !note) return { error: `OT วันที่ ${day}: ใส่เหตุผลที่แก้ราคา` };
    if (price === r.price && note === r.note) continue;
    changes.set(r.id, { id: r.id, date: r.date ?? "", price, note, from: r.price ?? normal, to: price ?? normal });
  }
  return { changes: [...changes.values()] };
}

export async function saveOtDayPrices(employeeId: number, changes: OtDayChange[]) {
  for (const c of changes)
    await db
      .update(requests)
      .set({ otPrice: c.price, otPriceNote: c.note })
      .where(and(eq(requests.id, c.id), eq(requests.employeeId, employeeId), eq(requests.type, "ot"), eq(requests.status, "approved")));
}
