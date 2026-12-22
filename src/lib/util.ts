import Decimal from "decimal.js";

const moneyFmt = new Intl.NumberFormat("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function fmtMoney(v: string | number | Decimal | null | undefined): string {
  if (v === null || v === undefined || v === "") return "-";
  return moneyFmt.format(Number(v instanceof Decimal ? v.toString() : v));
}

export function cn(...c: Array<string | false | null | undefined>): string {
  return c.filter(Boolean).join(" ");
}

export function fullName(e: { prefix?: string | null; firstName: string; lastName: string }): string {
  return `${e.prefix ?? ""}${e.firstName} ${e.lastName}`.trim();
}

/** ชื่อเต็มในตารางเวร: ชื่อ นามสกุล (ชื่อเล่น) */
export function rosterName(e: { firstName: string; lastName: string; nickname?: string | null }): string {
  return `${e.firstName} ${e.lastName}${e.nickname ? ` (${e.nickname})` : ""}`.trim();
}

/** สร้าง URL พร้อมข้อความแจ้งผล ใช้กับ redirect() หลัง server action */
/** tone "off" = แถบแจ้งผลสีส้ม (ระงับ / ปิดใช้งาน) แยกจากสีเขียวของการบันทึก/เปิดใช้งาน */
export function withMsg(path: string, msg: { ok?: string; error?: string; tone?: "off" }): string {
  // เก็บ #anchor ไว้ท้าย URL (เช่น /personnel/5#licenses)
  const [noHash, hash] = path.split("#");
  const [base, qs] = noHash.split("?");
  const p = new URLSearchParams(qs);
  p.delete("ok");
  p.delete("error");
  p.delete("tone");
  if (msg.ok) p.set("ok", msg.ok);
  if (msg.ok && msg.tone) p.set("tone", msg.tone);
  if (msg.error) p.set("error", msg.error);
  const s = p.toString();
  return (s ? `${base}?${s}` : base) + (hash ? `#${hash}` : "");
}

export const ROLE_LABEL = { admin: "ผู้ดูแลระบบ", hr: "HR", manager: "หัวหน้างาน", employee: "พนักงาน" } as const;
export const STATUS_LABEL = { probation: "ทดลองงาน", active: "พนักงานประจำ", resigned: "ลาออก" } as const;
// คำเรียกมาตรฐาน: ใบลา · ขอ OT (ขอหลังทำแล้ว) · ขอแก้เวลา — ใช้คำเดียวกันทั้งเมนู ปุ่ม แท็บ และแจ้งเตือน
export const REQUEST_TYPE_LABEL = { leave: "ใบลา", ot: "ขอ OT", time_correction: "ขอแก้เวลา" } as const;
// สถานะเขียนเป็นผลที่เกิดแล้ว (ไม่ให้อ่านเหมือนปุ่ม)
export const REQUEST_STATUS_LABEL = { pending: "รออนุมัติ", approved: "อนุมัติแล้ว", rejected: "ไม่อนุมัติ", cancelled: "ยกเลิกแล้ว" } as const;
