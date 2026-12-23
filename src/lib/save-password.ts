/**
 * ให้เบราว์เซอร์ถาม "บันทึกรหัสผ่านไหม" หลังเข้าสู่ระบบหรือสมัครสำเร็จ (ฝั่งหน้าจอเท่านั้น)
 * รหัสผ่านเก็บในตัวจัดการรหัสผ่านของเครื่องผู้ใช้ (Google / มือถือ) — เว็บไม่เก็บรหัสผ่านไว้เอง
 * iPhone / Safari ไม่มีคำสั่งนี้ แต่ถามให้เองจากช่อง autocomplete ของฟอร์ม
 */
export function offerSavePassword(id: string, password: string) {
  try {
    const PC = (window as unknown as { PasswordCredential?: new (d: { id: string; password: string; name?: string }) => Credential }).PasswordCredential;
    if (!PC || !id || !password) return;
    void navigator.credentials.store(new PC({ id, password, name: `KIN HR ${id}` })).catch(() => {});
  } catch {}
}

/** สมัครเสร็จถึงจะรู้รหัสพนักงาน: พักรหัสผ่านไว้ในหน่วยความจำระหว่างเปลี่ยนหน้า (รีเฟรชแล้วหาย) */
let pending: string | null = null;
export const holdPassword = (password: string) => void (pending = password);
export function takePassword() {
  const p = pending;
  pending = null;
  return p;
}
