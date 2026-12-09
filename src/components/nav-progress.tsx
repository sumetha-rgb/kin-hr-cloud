"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

const START = "kin:nav-start";
/** เรียกก่อน router.push() ในโค้ดที่ไม่ได้ใช้ลิงก์ (เช่น คลิกทั้งแถวตาราง) ให้เส้นวิ่งเริ่มด้วย */
export const startNavProgress = () => window.dispatchEvent(new Event(START));

/**
 * เส้นวิ่งบนสุดของจอ ระหว่างรอหน้าใหม่ — กดลิงก์แล้วเห็นทันทีว่าระบบกำลังไป (เน็ตมือถือช้า คนจะได้ไม่กดซ้ำ)
 * หน้าใหม่มาถึง (path หรือ ?ตัวกรอง เปลี่ยน) = วิ่งจนสุดแล้วจางหาย · เปลี่ยนเร็วกว่า 0.12 วิ = ไม่ต้องแสดง
 */
export function NavProgress() {
  const path = usePathname();
  const search = useSearchParams().toString();
  const bar = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const running = useRef(false);
  const finishRef = useRef<() => void>(() => {});

  useEffect(() => {
    const clear = () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
    const start = () => {
      const b = bar.current;
      if (!b) return;
      clear();
      running.current = true;
      timers.current.push(
        window.setTimeout(() => {
          b.style.transition = "none";
          b.style.opacity = "1";
          b.style.transform = "scaleX(0)";
          void b.offsetWidth;
          b.style.transition = "transform 8s cubic-bezier(.1,.7,.2,1)";
          b.style.transform = "scaleX(0.9)";
        }, 120),
        // กันค้าง: ไม่มีหน้าใหม่ใน 15 วิ (เน็ตหลุด/ยกเลิก) ก็ซ่อน
        window.setTimeout(() => finish(), 15000),
      );
    };
    const finish = () => {
      const b = bar.current;
      clear();
      if (!b || !running.current) return;
      running.current = false;
      if (b.style.opacity !== "1") return; // ยังไม่ได้แสดง (เร็วมาก)
      b.style.transition = "transform .2s ease-out, opacity .3s .15s ease-out";
      b.style.transform = "scaleX(1)";
      b.style.opacity = "0";
    };
    const onClick = (e: MouseEvent) => {
      // ไม่เช็ก defaultPrevented: ลิงก์ของ Next.js กันการโหลดหน้าใหม่ไว้เองเสมอ
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || a.target || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // หน้าเดิม/ลิงก์ในหน้า
      start();
    };
    finishRef.current = finish;
    document.addEventListener("click", onClick);
    window.addEventListener(START, start);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener(START, start);
      clear();
    };
  }, []);

  useEffect(() => finishRef.current(), [path, search]);

  return <div ref={bar} aria-hidden className="no-print pointer-events-none fixed inset-x-0 top-0 z-[70] h-[3px] origin-left bg-brand-500 opacity-0" />;
}
