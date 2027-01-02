"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { Badge, fieldClass, inputCls, Select } from "@/components/ui";
import { deptOptions } from "@/lib/dept-options";
import { effectiveHoliday, HOLIDAY_DEFAULT_QUOTA, HOLIDAY_LEGAL_MIN, type HolidayMode } from "@/lib/holiday-rules";
import { cn } from "@/lib/util";
import { saveDeptHoliday, saveEmpHoliday } from "../actions";

export type QDept = { id: number; name: string; mode: HolidayMode; quota: number | null };
export type QStaff = {
  annual?: number | null;
  id: number;
  code: string;
  name: string;
  nickname: string | null;
  deptId: number | null;
  startDate: string;
  mode: HolidayMode | null;
  quota: number | null;
  note: string | null;
  used: number;
  pending: number;
};

/** ตัดวรรณยุกต์/ช่องว่าง ให้ค้นหาไทยได้แม้พิมพ์วรรณยุกต์ไม่ตรง */
const norm = (s: string) => s.toLowerCase().replace(/[่-์\s]/g, "");
/** อักษรย่อจากชื่อ-นามสกุล (ข้ามสระหน้า เ แ โ ใ ไ เช่น เจน → จ) */
const initials = (n: string) =>
  n
    .split(" ")
    .map((w) => w.replace(/^[\u0E40-\u0E44]/, "").slice(0, 1))
    .slice(0, 2)
    .join("");

/** ตั้งสิทธิ์วันหยุดรายคน: ค้นหาชื่อ/รหัส/ชื่อเล่น → หน้าต่างตั้งค่า · ตารางคนที่ตั้งเฉพาะไว้ */
export function HolidayQuotaPeople({ depts, staff, year, calDays, calPassed }: { depts: QDept[]; staff: QStaff[]; year: number; calDays: number; calPassed: number }) {
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [cur, setCur] = useState<QStaff | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const deptById = useMemo(() => new Map(depts.map((d) => [d.id, d])), [depts]);

  const inDept = (s: QStaff) => !dept || String(s.deptId ?? "") === dept;
  const list = useMemo(() => {
    const words = norm(q.trim()) ? q.trim().split(/\s+/).map(norm) : [];
    return staff
      .filter((s) => inDept(s) && words.every((w) => norm([s.code, s.name, s.nickname ?? ""].join("|")).includes(w)))
      .slice(0, 30);
  }, [q, dept, staff]);
  const router = useRouter();
  const annualLink = (s: QStaff) => `/organization/leave-entitlements?employee=${s.id}&year=${year}`;
  const overrides = staff.filter((s) => (s.mode || s.annual !== undefined) && inDept(s));

  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (s: QStaff) => {
    if (s.annual !== undefined) return router.push(annualLink(s));
    setOpen(false);
    setQ("");
    setCur(s);
  };

  return (
    <>
      <div className="flex flex-wrap gap-2 px-5 pb-4">
        <div ref={box} className="relative min-w-64 flex-1">
          <label className="relative flex min-h-11 items-center rounded-full border border-brand-200 bg-white transition focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-100 sm:min-h-10">
            <Icon name="search" className="pointer-events-none absolute left-3.5 size-4 text-brand-500" strokeWidth={2} />
            <input
              type="search"
              value={q}
              placeholder="ค้นหาชื่อ / นามสกุล / รหัส / ชื่อเล่น เพื่อตั้งค่า"
              autoComplete="off"
              onFocus={() => setOpen(true)}
              onChange={(e) => {
                setQ(e.target.value);
                setHi(0);
                setOpen(true);
              }}
              onKeyDown={(e) => {
                if (!open) return;
                if (e.key === "ArrowDown") setHi((h) => Math.min(list.length - 1, h + 1));
                else if (e.key === "ArrowUp") setHi((h) => Math.max(0, h - 1));
                else if (e.key === "Enter" && list[hi]) pick(list[hi]);
                else if (e.key === "Escape") setOpen(false);
                else return;
                e.preventDefault();
              }}
              className="h-full w-full rounded-full bg-transparent py-2 pr-4 pl-10 text-[15px] text-brand-900 outline-none placeholder:text-stone-400 sm:text-sm"
            />
          </label>
          {open && (
            <div role="listbox" className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-80 overflow-y-auto rounded-2xl border border-brand-100 bg-white p-1.5 shadow-lift">
              {list.length ? (
                list.map((s, i) => (
                  <button
                    key={s.id}
                    type="button"
                    role="option"
                    aria-selected={i === hi}
                    onMouseEnter={() => setHi(i)}
                    onClick={() => pick(s)}
                    className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left", i === hi && "bg-brand-50")}
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800">{initials(s.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-brand-900">
                        {s.name} {s.nickname && <span className="font-normal text-stone-500">({s.nickname})</span>}
                      </span>
                      <span className="block truncate text-xs text-stone-500">
                        {s.code} · {(s.deptId && deptById.get(s.deptId)?.name) || "ไม่มีแผนก"}
                      </span>
                    </span>
                    {s.mode ? <Badge tone="amber">ตั้งเฉพาะไว้แล้ว</Badge> : <Badge>ตามแผนก</Badge>}
                  </button>
                ))
              ) : (
                <div className="px-3 py-4 text-center text-sm text-stone-500">ไม่พบพนักงาน</div>
              )}
            </div>
          )}
        </div>
        <Select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="แผนก" placeholder="แผนก: ทั้งหมด" options={deptOptions(depts)} className="w-auto min-w-44 rounded-full" />
      </div>

      <div className="overflow-x-auto border-t border-brand-100">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-brand-50/60 text-left text-xs text-brand-700">
              <th className="px-5 py-2.5 font-medium">พนักงาน</th>
              <th className="px-3 py-2.5 font-medium">แผนก</th>
              <th className="px-3 py-2.5 font-medium">วิธีหยุดของคนนี้</th>
              <th className="px-3 py-2.5 text-right font-medium">สิทธิ์/ปี</th>
              <th className="px-3 py-2.5 text-right font-medium">ใช้ไป</th>
              <th className="px-3 py-2.5 font-medium">เหตุผล</th>
              <th className="px-5 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {overrides.length ? (
              overrides.map((s) => {
                const d = s.deptId ? deptById.get(s.deptId) : undefined;
                const eff = effectiveHoliday({ holidayMode: s.mode, holidayQuota: s.quota, startDate: s.startDate }, d && { holidayMode: d.mode, holidayQuota: d.quota }, year);
                const calendar = s.annual === undefined ? eff.mode === "cal" : s.annual === null;
                return (
                  <tr key={s.id} className="border-t border-brand-50">
                    <td className="px-5 py-2.5">
                      <div className="font-medium text-brand-900">
                        {s.name} {s.nickname && <span className="font-normal text-stone-500">({s.nickname})</span>}
                      </div>
                      <div className="text-xs text-stone-500">{s.code}</div>
                    </td>
                    <td className="px-3 py-2.5">{d?.name ?? "-"}</td>
                    <td className="px-3 py-2.5">{calendar ? <Badge tone="green">หยุดตามปฏิทินบริษัท</Badge> : <Badge tone="amber">ได้สิทธิ์ตามจำนวน</Badge>}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {calendar ? `${calDays} วัน` : `${s.annual ?? eff.quota} ครั้ง`}
                      {s.annual === undefined && eff.prorated && <div className="text-xs text-stone-500">ตามสัดส่วน (เต็ม {eff.full})</div>}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{calendar ? "-" : s.used + (s.pending ? ` (+รอ ${s.pending})` : "")}</td>
                    <td className="px-3 py-2.5 text-stone-500">{s.annual !== undefined ? `เฉพาะปี ${year+543}` : s.note || "-"}</td>
                    <td className="px-5 py-2.5 text-right whitespace-nowrap">
                      {s.annual !== undefined ? <Link href={annualLink(s)} className="text-brand-700 underline">แก้สิทธิ์รายปี</Link> : <>
                      <button type="button" onClick={() => setCur(s)} className="rounded-full px-3 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50">
                        แก้ไข
                      </button>
                      <form action={saveEmpHoliday} className="inline">
                        <input type="hidden" name="employeeId" value={s.id} />
                        <input type="hidden" name="mode" value="dept" />
                        <input type="hidden" name="year" value={year} />
                        <SubmitButton variant="ghost" confirm={`ให้ ${s.name} กลับไปใช้สิทธิ์ตามแผนก?`}>
                          ลบ
                        </SubmitButton>
                      </form>
                      </>}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={7} className="px-5 py-8 text-center text-stone-500">
                  ยังไม่มีคนที่ตั้งเฉพาะ{dept ? "ในแผนกนี้" : ""} · ค้นหาชื่อด้านบนเพื่อเพิ่ม
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {cur && <PersonDialog s={cur} dept={cur.deptId ? deptById.get(cur.deptId) : undefined} year={year} calDays={calDays} calPassed={calPassed} onClose={() => setCur(null)} />}
    </>
  );
}

function PersonDialog({ s, dept, year, calDays, calPassed, onClose }: { s: QStaff; dept?: QDept; year: number; calDays: number; calPassed: number; onClose: () => void }) {
  const [mode, setMode] = useState<"dept" | HolidayMode>(s.mode ?? "dept");
  const [quota, setQuota] = useState(String(s.quota ?? dept?.quota ?? HOLIDAY_DEFAULT_QUOTA));
  const [note, setNote] = useState(s.note ?? "");

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const q = Math.max(0, Math.floor(Number(quota) || 0));
  const eff = effectiveHoliday(
    { holidayMode: mode === "dept" ? null : mode, holidayQuota: mode === "quota" ? q : null, startDate: s.startDate },
    dept && { holidayMode: dept.mode, holidayQuota: dept.quota },
    year,
  );
  const taken = s.used + s.pending;
  const warn =
    eff.mode !== "quota"
      ? ""
      : eff.quota < taken
        ? `ตั้งน้อยกว่าที่ใช้/ขอไปแล้ว (${taken} ครั้ง) · ที่ใช้ไปแล้วไม่ถูกยกเลิก แต่ยื่นเพิ่มไม่ได้`
        : eff.full < HOLIDAY_LEGAL_MIN
          ? `น้อยกว่า ${HOLIDAY_LEGAL_MIN} วัน/ปี ตามที่กฎหมายกำหนด · บันทึกได้ (เช่น Part time / สัญญาจ้างพิเศษ)`
          : "";
  const deptText = dept
    ? `${dept.name} · ${dept.mode === "cal" ? `หยุดตามปฏิทินบริษัท ${calDays} วัน` : `ได้สิทธิ์ตามจำนวน ${dept.quota ?? HOLIDAY_DEFAULT_QUOTA} ครั้ง/ปี`}`
    : "ไม่มีแผนก · หยุดตามปฏิทินบริษัท";

  const radio = (value: "dept" | HolidayMode, title: string, sub: string) => (
    <label className={cn("flex cursor-pointer gap-3 rounded-2xl border px-4 py-3 transition", mode === value ? "border-brand-400 bg-brand-50 ring-2 ring-brand-100" : "border-brand-100 hover:border-brand-200")}>
      <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1 size-4 accent-brand-600" />
      <span>
        <span className="block text-[15px] font-medium text-brand-900 sm:text-sm">{title}</span>
        <span className="block text-xs text-stone-500">{sub}</span>
      </span>
    </label>
  );

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-brand-900/45 backdrop-blur-[2px] sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`ตั้งสิทธิ์วันหยุด ${s.name}`}
        onClick={(e) => e.stopPropagation()}
        className="animate-in max-h-[92dvh] w-full overflow-y-auto rounded-t-[28px] bg-white px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-lift sm:max-w-lg sm:rounded-[28px]"
      >
        <form action={saveEmpHoliday} className="space-y-3">
          <input type="hidden" name="employeeId" value={s.id} />
          <input type="hidden" name="year" value={year} />
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-semibold text-brand-900">ตั้งสิทธิ์วันหยุดรายคน</h2>
            <button type="button" onClick={onClose} className="rounded-full px-3 py-1 text-sm text-stone-500 hover:bg-stone-100">
              ปิด
            </button>
          </div>
          <div className="flex items-center gap-3 rounded-2xl bg-brand-50/60 px-3 py-2.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-100 font-semibold text-brand-800">{initials(s.name)}</span>
            <div className="min-w-0">
              <div className="truncate font-medium text-brand-900">
                {s.name} {s.nickname && <span className="font-normal text-stone-500">({s.nickname})</span>}
              </div>
              <div className="truncate text-xs text-stone-500">
                {s.code} · {dept?.name ?? "ไม่มีแผนก"}
              </div>
            </div>
          </div>

          {radio("dept", "ตามแผนก", deptText)}
          {radio("cal", "หยุดตามปฏิทินบริษัท", `หยุดนักขัตฤกษ์ทั้ง ${calDays} วันอัตโนมัติ ไม่ต้องขอ`)}
          {radio("quota", "ได้สิทธิ์ตามจำนวน (กำหนดเอง)", "เลือกวันหยุดเองแล้วขออนุมัติ เหมือนยื่นลา")}

          {mode === "quota" && (
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-brand-800">จำนวนครั้งต่อปี</span>
              <span className="flex items-center gap-2">
                <input name="holidayQuota" type="number" min={0} max={60} required value={quota} onChange={(e) => setQuota(e.target.value)} className={fieldClass("w-28 text-right")} />
                <span className="text-sm text-stone-600">ครั้ง / ปี</span>
              </span>
            </label>
          )}
          {mode !== "dept" && (
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-brand-800">เหตุผล (ไม่บังคับ แสดงในตาราง)</span>
              <input name="holidayNote" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="เช่น Part time ตามสัญญา / ประจำออฟฟิศ" className={inputCls} />
            </label>
          )}

          <div className="grid grid-cols-3 gap-2">
            {(eff.mode === "cal"
              ? [
                  ["หยุดตามปฏิทินปีนี้", `${calDays} วัน`],
                  ["ผ่านไปแล้ว", `${calPassed} วัน`],
                  ["เหลือ", `${Math.max(0, calDays - calPassed)} วัน`],
                ]
              : [
                  [eff.prorated ? `สิทธิ์ปีนี้ (เต็ม ${eff.full})` : "สิทธิ์ปีนี้", `${eff.quota} ครั้ง`],
                  ["ใช้ไป", `${s.used} ครั้ง` + (s.pending ? ` +รอ ${s.pending}` : "")],
                  ["คงเหลือ", `${Math.max(0, eff.quota - taken)} ครั้ง`],
                ]
            ).map(([k, v], i) => (
              <div key={k} className={cn("rounded-xl px-3 py-2", i === 2 ? "bg-emerald-50 text-emerald-800" : "bg-stone-50")}>
                <div className="text-xs text-stone-500">{k}</div>
                <div className="font-semibold tabular-nums">{v}</div>
              </div>
            ))}
          </div>
          {eff.prorated && eff.mode === "quota" && (
            <p className="text-xs text-stone-500">
              เริ่มงานกลางปี ได้สิทธิ์ตามสัดส่วนเดือนที่ทำงาน ({eff.full} × {12 - Number(s.startDate.slice(5, 7)) + 1}/12)
            </p>
          )}
          {warn && (
            <p className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
              <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
              {warn}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="rounded-full px-4 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50">
              ยกเลิก
            </button>
            <SubmitButton>บันทึก</SubmitButton>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}


/** แถวตั้งค่าของแผนก: เลือกวิธีหยุด + จำนวนครั้ง/ปี (ช่องจำนวนแสดงเฉพาะแบบได้สิทธิ์ตามจำนวน) */
export function DeptHolidayForm({ d, year }: { d: QDept; year: number }) {
  const [mode, setMode] = useState<HolidayMode>(d.mode);
  const [quota, setQuota] = useState(String(d.quota ?? HOLIDAY_DEFAULT_QUOTA));
  const dirty = mode !== d.mode || (mode === "quota" && Number(quota) !== (d.quota ?? HOLIDAY_DEFAULT_QUOTA));
  return (
    <form action={saveDeptHoliday} className="flex flex-wrap items-center justify-end gap-2">
      <input type="hidden" name="id" value={d.id} />
      <input type="hidden" name="year" value={year} />
      <select name="holidayMode" value={mode} onChange={(e) => setMode(e.target.value as HolidayMode)} aria-label={`วิธีหยุดของแผนก${d.name}`} className={cn("kin-select", fieldClass("w-auto min-w-60"))}>
        <option value="cal">หยุดตามปฏิทินบริษัท</option>
        <option value="quota">ได้สิทธิ์ตามจำนวน เลือกวันเอง</option>
      </select>
      <span className={cn("flex items-center gap-1.5", mode !== "quota" && "invisible")}>
        <input
          name="holidayQuota"
          type="number"
          min={0}
          max={60}
          value={quota}
          onChange={(e) => setQuota(e.target.value)}
          disabled={mode !== "quota"}
          aria-label="จำนวนครั้งต่อปี"
          className={fieldClass("w-20 text-right")}
        />
        <span className="text-sm whitespace-nowrap text-stone-600">ครั้ง/ปี</span>
      </span>
      <SubmitButton variant={dirty ? "primary" : "secondary"}>บันทึก</SubmitButton>
    </form>
  );
}
