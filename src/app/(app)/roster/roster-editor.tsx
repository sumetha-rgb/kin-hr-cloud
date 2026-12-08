"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { cn } from "@/lib/util";
import { saveRoster } from "./actions";

/** กะแบบย่อที่ส่งมาหน้าเว็บ (ไม่ต้องส่งทั้งแถวจากฐานข้อมูล) */
export type EdShift = { id: number; label: string; time: string; tone: string };
/**
 * ช่องของแต่ละวัน: v = ค่าที่จัดไว้ ("" ไม่ได้จัด · "off" หยุด · id กะ) · r = id กะประจำวันนั้น · o = ขอหยุด ดำ/เทา
 * p = ค่าที่จะคัดลอกมาจากรอบที่แล้ว (วันเดียวกันของสัปดาห์ เมื่อ 4 สัปดาห์ก่อน)
 */
export type EdCell = { v: string; r: number | null; o?: "must" | "prefer"; p?: string };
export type EdRow = { id: number; name: string; sub: string; cells: EdCell[] };

const WD = ["", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];
const iso = (d: string) => ((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7) + 1;
const OFF_TONE = "bg-stone-100 text-stone-500";

/**
 * ตารางจัดเวรทั้งรอบ (คน × วัน) — แต่ละช่องเป็นปุ่มเล็ก กดแล้วเลือกเวรจากเมนูเดียวที่ใช้ร่วมกัน
 * ส่งไปบันทึกเฉพาะช่องที่แก้ (เบากว่าช่องเลือกเต็มทุกช่องหลายเท่า)
 */
export function RosterEditor({
  rows,
  dates,
  today,
  holidays,
  shifts,
  back,
}: {
  rows: EdRow[];
  dates: string[];
  today: string;
  holidays: Record<string, string>;
  shifts: EdShift[];
  back: string;
}) {
  const byId = useMemo(() => new Map(shifts.map((s) => [String(s.id), s])), [shifts]);
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<{ r: number; i: number; x: number; y: number } | null>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !menu.current?.contains(e.target as Node) && setOpen(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const key = (r: number, i: number) => `${rows[r].id}_${dates[i]}`;
  const valueOf = (r: number, i: number) => changes[key(r, i)] ?? rows[r].cells[i].v;
  /** กะที่ต้องทำจริง (ค่าที่จัด หรือกะประจำ) */
  const shiftOf = (r: number, i: number) => {
    const v = valueOf(r, i);
    if (v === "off") return null;
    if (v) return byId.get(v) ?? null;
    const reg = rows[r].cells[i].r;
    return reg ? (byId.get(String(reg)) ?? null) : null;
  };
  const pick = (v: string) => {
    if (!open) return;
    const k = key(open.r, open.i);
    const orig = rows[open.r].cells[open.i].v;
    setChanges((c) => {
      const n = { ...c };
      if (v === orig) delete n[k];
      else n[k] = v;
      return n;
    });
    setOpen(null);
  };
  const perDay = dates.map((_, i) => rows.filter((__, r) => shiftOf(r, i)).length);
  const offDay = dates.map((_, i) => rows.filter((row) => row.cells[i].o).length);
  const nChanged = Object.keys(changes).length;
  // ช่องที่คัดลอกจากรอบที่แล้วได้: ยังว่าง ไม่ใช่วันที่ผ่านมาแล้ว และไม่ทับวันที่พนักงานขอหยุด (ดำ)
  const copyable: Record<string, string> = {};
  rows.forEach((row, r) =>
    row.cells.forEach((c, i) => {
      if (!c.p || c.r || dates[i] < today || valueOf(r, i) !== "") return;
      if (c.o === "must" && c.p !== "off") return;
      copyable[key(r, i)] = c.p;
    }),
  );
  const nCopy = Object.keys(copyable).length;

  return (
    <form action={saveRoster}>
      <input type="hidden" name="mode" value="delta" />
      <input type="hidden" name="back" value={back} />
      {Object.entries(changes).map(([k, v]) => (
        <input key={k} type="hidden" name={`x_${k}`} value={v} />
      ))}

      {nCopy > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-brand-200/80 bg-brand-50/60 px-4 py-2.5 text-sm">
          <span className="min-w-0 flex-1 text-stone-700">ไม่อยากจัดใหม่ทั้งหมด? คัดลอกเวรจากรอบที่แล้วมาเติมช่องที่ยังว่าง ({nCopy} ช่อง) โดยเทียบวันเดียวกันของสัปดาห์ แล้วค่อยแก้เฉพาะวันที่เปลี่ยน</span>
          <button
            type="button"
            onClick={() => setChanges((c) => ({ ...c, ...copyable }))}
            className="shrink-0 rounded-xl bg-brand-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-800"
          >
            คัดลอกเวรจากรอบที่แล้ว
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-3xl border border-brand-200/80 bg-white shadow-card">
        <table className="w-full min-w-[1180px] table-fixed border-collapse text-xs">
          <colgroup>
            <col className="w-36" />
            {dates.map((d) => (
              <col key={d} />
            ))}
            <col className="w-11" />
          </colgroup>
          <thead>
            <tr className="bg-brand-50/60 text-brand-700">
              <th className="sticky left-0 z-10 bg-brand-50 px-3 py-2 text-left font-medium">พนักงาน</th>
              {dates.map((d) => (
                <th
                  key={d}
                  className={cn("px-0.5 py-1.5 text-center font-medium", (iso(d) >= 6 || holidays[d]) && "text-rose-600", d === today && "bg-brand-100")}
                  title={holidays[d]}
                >
                  <span className="block text-[10px]">{WD[iso(d)]}</span>
                  {Number(d.slice(8))}
                </th>
              ))}
              <th className="px-1 py-1.5 text-center text-[10px] font-medium">เวร</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={row.id} className="border-t border-brand-100">
                <td className="sticky left-0 z-10 truncate bg-white px-3 py-1.5">
                  <span className="block truncate font-medium text-brand-900">{row.name}</span>
                  <span className="block truncate text-[10px] text-stone-500">{row.sub}</span>
                </td>
                {dates.map((d, i) => {
                  const s = shiftOf(r, i);
                  const c = row.cells[i];
                  const changed = key(r, i) in changes;
                  return (
                    <td key={d} className={cn("relative p-0.5", d === today && "bg-brand-50/70")}>
                      {c.o && (
                        <span
                          className={cn("absolute top-0 right-0 z-[1] size-2 rounded-full ring-1 ring-white", c.o === "must" ? "bg-stone-900" : "bg-stone-400")}
                          title={c.o === "must" ? "ขอหยุด (ดำ · ต้องหยุดจริง)" : "ขอหยุด (เทา · สลับได้)"}
                        />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          setOpen({ r, i, x: Math.min(b.left, window.innerWidth - 200), y: b.bottom + 4 });
                        }}
                        title={s ? `${s.label} ${s.time}` : valueOf(r, i) === "off" ? "หยุด" : "ไม่มีเวร (ไม่ต้องมาทำงาน)"}
                        className={cn(
                          "block w-full truncate rounded-md py-1 text-center text-[11px] font-medium",
                          s ? s.tone : valueOf(r, i) === "off" ? OFF_TONE : "border border-dashed border-stone-200 bg-white",
                          valueOf(r, i) && !changed && "ring-1 ring-brand-500",
                          changed && "ring-2 ring-amber-500",
                          c.o === "must" && s && "ring-2 ring-rose-500",
                        )}
                      >
                        {s ? s.label : valueOf(r, i) === "off" ? "หยุด" : " "}
                      </button>
                    </td>
                  );
                })}
                <td className="px-1 text-center font-medium text-brand-800">{dates.filter((_, i) => shiftOf(r, i)).length}</td>
              </tr>
            ))}
            {rows.length > 1 && (
              <tr className="border-t-2 border-brand-200 bg-brand-50/40 text-[11px] text-brand-800">
                <td className="sticky left-0 z-10 bg-brand-50 px-3 py-1.5 font-medium">รวมขึ้นเวร (คน)</td>
                {perDay.map((n, i) => (
                  <td key={dates[i]} className="text-center font-medium">
                    {n || ""}
                  </td>
                ))}
                <td />
              </tr>
            )}
            {offDay.some(Boolean) && (
              <tr className="bg-stone-50 text-[11px] text-stone-700">
                <td className="sticky left-0 z-10 bg-stone-50 px-3 py-1.5 font-medium">ขอหยุด (คน)</td>
                {offDay.map((n, i) => (
                  <td key={dates[i]} className="text-center font-medium">
                    {n || ""}
                  </td>
                ))}
                <td />
              </tr>
            )}
          </tbody>
        </table>
        {!rows.length && <p className="p-6 text-center text-sm text-stone-500">ไม่มีพนักงานในตารางนี้</p>}
      </div>

      {open && (
        <div
          ref={menu}
          role="listbox"
          style={{ left: open.x, top: Math.min(open.y, window.innerHeight - 340) }}
          className="fixed z-50 max-h-80 w-48 overflow-y-auto rounded-2xl border border-brand-200 bg-white p-1.5 shadow-2xl"
        >
          <p className="px-2 pt-1 pb-1.5 text-[11px] text-stone-500">
            {rows[open.r].name} · {WD[iso(dates[open.i])]} {Number(dates[open.i].slice(8))}
          </p>
          {rows[open.r].cells[open.i].r && (
            <MenuItem onClick={() => pick("")} active={valueOf(open.r, open.i) === ""}>
              ตามกะประจำ ({byId.get(String(rows[open.r].cells[open.i].r))?.label})
            </MenuItem>
          )}
          {shifts.map((s) => (
            <MenuItem key={s.id} onClick={() => pick(String(s.id))} active={valueOf(open.r, open.i) === String(s.id)}>
              <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", s.tone)}>{s.label}</span>
              <span className="ml-auto text-[11px] text-stone-500 tabular-nums">{s.time}</span>
            </MenuItem>
          ))}
          <MenuItem onClick={() => pick("off")} active={valueOf(open.r, open.i) === "off"}>
            <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", OFF_TONE)}>หยุด</span>
          </MenuItem>
          {!rows[open.r].cells[open.i].r && (
            <MenuItem onClick={() => pick("")} active={valueOf(open.r, open.i) === ""}>
              <span className="rounded border border-dashed border-stone-300 px-1.5 py-0.5 text-[11px] text-stone-500">ว่าง</span>
              <span className="ml-auto text-[11px] text-stone-500">ไม่มีเวร</span>
            </MenuItem>
          )}
        </div>
      )}

      <div className="sticky bottom-3 z-20 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/90 p-2 backdrop-blur">
        <p className="px-2 text-xs text-stone-500">
          กดที่ช่องเพื่อเลือกเวร · ช่องว่าง = ไม่มีเวร · กรอบส้ม = แก้แล้วยังไม่บันทึก · กรอบน้ำตาล = จัดไว้แล้ว · จุดดำ/เทา = พนักงานขอหยุด
          {nChanged > 0 && <b className="ml-2 text-amber-700">แก้ไว้ {nChanged} ช่อง</b>}
        </p>
        <div className="flex gap-2">
          {nChanged > 0 && (
            <button type="button" onClick={() => setChanges({})} className="rounded-xl px-3 py-2 text-sm text-stone-600 hover:bg-stone-100">
              ยกเลิกที่แก้
            </button>
          )}
          <SubmitButton disabled={!nChanged}>บันทึกตารางเวร{nChanged ? ` (${nChanged})` : ""}</SubmitButton>
        </div>
      </div>
    </form>
  );
}

function MenuItem({ children, onClick, active }: { children: React.ReactNode; onClick: () => void; active: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm hover:bg-brand-50", active && "bg-brand-50 font-semibold")}
    >
      {children}
    </button>
  );
}
