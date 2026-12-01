"use client";

import { useEffect, useRef } from "react";
import { syncShiftName } from "@/lib/shift-name";

/** เปลี่ยนเวลา/วันทำงานในฟอร์มกะ → เวลาและวันในชื่อกะเปลี่ยนตามทันที */
export function ShiftNameSync() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const sync = () =>
      // รอให้ช่องเวลาอัปเดตค่าใน hidden input ก่อน
      setTimeout(() => {
        const fd = new FormData(form);
        const nameInput = form.querySelector<HTMLInputElement>('input[name="name"]');
        if (!nameInput) return;
        const next = syncShiftName(nameInput.value, String(fd.get("startTime") ?? ""), String(fd.get("endTime") ?? ""), fd.getAll("workDays").map(Number));
        if (next !== nameInput.value) nameInput.value = next;
      }, 0);
    form.addEventListener("change", sync);
    return () => form.removeEventListener("change", sync);
  }, []);
  return <span ref={ref} hidden />;
}
