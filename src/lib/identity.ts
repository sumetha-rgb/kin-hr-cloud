/** เลขยืนยันตัวตนของพนักงาน: คนไทยใช้เลขบัตรประชาชน 13 หลัก · ชาวต่างชาติใช้เลขพาสปอร์ต (เก็บช่องเดียวกัน employees.national_id) */

/** สัญชาติที่เลือกได้ในหน้าสมัคร — บันทึกเป็นภาษาไทยเสมอ · ชาติอื่นพิมพ์เองได้ */
export const NATIONALITIES: Array<[th: string, en: string]> = [
  ["เมียนมา", "Myanmar"],
  ["ลาว", "Laos"],
  ["กัมพูชา", "Cambodia"],
  ["เวียดนาม", "Vietnam"],
  ["ฟิลิปปินส์", "Philippines"],
  ["อินโดนีเซีย", "Indonesia"],
  ["มาเลเซีย", "Malaysia"],
  ["สิงคโปร์", "Singapore"],
  ["อินเดีย", "India"],
  ["เนปาล", "Nepal"],
  ["จีน", "China"],
  ["ไต้หวัน", "Taiwan"],
  ["ญี่ปุ่น", "Japan"],
  ["เกาหลีใต้", "South Korea"],
];

/** พาสปอร์ต: ตัวอักษรอังกฤษกับตัวเลข ตัวพิมพ์ใหญ่ ไม่มีขีดหรือเว้นวรรค */
export const cleanPassport = (s: string) =>
  s
    .replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0x0e50))
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "");

/** เลขนี้เป็นพาสปอร์ตไหม: 13 หลักล้วน = เลขบัตร · มีตัวอักษร หรือระบุสัญชาติอื่นไว้ = พาสปอร์ต */
export function isPassport(id: string | null | undefined, nationality?: string | null) {
  if (!id || /^\d{13}$/.test(id)) return false;
  return /[A-Za-z]/.test(id) || (!!nationality && nationality !== "ไทย");
}
