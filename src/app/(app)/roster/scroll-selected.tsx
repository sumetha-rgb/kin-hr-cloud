"use client";

import { useEffect, useRef } from "react";

/** แถบเลื่อนแนวนอนที่เลื่อนให้วันที่เลือก ([data-selected]) อยู่กลางจอเมื่อเปิด/เปลี่ยนวัน */
export function ScrollSelected({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current;
    const el = box?.querySelector<HTMLElement>("[data-selected]");
    if (box && el) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: "instant" as ScrollBehavior });
  });
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
