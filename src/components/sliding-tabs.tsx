"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/util";

/**
 * แท็บสลับหน้าแบบเม็ดยา — พื้นสีเข้มเลื่อนตามแท็บที่เลือก (รู้ว่ากำลังไปทางไหน)
 * กดแล้วเลื่อนทันทีไม่ต้องรอหน้าโหลด · มือถือ: แท็บที่เลือกเลื่อนเข้ากลางแถบเอง
 */
export function SlidingTabs({ items }: { items: Array<{ href: string; label: string; active: boolean }> }) {
  const nav = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const activeIdx = items.findIndex((t) => t.active);
  // กดแล้วไฮไลต์ย้ายทันที (ก่อนหน้าใหม่มาถึง) · หน้าใหม่มาแล้วใช้ค่าจริง
  const [picked, setPicked] = useState<{ idx: number; from: number } | null>(null);
  const shown = picked && picked.from === activeIdx ? picked.idx : activeIdx;
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const n = nav.current;
    const p = pill.current;
    const place = () => {
      const a = n?.querySelectorAll<HTMLElement>("a")[shown];
      if (!n || !p) return;
      if (!a) return void (p.style.opacity = "0");
      Object.assign(p.style, { opacity: "1", width: `${a.offsetWidth}px`, height: `${a.offsetHeight}px`, transform: `translate(${a.offsetLeft}px, ${a.offsetTop}px)` });
      // เลื่อนแถบแท็บ (มือถือ) ให้แท็บที่เลือกอยู่กลาง
      if (n.scrollWidth > n.clientWidth) {
        const left = a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2;
        n.scrollTo({ left, behavior: ready && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto" });
      }
    };
    place();
    if (!ready) requestAnimationFrame(() => setReady(true));
    const ro = new ResizeObserver(place);
    if (n) ro.observe(n);
    return () => ro.disconnect();
  }, [shown, ready, items.length]);

  return (
    <nav ref={nav} className="relative -mx-4 mb-6 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
      <span
        ref={pill}
        aria-hidden
        className={cn(
          "pointer-events-none absolute top-0 left-0 rounded-full bg-brand-900 opacity-0 shadow-sm",
          ready && "transition-[transform,width,opacity] duration-[380ms] ease-[cubic-bezier(.34,1.3,.64,1)] motion-reduce:transition-none",
        )}
      />
      {items.map((t, i) => {
        const on = i === shown;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.active ? "page" : undefined}
            onClick={(e) => !(e.metaKey || e.ctrlKey || e.shiftKey) && setPicked({ idx: i, from: activeIdx })}
            className={cn(
              "relative rounded-full border px-4 py-2 text-[15px] whitespace-nowrap transition-colors duration-200 sm:text-sm",
              on
                ? cn("border-transparent font-medium text-white", !ready && "bg-brand-900")
                : "border-brand-200 text-stone-600 hover:border-brand-300 hover:bg-white hover:text-brand-900",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
