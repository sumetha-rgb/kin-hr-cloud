import { redirect } from "next/navigation";

/** ลิงก์เก่า "ตั้งค่า OT" → รวมอยู่ในหน้า ตั้งค่าเงินเดือน แล้ว */
export default function OldOtSettings() {
  redirect("/payroll/settings");
}
