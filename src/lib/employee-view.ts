import type { getSettings } from "./payroll-run";

/**
 * ตัวเลขที่พนักงานเห็นของตัวเอง — เปิด/ปิดได้ที่ ดูแลระบบ → ตั้งค่าระบบ → สิ่งที่พนักงานเห็น
 * เก็บใน company_settings.employee_view · ไม่มีค่า = ใช้ค่าเริ่มต้น (def)
 */
export const EMPLOYEE_VIEW = [
  { key: "slipTotals", def: false, label: "ยอดเงินในหน้ารวมสลิป", hint: "ปิด = ต้องกดเข้าสลิปก่อนจึงเห็นยอด กันคนข้าง ๆ มองเห็น" },
  { key: "otRate", def: false, label: "ตัวคูณและราคา OT ในสลิป", hint: "ปิด = เห็นจำนวนชั่วโมงกับยอดเงิน OT · ผู้มีสิทธิ์ดูเงินเดือนยังเห็นครบ" },
  { key: "maternity", def: false, label: "ลาคลอด ในการ์ดสิทธิ์การลาของทุกคน", hint: "ปิด = แสดงเฉพาะคนที่ใช้หรือยื่นไว้ · ทุกคนยังเลือกได้ตอนยื่นลา" },
  { key: "leaveBalance", def: true, label: "การ์ดสิทธิ์การลา (วันลาคงเหลือ)", hint: "ในหน้า ลา / OT / แก้เวลา" },
  { key: "taxCert", def: false, label: "หนังสือรับรองภาษี (50 ทวิ)", hint: "เปิดเมื่อตรวจยอดทั้งปีครบแล้ว · พนักงานเห็นเฉพาะปีที่จบแล้ว" },
  { key: "lateMinutes", def: true, label: "จำนวนนาทีที่มาสาย", hint: "ในหน้าเวลาทำงานของฉัน · ปิด = เห็นแค่ว่าสายวันไหน" },
] as const;

export type EmployeeViewKey = (typeof EMPLOYEE_VIEW)[number]["key"];
export type EmployeeView = Record<EmployeeViewKey, boolean>;

export const employeeView = (s: Pick<Awaited<ReturnType<typeof getSettings>>, "employeeView">) =>
  Object.fromEntries(EMPLOYEE_VIEW.map((v) => [v.key, s.employeeView?.[v.key] ?? v.def])) as EmployeeView;
