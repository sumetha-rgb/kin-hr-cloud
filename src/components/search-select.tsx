"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/util";
import { Icon } from "./icons";
import { inputCls } from "./ui";

type Opt = { value: string | number; label: string };

/** ตัดวรรณยุกต์/ช่องว่าง/ตัวพิมพ์ ให้ค้นหาไทยได้ยืดหยุ่น เช่น "นกกายภาพ" เจอ "นักกายภาพบำบัด" ไม่ได้ แต่ "กายภาพ", "part" เจอ */
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "").replace(/[่้๊๋์]/g, "");

/**
 * ช่องเลือกแบบพิมพ์ค้นหาได้ (แทน <Select> ที่ตัวเลือกยาว เช่น ตำแหน่ง)
 * กดแล้วเห็นรายการทั้งหมด · พิมพ์เพื่อกรอง · ลูกศรขึ้นลง + Enter เลือกได้
 * ส่งค่าในฟอร์มผ่าน <input type="hidden" name={name}>
 */
export function SearchSelect({
  name,
  options,
  defaultValue,
  placeholder = "- เลือก -",
  required,
  className,
}: {
  name: string;
  options: Opt[];
  defaultValue?: string | number | null;
  /** ข้อความตอนยังไม่เลือก และเป็นตัวเลือกแรกสำหรับล้างค่า */
  placeholder?: string;
  required?: boolean;
  className?: string;
}) {
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [value, setValue] = useState(defaultValue == null ? "" : String(defaultValue));
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const selected = options.find((o) => String(o.value) === value) ?? null;
  const results = useMemo(() => {
    const q = norm(query);
    return q ? options.filter((o) => norm(o.label).includes(q)) : options;
  }, [query, options]);

  // เปิดรายการ: ชี้ที่ตัวที่เลือกอยู่ · พิมพ์ค้นหา: ชี้ตัวแรก
  useEffect(() => {
    if (!open) return;
    const i = query ? 0 : Math.max(0, results.findIndex((o) => String(o.value) === value));
    setActive(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  // เปิดรายการตอนช่องอยู่ล่างจอ → เลื่อนหน้าขึ้นให้เห็นรายการทั้งหมด (ไม่จมใต้แถบเมนูล่างบนมือถือ)
  useEffect(() => {
    if (!open || !listRef.current) return;
    const over = listRef.current.getBoundingClientRect().bottom - (window.innerHeight - 96);
    if (over > 0) window.scrollBy({ top: over, behavior: "smooth" });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => boxRef.current && !boxRef.current.contains(e.target as Node) && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  function close() {
    setOpen(false);
    setQuery("");
  }

  function choose(v: string) {
    setValue(v);
    close();
    inputRef.current?.blur();
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && open) {
      e.preventDefault(); // ไม่ให้ส่งฟอร์มขณะเลือก
      if (results[active]) choose(String(results[active].value));
    } else if (e.key === "Escape" || e.key === "Tab") {
      close();
    }
  }

  return (
    <div ref={boxRef} className={cn("relative", className)}>
      <input type="hidden" name={name} value={value} />
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          value={open ? query : (selected?.label ?? "")}
          placeholder={open ? (selected?.label ?? "พิมพ์เพื่อค้นหา") : placeholder}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={onKey}
          // ยังไม่ได้เลือก → ฟอร์มเตือนตอนกดส่ง
          required={required && !value}
          className={cn(inputCls, "cursor-pointer pr-10 focus:cursor-text", open && "placeholder:text-stone-500")}
        />
        <Icon
          name={open ? "search" : "chevronRight"}
          className={cn("pointer-events-none absolute top-1/2 right-3 size-[18px] -translate-y-1/2 text-brand-500 transition", !open && "rotate-90")}
        />
      </div>

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="animate-in absolute top-full right-0 left-0 z-30 mt-1.5 max-h-72 overflow-y-auto rounded-2xl border border-brand-200 bg-white py-1.5 shadow-lift"
        >
          {!query && (
            <li>
              <button type="button" onClick={() => choose("")} className="flex w-full px-3.5 py-2 text-left text-sm text-stone-500 hover:bg-brand-50">
                {placeholder}
              </button>
            </li>
          )}
          {results.length === 0 ? (
            <li className="px-4 py-3 text-sm text-stone-500">ไม่พบ “{query}”</li>
          ) : (
            results.map((o, i) => {
              const on = String(o.value) === value;
              return (
                <li key={o.value} role="option" aria-selected={on} data-i={i}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => choose(String(o.value))}
                    className={cn("flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm text-brand-900", i === active && "bg-brand-50", on && "font-semibold")}
                  >
                    <span className="min-w-0 flex-1">{o.label}</span>
                    {on && <Icon name="tick" className="size-4 shrink-0 text-brand-600" />}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
