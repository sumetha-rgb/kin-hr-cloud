"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SubmitButton } from "@/components/submit-button";
import { cn } from "@/lib/util";
import { saveRoster } from "./actions";
import { useShown, useUnticked } from "./roster-people";

/** กะแบบย่อที่ส่งมาหน้าเว็บ (ไม่ต้องส่งทั้งแถวจากฐานข้อมูล) */
export type EdShift = { id: number; label: string; time: string; tone: string };
/**
 * ช่องของแต่ละวัน: v = ค่าที่จัดไว้ ("" ไม่ได้จัด · "off" หยุด · id กะ) · r = id กะประจำวันนั้น · o = ขอหยุด ดำ/เทา
 * p = ค่าที่จะคัดลอกมาจากรอบที่แล้ว (วันเดียวกันของสัปดาห์ เมื่อ 4 สัปดาห์ก่อน)
 */
export type EdCell = { v: string; r: number | null; o?: "must" | "prefer"; p?: string; /** ป้ายเวรของอีกแผนกวันนั้น (คนทำ 2 ฝ่าย) */ x?: string };
/** dk = แผนกนี้ใช้ขอวันหยุดล่วงหน้า: "full" ดำ/เทา · "simple" ขอหยุดอย่างเดียว (พยาบาล) · ไม่มี = ไม่ใช้ */
export type EdRow = { id: number; name: string; sub: string; cells: EdCell[]; dk?: "full" | "simple"; /** คนของแผนกคู่ (ทำ 2 ฝ่าย): ช่องที่แก้ = เวรที่ทำให้แผนกนี้ */ pair?: boolean };
type OffPick = "must" | "prefer" | "none";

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
  // คนที่ติ๊กให้แสดง (ซ่อนแค่การแสดงผล — ช่องที่แก้ไว้ของคนที่ซ่อนยังส่งไปบันทึกตามปกติ)
  const shownIds = useShown();
  const unticked = useUnticked();
  const [changes, setChanges] = useState<Record<string, string>>({});
  // วันหยุดดำ/เทาที่หัวหน้าใส่/เปลี่ยน/ล้าง (ยังไม่บันทึก)
  const [offChanges, setOffChanges] = useState<Record<string, OffPick>>({});
  // แก้ช่องของคนที่ยังไม่มีเวรค้างไว้ แล้วกลับไปแสดงเฉพาะคนที่มีเวร → แถวนั้นยังต้องเห็น จนกว่าจะบันทึกหรือยกเลิก
  const edited = new Set([...Object.keys(changes), ...Object.keys(offChanges)].map((k) => Number(k.split("_")[0])));
  const vis = (r: number) => !shownIds || shownIds.has(rows[r].id) || (edited.has(rows[r].id) && !unticked.has(rows[r].id));
  // ช่องที่กำลังเลือกเวร + ตำแหน่งช่องบนจอ (ใช้วางเมนูให้ติดช่องที่กด)
  const [open, setOpen] = useState<{ r: number; i: number; rect: { top: number; bottom: number; left: number } } | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [mobile, setMobile] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  // มือถือ (จอแคบ) = แผ่นเลือกเวรเลื่อนขึ้นจากล่าง · คอม = เมนูเล็กติดใต้ช่องที่กด
  useEffect(() => {
    const m = window.matchMedia("(max-width: 639px)");
    const f = () => setMobile(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);

  // วางเมนูหลังรู้ขนาดจริง: ใต้ช่องถ้าพอ ไม่พอขึ้นไปไว้เหนือช่อง และไม่ล้นขอบจอซ้าย/ขวา
  useLayoutEffect(() => {
    if (!open || mobile || !menu.current) return setPos(null);
    const w = menu.current.offsetWidth;
    const h = menu.current.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(8, Math.min(open.rect.left, vw - w - 8));
    const below = open.rect.bottom + 4;
    const above = open.rect.top - 4 - h;
    const top = below + h <= vh - 8 ? below : above >= 8 ? above : Math.max(8, vh - h - 8);
    setPos({ left, top });
  }, [open, mobile]);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !menu.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.("[data-cell]") && setOpen(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    // เลื่อนตาราง/หน้า แล้วช่องที่กดขยับไป → ปิดเมนู (ไม่ให้เมนูลอยค้างผิดช่อง) · เลื่อนในเมนูเองไม่ปิด
    const scroll = (e: Event) => !menu.current?.contains(e.target as Node) && !mobile && setOpen(null);
    const resize = () => setOpen(null);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", resize);
    };
  }, [open, mobile]);

  const key = (r: number, i: number) => `${rows[r].id}_${dates[i]}`;
  const valueOf = (r: number, i: number) => changes[key(r, i)] ?? rows[r].cells[i].v;
  /** ดำ/เทา ที่แสดงตอนนี้ (ค่าที่หัวหน้าเพิ่งเลือก หรือค่าที่บันทึกไว้) */
  const offOf = (r: number, i: number): "must" | "prefer" | undefined => {
    const o = offChanges[key(r, i)];
    return o ? (o === "none" ? undefined : o) : rows[r].cells[i].o;
  };
  const pickOff = (o: OffPick) => {
    if (!open) return;
    const k = key(open.r, open.i);
    const orig = rows[open.r].cells[open.i].o ?? "none";
    setOffChanges((c) => {
      const n = { ...c };
      if (o === orig) delete n[k];
      else n[k] = o;
      return n;
    });
    // ดำ = หยุดแน่นอน → ช่องเวรเป็น "หยุด" ด้วย
    if (o === "must" && valueOf(open.r, open.i) !== "off") {
      const origV = rows[open.r].cells[open.i].v;
      setChanges((c) => {
        const n = { ...c };
        if (origV === "off") delete n[k];
        else n[k] = "off";
        return n;
      });
    }
    setOpen(null);
  };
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
  const perDay = dates.map((_, i) => rows.filter((__, r) => vis(r) && shiftOf(r, i)).length);
  const offDay = dates.map((_, i) => rows.filter((_row, r) => vis(r) && offOf(r, i)).length);
  const pairIds = new Set(rows.filter((r) => r.pair).map((r) => String(r.id)));
  const nVisible = rows.filter((_, r) => vis(r)).length;
  const nChanged = new Set([...Object.keys(changes), ...Object.keys(offChanges)]).size;
  // ช่องที่คัดลอกจากรอบที่แล้วได้: ยังว่าง ไม่ใช่วันที่ผ่านมาแล้ว และไม่ทับวันที่พนักงานขอหยุด (ดำ)
  const copyable: Record<string, string> = {};
  rows.forEach((row, r) =>
    vis(r) && row.cells.forEach((c, i) => {
      if (!c.p || c.r || dates[i] < today || valueOf(r, i) !== "") return;
      if (offOf(r, i) === "must" && c.p !== "off") return;
      copyable[key(r, i)] = c.p;
    }),
  );
  const nCopy = Object.keys(copyable).length;

  return (
    <form action={saveRoster}>
      <input type="hidden" name="mode" value="delta" />
      <input type="hidden" name="back" value={back} />
      {Object.entries(changes).map(([k, v]) => (
        <input key={k} type="hidden" name={`${pairIds.has(k.split("_")[0]) ? "px" : "x"}_${k}`} value={v} />
      ))}
      {Object.entries(offChanges).map(([k, v]) => (
        <input key={`o${k}`} type="hidden" name={`o_${k}`} value={v} />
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
        <table className="w-full min-w-[1420px] table-fixed border-collapse text-xs">
          <colgroup>
            <col className="w-36 sm:w-56" />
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
              <tr key={row.id} className="border-t border-brand-100" hidden={!vis(r)}>
                <td className="sticky left-0 z-10 bg-white px-3 py-1.5 break-words">
                  <span className="block leading-snug font-medium text-brand-900">{row.name}</span>
                  <span className="block text-[10px] leading-snug text-stone-500">{row.sub}</span>
                </td>
                {dates.map((d, i) => {
                  const s = shiftOf(r, i);
                  const c = row.cells[i];
                  const changed = key(r, i) in changes || key(r, i) in offChanges;
                  const o = offOf(r, i);
                  const active = open?.r === r && open?.i === i;
                  return (
                    <td key={d} className={cn("relative p-0.5", d === today && "bg-brand-50/70")}>
                      <button
                        type="button"
                        data-cell
                        aria-expanded={active}
                        onClick={(e) => {
                          if (active) return setOpen(null);
                          const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          setOpen({ r, i, rect: { top: b.top, bottom: b.bottom, left: b.left } });
                        }}
                        title={[o && (o === "must" ? "ขอหยุด (ดำ · ต้องหยุดจริง)" : "ขอหยุด (เทา · สลับได้)"), s ? `${s.label} ${s.time}` : valueOf(r, i) === "off" ? "หยุด" : "ไม่มีเวร (ไม่ต้องมาทำงาน)"].filter(Boolean).join(" · ")}
                        className={cn(
                          "block w-full truncate rounded-md py-1 text-center text-[11px] font-medium",
                          o === "must" ? "bg-stone-900 text-red-500" : o === "prefer" ? "bg-stone-300 text-red-600" : s ? s.tone : valueOf(r, i) === "off" ? OFF_TONE : "border border-dashed border-stone-200 bg-white",
                          valueOf(r, i) && !changed && "ring-1 ring-brand-500",
                          changed && "ring-2 ring-amber-500",
                          o === "must" && s && "ring-2 ring-rose-500",
                          active && "ring-2 ring-brand-700 ring-offset-1",
                        )}
                      >
                        {s ? s.label : valueOf(r, i) === "off" || o ? "หยุด" : " "}
                      </button>
                      {c.x && (
                        <span className="mt-0.5 block truncate rounded-md border border-dashed border-stone-400 bg-white text-center text-[10px] text-stone-600" title={`เวรของอีกแผนก ${c.x}`}>
                          {c.x}
                        </span>
                      )}
                    </td>
                  );
                })}
                <td className="px-1 text-center font-medium text-brand-800">{dates.filter((_, i) => shiftOf(r, i)).length}</td>
              </tr>
            ))}
            {nVisible > 1 && (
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
        {!nVisible && <p className="p-6 text-center text-sm text-stone-500">{rows.length ? "ยังไม่ได้เลือกใคร — กดช่องค้นหาด้านบนแล้วติ๊กชื่อคนที่จะจัดเวร" : "ไม่มีพนักงานในตารางนี้"}</p>}
      </div>

      {/* เมนูเลือกเวร: วางที่ document.body (ไม่ให้ transform/overflow ของหน้าทำตำแหน่งเพี้ยน) */}
      {open &&
        createPortal(
          <>
            {mobile && <div className="fixed inset-0 z-50 bg-black/30" onClick={() => setOpen(null)} />}
            <div
              ref={menu}
              role="listbox"
              style={mobile ? undefined : { left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }}
              className={cn(
                "fixed z-50 overflow-y-auto border border-brand-200 bg-white shadow-2xl",
                mobile ? "inset-x-0 bottom-0 max-h-[75vh] rounded-t-3xl p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" : "max-h-80 w-52 rounded-2xl p-1.5",
              )}
            >
              {mobile && <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-stone-300" />}
              <p className={cn("px-2 pt-1 pb-1.5 text-stone-500", mobile ? "text-sm" : "text-[11px]")}>
                <b className="font-semibold text-brand-900">{rows[open.r].name}</b> · {WD[iso(dates[open.i])]} {Number(dates[open.i].slice(8))}
              </p>
              {rows[open.r].cells[open.i].r && (
                <MenuItem big={mobile} onClick={() => pick("")} active={valueOf(open.r, open.i) === ""}>
                  ตามกะประจำ ({byId.get(String(rows[open.r].cells[open.i].r))?.label})
                </MenuItem>
              )}
              {shifts.map((s) => (
                <MenuItem key={s.id} big={mobile} onClick={() => pick(String(s.id))} active={valueOf(open.r, open.i) === String(s.id)}>
                  <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", s.tone)}>{s.label}</span>
                  <span className="ml-auto text-[11px] text-stone-500 tabular-nums">{s.time}</span>
                </MenuItem>
              ))}
              {!rows[open.r].pair && (
                <MenuItem big={mobile} onClick={() => pick("off")} active={valueOf(open.r, open.i) === "off"}>
                  <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", OFF_TONE)}>หยุด</span>
                </MenuItem>
              )}
              {!rows[open.r].cells[open.i].r && (
                <MenuItem big={mobile} onClick={() => pick("")} active={valueOf(open.r, open.i) === ""}>
                  <span className="rounded border border-dashed border-stone-300 px-1.5 py-0.5 text-[11px] text-stone-500">ว่าง</span>
                  <span className="ml-auto text-[11px] text-stone-500">ไม่มีเวร</span>
                </MenuItem>
              )}
              {rows[open.r].dk && (
                <div className="mt-1.5 border-t border-brand-100 px-1 pt-2">
                  <p className={cn("px-1 pb-1.5 text-stone-500", mobile ? "text-sm" : "text-[11px]")}>วันหยุดที่ขอ (หัวหน้าใส่ให้ได้)</p>
                  <div className="grid grid-cols-3 gap-1">
                    {(rows[open.r].dk === "simple"
                      ? ([["must", "ขอหยุด", "bg-stone-900 text-white"], ["none", "ไม่มี", "border border-dashed border-stone-300 text-stone-500"]] as const)
                      : ([["must", "ดำ", "bg-stone-900 text-white"], ["prefer", "เทา", "bg-stone-300 text-stone-800"], ["none", "ไม่มี", "border border-dashed border-stone-300 text-stone-500"]] as const)
                    ).map(([k, label, tone]) => {
                      const cur = (offOf(open.r, open.i) ?? "none") === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => pickOff(k)}
                          className={cn("rounded-lg text-center text-xs font-semibold", mobile ? "py-2.5" : "py-1.5", tone, cur && "ring-2 ring-brand-500 ring-offset-1")}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </>,
          document.body,
        )}

      <div className="sticky bottom-3 z-20 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/90 p-2 backdrop-blur">
        <p className="px-2 text-xs text-stone-500">
          กดที่ช่องเพื่อเลือกเวร · ช่องว่าง = ไม่มีเวร · กรอบส้ม = แก้แล้วยังไม่บันทึก · กรอบน้ำตาล = จัดไว้แล้ว · ช่องดำ/เทา = พนักงานขอหยุด (ยังแสดงเวรเดิม){rows.some((r) => r.cells.some((c) => c.x)) && " · กรอบเส้นประ = เวรของอีกแผนก (คนทำ 2 ฝ่าย)"}
          {nChanged > 0 && <b className="ml-2 text-amber-700">แก้ไว้ {nChanged} ช่อง</b>}
        </p>
        <div className="flex gap-2">
          {nChanged > 0 && (
            <button type="button" onClick={() => (setChanges({}), setOffChanges({}))} className="rounded-xl px-3 py-2 text-sm text-stone-600 hover:bg-stone-100">
              ยกเลิกที่แก้
            </button>
          )}
          <SubmitButton disabled={!nChanged}>บันทึกตารางเวร{nChanged ? ` (${nChanged})` : ""}</SubmitButton>
        </div>
      </div>
    </form>
  );
}

function MenuItem({ children, onClick, active, big }: { children: React.ReactNode; onClick: () => void; active: boolean; big?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-xl px-2 text-left text-sm hover:bg-brand-50",
        big ? "py-3" : "py-1.5",
        active && "bg-brand-50 font-semibold ring-1 ring-brand-300",
      )}
    >
      {children}
    </button>
  );
}
