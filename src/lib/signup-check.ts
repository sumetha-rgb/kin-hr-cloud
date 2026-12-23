/** ตรวจข้อมูลหน้าสมัครใช้งาน — ใช้ชุดเดียวกันทั้งบนหน้าจอ (บอกทันทีที่กด) และเซิร์ฟเวอร์ (ตรวจซ้ำก่อนบันทึก) */
export type SignupProblem = { field?: string; error: string };

/** เลขบัตรประชาชน 13 หลัก (หลักสุดท้ายเป็นเลขตรวจสอบ) — คืนข้อความบอกว่าผิดตรงไหน */
export function nationalIdProblem(raw: string): string | null {
  const id = raw.replace(/\D/g, "");
  if (!id) return "กรอกเลขบัตรประชาชน 13 หลัก";
  if (id.length !== 13) return `เลขบัตรประชาชนต้องมี 13 หลัก — ตอนนี้กรอก ${id.length} หลัก`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(id[i]) * (13 - i);
  if ((11 - (sum % 11)) % 10 !== Number(id[12])) return "เลขบัตรประชาชนไม่ถูกต้อง — น่าจะพิมพ์ผิดหรือสลับตัวเลข ตรวจกับบัตรอีกครั้ง";
  return null;
}

export const cleanPhone = (s: string) => s.replace(/[^\d+]/g, "");

/** ปัญหาแรกที่เจอ เรียงตามลำดับช่องบนหน้าจอ · null = ผ่าน */
export function checkSignup(v: Record<string, string | undefined>, password: string, password2: string): SignupProblem | null {
  const t = (k: string) => (v[k] ?? "").trim();
  const p = (field: string, error: string): SignupProblem => ({ field, error });
  if (!t("departmentId")) return p("departmentId", "เลือกแผนก");
  if (!t("positionId")) return p("positionId", "เลือกตำแหน่งของคุณ");
  if (!t("branchId")) return p("branchId", "เลือกสาขาที่ทำงาน");
  if (!t("firstName")) return p("firstName", "กรอกชื่อ");
  if (!t("lastName")) return p("lastName", "กรอกนามสกุล");
  if (!t("nickname")) return p("nickname", "กรอกชื่อเล่น");
  const nid = nationalIdProblem(t("nationalId"));
  if (nid) return p("nationalId", nid);
  if (t("birthDate") && !/^\d{4}-\d{2}-\d{2}$/.test(t("birthDate"))) return p("birthDate", "วันเกิดไม่ถูกต้อง");
  if (cleanPhone(t("phone")).length < 9) return p("phone", t("phone") ? "เบอร์โทรไม่ครบ ตรวจอีกครั้ง" : "กรอกเบอร์โทร");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t("email"))) return p("email", t("email") ? "อีเมลไม่ถูกต้อง เช่น name@gmail.com" : "กรอกอีเมล (ใช้เข้า KIN Care ด้วย)");
  if (!t("emergencyName")) return p("emergencyName", "กรอกชื่อผู้ติดต่อฉุกเฉิน");
  if (!t("emergencyPhone")) return p("emergencyPhone", "กรอกเบอร์ผู้ติดต่อฉุกเฉิน");
  if (password.length < 8) return p("password", password ? `รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร — ตอนนี้ ${password.length} ตัว` : "ตั้งรหัสผ่าน อย่างน้อย 8 ตัวอักษร");
  if (password !== password2) return p("password2", password2 ? "ยืนยันรหัสผ่านไม่ตรงกับรหัสผ่านที่ตั้ง" : "กรอกรหัสผ่านอีกครั้งเพื่อยืนยัน");
  return null;
}
