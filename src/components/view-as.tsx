"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/util";
import { Icon } from "./icons";
import { SearchSelect } from "./search-select";

export type ViewOption = { id: number; name: string; role: "hr" | "manager" | "employee"; sub: string; search: string };
/** วิชาชีพ/แผนก 1 กลุ่ม และพนักงานที่ใช้เป็นตัวอย่างของกลุ่มนั้น */
export type ViewGroup = { label: string; count: number; userId: number; name: string; isTest: boolean; roster: boolean; positions: string[] };
export type EmployeeMenu = { href: string; label: string; icon: string; rosterOnly: boolean };
export type ViewSwitch = { current: string; currentLabel: string; options: ViewOption[]; groups: ViewGroup[]; currentGroup: string | null };

const ROLE_TH = { hr: "HR", manager: "หัวหน้างาน", employee: "พนักงาน" } as const;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "").replace(/[่้๊๋์]/g, "");
const GROUPS: Array<ViewOption["role"]> = ["manager", "hr", "employee"];

/**
 * ผู้ดูแลระบบ: เลือกดูระบบในมุมมองของบทบาทอื่น หรือของคนใดคนหนึ่ง (ดูได้อย่างเดียว)
 * ลิงก์ไป /api/view-as เป็น <a> ธรรมดา (ไม่ prefetch — กดจริงเท่านั้นถึงเปลี่ยน)
 */
export function ViewAsSwitcher({ view }: { view: ViewSwitch }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<ViewOption["role"]>("manager");
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);
  const counts = useMemo(() => Object.fromEntries(GROUPS.map((g) => [g, view.options.filter((o) => o.role === g).length])), [view.options]);
  const list = useMemo(() => {
    const n = norm(q);
    // ค้นหา = หาจากทุกบทบาท · ไม่ค้นหา = ตามแท็บที่เลือก
    return view.options.filter((o) => (n ? o.search.includes(n) : o.role === tab)).slice(0, 80);
  }, [view.options, q, tab]);
  const viewing = view.current !== "self";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition",
          viewing ? "bg-amber-100 text-amber-900 ring-1 ring-amber-300 hover:bg-amber-50" : "text-brand-800 hover:bg-white",
        )}
      >
        <Icon name="shield" className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block text-[11px] opacity-75">ดูในมุมมอง</span>
          <span className="block truncate font-medium">{viewing ? view.currentLabel : "ผู้ดูแลระบบ (ตัวเอง)"}</span>
        </span>
        <Icon name="chevronRight" className="size-4 shrink-0 opacity-60" />
      </button>

      {open &&
        createPortal(
          <div className="fixed inset-0 z-[60] flex items-end justify-center bg-brand-900/50 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={() => setOpen(false)}>
            <div
              role="dialog"
              aria-label="เลือกมุมมอง"
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[85vh] w-full flex-col rounded-t-3xl bg-white shadow-2xl sm:max-w-lg sm:rounded-3xl"
            >
              <div className="flex items-start gap-3 border-b border-brand-100 p-4">
                <span className="min-w-0 flex-1">
                  <span className="block text-lg font-semibold text-brand-900">ดูในมุมมอง</span>
                  <span className="block text-xs text-stone-500">เห็นเมนูและข้อมูลแบบที่บทบาท/คนนั้นเห็น · ดูได้อย่างเดียว บันทึกหรือแก้ไขไม่ได้ · ระบบบันทึกประวัติการเปลี่ยนมุมมอง</span>
                </span>
                <button type="button" onClick={() => setOpen(false)} className="rounded-xl p-2 text-brand-700 hover:bg-brand-50" aria-label="ปิด">
                  <Icon name="x" className="size-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 p-4 pb-2">
                <a
                  href="/api/view-as?to=self"
                  className={cn("rounded-2xl border px-3 py-2.5 text-sm", view.current === "self" ? "border-brand-500 bg-brand-50 font-semibold text-brand-900" : "border-brand-200 hover:bg-brand-50")}
                >
                  ผู้ดูแลระบบ
                  <span className="block text-[11px] font-normal text-stone-500">มุมมองปกติของคุณ</span>
                </a>
                <a
                  href="/api/view-as?to=hr"
                  className={cn("rounded-2xl border px-3 py-2.5 text-sm", view.current === "hr" ? "border-brand-500 bg-brand-50 font-semibold text-brand-900" : "border-brand-200 hover:bg-brand-50")}
                >
                  HR
                  <span className="block text-[11px] font-normal text-stone-500">เมนูฝ่ายบุคคล (ไม่มีตั้งค่าระบบ)</span>
                </a>
              </div>

              <div className="px-4 pt-2">
                <p className="mb-2 text-xs font-semibold text-brand-600">หรือดูแบบที่คนใดคนหนึ่งเห็น</p>
                <label className="relative block">
                  <Icon name="search" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="ค้นหา รหัส ชื่อ ชื่อเล่น แผนก"
                    className="w-full rounded-xl border border-brand-200 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-200"
                  />
                </label>
                {!q && (
                  <div className="mt-2 grid grid-cols-3 gap-1 rounded-2xl bg-brand-50 p-1" role="tablist">
                    {GROUPS.map((g) => (
                      <button
                        key={g}
                        type="button"
                        role="tab"
                        aria-selected={tab === g}
                        onClick={() => setTab(g)}
                        className={cn("rounded-xl px-2 py-1.5 text-sm", tab === g ? "bg-white font-semibold text-brand-900 shadow-sm" : "text-stone-600")}
                      >
                        {ROLE_TH[g]} <span className="text-xs text-stone-400">{counts[g]}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <ul className="mt-2 min-h-40 flex-1 overflow-y-auto px-2 pb-4">
                {list.map((o) => {
                  const active = view.current === `u:${o.id}`;
                  return (
                    <li key={o.id}>
                      <a href={`/api/view-as?to=u:${o.id}`} className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-brand-50", active && "bg-amber-50 ring-1 ring-amber-300")}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-brand-900">{o.name}</span>
                          <span className="block truncate text-xs text-stone-500">{o.sub}</span>
                        </span>
                        <span className="shrink-0 rounded-md bg-brand-100 px-1.5 py-0.5 text-[11px] font-medium text-brand-800">{ROLE_TH[o.role]}</span>
                      </a>
                    </li>
                  );
                })}
                {!list.length && <li className="p-6 text-center text-sm text-stone-500">ไม่พบรายชื่อ</li>}
              </ul>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

const GROUP_KEY = "kin-emp-menu-group";
const OPEN_KEY = "kin-emp-menu-open";
const viewHref = (g: ViewGroup, next: string) => `/api/view-as?to=u:${g.userId}&next=${encodeURIComponent(next)}`;

/**
 * ผู้ดูแลระบบ: เมนูชุดที่พนักงานเห็น เลือกได้ว่าจะดูของวิชาชีพไหน
 * มุมมองปกติ = เลือกวิชาชีพแล้วกดเมนู เปิดหน้านั้นแบบที่วิชาชีพนั้นเห็น · กำลังดูอยู่ = เปลี่ยนวิชาชีพแล้วอยู่หน้าเดิม
 */
export function EmployeeMenus({ view, menus }: { view: ViewSwitch; menus: EmployeeMenu[] }) {
  const path = usePathname();
  const viewing = view.current !== "self";
  const [label, setLabel] = useState(view.groups[0]?.label ?? "");
  const [open, setOpen] = useState(true);
  // จำวิชาชีพที่เลือกและการพับไว้ในเครื่องนี้
  useEffect(() => {
    try {
      const saved = localStorage.getItem(GROUP_KEY);
      if (saved && view.groups.some((g) => g.label === saved)) setLabel(saved);
      setOpen(localStorage.getItem(OPEN_KEY) !== "0");
    } catch {}
  }, [view.groups]);
  const remember = (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {}
  };
  if (!view.groups.length) return null;
  const group = view.groups.find((g) => g.label === (viewing ? view.currentGroup : label));

  const picker = (
    <SearchSelect
      // เปลี่ยนวิชาชีพจากที่อื่น (ค่าที่จำไว้) → เริ่มช่องใหม่ตามค่านั้น
      key={group?.label ?? ""}
      ariaLabel="เลือกวิชาชีพ"
      noClear
      placeholder="เลือกหรือพิมพ์ค้นหาวิชาชีพ"
      defaultValue={group?.label}
      options={view.groups.map((g) => ({ value: g.label, label: `${g.label} (${g.count})`, keywords: g.positions }))}
      onChoose={(v) => {
        const g = view.groups.find((x) => x.label === v);
        if (!g || g === group) return;
        setLabel(g.label);
        remember(GROUP_KEY, g.label);
        // หน้าที่พนักงานมีในเมนู = อยู่หน้าเดิม (ตารางเวรมีเฉพาะบางวิชาชีพ) · หน้าอื่น = หน้าหลัก
        if (viewing) window.location.assign(viewHref(g, menus.some((m) => m.href === path && (!m.rosterOnly || g.roster)) ? path : "/"));
      }}
    />
  );

  if (viewing)
    return (
      <div className="mb-3 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-300">
        <p className="mb-1.5 text-xs font-semibold text-amber-900">{group ? "กำลังดูเมนูของพนักงาน" : "กำลังดูในมุมมอง"}</p>
        {picker}
        <p className="mt-1.5 truncate text-[11px] text-amber-900/80">{view.currentLabel}</p>
        <a href="/api/view-as?to=self" className="mt-2 block rounded-xl bg-amber-600 px-3 py-1.5 text-center text-sm font-medium text-white hover:bg-amber-700">
          กลับเป็นผู้ดูแลระบบ
        </a>
      </div>
    );

  return (
    <div className="mt-3 rounded-2xl bg-brand-50/70 p-2 ring-1 ring-brand-200/70">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          remember(OPEN_KEY, open ? "0" : "1");
        }}
        className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-white"
      >
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block text-sm font-semibold text-brand-900">เมนูของพนักงาน</span>
          <span className="block text-[11px] text-stone-500">เปิดดูแบบที่แต่ละวิชาชีพเห็น</span>
        </span>
        <Icon name="chevronRight" className={cn("size-4 shrink-0 text-brand-700 transition-transform", open && "rotate-90")} />
      </button>
      {open && group && (
        <div className="mt-1.5">
          {picker}
          <p className="mt-1 truncate px-1 text-[11px] text-stone-500">
            {group.isTest ? "บัญชีตัวอย่าง" : "ดูจากบัญชีของ"} {group.name}
          </p>
          <ul className="mt-1">
            {menus
              .filter((m) => !m.rosterOnly || group.roster)
              .map((m) => (
                <li key={m.href}>
                  {/* ลิงก์ธรรมดา ไม่ prefetch (กดจริงเท่านั้นถึงเปลี่ยนมุมมอง) */}
                  <a href={viewHref(group, m.href)} className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm text-stone-600 hover:bg-white hover:text-brand-900">
                    <Icon name={m.icon} className="size-4 shrink-0 text-brand-500" />
                    {m.label}
                  </a>
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
}
