"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/util";

/**
 * เลือกคนที่จะแสดงในตารางจัดเวร (ติ๊กชื่อ + ค้นหา)
 * ค่าเริ่มต้น = คนที่ทำงานตามตารางเวร + คนที่มีเวรจัดไว้ในรอบนี้ · ติ๊กเพิ่ม/เอาออกได้ ระบบจำไว้ในเครื่องนี้ (แยกตามแผนก)
 * ซ่อนแค่การแสดงผล — ไม่ลบเวรที่จัดไว้ และไม่เปลี่ยนรูปแบบการลงเวลาของพนักงาน
 */
export type Person = { id: number; name: string; sub: string; code: string; search: string; roster: boolean; assigned: boolean };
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
    return new Set(people.filter((p) => !off.has(p.id) && (p.roster || p.assigned || on.has(p.id))).map((p) => p.id));
  }, [people, saved]);
  return <Ctx.Provider value={{ shown, people, set, saved }}>{children}</Ctx.Provider>;
}

/** id ที่แสดงอยู่ (ไม่มี Provider = แสดงทุกคน) */
export function useShown() {
  return useContext(Ctx)?.shown ?? null;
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

export function PeoplePicker() {
  const c = useContext(Ctx)!;
  const [openList, setOpenList] = useState(false);
  const [q, setQ] = useState("");
  const { people, shown, saved, set } = c;
  const list = useMemo(() => {
    const n = norm(q);
    return n ? people.filter((p) => p.search.includes(n)) : people;
  }, [people, q]);

  const toggle = (p: Person) => {
    const on = new Set(saved.on);
    const off = new Set(saved.off);
    if (shown.has(p.id)) {
      on.delete(p.id);
      off.add(p.id);
    } else {
      off.delete(p.id);
      on.add(p.id);
    }
    set({ on: [...on], off: [...off] });
  };
  /** ติ๊ก/เอาออกทั้งหมดที่เห็นในผลค้นหา */
  const setMany = (ids: number[], show: boolean) => {
    const on = new Set(saved.on);
    const off = new Set(saved.off);
    for (const id of ids) {
      if (show) (off.delete(id), on.add(id));
      else (on.delete(id), off.add(id));
    }
    set({ on: [...on], off: [...off] });
  };
  const nRoster = people.filter((p) => p.roster).length;

  return (
    <section className="rounded-2xl border border-brand-200/80 bg-white shadow-card">
      <button type="button" onClick={() => setOpenList((v) => !v)} aria-expanded={openList} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
          <Icon name="people" className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-brand-900">
            คนในตาราง {shown.size} จาก {people.length} คน
          </span>
          <span className="block text-xs text-stone-500">กดเพื่อติ๊กเลือกคนที่จะจัดเวร · ค้นหาด้วยรหัส ชื่อ หรือชื่อเล่น</span>
        </span>
        <span className="shrink-0 rounded-xl bg-brand-700 px-3 py-1.5 text-sm font-medium text-white">{openList ? "เสร็จ" : "เลือกคน"}</span>
      </button>

      {openList && (
        <div className="border-t border-brand-100 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-0 flex-1 basis-56">
              <Icon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="ค้นหา รหัส ชื่อ ชื่อเล่น ตำแหน่ง"
                className="w-full rounded-xl border border-brand-200 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
              />
            </label>
            <button type="button" onClick={() => setMany(list.map((p) => p.id), true)} className="rounded-xl border border-brand-200 px-3 py-2 text-sm text-brand-800 hover:bg-brand-50">
              ติ๊กทั้งหมด{q ? "ที่ค้นเจอ" : ""}
            </button>
            <button type="button" onClick={() => setMany(list.map((p) => p.id), false)} className="rounded-xl border border-brand-200 px-3 py-2 text-sm text-brand-800 hover:bg-brand-50">
              เอาออกทั้งหมด{q ? "ที่ค้นเจอ" : ""}
            </button>
            {(saved.on.length > 0 || saved.off.length > 0) && (
              <button type="button" onClick={() => set({ on: [], off: [] })} className="rounded-xl px-3 py-2 text-sm text-stone-600 hover:bg-stone-100">
                กลับค่าเริ่มต้น
              </button>
            )}
          </div>
          <p className="mt-2 text-xs text-stone-500">
            ค่าเริ่มต้นแสดงคนที่ทำงานตามตารางเวร ({nRoster} คน) และคนที่มีเวรจัดไว้ในรอบนี้ · การติ๊กแค่ซ่อน/แสดงในตาราง ไม่ลบเวรที่จัดไว้ · ระบบจำไว้ในเครื่องนี้
          </p>
          <ul className="mt-2 grid max-h-80 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]">
            {list.map((p) => {
              const on = shown.has(p.id);
              return (
                <li key={p.id}>
                  <label className={cn("flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 hover:bg-brand-50", on && "bg-brand-50/70")}>
                    <input type="checkbox" checked={on} onChange={() => toggle(p)} className="size-4 shrink-0 accent-brand-700" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-snug font-medium break-words text-brand-900">{p.name}</span>
                      <span className="block text-[11px] leading-snug break-words text-stone-500">
                        {p.code} · {p.sub}
                      </span>
                    </span>
                    {p.roster ? (
                      <span className="shrink-0 rounded-md bg-brand-100 px-1.5 py-0.5 text-[10px] font-medium text-brand-800">ตารางเวร</span>
                    ) : (
                      <span className="shrink-0 rounded-md bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-500">กะประจำ</span>
                    )}
                  </label>
                </li>
              );
            })}
            {!list.length && <li className="col-span-full p-4 text-center text-sm text-stone-500">ไม่พบพนักงานที่ค้นหา</li>}
          </ul>
        </div>
      )}
    </section>
  );
}
