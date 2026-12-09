import type { totals } from "@/lib/attendance";
import { cn } from "@/lib/util";

type T = ReturnType<typeof totals>;

/** ตัวเลขแบบ "20/26" — ตัวหลังเล็กและจางกว่า */
export function Frac({ n, d, className }: { n: number; d: number; className?: string }) {
  return (
    <span className={cn("tabular-nums", className)}>
      {n % 1 ? n.toFixed(1) : n}
      <span className="ml-0.5 text-[0.7em] font-normal text-stone-400">/{d}</span>
    </span>
  );
}

/** แยกวันทำงานทั้งช่วงเป็นส่วน ๆ: มาตรงเวลา · สาย · ขาด · ลา · ยังไม่ถึง/ยังไม่นับ */
export function parts(t: T) {
  const leave = t.paidLeave + t.unpaidLeave;
  const late = Math.min(t.lateCount, t.worked);
  const onTime = t.worked - late;
  const rest = Math.max(0, t.scheduled - t.worked - t.absent - leave);
  return { onTime, late, absent: t.absent, leave, rest };
}

const SEG = [
  ["onTime", "bg-emerald-500", "มาตรงเวลา"],
  ["late", "bg-amber-400", "มาสาย"],
  ["absent", "bg-rose-500", "ขาด"],
  ["leave", "bg-sky-400", "ลา"],
  ["rest", "bg-stone-200", "ยังไม่ถึง / ยังไม่นับ"],
] as const;

/** แถบสัดส่วนการมาทำงานของช่วงที่เลือก (ยาวเต็ม = วันทำงานทั้งหมด) */
export function AttendanceBar({ t, className }: { t: T; className?: string }) {
  const p = parts(t);
  if (!t.scheduled) return <div className={cn("h-2.5 rounded-full bg-stone-100", className)} />;
  return (
    <div
      className={cn("bar-reveal flex h-2.5 overflow-hidden rounded-full bg-stone-100", className)}
      title={SEG.filter(([k]) => p[k])
        .map(([k, , label]) => `${label} ${p[k]}`)
        .join(" · ")}
    >
      {SEG.map(([k, color]) => (p[k] ? <span key={k} className={color} style={{ width: `${(p[k] / t.scheduled) * 100}%` }} /> : null))}
    </div>
  );
}

export function AttendanceBarLegend({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600", className)}>
      {SEG.map(([k, color, label]) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-full", color)} />
          {label}
        </span>
      ))}
    </div>
  );
}
