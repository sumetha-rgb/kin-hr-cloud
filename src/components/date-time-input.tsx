"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/util";
import { fieldClass } from "./ui";

/* ช่องวันที่ / เวลาแบบไทย ใช้แทน <input type="date|time"> ของเบราว์เซอร์ (ซึ่งแสดง AM/PM และปี ค.ศ. ตามเครื่อง)
 * ส่งค่าในฟอร์มเหมือนเดิม: วันที่ = "YYYY-MM-DD" (ค.ศ.) · เวลา = "HH:MM" (24 ชม.) */

const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const MONTHS_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const WEEK = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const WEEK_LONG = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK_EN = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const WEEK_LONG_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
const parse = (s?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? "");
  return m ? { y: Number(m[1]), m: Number(m[2]) - 1, d: Number(m[3]) } : null;
};

/** "อ. 1 ธ.ค. 2569" */
export function thaiDateLabel(s: string) {
  const p = parse(s);
  if (!p) return "";
  const wd = new Date(Date.UTC(p.y, p.m, p.d)).getUTCDay();
  return `${WEEK[wd]}. ${p.d} ${MONTHS_SHORT[p.m]} ${p.y + 543}`;
}
/** "1 ธ.ค. 2569" (ในช่อง — ชื่อวันดูในปฏิทิน) */
function shortLabel(s: string, en: boolean) {
  const p = parse(s);
  if (p && en) return `${p.d} ${MONTHS_EN[p.m].slice(0, 3)} ${p.y}`;
  return p ? `${p.d} ${MONTHS_SHORT[p.m]} ${p.y + 543}` : "";
}

export function DateInput({
  name,
  defaultValue,
  required,
  min,
  max,
  className,
  lang = "th",
  placeholder = lang === "en" ? "Select date" : "เลือกวันที่",
  id,
  onChange,
  near,
}: {
  name: string;
  defaultValue?: string | null;
  required?: boolean;
  min?: string;
  max?: string;
  className?: string;
  /** en = เดือนภาษาอังกฤษและปี ค.ศ. (หน้าสมัครภาษาอังกฤษ) */
  lang?: "th" | "en";
  placeholder?: string;
  id?: string;
  /** บอกค่าที่เลือก ("" = ล้าง) ให้ฟอร์มที่ต้องแสดงผลตามวันที่ */
  onChange?: (value: string) => void;
  /** วันที่ใกล้ปัจจุบัน (ลา OT แก้เวลา แลกเวร): เลือกปีได้แค่ปีที่แล้ว ปีนี้ ปีหน้า */
  near?: boolean;
}) {
  const en = lang === "en";
  const [months, week, weekLong, plus] = en ? [MONTHS_EN, WEEK_EN, WEEK_LONG_EN, 0] : [MONTHS, WEEK, WEEK_LONG, 543];
  const [value, setValue] = useState(defaultValue ?? "");
  const [open, setOpen] = useState(false);
  const start = parse(value) ?? parse(max && todayIso() > max ? max : todayIso())!;
  const [view, setView] = useState({ y: start.y, m: start.m });
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [mobile, setMobile] = useState(false);
  const today = todayIso();

  useEffect(() => {
    if (!open) return;
    const p = parse(value) ?? parse(today)!;
    setView({ y: p.y, m: p.m });
    setMobile(window.matchMedia("(max-width: 639px)").matches);
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && !pop.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const days = useMemo(() => {
    const first = new Date(Date.UTC(view.y, view.m, 1)).getUTCDay();
    const n = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
    return [...Array(first).fill(null), ...Array.from({ length: n }, (_, i) => i + 1)] as Array<number | null>;
  }, [view]);
  const thisYear = Number(today.slice(0, 4));
  const own = parse(value)?.y ?? thisYear; // ค่าที่มีอยู่แล้วต้องเลือกได้เสมอ
  const minY = Math.min(own, Math.max(parse(min)?.y ?? -Infinity, thisYear - (near ? 1 : 80)));
  const maxY = Math.max(own, Math.min(parse(max)?.y ?? Infinity, thisYear + (near ? 1 : parse(max) ? 80 : 5)));
  const years = Array.from({ length: maxY - minY + 1 }, (_, i) => maxY - i);
  const out = (s: string) => (min && s < min) || (max && s > max);
  const step = (d: number) => setView((v) => ({ y: v.m + d < 0 ? v.y - 1 : v.m + d > 11 ? v.y + 1 : v.y, m: (v.m + d + 12) % 12 }));
  const pick = (s: string) => {
    setValue(s);
    onChange?.(s);
    setOpen(false);
  };

  return (
    <div ref={box} className="relative">
      <input type="hidden" name={name} value={value} />
      {/* ช่องจริงสำหรับตรวจ "ต้องกรอก" ของเบราว์เซอร์ (มองไม่เห็น) */}
      {required && <input tabIndex={-1} aria-hidden required value={value} onChange={() => {}} className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0" />}
      <button
        id={id}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(fieldClass(className), "flex items-center justify-between gap-2 text-left")}
      >
        <span className={cn("min-w-0 truncate whitespace-nowrap", value ? "text-brand-900" : "text-stone-400")}>{value ? shortLabel(value, en) : placeholder}</span>
        <svg viewBox="0 0 24 24" className="size-5 shrink-0 text-brand-500" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
      </button>
      {open &&
        (mobile
          ? createPortal(
              <div className="fixed inset-0 z-[60] flex items-center justify-center bg-brand-900/35 p-4">
                {panel("w-full max-w-[340px]")}
              </div>,
              document.body,
            )
          : panel("absolute top-full left-0 z-50 mt-2 w-[300px]"))}
    </div>
  );

  function panel(pos: string) {
    return (
      <div ref={pop} role="dialog" aria-label={en ? "Select date" : "เลือกวันที่"} className={cn("rounded-2xl border border-brand-200 bg-white p-3 shadow-lift", pos)}>
          <div className="mb-2 flex items-center gap-1.5">
            <button type="button" onClick={() => step(-1)} disabled={view.y <= minY && view.m === 0} className="flex size-9 items-center justify-center rounded-full text-brand-700 hover:bg-brand-50 disabled:text-stone-300" aria-label={en ? "Previous month" : "เดือนก่อน"}>
              ‹
            </button>
            <select value={view.m} onChange={(e) => setView((v) => ({ ...v, m: Number(e.target.value) }))} className="min-w-0 flex-1 rounded-lg border border-brand-200 bg-white px-1.5 py-1.5 text-sm font-medium text-brand-900">
              {months.map((mm, i) => (
                <option key={mm} value={i}>
                  {mm}
                </option>
              ))}
            </select>
            <select value={view.y} onChange={(e) => setView((v) => ({ ...v, y: Number(e.target.value) }))} className="w-[84px] rounded-lg border border-brand-200 bg-white px-1.5 py-1.5 text-sm font-medium text-brand-900">
              {years.map((y) => (
                <option key={y} value={y}>
                  {y + plus}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => step(1)} disabled={view.y >= maxY && view.m === 11} className="flex size-9 items-center justify-center rounded-full text-brand-700 hover:bg-brand-50 disabled:text-stone-300" aria-label={en ? "Next month" : "เดือนถัดไป"}>
              ›
            </button>
          </div>
          <div className="grid grid-cols-7 text-center text-[11px] font-medium text-stone-500">
            {week.map((w, i) => (
              <span key={w} className={cn("py-1", i === 0 && "text-rose-500")}>
                {w}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {days.map((d, i) => {
              if (!d) return <span key={`b${i}`} />;
              const s = iso(view.y, view.m, d);
              const dis = !!out(s);
              return (
                <button
                  key={s}
                  type="button"
                  disabled={dis}
                  onClick={() => pick(s)}
                  aria-label={`${weekLong[new Date(Date.UTC(view.y, view.m, d)).getUTCDay()]} ${d} ${months[view.m]} ${view.y + plus}`}
                  className={cn(
                    "h-9 rounded-xl text-sm tabular-nums transition",
                    s === value ? "bg-brand-700 font-semibold text-white" : "text-brand-900 hover:bg-brand-50",
                    s === today && s !== value && "ring-1 ring-brand-400",
                    dis && "cursor-not-allowed text-stone-300 hover:bg-transparent",
                  )}
                >
                  {d}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-brand-100 pt-2">
            <button type="button" disabled={!!out(today)} onClick={() => pick(today)} className="rounded-full px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50 disabled:text-stone-300">
              {en ? "Today" : "วันนี้"}
            </button>
            {!required && value && (
              <button type="button" onClick={() => pick("")} className="rounded-full px-3 py-1.5 text-sm text-stone-500 hover:bg-brand-50">
                {en ? "Clear" : "ล้าง"}
              </button>
            )}
          </div>
      </div>
    );
  }
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** จัดตัวเลขที่พิมพ์เป็น HH:MM เช่น 0847 หรือ 8.47 → 08:47 */
function formatTime(raw: string, grew: boolean) {
  let d = raw.replace(/^(\d)\D/, "0$1").replace(/\D/g, "");
  if (grew && d.length === 1 && d > "2") d = `0${d}`; // 3–9 เป็นหลักสิบของชั่วโมงไม่ได้
  d = d.slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
}

/** เวลาแบบ 24 ชั่วโมง: พิมพ์ตัวเลข 4 ตัว (มือถือขึ้นแป้นตัวเลข) */
export function TimeInput({ name, defaultValue, required, className }: { name: string; defaultValue?: string | null; required?: boolean; className?: string }) {
  const [text, setText] = useState(/^\d{2}:\d{2}/.exec(defaultValue ?? "")?.[0] ?? "");
  const [left, setLeft] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const ok = TIME_RE.test(text);
  const problem = text && !ok ? "ใส่เวลาเป็นตัวเลข 4 ตัว ตั้งแต่ 0000 ถึง 2359 เช่น 0847" : "";
  // เตือนใต้ช่องเมื่อพิมพ์ครบแล้วแต่ผิด หรือออกจากช่องทั้งที่ยังไม่ครบ
  const show = !!problem && (left || text.length === 5);

  useEffect(() => ref.current?.setCustomValidity(problem), [problem]);

  return (
    <div className={cn("relative", className)}>
      <input type="hidden" name={name} value={ok ? text : ""} />
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-invalid={show || undefined}
        required={required}
        value={text}
        placeholder="เช่น 0847"
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setLeft(false);
          setText(formatTime(e.target.value, e.target.value.length > text.length));
        }}
        onBlur={() => setLeft(true)}
        className={cn(fieldClass("min-w-[7.5rem] w-full"), "pr-10 tabular-nums", text && "font-semibold", show && "!border-rose-400")}
      />
      <span className="pointer-events-none absolute top-0 right-3 flex h-11 items-center text-sm text-stone-500 sm:h-10">น.</span>
      {show && (
        <span role="alert" className="mt-1 block text-sm text-rose-700">
          {problem}
        </span>
      )}
    </div>
  );
}
