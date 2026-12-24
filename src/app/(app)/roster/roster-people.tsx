"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/util";

/**
 * เลือกคนที่จะแสดงในตารางจัดเวร (ช่องค้นหา + ติ๊กชื่อ)
 * ค่าเริ่มต้น = คนที่มีเวร (รอบนี้หรือ 4 สัปดาห์ก่อนหน้า) ตารางจะได้ไม่รก · ยังไม่มีใครมีเวรเลย = ทุกคนที่ทำงานตามตารางเวร
 * ติ๊กเพิ่ม/เอาออกได้ ระบบจำไว้ในเครื่องนี้ (แยกตามแผนก)
 * ซ่อนแค่การแสดงผล — ไม่ลบเวรที่จัดไว้ และไม่เปลี่ยนรูปแบบการลงเวลาของพนักงาน
 */
export type Person = { id: number; name: string; sub: string; code: string; search: string; roster: boolean; /** มีเวร/วันหยุดที่ขอในรอบนี้ หรือมีเวรใน 4 สัปดาห์ก่อนหน้า */ busy: boolean };
/** on = ติ๊กเพิ่มเอง · off = เอาออกเอง */
type Saved = { on: number[]; off: number[] };

const Ctx = createContext<{ shown: Set<number>; people: Person[]; set: (s: Saved) => void; saved: Saved } | null>(null);
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "").replace(/[่้๊๋์]/g, "");

export function PeopleProvider({ people, storageKey, children }: { people: Person[]; storageKey: string; children: React.ReactNode }) {
  const [saved, setSaved] = useState<Saved>({ on: [], off: [] });
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (v && Array.isArray(v.on) && Array.isArray(v.off)) setSaved(v);
    } catch {}
  }, [storageKey]);
  const set = (s: Saved) => {
    setSaved(s);
    try {
      localStorage.setItem(storageKey, JSON.stringify(s));
    } catch {}
  };
  const shown = useMemo(() => {
    const on = new Set(saved.on);
    const off = new Set(saved.off);
    const anyBusy = people.some((p) => p.busy);
    return new Set(people.filter((p) => !off.has(p.id) && (on.has(p.id) || (anyBusy ? p.busy : p.roster))).map((p) => p.id));
  }, [people, saved]);
  return <Ctx.Provider value={{ shown, people, set, saved }}>{children}</Ctx.Provider>;
}

/** id ที่แสดงอยู่ (ไม่มี Provider = แสดงทุกคน) */
export function useShown() {
  return useContext(Ctx)?.shown ?? null;
}

/** id ที่หัวหน้าเอาติ๊กออกเอง (ต่างจากคนที่ไม่แสดงเพราะยังไม่มีเวร) */
export function useUnticked() {
  const off = useContext(Ctx)?.saved.off;
  return useMemo(() => new Set(off ?? []), [off]);
}

/** แถวในรายการจัดทีละวัน — ซ่อนถ้าไม่ได้ติ๊ก (ช่องเลือกยังอยู่ในฟอร์ม ค่าคงเดิม จึงไม่กระทบเวรของคนนั้น) */
export function ShownLi({ id, className, children }: { id: number; className?: string; children: React.ReactNode }) {
  const shown = useShown();
  return (
    <li className={className} hidden={shown ? !shown.has(id) : false}>
      {children}
    </li>
  );
}

/** ช่องค้นหา: กดหรือพิมพ์แล้วรายชื่อเปิดลงมาให้ติ๊กว่าจะเอาใครมาจัดเวร */
export function PeoplePicker() {
  const { people, shown, saved, set } = useContext(Ctx)!;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  /** คนที่ติ๊กอยู่ตอนเปิดรายชื่อ: เอาขึ้นก่อน (จำไว้ตอนเปิด ลำดับจะได้ไม่กระโดดระหว่างติ๊ก) */
  const [first, setFirst] = useState<Set<number>>(new Set());
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const list = useMemo(() => {
    const n = norm(q);
    const hit = n ? people.filter((p) => p.search.includes(n)) : people;
    return [...hit.filter((p) => first.has(p.id)), ...hit.filter((p) => !first.has(p.id))];
  }, [people, q, first]);

  const show = () => {
    if (open) return;
    setFirst(new Set(shown));
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setQ("");
  };
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => !box.current?.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      input.current?.blur();
    };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  /** ติ๊ก/เอาออก ทีละคนหรือทั้งชุดที่ค้นเจอ */
  const tick = (ids: number[], on: boolean) => {
    const a = new Set(saved.on);
    const b = new Set(saved.off);
    for (const id of ids) {
      if (on) (b.delete(id), a.add(id));
      else (a.delete(id), b.add(id));
    }
    set({ on: [...a], off: [...b] });
  };
  const nBusy = people.filter((p) => p.busy).length;
  const quick = "rounded-xl border border-brand-200 bg-white px-3 py-1.5 text-[13px] font-medium text-brand-800 hover:bg-brand-50";

  return (
    <div ref={box} className="relative mb-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="relative w-full sm:w-[26rem]">
          <Icon name="search" className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-brand-600" />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls="roster-people-list"
            aria-label="ค้นหาและเลือกคนมาจัดเวร"
            autoComplete="off"
            value={q}
            onFocus={show}
            onClick={show}
            onChange={(e) => (show(), setQ(e.target.value))}
            placeholder="ค้นหาชื่อ เลือกคนมาจัดเวร"
            className="w-full rounded-2xl border border-brand-200 bg-white py-2.5 pr-24 pl-10 text-sm shadow-card outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
          />
          <button
            type="button"
            onClick={() => (open ? close() : (show(), input.current?.focus()))}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-xl bg-brand-700 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-brand-800"
          >
            {open ? "เสร็จ" : "เลือกคน"}
          </button>
        </div>
        <p className="text-xs text-stone-500">
          ในตารางตอนนี้ <b className="font-semibold text-brand-900">{shown.size}</b> จาก {people.length} คน
        </p>
      </div>

      {open && (
        <div id="roster-people-list" className="absolute top-full right-0 left-0 z-30 mt-1.5 rounded-2xl border border-brand-200 bg-white p-3 shadow-2xl">
          <div className="flex flex-wrap items-center gap-2">
            {q ? (
              <>
                <button type="button" onClick={() => tick(list.map((p) => p.id), true)} className={quick}>
                  ติ๊กที่ค้นเจอ ({list.length})
                </button>
                <button type="button" onClick={() => tick(list.map((p) => p.id), false)} className={quick}>
                  เอาที่ค้นเจอออก
                </button>
              </>
            ) : (
              <>
                {nBusy > 0 && (
                  <button type="button" onClick={() => set({ on: [], off: [] })} className={quick}>
                    เฉพาะคนที่มีเวร ({nBusy})
                  </button>
                )}
                <button type="button" onClick={() => tick(people.map((p) => p.id), true)} className={quick}>
                  ติ๊กทุกคน ({people.length})
                </button>
                <button type="button" onClick={() => tick(people.map((p) => p.id), false)} className={quick}>
                  เอาออกทั้งหมด
                </button>
              </>
            )}
          </div>
          <ul className="mt-2 grid max-h-[min(20rem,45vh)] grid-cols-1 gap-1 overflow-y-auto overscroll-contain sm:grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]">
            {list.map((p) => {
              const on = shown.has(p.id);
              return (
                <li key={p.id}>
                  <label className={cn("flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 hover:bg-brand-50", on && "bg-brand-50/70")}>
                    <input type="checkbox" checked={on} onChange={() => tick([p.id], !on)} className="size-4 shrink-0 accent-brand-700" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-snug font-medium break-words text-brand-900">{p.name}</span>
                      <span className="block text-[11px] leading-snug break-words text-stone-500">
                        {p.code} · {p.sub}
                      </span>
                    </span>
                    {p.busy ? (
                      <span className="shrink-0 rounded-md bg-brand-100 px-1.5 py-0.5 text-[10px] font-medium text-brand-800">มีเวร</span>
                    ) : (
                      !p.roster && <span className="shrink-0 rounded-md bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-500">กะประจำ</span>
                    )}
                  </label>
                </li>
              );
            })}
            {!list.length && <li className="col-span-full p-4 text-center text-sm text-stone-500">ไม่พบพนักงานที่ค้นหา</li>}
          </ul>
          <p className="mt-2 text-xs text-stone-500">เอาติ๊กออก = ซ่อนจากตารางเท่านั้น เวรที่จัดไว้ไม่หาย · ระบบจำไว้ในเครื่องนี้</p>
        </div>
      )}
    </div>
  );
}
