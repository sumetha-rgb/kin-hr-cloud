/**
 * รายการลดหย่อนตามแบบ ล.ย.01 (นอกจากส่วนตัว 60,000 และประกันสังคม ซึ่งระบบหักให้อัตโนมัติแล้ว)
 * เพดานตามประกาศกรมสรรพากรที่ใช้ทั่วไป — ตรวจกับประกาศของปีภาษีนั้นอีกครั้ง (HR แก้ยอดก่อนอนุมัติได้)
 * ใช้ได้ทั้งฝั่งหน้าเว็บและเซิร์ฟเวอร์ (ไม่มีการเรียกฐานข้อมูล)
 */
export type AllowanceItem = {
  key: string;
  label: string;
  hint?: string;
  /** count = กรอกจำนวนคน × amount · flag = ติ๊กได้ amount · baht = กรอกจำนวนเงิน */
  unit: "count" | "flag" | "baht";
  amount?: number;
  maxCount?: number;
  cap?: number;
  /** เพดานเป็น % ของเงินได้ทั้งปี */
  pct?: number;
  group?: "insurance" | "retire";
};

export const ALLOWANCE_ITEMS: AllowanceItem[] = [
  { key: "spouse", label: "คู่สมรสที่ไม่มีเงินได้", unit: "flag", amount: 60_000 },
  { key: "child", label: "บุตร", hint: "คนละ 30,000", unit: "count", amount: 30_000, maxCount: 10 },
  { key: "child2018", label: "บุตรคนที่ 2 ขึ้นไป ที่เกิดตั้งแต่ปี 2561", hint: "คนละ 60,000 (ไม่ต้องนับซ้ำในช่องบุตร)", unit: "count", amount: 60_000, maxCount: 10 },
  { key: "parent", label: "บิดามารดา (ของตนเองและคู่สมรส)", hint: "อายุ 60 ปีขึ้นไป รายได้ไม่เกิน 30,000/ปี · คนละ 30,000", unit: "count", amount: 30_000, maxCount: 4 },
  { key: "disabled", label: "อุปการะเลี้ยงดูคนพิการหรือทุพพลภาพ", hint: "คนละ 60,000", unit: "count", amount: 60_000, maxCount: 10 },
  { key: "maternity", label: "ค่าฝากครรภ์และคลอดบุตร", unit: "baht", cap: 60_000 },
  { key: "lifeIns", label: "เบี้ยประกันชีวิต", hint: "รวมกับประกันสุขภาพไม่เกิน 100,000", unit: "baht", cap: 100_000, group: "insurance" },
  { key: "healthIns", label: "เบี้ยประกันสุขภาพตนเอง", unit: "baht", cap: 25_000, group: "insurance" },
  { key: "parentHealth", label: "เบี้ยประกันสุขภาพบิดามารดา", unit: "baht", cap: 15_000 },
  { key: "pension", label: "เบี้ยประกันชีวิตแบบบำนาญ", hint: "15% ของเงินได้ ไม่เกิน 200,000", unit: "baht", pct: 15, cap: 200_000, group: "retire" },
  { key: "pvd", label: "กองทุนสำรองเลี้ยงชีพ (PVD)", hint: "15% ของเงินได้", unit: "baht", pct: 15, cap: 500_000, group: "retire" },
  { key: "rmf", label: "กองทุน RMF", hint: "30% ของเงินได้", unit: "baht", pct: 30, cap: 500_000, group: "retire" },
  { key: "thaiesg", label: "กองทุน ThaiESG", hint: "30% ของเงินได้ ไม่เกิน 300,000", unit: "baht", pct: 30, cap: 300_000 },
  { key: "homeLoan", label: "ดอกเบี้ยเงินกู้ยืมเพื่อซื้อที่อยู่อาศัย", unit: "baht", cap: 100_000 },
  { key: "donation", label: "เงินบริจาค", hint: "ทั่วไปไม่เกิน 10% ของเงินได้หลังหักลดหย่อน", unit: "baht", pct: 10 },
  { key: "other", label: "อื่น ๆ (ระบุในหมายเหตุ)", unit: "baht" },
];

/** กลุ่มที่มีเพดานรวม */
const GROUP_CAP = { insurance: 100_000, retire: 500_000 };

/** คำนวณยอดลดหย่อนแต่ละรายการหลังใช้เพดาน และยอดรวม */
export function computeAllowance(values: Record<string, number>, annualIncome: number) {
  const lines: Array<{ key: string; label: string; claimed: number; allowed: number }> = [];
  const groupUsed: Record<string, number> = { insurance: 0, retire: 0 };
  for (const it of ALLOWANCE_ITEMS) {
    const raw = Math.max(Number(values[it.key]) || 0, 0);
    if (!raw) continue;
    let claimed = it.unit === "count" ? Math.min(Math.floor(raw), it.maxCount ?? 99) * (it.amount ?? 0) : it.unit === "flag" ? (it.amount ?? 0) : raw;
    let allowed = claimed;
    if (it.cap) allowed = Math.min(allowed, it.cap);
    if (it.pct && annualIncome > 0) allowed = Math.min(allowed, (annualIncome * it.pct) / 100);
    if (it.group) {
      const left = GROUP_CAP[it.group] - groupUsed[it.group];
      allowed = Math.max(Math.min(allowed, left), 0);
      groupUsed[it.group] += allowed;
    }
    allowed = Math.round(allowed * 100) / 100;
    claimed = Math.round(claimed * 100) / 100;
    lines.push({ key: it.key, label: it.label, claimed, allowed });
  }
  return { lines, total: Math.round(lines.reduce((a, l) => a + l.allowed, 0) * 100) / 100 };
}

export const CLAIM_STATUS: Record<string, { label: string; tone: "amber" | "green" | "red" }> = {
  pending: { label: "รอฝ่ายบุคคลตรวจ", tone: "amber" },
  approved: { label: "อนุมัติแล้ว", tone: "green" },
  rejected: { label: "ไม่อนุมัติ", tone: "red" },
};
