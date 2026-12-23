"use client";

import { useEffect } from "react";
import { offerSavePassword, takePassword } from "@/lib/save-password";

/** ชวนบันทึกรหัสพนักงาน + รหัสผ่านที่เพิ่งตั้ง ลงในเครื่องของผู้สมัคร */
export function SavePassword({ code }: { code: string }) {
  useEffect(() => {
    const p = takePassword();
    if (p) offerSavePassword(code.toLowerCase(), p);
  }, [code]);
  return null;
}
