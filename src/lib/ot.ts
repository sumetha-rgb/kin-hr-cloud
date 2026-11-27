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

/** ค่า OT ของแต่ละอัตรา (ปัดทีละบรรทัด ยอดรวม = ผลรวมบรรทัด) */
export function otLinesAmount(hourly: Decimal, lines: Array<{ rate: Decimal.Value; hours: Decimal.Value }>) {
  const byRate = new Map<string, Decimal>();
  for (const l of lines) byRate.set(normRate(l.rate as string), (byRate.get(normRate(l.rate as string)) ?? new Decimal(0)).plus(l.hours));
  const detail = [...byRate]
    .filter(([, h]) => h.gt(0))
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([rate, hours]) => ({ rate, hours: hours.toFixed(2), amount: hourly.mul(hours).mul(rate).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2) }));
  const total = detail.reduce((a, d) => a.plus(d.amount), new Decimal(0));
  return { detail, total };
}
