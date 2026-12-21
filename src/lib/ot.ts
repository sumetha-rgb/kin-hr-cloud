import Decimal from "decimal.js";

export type OtOption = { rate: string; label: string; enabled: boolean };

/** ค่าเริ่มต้นตามพ.ร.บ.คุ้มครองแรงงาน (ใช้เมื่อ HR ยังไม่ได้ตั้งค่า) */
export const DEFAULT_OT_OPTIONS: OtOption[] = [
  { rate: "1.5", label: "หลังเลิกงาน ในวันทำงานปกติ", enabled: true },
  { rate: "1.0", label: "มาทำงานในวันหยุด — พนักงานรายเดือน", enabled: true },
  { rate: "2.0", label: "มาทำงานในวันหยุด — พนักงานรายวัน", enabled: true },
  { rate: "3.0", label: "ทำเกินเวลาในวันหยุด", enabled: true },
];

export type OtSettings = { otDivisorDays: number; otHoursPerDay: string | number; otOptions: OtOption[] | null };

export const otOptionsOf = (s: Pick<OtSettings, "otOptions">) => (s.otOptions?.length ? s.otOptions : DEFAULT_OT_OPTIONS);

/** อัตรา 1 ตำแหน่งทศนิยม ("1.50" → "1.5") ให้เทียบกับค่าในคำขอได้ */
export const normRate = (r: string | number) => new Decimal(r).toFixed(1);

/** ค่าจ้างต่อชั่วโมงที่ใช้คิด OT */
export function hourlyRate(payType: "monthly" | "daily", baseSalary: Decimal.Value, s: Pick<OtSettings, "otDivisorDays" | "otHoursPerDay">) {
  const hours = new Decimal(s.otHoursPerDay || 8);
  const base = new Decimal(baseSalary || 0);
  return payType === "monthly" ? base.div(s.otDivisorDays || 30).div(hours) : base.div(hours);
}

/** ราคา OT ของคนหนึ่งคน: ราคาเฉพาะคน (ถ้าตั้งไว้) หรือ ค่าจ้างต่อชม. × อัตรา */
export type OtPricer = { hourly: Decimal; dayHours: Decimal; custom: Record<string, string>; price: (rate: Decimal.Value) => Decimal; isCustom: (rate: Decimal.Value) => boolean };

export function otPricer(
  e: { payType: "monthly" | "daily"; baseSalary: Decimal.Value; otPrices?: Record<string, string> | null; otDayHours?: Decimal.Value | null },
  s: Pick<OtSettings, "otDivisorDays" | "otHoursPerDay">,
): OtPricer {
  const hourly = hourlyRate(e.payType, e.baseSalary, s);
  const custom: Record<string, string> = {};
  for (const [k, v] of Object.entries(e.otPrices ?? {})) if (v !== "" && Number(v) > 0) custom[normRate(k)] = v;
  const isCustom = (rate: Decimal.Value) => normRate(rate as string) in custom;
  return {
    hourly,
    dayHours: new Decimal(e.otDayHours && Number(e.otDayHours) > 0 ? e.otDayHours : s.otHoursPerDay || 8),
    custom,
    isCustom,
    // ราคาตั้งเอง = ตามที่ตั้ง · ไม่ได้ตั้ง = ค่าจ้าง/ชม. × อัตรา (ไม่ปัด ให้ยอดเท่าเดิมกับวิธีคิดเดิม)
    price: (rate) => (isCustom(rate) ? new Decimal(custom[normRate(rate as string)]) : hourly.mul(rate)),
  };
}

/**
 * ค่า OT แยกตามอัตรา (ปัดทีละอัตรา ยอดรวม = ผลรวมบรรทัด)
 * pricing = ค่าจ้างต่อชั่วโมง (คิดแบบเดิม) หรือ OtPricer (ใช้ราคาเฉพาะคน)
 * extra = OT ที่ HR ใส่เองในงวด (คิดเงินไว้แล้ว) — รวมเข้าอัตราเดียวกัน
 */
export function otLinesAmount(
  pricing: Decimal | OtPricer,
  lines: Array<{ rate: Decimal.Value; hours: Decimal.Value }>,
  extra: Array<{ rate: Decimal.Value; hours: Decimal.Value; amount: Decimal.Value }> = [],
) {
  const price = (r: string) => (pricing instanceof Decimal ? pricing.mul(r) : pricing.price(r));
  const byRate = new Map<string, Decimal>();
  for (const l of lines) byRate.set(normRate(l.rate as string), (byRate.get(normRate(l.rate as string)) ?? new Decimal(0)).plus(l.hours));
  const rows = new Map<string, { hours: Decimal; amount: Decimal }>();
  for (const [rate, hours] of byRate) if (hours.gt(0)) rows.set(rate, { hours, amount: price(rate).mul(hours).toDecimalPlaces(2, Decimal.ROUND_HALF_UP) });
  for (const x of extra) {
    const rate = normRate(x.rate as string);
    const cur = rows.get(rate) ?? { hours: new Decimal(0), amount: new Decimal(0) };
    rows.set(rate, { hours: cur.hours.plus(x.hours), amount: cur.amount.plus(x.amount) });
  }
  const detail = [...rows]
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([rate, v]) => ({ rate, hours: v.hours.toFixed(2), amount: v.amount.toFixed(2) }));
  const total = detail.reduce((a, d) => a.plus(d.amount), new Decimal(0));
  return { detail, total };
}

/** เงินของ 1 บรรทัดในงวด: ราคา × จำนวน (× ชม./วัน ถ้าใส่เป็นวัน) · ยอดเงิน = ราคา */
export function lineAmount(l: { unitPrice: Decimal.Value; qty: Decimal.Value; unit: string; hoursPerDay?: Decimal.Value | null }) {
  const p = new Decimal(l.unitPrice || 0);
  if (l.unit === "amount") return p.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const q = new Decimal(l.qty || 0).mul(l.unit === "d" ? new Decimal(l.hoursPerDay || 8) : 1);
  return p.mul(q).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** ชั่วโมง OT ของบรรทัด (ใส่เป็นวัน → แปลงเป็นชั่วโมง) */
export const lineHours = (l: { qty: Decimal.Value; unit: string; hoursPerDay?: Decimal.Value | null }) =>
  new Decimal(l.qty || 0).mul(l.unit === "d" ? new Decimal(l.hoursPerDay || 8) : 1);

/** วันที่ทำ OT: work = วันทำงานตามกะ/ตารางเวร · off = วันหยุด (ไม่มีเวร หรือวันหยุดบริษัท) */
export type OtDayKind = "work" | "off";

/**
 * แบ่งชั่วโมง OT เป็นอัตราตามพ.ร.บ.คุ้มครองแรงงาน (ม.61–63) — พนักงานกรอกแค่จำนวนชั่วโมง
 * วันทำงาน: ทั้งหมด 1.5 เท่า
 * วันหยุด: ไม่เกินชั่วโมงทำงานปกติ/วัน = 1 เท่า (รายเดือน) หรือ 2 เท่า (รายวัน) · ส่วนที่เกิน = 3 เท่า
 */
export function otSplit(kind: OtDayKind, hours: number, payType: "monthly" | "daily", dayHours: number): Array<{ rate: string; hours: number }> {
  if (!(hours > 0)) return [];
  if (kind === "work") return [{ rate: "1.5", hours }];
  const normal = Math.min(hours, dayHours > 0 ? dayHours : 8);
  const lines = [{ rate: payType === "daily" ? "2.0" : "1.0", hours: normal }];
  if (hours > normal) lines.push({ rate: "3.0", hours: Math.round((hours - normal) * 100) / 100 });
  return lines;
}

export const OT_RATE_TEXT: Record<string, string> = {
  "1.5": "หลังเลิกงานในวันทำงาน",
  "1.0": "ทำงานในวันหยุด (รายเดือน)",
  "2.0": "ทำงานในวันหยุด (รายวัน)",
  "3.0": "ทำเกินเวลาในวันหยุด",
};
