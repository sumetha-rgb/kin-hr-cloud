"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/util";
import { Icon } from "./icons";
import { btn } from "./ui";

/**
 * ช่องกรองหลายช่องบนมือถือ → ปุ่ม "ตัวกรอง" ปุ่มเดียว กดแล้วเปิดเป็นแผ่นจากล่างจอ
 * จอตั้งแต่ sm ขึ้นไป: ช่องข้างในเรียงในแถวเดิมเหมือนไม่มีกล่องนี้ (ใช้ช่องชุดเดียวกัน ค่าในฟอร์มจึงไม่ซ้ำ)
 * submit = อยู่ในฟอร์ม ปุ่มล่างสุดส่งฟอร์ม · ไม่ใส่ = ช่องข้างในกรองทันที ปุ่มล่างสุดแค่ปิดแผ่น
 */
export function FilterSheet({ count, clearHref, done, submit, children }: { /** จำนวนตัวกรองที่ใช้อยู่ */ count: number; /** ลิงก์ล้างตัวกรอง */ clearHref: string; /** ข้อความปุ่มล่างสุด */ done: string; submit?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const openBtn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const opener = openBtn.current;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    // หมุนจอ/ขยายจอจนช่องกลับไปอยู่ในแถว → ปิดแผ่น
    const wide = window.matchMedia("(min-width: 640px)");
    const onWide = () => wide.matches && setOpen(false);
    document.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
      document.body.style.overflow = "";
      opener?.focus();
    };
  }, [open]);

  return (
    <>
      <button
        ref={openBtn}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(btn.secondary, "shrink-0 px-4 sm:hidden", count > 0 && "border-brand-400 bg-brand-50")}
      >
        <svg viewBox="0 0 24 24" className="size-[18px] text-brand-600" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
          <path d="M4 7h16M7 12h10M10 17h4" />
        </svg>
        ตัวกรอง{count > 0 && <span className="flex size-6 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white">{count}</span>}
      </button>
      <div data-open={open || undefined} onClick={(e) => e.target === e.currentTarget && setOpen(false)} className={cn("group/sheet sm:contents", open ? "fixed inset-0 z-[60] flex items-end bg-brand-900/45" : "hidden")}>
        <div
          ref={panel}
          tabIndex={-1}
          role={open ? "dialog" : undefined}
          aria-modal={open || undefined}
          aria-label={open ? "ตัวกรอง" : undefined}
          className="flex max-h-[85dvh] w-full flex-col gap-3 overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] outline-none sm:contents"
        >
          <div className="flex items-center justify-between sm:hidden">
            <p className="text-lg font-semibold text-brand-900">ตัวกรอง</p>
            <button type="button" onClick={() => setOpen(false)} aria-label="ปิด" className="-mr-2 flex size-11 items-center justify-center rounded-full text-stone-500 hover:bg-brand-50">
              <Icon name="x" className="size-5" />
            </button>
          </div>
          {children}
          <div className="mt-1 flex gap-2 sm:hidden">
            {/* โหลดหน้าใหม่ทั้งหน้า เพื่อให้ช่องเลือกกลับเป็นค่าเริ่มต้น */}
            <a href={clearHref} className={btn.secondary}>
              ล้าง
            </a>
            <button type={submit ? "submit" : "button"} onClick={submit ? undefined : () => setOpen(false)} className={cn(btn.primary, "flex-1")}>
              {done}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

/** ช่องค้นหาในฟอร์มตัวกรอง: บนมือถือแว่นขยายเป็นปุ่มค้นหา (ปุ่ม "ค้นหา" แยกมีเฉพาะจอใหญ่) */
export function SearchBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-w-0 flex-1 sm:contents">
      <button type="submit" aria-label="ค้นหา" className="absolute inset-y-0 left-0 flex w-11 items-center justify-center rounded-l-xl text-brand-600 sm:hidden">
        <Icon name="search" className="size-[18px]" />
      </button>
      {children}
    </div>
  );
}

/** ช่องกรองพร้อมชื่อช่อง (ชื่อช่องแสดงเฉพาะในแผ่นบนมือถือ) */
export function SheetField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block sm:contents">
      <span className="mb-1 block text-sm font-medium text-brand-800 sm:hidden">{label}</span>
      {children}
    </label>
  );
}
