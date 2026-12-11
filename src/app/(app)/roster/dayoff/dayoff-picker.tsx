"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/util";

type Kind = "must" | "prefer";
/** คำขอหยุดของเพื่อนในแผนก (ทุกคนเห็นเหมือนกัน · หัวหน้าเป็นคนอนุมัติ) */
export type OtherOff = { name: string; kind: Kind; approved: boolean };
const WD = ["", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];
const iso = (d: string) => ((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7) + 1;

/**
 * ปฏิทินเลือกวันหยุดล่วงหน้า: แตะ 1 ครั้ง = ดำ (ต้องการหยุดจริง) · 2 ครั้ง = เทา (อยากหยุด สลับได้) · 3 ครั้ง = ยกเลิก
 * วันที่เพื่อนขอหยุดเต็มแล้ว (ตามคนขั้นต่ำต่อวัน) เลือกไม่ได้
 */
export function DayOffPicker({
  dates,
  today,
  holidays,
  initial,
  quota,
  others,
  maxOff,
  locked,
  simple = false,
}: {
  dates: string[];
  today: string;
  holidays: Record<string, string>;
  initial: Record<string, Kind>;
  quota: { must: number; prefer: number };
  /** เพื่อนที่ขอหยุดแต่ละวัน */
  others: Record<string, OtherOff[]>;
  maxOff: number | null;
  locked: boolean;
  /** แบบธรรมดา (พยาบาล): ไม่แบ่งดำ/เทา · แตะ = ขอหยุด · แตะอีกครั้ง = ยกเลิก */
  simple?: boolean;
}) {
  const [picks, setPicks] = useState<Record<string, Kind>>(initial);
  const [focus, setFocus] = useState<string | null>(null);
  const count = useMemo(() => {
    const v = Object.values(picks);
    return { must: v.filter((k) => k === "must").length, prefer: v.filter((k) => k === "prefer").length };
  }, [picks]);
  const total = quota.must + quota.prefer;
  const isFull = (d: string) => maxOff !== null && (others[d]?.length ?? 0) >= maxOff;

  const tap = (d: string) => {
    setFocus(d);
    if (locked || d < today) return;
    const cur = picks[d];
    const next = { ...picks };
    if (simple) {
      if (cur) delete next[d];
      else if (!isFull(d) && count.must < quota.must + quota.prefer) next[d] = "must";
      else return;
      setPicks(next);
      return;
    }
    const canMust = count.must < quota.must;
    const canPrefer = count.prefer < quota.prefer || cur === "prefer";
    if (!cur) {
      if (isFull(d)) return;
      if (canMust) next[d] = "must";
      else if (canPrefer) next[d] = "prefer";
      else return;
    } else if (cur === "must") {
      if (count.prefer < quota.prefer) next[d] = "prefer";
      else delete next[d];
    } else delete next[d];
    setPicks(next);
  };

  const lead = dates.length ? iso(dates[0]) - 1 : 0;
  return (
    <div>
      {Object.entries(picks).map(([d, k]) => (
        <input key={d} type="hidden" name={`d_${d}`} value={k} />
      ))}

      {simple ? (
        <div className="mb-3">
          <Counter label="วันที่ขอหยุดในรอบนี้" n={count.must} max={total} className="bg-stone-900 text-white" />
        </div>
      ) : (
        <div className="mb-3 grid grid-cols-2 gap-2">
          <Counter label="ดำ · ต้องการหยุดจริง" n={count.must} max={quota.must} className="bg-stone-900 text-white" />
          <Counter label="เทา · อยากหยุด สลับได้" n={count.prefer} max={quota.prefer} className="bg-stone-400 text-white" />
        </div>
      )}

      <div className="rounded-3xl border border-brand-200/80 bg-white p-2.5 shadow-card sm:p-4">
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-stone-500">
          {[1, 2, 3, 4, 5, 6, 7].map((w) => (
            <span key={w} className={cn("py-1", w >= 6 && "text-rose-600")}>
              {WD[w]}
            </span>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <span key={`b${i}`} />
          ))}
          {dates.map((d) => {
            const k = picks[d];
            const past = d < today;
            const full = !k && isFull(d);
            const n = others[d]?.length ?? 0;
            const red = iso(d) >= 6 || !!holidays[d];
            return (
              <button
                key={d}
                type="button"
                onClick={() => tap(d)}
                disabled={past}
                title={holidays[d]}
                className={cn(
                  "flex min-h-[3.75rem] flex-col items-center justify-start gap-0.5 rounded-xl border px-0.5 pt-1 pb-1 transition",
                  k === "must" && "border-stone-900 bg-stone-900 text-white",
                  k === "prefer" && "border-stone-400 bg-stone-400 text-white",
                  !k && (full ? "border-rose-100 bg-rose-50/70" : "border-brand-100 bg-white hover:bg-brand-50"),
                  past && "opacity-35",
                  focus === d && "ring-2 ring-brand-500 ring-offset-1",
                )}
              >
                <span className={cn("text-xs font-semibold tabular-nums", !k && (red ? "text-rose-600" : "text-stone-700"), d === today && !k && "rounded-full bg-brand-700 px-1.5 text-white")}>
                  {d.slice(8) === "01" || d === dates[0] ? `${Number(d.slice(8))}/${Number(d.slice(5, 7))}` : Number(d.slice(8))}
                </span>
                {k ? (
                  <span className="text-[10px] font-semibold">{simple ? "ขอหยุด" : k === "must" ? "ดำ" : "เทา"}</span>
                ) : full ? (
                  <span className="text-[10px] font-semibold text-rose-600">เต็ม</span>
                ) : null}
                {n > 0 && <OffDots list={others[d]} simple={simple} light={!!k} />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-3 min-h-10 rounded-2xl bg-brand-50/70 px-3 py-2 text-sm text-stone-600">
        {focus ? (
          <>
            <b className="text-brand-900">{`${WD[iso(focus)]} ${Number(focus.slice(8))}/${Number(focus.slice(5, 7))}`}</b>
            {holidays[focus] && <span className="text-rose-600"> · {holidays[focus]}</span>}
            {" · "}
            {others[focus]?.length ? (
              <>
                เพื่อนที่ขอหยุดวันนี้:{" "}
                {others[focus].map((o, i) => (
                  <span key={i}>
                    {i > 0 && ", "}
                    <OffName o={o} simple={simple} />
                  </span>
                ))}
              </>
            ) : (
              "ยังไม่มีเพื่อนขอหยุดวันนี้"
            )}
            {isFull(focus) && !picks[focus] && <span className="font-medium text-rose-700"> · เต็มแล้ว เลือกวันอื่น</span>}
          </>
        ) : (
          simple ? `แตะวันที่อยากหยุด · แตะอีกครั้งเพื่อยกเลิก · เลือกได้ ${total} วัน` : `แตะวันที่ 1 ครั้ง = ดำ · 2 ครั้ง = เทา · 3 ครั้ง = ยกเลิก · เลือกได้ ${total} วัน`
        )}
      </div>

      <OthersList dates={dates} others={others} simple={simple} />
    </div>
  );
}

const shortDate = (d: string) => `${WD[iso(d)]} ${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;

/** จุดใต้วันที่: 1 จุดต่อเพื่อน 1 คน · ดำ/เทา · จุดกลวง = ยังรอหัวหน้าอนุมัติ */
function OffDots({ list, simple, light }: { list: OtherOff[]; simple: boolean; light: boolean }) {
  const shown = list.slice(0, 4);
  return (
    <span className="mt-auto flex flex-wrap items-center justify-center gap-0.5" aria-label={`เพื่อนขอหยุด ${list.length} คน`}>
      {shown.map((o, i) => (
        <span
          key={i}
          className={cn(
            "size-2 rounded-full border",
            light ? "border-white" : simple || o.kind === "must" ? "border-stone-900" : "border-stone-400",
            o.approved && (light ? "bg-white" : simple || o.kind === "must" ? "bg-stone-900" : "bg-stone-400"),
          )}
        />
      ))}
      {list.length > shown.length && <span className={cn("text-[9px] leading-none", light ? "text-white" : "text-stone-500")}>+{list.length - shown.length}</span>}
    </span>
  );
}

function OffName({ o, simple }: { o: OtherOff; simple: boolean }) {
  return (
    <span className="whitespace-nowrap">
      <b className="font-medium text-stone-800">{o.name}</b>
      {!simple && <span className={o.kind === "must" ? "text-stone-900" : "text-stone-500"}> ({o.kind === "must" ? "ดำ" : "เทา"})</span>}
      <span className={o.approved ? "text-emerald-700" : "text-stone-400"}>{o.approved ? " อนุมัติแล้ว" : " รออนุมัติ"}</span>
    </span>
  );
}

/** รายการคำขอของเพื่อนทั้งรอบ — ทุกคนในแผนกเห็นเหมือนกัน */
function OthersList({ dates, others, simple }: { dates: string[]; others: Record<string, OtherOff[]>; simple: boolean }) {
  const days = dates.filter((d) => others[d]?.length);
  return (
    <div className="mt-4 rounded-3xl border border-brand-200/80 bg-white p-4 shadow-card">
      <p className="text-sm font-semibold text-brand-900">เพื่อนในแผนกที่ขอหยุดรอบนี้</p>
      <p className="mt-0.5 text-xs text-stone-500">
        ทุกคนในแผนกเห็นรายการนี้เหมือนกัน หัวหน้าเป็นคนอนุมัติ · จุดทึบ = อนุมัติแล้ว · จุดกลวง = รออนุมัติ
      </p>
      {days.length ? (
        <ul className="mt-3 divide-y divide-brand-100 text-sm">
          {days.map((d) => (
            <li key={d} className="flex gap-3 py-2">
              <span className="w-16 shrink-0 font-medium tabular-nums text-brand-900">{shortDate(d)}</span>
              <span className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-1">
                {others[d].map((o, i) => (
                  <span key={i} className="inline-flex items-center gap-1.5">
                    <span
                      className={cn(
                        "size-2.5 shrink-0 rounded-full border",
                        simple || o.kind === "must" ? "border-stone-900" : "border-stone-400",
                        o.approved && (simple || o.kind === "must" ? "bg-stone-900" : "bg-stone-400"),
                      )}
                    />
                    <OffName o={o} simple={simple} />
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 rounded-2xl bg-stone-50 p-3 text-center text-sm text-stone-500">ยังไม่มีเพื่อนส่งคำขอหยุดในรอบนี้</p>
      )}
    </div>
  );
}

function Counter({ label, n, max, className }: { label: string; n: number; max: number; className: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-2xl border border-brand-200/80 bg-white p-2.5 shadow-card">
      <span className={cn("flex h-9 min-w-12 items-center justify-center rounded-xl px-2 text-base font-bold tabular-nums", className)}>
        {n}/{max}
      </span>
      <span className="text-xs leading-tight text-stone-600">{label}</span>
    </div>
  );
}
