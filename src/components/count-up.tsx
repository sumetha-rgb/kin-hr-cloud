"use client";

import { useLayoutEffect, useRef, useState } from "react";

/** หน้าแรกที่โหลดจากเซิร์ฟเวอร์ (เปิดเว็บ/รีเฟรช) แสดงตัวเลขจริงทันที — นับขึ้นเฉพาะตอนเปลี่ยนหน้าในระบบ ไม่ให้ตัวเลขกะพริบ 112 → 0 → 112 */
let hydrated = false;

/**
 * ตัวเลขนับขึ้นสั้น ๆ (0.65 วิ) ตอนเปิดหน้า ช่วยให้สายตาจับตัวเลขได้ · ตัวเลขเปลี่ยนภายหลัง = นับจากค่าที่แสดงอยู่ไปค่าใหม่
 * เครื่องที่ตั้ง "ลดภาพเคลื่อนไหว" = แสดงตัวเลขจริงทันที
 */
export function CountUp({ value }: { value: number }) {
  const [n, setN] = useState(value);
  /** ค่าที่แสดงอยู่บนจอตอนนี้ (null = ยังไม่เคยแสดง) */
  const cur = useRef<number | null>(null);

  useLayoutEffect(() => {
    let from = cur.current;
    if (from === null) {
      from = hydrated ? 0 : value;
      if (!hydrated) setTimeout(() => (hydrated = true), 0);
    }
    const show = (x: number) => {
      cur.current = x;
      setN(x);
    };
    if (from === value || matchMedia("(prefers-reduced-motion: reduce)").matches) return show(value);
    const start = from;
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 650);
      show(Math.round(start + (value - start) * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    show(start);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <>{n}</>;
}
