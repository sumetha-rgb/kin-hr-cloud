"use client";

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SubmitButton } from "@/components/submit-button";
import { cn } from "@/lib/util";
import { nurseKind, onColor, packWard, resolveWard, tradeCells, type Halves, type TradeCell, type TradeRow, type WardLite } from "@/lib/ward-rules";
import { Icon } from "@/components/icons";
import Link from "next/link";
import { saveRoster } from "./actions";
import { WardChip } from "./ward-chip";
import { useShown, useUnticked } from "./roster-people";

/** กะแบบย่อที่ส่งมาหน้าเว็บ (ไม่ต้องส่งทั้งแถวจากฐานข้อมูล) */
export type EdShift = { id: number; label: string; time: string; tone: string; /** มีช่วงเช้า/ดึก (ใช้นับคนต่อกะ) */ h: Halves };
/**
 * ช่องของแต่ละวัน: v = ค่าที่จัดไว้ ("" ไม่ได้จัด · "off" หยุด · id กะ) · r = id กะประจำวันนั้น · o = ขอหยุด ดำ/เทา
 * p = ค่าที่จะคัดลอกมาจากรอบที่แล้ว (วันเดียวกันของสัปดาห์ เมื่อ 4 สัปดาห์ก่อน)
 */
export type EdCell = { v: string; r: number | null; o?: "must" | "prefer"; p?: string; /** ป้ายเวรของอีกแผนกวันนั้น (คนทำ 2 ฝ่าย) */ x?: string; /** วอร์ดของเวรนี้ (รูปแบบใน ward-rules · ไม่มี = วอร์ดประจำ) */ w?: string; /** วอร์ดที่จะคัดลอกมาพร้อม p */ pw?: string; /** ใบลาที่อนุมัติแล้ว */ l?: string; /** ลาแค่ครึ่งวัน/บางชั่วโมง */ lh?: true };
/** dk = แผนกนี้ใช้ขอวันหยุดล่วงหน้า: "full" ดำ/เทา · "simple" ขอหยุดอย่างเดียว (พยาบาล) · ไม่มี = ไม่ใช้ */
export type EdRow = { id: number; name: string; sub: string; cells: EdCell[]; dk?: "full" | "simple"; /** คนของแผนกคู่ (ทำ 2 ฝ่าย): ช่องที่แก้ = เวรที่ทำให้แผนกนี้ */ pair?: boolean; /** วอร์ดประจำ */ home?: number | null; lead?: boolean; branch?: number | null; pos?: string; /** เวรที่แผนกนี้ใช้จัด: ขึ้นก่อนในเมนูบนมือถือ */ top?: number[]; /** แผนก-สาขาที่กำลังจัด: ลากสลับเวรได้เฉพาะในกลุ่มเดียวกัน */ scope: string };
type Cell = { v: string; w: string };
type Spot = { r: number; i: number };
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
  wards = [],
  branchNames = {},
  wardsHref,
}: {
  rows: EdRow[];
  dates: string[];
  today: string;
  holidays: Record<string, string>;
  shifts: EdShift[];
  back: string;
  /** วอร์ดของตารางนี้ (ว่าง = แผนกที่ไม่แยกวอร์ด → ตารางแบบเดิม) */
  wards?: WardLite[];
  /** ชื่อสาขา ใส่มาเมื่อตารางมีหลายสาขา */
  branchNames?: Record<number, string>;
  wardsHref?: string;
}) {
  const byId = useMemo(() => new Map(shifts.map((s) => [String(s.id), s])), [shifts]);
  /** มือถือ: เวรของแผนกก่อน แล้วเวรอื่น · คอม: เรียงตามเวลาเหมือนเดิม */
  const menuGroups = (r: number): { label?: string; shifts: EdShift[]; off: boolean }[] => {
    const top = mobile ? rows[r].top : undefined;
    if (!top) return [{ shifts, off: true }];
    return [
      { label: "เวรของแผนกนี้", shifts: top.map((id) => byId.get(String(id))!), off: true },
      { label: "เวรอื่น", shifts: shifts.filter((s) => !top.includes(s.id)), off: false },
    ];
  };
  // คนที่ติ๊กให้แสดง (ซ่อนแค่การแสดงผล — ช่องที่แก้ไว้ของคนที่ซ่อนยังส่งไปบันทึกตามปกติ)
  const shownIds = useShown();
  const unticked = useUnticked();
  const [changes, setChangesRaw] = useState<Record<string, Cell>>({});
  // ย้อนกลับ: จำค่าก่อนแก้แต่ละครั้ง
  const [past, setPast] = useState<Array<{ c: Record<string, Cell>; o: Record<string, OffPick> }>>([]);
  const remember = () => setPast((h) => [...h.slice(-40), { c: changes, o: offChanges }]);
  const setChanges = (f: (c: Record<string, Cell>) => Record<string, Cell>) => {
    remember();
    setChangesRaw(f(changes));
  };
  // แยกวอร์ด: วอร์ดที่เลือกดู ("all" = ทุกวอร์ด) · ช่วงที่กำลังเลือกวอร์ดในเมนู (เวร 24 ชม. เลือกเช้า/ดึกแยกกันได้)
  const [wf, setWf] = useState<number | "all">("all");
  const [half, setHalf] = useState<"all" | "d" | "n">("all");
  // ย้าย/สลับเวร: ช่องที่หยิบไว้ (กดจากเมนู) + ข้อความผล
  const [moving, setMoving] = useState<Spot | null>(null);
  const [tip, setTip] = useState<{ text: string; bad?: boolean } | null>(null);
  const dragged = useRef(0);
  const rosterBox = useRef<HTMLDivElement>(null);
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
  const valueOf = (r: number, i: number) => changes[key(r, i)]?.v ?? rows[r].cells[i].v;
  const wOf = (r: number, i: number) => changes[key(r, i)]?.w ?? rows[r].cells[i].w ?? "";
  /** ใส่ค่าช่องหนึ่งลงในรายการที่แก้ (เท่าค่าเดิม = ไม่นับว่าแก้) */
  const put = (c: Record<string, Cell>, r: number, i: number, v: string, w: string) => {
    const o = rows[r].cells[i];
    const n = { ...c };
    if (v === o.v && w === (o.w ?? "")) delete n[key(r, i)];
    else n[key(r, i)] = { v, w };
    return n;
  };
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
    if (o === "must" && valueOf(open.r, open.i) !== "off") setChanges((c) => put(c, open.r, open.i, "off", ""));
    else remember();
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
    const { r, i } = open;
    const s = byId.get(v);
    const home = homeOf(r);
    // เปลี่ยนเวร: วอร์ดเดิมของช่วงนั้นตามไปด้วย (D+N เช้า 4 ดึก 5 → N = วอร์ด 5) · ยังไม่มีวอร์ด (Part Time) = ใช้วอร์ดที่กำลังเปิดดู
    const was = shiftOf(r, i);
    const cur = was ? resolveWard(wOf(r, i), home, was.h) : {};
    let w = s ? packWard({ d: cur.d ?? cur.n, n: cur.n ?? cur.d }, home, s.h) : "";
    if (s && wardOn && !home && !w && typeof wf === "number" && wardById.get(wf)?.branchId === rows[r].branch) w = String(wf);
    setChanges((c) => put(c, r, i, v, w));
    // Part Time ที่ยังไม่มีวอร์ด: เปิดเมนูค้างไว้ให้เลือกวอร์ดต่อเลย
    if (s && wardOn && !home && !w && needsWard(r)) return;
    setOpen(null);
  };
  /** เลือกวอร์ดของเวรในช่องที่เปิดอยู่ */
  const pickWard = (id: number) => {
    if (!open) return;
    const { r, i } = open;
    const s = shiftOf(r, i);
    if (!s) return;
    const cur = resolveWard(wOf(r, i), homeOf(r), s.h);
    const next = { ...(s.h.day ? { d: half === "n" ? cur.d : id } : {}), ...(s.h.night ? { n: half === "d" ? cur.n : id } : {}) };
    setChanges((c) => put(c, r, i, String(s.id), packWard(next, homeOf(r), s.h)));
    setOpen(null);
  };

  /* ---- แยกวอร์ด ---- */
  const wardById = useMemo(() => new Map(wards.map((w) => [w.id, w])), [wards]);
  const activeWards = useMemo(() => wards.filter((w) => w.active), [wards]);
  const wardOn = activeWards.length > 0;
  // ทุกวอร์ดใช้แกนวันที่เดียวกัน เลื่อนจากแถบใดก็ต้องตรงกับหัวตารางเสมอ
  useLayoutEffect(() => {
    const box = rosterBox.current!;
    const table = box.querySelector("table")!;
    const sync = () => {
      box.querySelectorAll<HTMLDivElement>("[data-ward-scroll]").forEach((bar) => {
        if (bar.scrollLeft !== box.scrollLeft) bar.scrollLeft = box.scrollLeft;
      });
    };
    const resize = () => {
      box.style.setProperty("--visible-width", box.clientWidth + "px");
      box.style.setProperty("--month-width", table.offsetWidth + "px");
      sync();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(box);
    observer.observe(table);
    resize();
    box.addEventListener("scroll", sync);
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", sync);
    };
  }, [wf, wardOn, activeWards.length]);

  /** วอร์ดประจำ (ย้ายสาขาแล้วหรือวอร์ดเลิกใช้แล้ว = ถือว่าไม่ประจำ) */
  const homeOf = (r: number) => {
    const w = rows[r].home ? wardById.get(rows[r].home!) : undefined;
    return w && w.active && w.branchId === rows[r].branch ? w.id : null;
  };
  /** ต้องระบุวอร์ดไหม: พยาบาล/ผู้ช่วย และคนทีมฟื้นฟูที่มาช่วย ในสาขาที่มีวอร์ด (แพทย์ คลังยา ไม่ต้อง) */
  const needsWard = (r: number) => (!!nurseKind(rows[r].pos) || !!rows[r].pair) && activeWards.some((w) => w.branchId === rows[r].branch);
  const wardAt = (r: number, i: number) => {
    const s = shiftOf(r, i);
    return s ? resolveWard(wOf(r, i), homeOf(r), s.h) : {};
  };
  const onLeave = (r: number, i: number) => !!rows[r].cells[i].l && !rows[r].cells[i].lh;
  // จำนวนคนต่อวอร์ด × วัน × ช่วง (นับทุกคนในแผนก แม้แถวถูกซ่อน · คนที่ลาเต็มวันไม่นับ)
  const count = new Map<number, Array<[number, number]>>(activeWards.map((w) => [w.id, dates.map(() => [0, 0] as [number, number])]));
  let noWard = 0;
  if (wardOn)
    rows.forEach((_, r) =>
      dates.forEach((d, i) => {
        if (onLeave(r, i)) return;
        const a = wardAt(r, i);
        if (a.d) count.get(a.d)?.[i] && count.get(a.d)![i][0]++;
        if (a.n) count.get(a.n)?.[i] && count.get(a.n)![i][1]++;
        if (d >= today && (a.d === null || a.n === null) && needsWard(r)) noWard++;
      }),
    );
  const minOf = (w: WardLite, h: 0 | 1) => (h ? w.minNight : w.minDay);
  const lacks = activeWards
    .flatMap((w) => dates.flatMap((d, i) => ([0, 1] as const).map((h) => ({ w, i, h, x: d < today ? 0 : minOf(w, h) - count.get(w.id)![i][h] }))))
    .filter((a) => a.x > 0)
    .sort((a, b) => a.i - b.i || a.h - b.h);
  const jump = (a: (typeof lacks)[number]) => {
    setWf("all");
    requestAnimationFrame(() => {
      const el = document.getElementById(`wt-${a.w.id}-${a.i}-${a.h}`);
      el?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
      el?.animate([{ outline: "3px solid #be123c", outlineOffset: "-2px" }, { outline: "3px solid #be123c", outlineOffset: "-2px", offset: 0.8 }, { outline: "3px solid transparent" }], 2200);
    });
  };

  /* ---- ย้าย / สลับเวร (ลากด้วยเมาส์ หรือกดจากเมนู) ---- */
  const dayText = (i: number) => `${Number(dates[i].slice(8))}/${Number(dates[i].slice(5, 7))}`;
  const tradeCell = (r: number, i: number): TradeCell => ({
    v: valueOf(r, i) || (shiftOf(r, i) ? String(shiftOf(r, i)!.id) : ""),
    w: wOf(r, i),
    halves: shiftOf(r, i)?.h ?? null,
    leave: onLeave(r, i),
    must: offOf(r, i) === "must",
    past: dates[i] < today,
    day: dayText(i),
  });
  const tradeRow = (r: number, i: number): TradeRow => ({ id: rows[r].id, name: rows[r].name.split(" ")[0], home: homeOf(r), kind: nurseKind(rows[r].pos), scope: rows[r].scope, empty: rows[r].cells[i].r ? "off" : "" });
  const trade = (from: Spot, to: Spot) => {
    setMoving(null);
    const res = tradeCells(tradeRow(from.r, from.i), tradeRow(to.r, to.i), { ai: tradeCell(from.r, from.i), bj: tradeCell(to.r, to.i), aj: tradeCell(from.r, to.i), bi: tradeCell(to.r, from.i) }, from.i === to.i);
    if (!res) return;
    if ("error" in res) return setTip({ text: res.error, bad: true });
    setChanges((c) =>
      res.set.reduce((n, x) => {
        const r = x.who === "a" ? from.r : to.r;
        const i = x.day === "i" ? from.i : to.i;
        return put(n, r, i, rows[r].pair && x.v === "off" ? "" : x.v, x.w);
      }, c),
    );
    setTip({ text: res.text });
  };
  // ลาก: ฟังที่เอกสารครั้งเดียว อ่านฟังก์ชันล่าสุดผ่าน ref (ไม่ต้องผูกเหตุการณ์กับทุกช่อง และไม่วาดตารางใหม่ระหว่างลาก)
  const live = useRef({ trade, shiftOf, rows });
  useEffect(() => {
    live.current = { trade, shiftOf, rows };
  });
  useEffect(() => {
    let d: (Spot & { x: number; y: number; ghost?: HTMLElement; over?: Element | null }) | null = null;
    const spot = (t: EventTarget | null) => {
      const el = (t as HTMLElement | null)?.closest?.<HTMLElement>("[data-cell]");
      return el ? { el, r: Number(el.dataset.r), i: Number(el.dataset.i) } : null;
    };
    const clear = () => {
      d?.ghost?.remove();
      d?.over?.classList.remove("roster-drop");
      document.body.classList.remove("roster-dragging");
      d = null;
    };
    const down = (e: PointerEvent) => {
      const s = spot(e.target);
      if (!s || e.pointerType !== "mouse" || e.button || !live.current.shiftOf(s.r, s.i)) return;
      d = { r: s.r, i: s.i, x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (!d) return;
      if (!d.ghost) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 7) return;
        d.ghost = document.createElement("div");
        d.ghost.className = "roster-ghost";
        d.ghost.textContent = `${live.current.rows[d.r].name.split(" ")[0]} ${live.current.shiftOf(d.r, d.i)?.label}`;
        document.body.append(d.ghost);
        document.body.classList.add("roster-dragging");
        setOpen(null);
        setTip(null);
      }
      d.ghost.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
      const o = spot(e.target)?.el ?? null;
      if (o !== d.over) {
        d.over?.classList.remove("roster-drop");
        o?.classList.add("roster-drop");
        d.over = o;
      }
      // ใกล้ขอบตาราง = เลื่อนตารางตามให้
      const box = (e.target as HTMLElement).closest?.<HTMLElement>("[data-roster-box]");
      const b = box?.getBoundingClientRect();
      if (box && b) {
        if (e.clientX > b.right - 48) box.scrollLeft += 16;
        else if (e.clientX < b.left + 250) box.scrollLeft -= 16;
        if (e.clientY > b.bottom - 44) box.scrollTop += 14;
        else if (e.clientY < b.top + 64) box.scrollTop -= 14;
      }
      if (e.clientY > window.innerHeight - 60) window.scrollBy(0, 14);
      else if (e.clientY < 70) window.scrollBy(0, -14);
    };
    const up = (e: PointerEvent) => {
      if (!d) return;
      const from = d.ghost ? { r: d.r, i: d.i } : null;
      clear();
      if (!from) return;
      dragged.current = performance.now();
      const to = spot(e.target);
      if (to) live.current.trade(from, { r: to.r, i: to.i });
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (clear(), setMoving(null));
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", clear);
    document.addEventListener("keydown", esc);
    return () => {
      clear();
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", clear);
      document.removeEventListener("keydown", esc);
    };
  }, []);
  const perDay = dates.map((_, i) => rows.filter((__, r) => vis(r) && shiftOf(r, i) && !onLeave(r, i)).length);
  const offDay = dates.map((_, i) => rows.filter((_row, r) => vis(r) && offOf(r, i)).length);
  const pairIds = new Set(rows.filter((r) => r.pair).map((r) => String(r.id)));
  const nVisible = rows.filter((_, r) => vis(r)).length;
  const nChanged = new Set([...Object.keys(changes), ...Object.keys(offChanges)]).size;
  // ช่องที่คัดลอกจากรอบที่แล้วได้: ยังว่าง ไม่ใช่วันที่ผ่านมาแล้ว และไม่ทับวันที่พนักงานขอหยุด (ดำ)
  const copyable: Record<string, Cell> = {};
  rows.forEach((row, r) =>
    vis(r) && row.cells.forEach((c, i) => {
      if (!c.p || c.r || dates[i] < today || valueOf(r, i) !== "") return;
      if (offOf(r, i) === "must" && c.p !== "off") return;
      if (onLeave(r, i) && c.p !== "off") return;
      copyable[key(r, i)] = { v: c.p, w: c.p === "off" ? "" : (c.pw ?? "") };
    }),
  );
  const nCopy = Object.keys(copyable).length;

  // กลุ่มแถว: แยกวอร์ด = วอร์ดละกลุ่ม + คนที่ไม่ประจำวอร์ด (Part Time ฯลฯ) ท้ายสุดของแต่ละสาขา · ไม่แยก = กลุ่มเดียวแบบเดิม
  const all = rows.map((_, r) => r);
  const multi = Object.keys(branchNames).length > 1;
  type Group = { key: string; ward?: WardLite; title?: string; branch?: string; rows: number[] };
  const worksAt = (r: number, id: number) => dates.some((_, i) => Object.values(wardAt(r, i)).includes(id));
  const branchIds = wardOn ? [...new Set([...activeWards.map((w) => w.branchId), ...rows.map((x) => x.branch ?? 0)])] : [];
  const groups: Group[] = !wardOn
    ? [{ key: "all", rows: all }]
    : typeof wf === "number"
      ? activeWards.filter((w) => w.id === wf).map((w) => ({ key: `w${w.id}`, ward: w, rows: [...all.filter((r) => homeOf(r) === w.id), ...all.filter((r) => homeOf(r) !== w.id && worksAt(r, w.id))] }))
      : branchIds.flatMap((b) => [
          ...activeWards.filter((w) => w.branchId === b).map((w) => ({ key: `w${w.id}`, ward: w, branch: multi ? branchNames[b] : undefined, rows: all.filter((r) => homeOf(r) === w.id) })),
          { key: `x${b}`, title: activeWards.some((w) => w.branchId === b) ? "ไม่ประจำวอร์ด" : (branchNames[b] ?? "ไม่ระบุสาขา"), branch: multi && activeWards.some((w) => w.branchId === b) ? branchNames[b] : undefined, rows: all.filter((r) => homeOf(r) === null && (rows[r].branch ?? 0) === b) },
        ]);

  return (
    <form action={saveRoster}>
      <input type="hidden" name="mode" value="delta" />
      <input type="hidden" name="back" value={back} />
      {Object.entries(changes).map(([k, c]) => (
        <Fragment key={k}>
          <input type="hidden" name={`${pairIds.has(k.split("_")[0]) ? "px" : "x"}_${k}`} value={c.v} />
          {wardOn && <input type="hidden" name={`w_${k}`} value={c.w} />}
        </Fragment>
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

      {wardOn && (
        <div className="mb-3 space-y-2.5">
          <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-brand-200/80 bg-white px-4 py-3 shadow-card">
            {lacks.length > 0 ? (
              <>
                <b className="text-lg font-semibold text-rose-700">คนไม่พอ {lacks.length} กะ</b>
                <div className="flex flex-wrap items-center gap-1.5">
                  {lacks.slice(0, 6).map((a) => (
                    <button key={`${a.w.id}-${a.i}-${a.h}`} type="button" onClick={() => jump(a)} className="rounded-xl bg-rose-50 px-3 py-1.5 text-[13px] font-medium text-rose-800 hover:bg-rose-100">
                      {a.w.name} · {WD[iso(dates[a.i])]} {dayText(a.i)} {a.h ? "ดึก" : "เช้า"} ขาด {a.x}
                    </button>
                  ))}
                  {lacks.length > 6 && <span className="text-xs text-stone-500">และอีก {lacks.length - 6} กะ</span>}
                </div>
              </>
            ) : activeWards.some((w) => w.minDay || w.minNight) ? (
              <b className="font-semibold text-emerald-700">คนครบตามขั้นต่ำที่ตั้งไว้</b>
            ) : (
              <span className="text-sm text-stone-600">ยังไม่ได้ตั้งจำนวนคนขั้นต่ำของแต่ละวอร์ด ตั้งแล้วระบบจะเตือนกะที่คนไม่พอ</span>
            )}
            {noWard > 0 && <span className="rounded-xl bg-amber-50 px-3 py-1.5 text-[13px] font-medium text-amber-900">ยังไม่ระบุวอร์ด {noWard} เวร</span>}
            {wardsHref && (
              <Link href={wardsHref} className="ml-auto text-sm font-medium text-brand-700 underline-offset-4 hover:underline">
                ตั้งวอร์ดและคนประจำ
              </Link>
            )}
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="เลือกวอร์ดที่จะดู">
            {[null, ...activeWards].map((w) => {
              const on = w ? wf === w.id : wf === "all";
              const n = w ? lacks.filter((a) => a.w.id === w.id).length : 0;
              return (
                <button
                  key={w?.id ?? "all"}
                  type="button"
                  aria-pressed={on}
                  onClick={() => (setOpen(null), setWf(w ? w.id : "all"))}
                  className={cn("flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium", on ? "border-brand-700 bg-brand-700 text-white" : "border-brand-200 bg-white text-brand-900 hover:bg-brand-50")}
                >
                  {w && <span className="size-3 rounded-full ring-1 ring-black/10" style={{ background: w.color }} />}
                  {w ? w.name : "ทุกวอร์ด"}
                  {w && multi && <span className="text-xs font-normal opacity-75">{branchNames[w.branchId]}</span>}
                  {n > 0 && <span className="rounded-full bg-rose-700 px-1.5 text-xs text-white">{n}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div ref={rosterBox} data-roster-box aria-label="ตารางเวรทั้งเดือน" role="region" tabIndex={0}
        className="max-h-[75dvh] overflow-auto scroll-pt-14 rounded-3xl border border-brand-200/80 bg-white shadow-card print:max-h-none print:overflow-visible">
        <table className="w-full min-w-[1420px] table-fixed border-collapse text-xs">
          <colgroup>
            <col className="w-36 sm:w-56" />
            {dates.map((d) => (
              <col key={d} />
            ))}
            <col className="w-11" />
          </colgroup>
          <thead className="sticky top-0 z-20 bg-brand-50 shadow-sm">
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
            {groups.map((g) => {
              const shown = g.rows.filter(vis).length;
              // กลุ่มที่ไม่มีใครแสดง: วอร์ดยังต้องเห็นจำนวนคน · กลุ่มอื่นซ่อน
              const w = g.ward;
              return (
              <Fragment key={g.key}>
            {wardOn && (w || shown > 0) && (
              <tr>
                <td colSpan={dates.length + 2} className="p-0" style={w ? { background: w.color, color: onColor(w.color) } : undefined}>
                  <div className={cn("sticky left-0 flex w-max max-w-[calc(100vw-3rem)] flex-wrap items-center gap-x-4 gap-y-0.5 px-3 py-2 text-[13px]", !w && "text-brand-900")}>
                    <b className="text-[15px] font-semibold">{w ? w.name : g.title}</b>
                    {g.branch && <span>{g.branch}</span>}
                    <span>{w ? `ประจำ ${all.filter((r) => homeOf(r) === w.id).length} คน` : `${shown} คน`}</span>
                    {w && w.patients !== null && <span>คนไข้ {w.patients} คน</span>}
                    {w && (w.minDay > 0 || w.minNight > 0) && <span>ต้องมีอย่างน้อย เช้า {w.minDay} ดึก {w.minNight}</span>}
                    {!w && g.rows.some(needsWard) && <span className="text-stone-600">เลือกวอร์ดเป็นรายวัน: กดที่ช่อง แล้วเลือกวอร์ดใต้รายการเวร</span>}
                  </div>
                </td>
              </tr>
            )}
            {g.rows.map((r) => { const row = rows[r]; return (
              <tr key={row.id} className="border-t border-brand-100" hidden={!vis(r)}>
                <td className="sticky left-0 z-10 bg-white px-3 py-1.5 break-words">
                  <span className="block leading-snug font-medium text-brand-900">
                    {row.name}
                    {wardOn && row.lead && homeOf(r) !== null && <span className="ml-1 rounded bg-brand-100 px-1 text-[10px] text-brand-800">หัวหน้าวอร์ด</span>}
                  </span>
                  <span className="block text-[10px] leading-snug text-stone-500">
                    {row.sub}
                    {w && homeOf(r) !== w.id && ` · ${homeOf(r) ? `จาก ${wardById.get(homeOf(r)!)?.name}` : "ไม่ประจำวอร์ด"}`}
                  </span>
                </td>
                {dates.map((d, i) => {
                  const s = shiftOf(r, i);
                  const c = row.cells[i];
                  const changed = key(r, i) in changes || key(r, i) in offChanges;
                  const o = offOf(r, i);
                  const active = open?.r === r && open?.i === i;
                  const at = wardOn && s ? wardAt(r, i) : {};
                  const home = homeOf(r);
                  // ป้ายวอร์ดใต้เวร: เฉพาะวันที่ไปลงวอร์ดอื่น · ยังไม่ระบุวอร์ด = ไม่มีป้าย (นับรวมไว้บนแถบด้านบน)
                  const away = [...new Set(Object.values(at))].filter((x) => x !== home || (x === null && needsWard(r)));
                  const chips = away.flatMap((x) => (x && wardById.get(x)) || []);
                  const picked = moving?.r === r && moving?.i === i;
                  return (
                    <td key={d} className={cn("relative p-0.5", d === today && "bg-brand-50/70")}>
                      <button
                        type="button"
                        data-cell
                        data-r={r}
                        data-i={i}
                        aria-expanded={active}
                        onClick={(e) => {
                          if (performance.now() - dragged.current < 300) return;
                          if (moving) return trade(moving, { r, i });
                          if (active) return setOpen(null);
                          setTip(null);
                          setHalf("all");
                          const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          setOpen({ r, i, rect: { top: b.top, bottom: b.bottom, left: b.left } });
                        }}
                        title={[c.l && `ลา: ${c.l}${c.lh ? " (บางช่วง)" : ""}`, ...away.map((x) => (x ? wardById.get(x)?.name : "ยังไม่ระบุวอร์ด")), o && (o === "must" ? "ขอหยุด (ดำ · ต้องหยุดจริง)" : "ขอหยุด (เทา · สลับได้)"), s ? `${s.label} ${s.time}` : valueOf(r, i) === "off" ? "หยุด" : "ไม่มีเวร (ไม่ต้องมาทำงาน)"].filter(Boolean).join(" · ")}
                        className={cn(
                          "block w-full truncate rounded-md py-1 text-center text-[11px] font-medium",
                          o === "must" ? "bg-stone-900 text-red-500" : o === "prefer" ? "bg-stone-300 text-red-600" : s ? s.tone : valueOf(r, i) === "off" ? OFF_TONE : "border border-dashed border-stone-200 bg-white",
                          valueOf(r, i) && !changed && "ring-1 ring-brand-500",
                          changed && "ring-2 ring-amber-500",
                          o === "must" && s && "ring-2 ring-rose-500",
                          c.l && !c.lh && "bg-rose-100 text-rose-800",
                          c.l && s && "ring-2 ring-rose-500",
                          active && "ring-2 ring-brand-700 ring-offset-1",
                          picked && "outline-3 outline-dashed outline-brand-700",
                        )}
                      >
                        {s ? s.label : c.l ? "ลา" : valueOf(r, i) === "off" || o ? "หยุด" : " "}
                      </button>
                      {chips.length > 0 && (
                        <span className="mt-0.5 grid gap-px" title={chips.length > 1 ? "บน = เช้า · ล่าง = ดึก" : undefined}>
                          {chips.map((w) => (
                            <WardChip key={w.id} ward={w} short className="min-w-0 rounded-[4px] px-0 text-[10px] leading-[1.35]" />
                          ))}
                        </span>
                      )}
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
            ); })}
            {w &&
              ([0, 1] as const).map((h) => (
                <tr key={h} className={cn("bg-brand-50/60 text-[12px] text-brand-900", !h && "border-t border-brand-200")}>
                  <td className="sticky left-0 z-10 bg-brand-50 px-3 py-1 font-medium">{h ? "รวมดึก" : "รวมเช้า"}</td>
                  {dates.map((d, i) => {
                    const n = count.get(w.id)![i][h];
                    const low = d >= today && n < minOf(w, h);
                    return (
                      <td key={d} id={`wt-${w.id}-${i}-${h}`} className={cn("text-center font-semibold tabular-nums", low ? "bg-rose-100 text-rose-700" : !n && "font-normal text-stone-400")} title={low ? `ขาด ${minOf(w, h) - n} คน` : undefined}>
                        {n}
                      </td>
                    );
                  })}
                  <td />
                </tr>
              ))}
            {wardOn && (w || shown > 0) && (
              <tr className="print:hidden">
                <td colSpan={dates.length + 2} className="p-0">
                  <div
                    data-ward-scroll
                    role="region"
                    aria-label={`เลื่อนวันที่ ${w?.name ?? g.title} ${g.branch ?? ""}`}
                    tabIndex={0}
                    className="sticky left-0 w-[var(--visible-width)] overflow-x-auto overflow-y-hidden bg-brand-50"
                    onScroll={(e) => {
                      const box = rosterBox.current;
                      if (box && box.scrollLeft !== e.currentTarget.scrollLeft) box.scrollLeft = e.currentTarget.scrollLeft;
                    }}
                  >
                    <div className="h-px w-[var(--month-width)]" />
                  </div>
                </td>
              </tr>
            )}
              </Fragment>
              );
            })}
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
                mobile ? "inset-x-0 bottom-0 max-h-[75vh] rounded-t-3xl p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" : wardOn ? "max-h-[min(34rem,calc(100vh-1rem))] w-64 rounded-2xl p-1.5" : "max-h-80 w-52 rounded-2xl p-1.5",
              )}
            >
              {mobile && <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-stone-300" />}
              <p className={cn("px-2 pt-1 pb-1.5 text-stone-500", mobile ? "text-sm" : "text-[11px]")}>
                <b className="font-semibold text-brand-900">{rows[open.r].name}</b> · {WD[iso(dates[open.i])]} {Number(dates[open.i].slice(8))}
              </p>
              {rows[open.r].cells[open.i].l && (
                <p className="mx-1 mb-1.5 rounded-lg bg-rose-50 px-2 py-1.5 text-xs text-rose-800">
                  อนุมัติลาแล้ว: {rows[open.r].cells[open.i].l}
                  {rows[open.r].cells[open.i].lh ? " (บางช่วงของวัน)" : ""}
                </p>
              )}
              {shiftOf(open.r, open.i) && dates[open.i] >= today && (
                <MenuItem
                  big={mobile}
                  active={false}
                  onClick={() => {
                    setMoving({ r: open.r, i: open.i });
                    setTip(null);
                    setOpen(null);
                  }}
                >
                  <Icon name="arrowRight" className="size-4 text-brand-700" />
                  ย้ายหรือสลับเวรนี้
                </MenuItem>
              )}
              {rows[open.r].cells[open.i].r && (
                <MenuItem big={mobile} onClick={() => pick("")} active={valueOf(open.r, open.i) === ""}>
                  ตามกะประจำ ({byId.get(String(rows[open.r].cells[open.i].r))?.label})
                </MenuItem>
              )}
              {menuGroups(open.r).map((g) => (
                <Fragment key={g.label ?? "all"}>
                  {g.label && <p className="px-2 pt-2 pb-1 text-sm font-medium text-brand-700">{g.label}</p>}
                  {g.shifts.map((s) => (
                    <MenuItem key={s.id} big={mobile} onClick={() => pick(String(s.id))} active={valueOf(open.r, open.i) === String(s.id)}>
                      <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", s.tone)}>{s.label}</span>
                      <span className="ml-auto text-[11px] text-stone-500 tabular-nums">{s.time}</span>
                    </MenuItem>
                  ))}
                  {g.off && !rows[open.r].pair && (
                    <MenuItem big={mobile} onClick={() => pick("off")} active={valueOf(open.r, open.i) === "off"}>
                      <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-semibold", OFF_TONE)}>หยุด</span>
                    </MenuItem>
                  )}
                </Fragment>
              ))}
              {!rows[open.r].cells[open.i].r && (
                <MenuItem big={mobile} onClick={() => pick("")} active={valueOf(open.r, open.i) === ""}>
                  <span className="rounded border border-dashed border-stone-300 px-1.5 py-0.5 text-[11px] text-stone-500">ว่าง</span>
                  <span className="ml-auto text-[11px] text-stone-500">ไม่มีเวร</span>
                </MenuItem>
              )}
              {wardOn && shiftOf(open.r, open.i) && activeWards.some((w) => w.branchId === rows[open.r].branch) && (
                <div className="mt-1.5 border-t border-brand-100 px-1 pt-2">
                  <div className="flex items-center justify-between px-1 pb-1.5">
                    <p className={cn("text-stone-600", mobile ? "text-sm" : "text-xs")}>ขึ้นเวรที่วอร์ด</p>
                    {shiftOf(open.r, open.i)!.h.day && shiftOf(open.r, open.i)!.h.night && (
                      <span className="inline-flex rounded-lg bg-brand-100/70 p-0.5 text-xs">
                        {(
                          [
                            ["all", "ทั้งเวร"],
                            ["d", "เช้า"],
                            ["n", "ดึก"],
                          ] as const
                        ).map(([k, t]) => (
                          <button key={k} type="button" aria-pressed={half === k} onClick={() => setHalf(k)} className={cn("rounded-md px-2 py-1", half === k && "bg-white font-semibold shadow-sm")}>
                            {t}
                          </button>
                        ))}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {activeWards
                      .filter((w) => w.branchId === rows[open.r].branch)
                      .map((w) => {
                        const a = wardAt(open.r, open.i);
                        const cur = (half === "d" ? [a.d] : half === "n" ? [a.n] : Object.values(a)).every((x) => x === w.id);
                        return (
                          <button
                            key={w.id}
                            type="button"
                            data-ward={w.id}
                            aria-pressed={cur}
                            onClick={() => pickWard(w.id)}
                            className={cn("truncate rounded-lg px-1 text-center text-xs font-semibold", mobile ? "py-3" : "py-2", cur && "ring-2 ring-brand-900 ring-offset-1")}
                            style={{ background: w.color, color: onColor(w.color) }}
                          >
                            {w.name}
                            {homeOf(open.r) === w.id && " (ประจำ)"}
                          </button>
                        );
                      })}
                  </div>
                </div>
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
        {(moving || tip) && (
          <div role="status" className={cn("flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm font-medium", tip?.bad ? "bg-rose-100 text-rose-900" : "bg-brand-100 text-brand-900")}>
            <span>{moving ? `กำลังย้ายเวร ${rows[moving.r].name.split(" ")[0]} ${shiftOf(moving.r, moving.i)?.label ?? ""} วันที่ ${dayText(moving.i)} · กดช่องปลายทาง (ว่าง = ย้าย มีเวร = สลับ)` : tip!.text}</span>
            <button type="button" onClick={() => (setMoving(null), setTip(null))} className="shrink-0 rounded-lg px-2 py-1 underline-offset-4 hover:underline">
              {moving ? "ยกเลิก" : "ปิด"}
            </button>
          </div>
        )}
        <p className="px-2 text-xs text-stone-500">
          กดที่ช่องเพื่อเลือกเวร · ลากเวรไปวางช่องอื่นเพื่อย้ายหรือสลับ · ช่องว่าง = ไม่มีเวร · กรอบส้ม = แก้แล้วยังไม่บันทึก · กรอบน้ำตาล = จัดไว้แล้ว · ช่องดำ/เทา = พนักงานขอหยุด (ยังแสดงเวรเดิม){rows.some((r) => r.cells.some((c) => c.x)) && " · กรอบเส้นประ = เวรของอีกแผนก (คนทำ 2 ฝ่าย)"}
          {nChanged > 0 && <b className="ml-2 text-amber-700">แก้ไว้ {nChanged} ช่อง</b>}
        </p>
        <div className="flex gap-2">
          {past.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setChangesRaw(past.at(-1)!.c);
                setOffChanges(past.at(-1)!.o);
                setPast((h) => h.slice(0, -1));
                setTip(null);
              }}
              className="rounded-xl px-3 py-2 text-sm text-brand-800 hover:bg-brand-50"
            >
              ย้อนกลับ
            </button>
          )}
          {nChanged > 0 && (
            <button type="button" onClick={() => (setChangesRaw({}), setPast([]), setTip(null), setOffChanges({}))} className="rounded-xl px-3 py-2 text-sm text-stone-600 hover:bg-stone-100">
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
