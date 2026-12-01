import { redirect } from "next/navigation";

/** ย้ายคู่มือไปหน้าที่เปิดได้โดยไม่ต้องเข้าสู่ระบบ */
export default function OldHelp() {
  redirect("/help/checkin");
}
