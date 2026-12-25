"use client";

import { useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { cn } from "@/lib/util";
import { saveWardPeople } from "./actions";

type P = { id: number; name: string; sub: string; code: string; search: string; ward: number | null; lead: boolean };
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "").replace(/[่้๊๋์]/g, "");

/** ใครอยู่วอร์ดไหน — แก้หลายคนแล้วกดบันทึกครั้งเดียว (ส่งเฉพาะคนที่เปลี่ยน) */
export function PeopleForm({ people, wards, dept, branch }: { people: P[]; wards: Array<{ id: number; name: string; color: string }>; dept: number; branch: number }) {
  const [edit, setEdit] = useState<Record<number, { ward: number | null; lead: boolean }>>({});
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<number | "all" | "none">("all");
  const now = (p: P) => edit[p.id] ?? { ward: p.ward, lead: p.lead };
  const set = (p: P, v: { ward: number | null; lead: boolean }) =>
    setEdit((e) => {
      const n = { ...e };
      const x = { ward: v.ward, lead: !!v.ward && v.lead };
      if (x.ward === p.ward && x.lead === p.lead) delete n[p.id];
      else n[p.id] = x;
      return n;
    });
  const n = Object.keys(edit).length;
  // กรองตามวอร์ดที่บันทึกไว้ (ไม่ใช่ค่าที่เพิ่งเปลี่ยน แถวจะได้ไม่หายไปขณะแก้)
  const list = people.filter((p) => (only === "all" || (only === "none" ? !p.ward : p.ward === only)) && (!q || p.search.includes(norm(q))));
  const total = (w: number | null) => people.filter((p) => now(p).ward === w).length;
  const chip = (on: boolean) => cn("flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium", on ? "border-brand-700 bg-brand-700 text-white" : "border-brand-200 bg-white text-brand-900 hover:bg-brand-50");
  return (
    <form action={saveWardPeople}>
      <input type="hidden" name="dept" value={dept} />
      <input type="hidden" name="branch" value={branch} />
      {Object.entries(edit).map(([id, x]) => (
        <span key={id}>
          <input type="hidden" name={`h_${id}`} value={x.ward ?? ""} />
          {x.lead && <input type="hidden" name={`l_${id}`} value="1" />}
        </span>
      ))}
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        placeholder="ค้นหาชื่อหรือตำแหน่ง"
        aria-label="ค้นหาพนักงาน"
        className="mb-3 w-full rounded-2xl border border-brand-200 bg-white px-4 py-2.5 text-sm shadow-card outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200 sm:w-80"
      />
      <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="กรองตามวอร์ด">
        <button type="button" aria-pressed={only === "all"} onClick={() => setOnly("all")} className={chip(only === "all")}>
          ทุกคน <span className="tabular-nums opacity-75">{people.length}</span>
        </button>
        {wards.map((w) => (
          <button key={w.id} type="button" aria-pressed={only === w.id} onClick={() => setOnly(w.id)} className={chip(only === w.id)}>
            <span className="size-3 rounded-full ring-1 ring-black/10" style={{ background: w.color }} />
            {w.name} <span className="tabular-nums opacity-75">{total(w.id)}</span>
          </button>
        ))}
        <button type="button" aria-pressed={only === "none"} onClick={() => setOnly("none")} className={chip(only === "none")}>
          ไม่ประจำวอร์ด <span className="tabular-nums opacity-75">{total(null)}</span>
        </button>
      </div>
      <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {list.map((p) => {
          const x = now(p);
          return (
            <li key={p.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border bg-white px-4 py-3", edit[p.id] ? "border-amber-500" : "border-brand-200/80")}>
              <span className="min-w-0 flex-1 basis-44">
                <span className="block text-[15px] leading-snug font-medium break-words text-brand-900">{p.name}</span>
                <span className="block text-xs text-stone-500">
                  {p.code} · {p.sub}
                </span>
              </span>
              <select
                value={x.ward ?? ""}
                onChange={(e) => set(p, { ...x, ward: Number(e.target.value) || null })}
                aria-label={`วอร์ดประจำของ ${p.name}`}
                className="w-40 cursor-pointer rounded-xl border border-l-8 border-brand-200 bg-white py-2 pl-2 text-sm"
                style={{ borderLeftColor: wards.find((w) => w.id === x.ward)?.color ?? "#e7e5e4" }}
              >
                <option value="">ไม่ประจำวอร์ด</option>
                {wards.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <label className={cn("flex items-center gap-2 text-sm", x.ward ? "cursor-pointer text-brand-900" : "text-stone-400")}>
                <input type="checkbox" disabled={!x.ward} checked={x.lead} onChange={(e) => set(p, { ...x, lead: e.target.checked })} className="size-4 accent-brand-700" />
                หัวหน้าวอร์ด
              </label>
            </li>
          );
        })}
      </ul>
      {!list.length && <p className="rounded-2xl bg-white p-6 text-center text-sm text-stone-500">ไม่พบพนักงาน</p>}
      <div className="sticky bottom-3 z-20 mt-3 flex items-center justify-between gap-3 rounded-2xl border border-brand-200/80 bg-white/95 p-2 pl-4 shadow-lift backdrop-blur max-lg:bottom-24">
        <span className="text-sm text-stone-600">{n ? `เปลี่ยนไว้ ${n} คน ยังไม่บันทึก` : "เลือกวอร์ดประจำของแต่ละคน"}</span>
        <SubmitButton disabled={!n}>บันทึก{n ? ` (${n})` : ""}</SubmitButton>
      </div>
    </form>
  );
}
