import { cleanPassport } from "./identity";

/** ตรวจข้อมูลหน้าสมัครใช้งาน — ใช้ชุดเดียวกันทั้งบนหน้าจอ (บอกทันทีที่กด) และเซิร์ฟเวอร์ (ตรวจซ้ำก่อนบันทึก)
 *  ทุกข้อความมี 2 ภาษา: กดเปลี่ยนภาษาแล้วข้อความที่ขึ้นอยู่เปลี่ยนตาม */
export type Lang = "th" | "en";
export type Msg = { th: string; en: string };
export type SignupProblem = { field?: string; msg: Msg };

/** จำภาษาที่เลือกในหน้าสมัคร (หน้าสมัครสำเร็จแสดงภาษาเดียวกัน) */
export const LANG_COOKIE = "kin_signup_lang";

const m = (th: string, en: string): Msg => ({ th, en });

/** เลขบัตรประชาชน 13 หลัก (หลักสุดท้ายเป็นเลขตรวจสอบ) — คืนข้อความบอกว่าผิดตรงไหน */
export function nationalIdProblem(raw: string): Msg | null {
  const id = raw.replace(/\D/g, "");
  if (!id) return m("กรอกเลขบัตรประชาชน 13 หลัก", "Enter your 13-digit Thai ID number");
  if (id.length !== 13) return m(`เลขบัตรประชาชนต้องมี 13 หลัก — ตอนนี้กรอก ${id.length} หลัก`, `The Thai ID number must have 13 digits. You entered ${id.length}`);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(id[i]) * (13 - i);
  if ((11 - (sum % 11)) % 10 !== Number(id[12])) return m("เลขบัตรประชาชนไม่ถูกต้อง — น่าจะพิมพ์ผิดหรือสลับตัวเลข ตรวจกับบัตรอีกครั้ง", "This Thai ID number is not valid. Check it against your card");
  return null;
}

export function passportProblem(raw: string): Msg | null {
  const id = cleanPassport(raw);
  if (!id) return m("กรอกเลขพาสปอร์ต", "Enter your passport number");
  if (/^\d{13}$/.test(id)) return m("เลข 13 หลักเป็นเลขบัตรประชาชน — เลือก บัตรประชาชน ด้านบน", "A 13-digit number is a Thai ID number. Choose Thai ID card above");
  if (id.length < 5 || id.length > 15) return m("เลขพาสปอร์ตไม่ถูกต้อง ตรวจกับเล่มอีกครั้ง", "This passport number is not valid. Check it against your passport");
  return null;
}

export const cleanPhone = (s: string) => s.replace(/[^\d+]/g, "");

/** ปัญหาแรกที่เจอ เรียงตามลำดับช่องบนหน้าจอ · null = ผ่าน */
export function checkSignup(v: Record<string, string | undefined>, password: string, password2: string): SignupProblem | null {
  const t = (k: string) => (v[k] ?? "").trim();
  const p = (field: string, th: string, en: string): SignupProblem => ({ field, msg: { th, en } });
  if (!t("departmentId")) return p("departmentId", "เลือกแผนก", "Choose your department");
  if (!t("positionId")) return p("positionId", "เลือกตำแหน่งของคุณ", "Choose your position");
  if (!t("branchId")) return p("branchId", "เลือกสาขาที่ทำงาน", "Choose your branch");
  if (!t("firstName")) return p("firstName", "กรอกชื่อ", "Enter your first name");
  if (!t("lastName")) return p("lastName", "กรอกนามสกุล", "Enter your last name");
  if (!t("nickname")) return p("nickname", "กรอกชื่อเล่น", "Enter your nickname");
  if (t("birthDate") && !/^\d{4}-\d{2}-\d{2}$/.test(t("birthDate"))) return p("birthDate", "วันเกิดไม่ถูกต้อง", "The date of birth is not valid");
  const passport = t("docType") === "passport";
  const id = passport ? passportProblem(t("nationalId")) : nationalIdProblem(t("nationalId"));
  if (id) return { field: "nationalId", msg: id };
  if (passport && !t("nationality")) return p("nationality", "เลือกสัญชาติ", "Choose your nationality");
  if (passport && t("nationality") === "other" && !t("nationalityOther")) return p("nationalityOther", "พิมพ์สัญชาติ", "Type your nationality");
  if (cleanPhone(t("phone")).length < 9) return t("phone") ? p("phone", "เบอร์โทรไม่ครบ ตรวจอีกครั้ง", "The phone number is too short. Check it again") : p("phone", "กรอกเบอร์โทร", "Enter your phone number");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t("email")))
    return t("email") ? p("email", "อีเมลไม่ถูกต้อง เช่น name@gmail.com", "The email is not valid. Example: name@gmail.com") : p("email", "กรอกอีเมล (ใช้เข้า KIN Care ด้วย)", "Enter your email (also used for KIN Care)");
  if (!t("emergencyName")) return p("emergencyName", "กรอกชื่อผู้ติดต่อฉุกเฉิน", "Enter an emergency contact name");
  if (!t("emergencyPhone")) return p("emergencyPhone", "กรอกเบอร์ผู้ติดต่อฉุกเฉิน", "Enter the emergency contact's phone number");
  if (password.length < 8)
    return password
      ? p("password", `รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร — ตอนนี้ ${password.length} ตัว`, `The password must have at least 8 characters. Yours has ${password.length}`)
      : p("password", "ตั้งรหัสผ่าน อย่างน้อย 8 ตัวอักษร", "Set a password with at least 8 characters");
  if (password !== password2) return password2 ? p("password2", "ยืนยันรหัสผ่านไม่ตรงกับรหัสผ่านที่ตั้ง", "The two passwords do not match") : p("password2", "กรอกรหัสผ่านอีกครั้งเพื่อยืนยัน", "Enter the password again to confirm");
  return null;
}
