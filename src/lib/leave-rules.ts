import { HOLIDAY_LEGAL_MIN, PH_CODE } from "./holiday-rules";

export type LeaveRule = { mode: "default" | "unlimited" | "calendar" } | { mode: "custom"; days: number };
export type LeaveBalance = {
  id: number; name: string; code: string;
  base: number | null; rule: LeaveRule; used: number; pending: number;
};

export function readRule(code: string, days: string | null | undefined): LeaveRule {
  if (days === undefined) return { mode: "default" };
  if (days === null) return { mode: code === PH_CODE ? "calendar" : "unlimited" };
  return { mode: "custom", days: Number(days) };
}

// null means unlimited for ordinary leave and company calendar for PH. Zero is an explicit denial.
export function balanceFor(b: LeaveBalance, rule = b.rule) {
  const quota = rule.mode === "default" ? b.base : rule.mode === "custom" ? rule.days : null;
  const reserved = b.used + b.pending;
  const remaining = quota === null ? null : Math.max(0, quota - reserved);
  return { quota, remaining, reserved, calendar: b.code === PH_CODE && quota === null };
}

export function ruleError(b: LeaveBalance, rule: LeaveRule) {
  const ph = b.code === PH_CODE;
  if (ph ? rule.mode === "unlimited" : rule.mode === "calendar") return "รูปแบบสิทธิ์ไม่ตรงกับประเภทการลา";
  if (rule.mode === "custom") {
    const n = rule.days;
    if (ph && (!Number.isInteger(n) || n < HOLIDAY_LEGAL_MIN || n > 366)) return `กำหนดจำนวนเต็ม ${HOLIDAY_LEGAL_MIN}–366 วัน`;
    if (!Number.isInteger(n * 2) || n < 0 || n > 366) return "กรอก 0–366 วัน เพิ่มทีละ 0.5 วัน";
  }
  const { quota, reserved, calendar } = balanceFor(b, rule);
  if ((calendar ? 0 : quota ?? Infinity) < reserved) return `ใช้ไปและรออนุมัติรวม ${reserved} วันแล้ว`;
  return null;
}

export function ruleText(rule: LeaveRule, ph: boolean) {
  if (rule.mode === "default") return ph ? "ตามค่าพนักงาน/แผนก" : "ตามองค์กร";
  if (rule.mode === "calendar") return "ตามปฏิทิน";
  if (rule.mode !== "custom") return "ไม่จำกัด";
  return rule.days ? `${rule.days} วัน` : "ไม่มีสิทธิ์";
}

export function sameRule(a: LeaveRule, b: LeaveRule) {
  return a.mode === b.mode && (a.mode !== "custom" || (b.mode === "custom" && a.days === b.days));
}

export function requestError(b: LeaveBalance, days: number) {
  const { quota, remaining, calendar } = balanceFor(b);
  if (calendar) return "คุณหยุดตามปฏิทินบริษัท ไม่ต้องยื่นใช้สิทธิ์วันหยุดนักขัตฤกษ์";
  if (quota === 0) return `ไม่มีสิทธิ์${b.name}ในปีที่เลือก กรุณาติดต่อ HR`;
  if (remaining !== null && days > remaining)
    return `สิทธิ์${b.name}เหลือ ${remaining} วัน (ขอ ${days} วัน)${b.pending ? ` · รออนุมัติ ${b.pending} วัน` : ""}`;
  return null;
}
