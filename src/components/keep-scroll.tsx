"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";

const KEY = "kin-keep-scroll";

/**
 * กดปุ่มในฟอร์มแล้วหน้าโหลดใหม่ (บันทึก / เปิด-ระงับ / อนุมัติ ฯลฯ) ให้อยู่ตำแหน่งเดิม ไม่เด้งกลับขึ้นบนสุด
 * ใช้เฉพาะเมื่อกลับมาหน้าเดิม (path เดียวกัน) ภายใน 15 วินาที · ไปหน้าอื่น = เริ่มบนสุดตามปกติ
 * ฟอร์มที่อยากให้ขึ้นบนสุด ใส่ data-scroll-top
 */
export function KeepScroll() {
  const path = usePathname();
  const sp = useSearchParams();

  useEffect(() => {
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target as HTMLFormElement | null;
      if (!f || f.dataset.scrollTop !== undefined || window.scrollY < 80) return;
      try {
        sessionStorage.setItem(KEY, JSON.stringify({ path: location.pathname, y: window.scrollY, t: Date.now() }));
      } catch {}
    };
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, []);

  useEffect(() => {
    let saved: { path: string; y: number; t: number } | null = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    } catch {}
    if (!saved || saved.path !== location.pathname || Date.now() - saved.t > 15000) return;
    sessionStorage.removeItem(KEY);
    const y = saved.y;
    // รอให้ Next.js เลื่อนขึ้นบนสุดเสร็จก่อน แล้วค่อยเลื่อนกลับตำแหน่งเดิม
    const go = () => window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior });
    requestAnimationFrame(() => requestAnimationFrame(go));
    const t = setTimeout(go, 120);
    return () => clearTimeout(t);
  }, [path, sp]);

  return null;
}
