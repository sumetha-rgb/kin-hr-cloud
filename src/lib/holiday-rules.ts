import { DEFAULT_SHIFT, type ShiftLike } from "./attendance";

/** สิทธิ์วันหยุดนักขัตฤกษ์ (ไม่มี db — ใช้ได้ทั้งฝั่ง server และหน้าจอ)
 *  "cal"   = หยุดตามปฏิทินบริษัท — วันในรายการวันหยุดเป็นวันหยุดอัตโนมัติ
 *  "quota" = ได้สิทธิ์ N ครั้ง/ปี เลือกวันเอง — ยื่นขอแบบการลา (ประเภท PH) หัวหน้าอนุมัติ · วันหยุดบริษัทไม่หยุดอัตโนมัติ */
export type HolidayMode = "cal" | "quota";

/** วันหยุดที่ใช้จริงอาจต่างกันในรายงานที่คร่อมปี */
export function calendarApplies(date: string, fallback: HolidayMode, annual?: Map<number, number | null>) {
  const days = annual?.get(Number(date.slice(0, 4)));
  return days === undefined ? fallback === "cal" : days === null;
}
/** รหัสประเภทการลา "ใช้สิทธิ์วันหยุดนักขัตฤกษ์" */
export const PH_CODE = "PH";
/** ค่าเริ่มต้นเมื่อตั้งแบบได้สิทธิ์ตามจำนวนแต่ไม่ได้ระบุ */
export const HOLIDAY_DEFAULT_QUOTA = 13;
/** กฎหมายกำหนดวันหยุดตามประเพณีไม่น้อยกว่า 13 วัน/ปี (รวมวันแรงงาน) */
export const HOLIDAY_LEGAL_MIN = 13;

export const HOLIDAY_MODE_LABEL: Record<HolidayMode, string> = { cal: "หยุดตามปฏิทินบริษัท", quota: "ได้สิทธิ์ตามจำนวน เลือกวันเอง" };

type EmpHol = { holidayMode: string | null; holidayQuota: number | null; startDate: string };
type DeptHol = { holidayMode: string; holidayQuota: number | null } | null | undefined;

export function holidayModeOf(e: { holidayMode: string | null }, dept: DeptHol): HolidayMode {
  return (e.holidayMode ?? dept?.holidayMode) === "quota" ? "quota" : "cal";
}

/** สิทธิ์ของคนนี้ในปี (ค.ศ.) — คนเริ่มงานกลางปีได้ตามสัดส่วนเดือนที่เหลือ เช่น 10 ครั้ง เริ่ม ก.ค. → 10 × 6/12 = 5 */
export function effectiveHoliday(e: EmpHol, dept: DeptHol, year: number) {
  const mode = holidayModeOf(e, dept);
  const source: "person" | "dept" = e.holidayMode ? "person" : "dept";
  if (mode === "cal") return { mode, source, full: 0, quota: 0, prorated: false };
  const full = (e.holidayMode === "quota" ? e.holidayQuota : dept?.holidayQuota) ?? HOLIDAY_DEFAULT_QUOTA;
  const sy = Number(e.startDate.slice(0, 4));
  if (sy > year) return { mode, source, full, quota: 0, prorated: true };
  if (sy < year) return { mode, source, full, quota: full, prorated: false };
  const months = 12 - Number(e.startDate.slice(5, 7)) + 1;
  return { mode, source, full, quota: Math.round((full * months) / 12), prorated: months < 12 };
}

/** กะของคนนี้ โดยใช้วันทำงานต่อสัปดาห์เฉพาะคน (ถ้า HR ตั้งไว้) แทนวันทำงานของกะ */
export function withWorkDays(shift: ShiftLike | null, workDays: string | null | undefined): ShiftLike | null {
  if (!workDays) return shift;
  return { ...(shift ?? DEFAULT_SHIFT), workDays };
}
