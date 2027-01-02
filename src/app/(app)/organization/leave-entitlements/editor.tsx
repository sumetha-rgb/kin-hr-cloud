"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LeaveBalanceList } from "@/components/leave-balance-list";
import { btn, Input, Select } from "@/components/ui";
import { balanceFor, ruleError, sameRule, type LeaveBalance, type LeaveRule } from "@/lib/leave-rules";
import { HOLIDAY_LEGAL_MIN, PH_CODE } from "@/lib/holiday-rules";
import { saveEntitlements } from "./actions";

type Person = { id: number; code: string; firstName: string; lastName: string; nickname: string | null; department: string | null };
type Event = { time: string; actor: string; reason: string; edits: string[] };
const norm = (s: string) => s.toLowerCase().replace(/[่-์\s]/g, "");
const nameOf = (p: Person) => `${p.firstName} ${p.lastName}`;
const left = (d: ReturnType<typeof balanceFor>) => d.calendar ? "ตามปฏิทิน" : d.quota === null ? "ไม่จำกัด" : d.quota === 0 ? "ไม่มีสิทธิ์" : d.remaining;
const initial = (b: LeaveBalance) => b.rule.mode === "custom" ? String(b.rule.days) : String(b.base ?? "");

export function EntitlementEditor({ staff, employeeId, year, thisYear, rows, history, visibility }: {
  visibility: { maternity: boolean; leaveBalance: boolean };
  staff: Person[]; employeeId: number; year: number; thisYear: number; rows: LeaveBalance[]; history: Event[];
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Record<number, { mode: LeaveRule["mode"]; amount: string }>>({});
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const person = staff.find((p) => p.id === employeeId)!;
  const filtered = staff.filter((p) => norm([p.code, nameOf(p), p.nickname, p.department].join(" ")).includes(norm(query)));
  const items = rows.map((b) => {
    const { mode, amount } = draft[b.id] ?? { mode: b.rule.mode, amount: initial(b) };
    const rule: LeaveRule = mode === "custom" ? { mode, days: amount === "" ? NaN : Number(amount) } : { mode };
    const changed = !sameRule(b.rule, rule);
    return { b, mode, amount, rule, changed, d: balanceFor(b, rule), issue: changed ? ruleError(b, rule) : null };
  });
  const changes = items.filter((i) => i.changed).map(({ b, rule }) => ({ id: b.id, base: b.base, before: b.rule, after: rule }));
  const invalid = items.some((i) => i.issue);
  function reset() {
    setDraft({}); setReason(""); setError(""); setMessage("");
  }
  function go(id: number, y: number) {
    if (id === employeeId && y === year) return;
    if ((changes.length || reason.trim()) && !confirm("ทิ้งการแก้ไขที่ยังไม่บันทึก แล้วเปลี่ยนรายการหรือไม่?")) return;
    start(() => router.replace(`/organization/leave-entitlements?employee=${id}&year=${y}`, { scroll: false }));
  }
  function save() {
    if (busy || invalid || !changes.length) return;
    if (!reason.trim()) { setError("กรุณาระบุเหตุผล"); return; }
    start(async () => {
      try {
        const result = await saveEntitlements({ employeeId, year, reason, changes });
        if (result.error) { setError(result.error); return; }
        reset();
        setMessage(`บันทึกสิทธิ์ของ ${person.code} ปี ${year + 543} แล้ว`);
      } catch {
        setError("ยืนยันผลการบันทึกไม่ได้ กรุณาโหลดหน้าใหม่เพื่อตรวจสอบยอด");
      }
    });
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-brand-900">สิทธิ์การลารายบุคคล</h2>
          <p className="text-sm text-stone-600">กำหนดเฉพาะปีที่เลือก ปีอื่นยังใช้สิทธิ์เดิม</p>
        </div>
        <label className="flex items-center gap-3 whitespace-nowrap">ปีสิทธิ์
          <Select value={year} disabled={busy} onChange={(e) => go(employeeId, Number(e.target.value))}
            options={[...new Set([year, ...Array.from({ length: 11 }, (_, i) => thisYear + 5 - i)])].sort((a,b) => b-a).map((y) => ({ value: y, label: String(y + 543) + (y === thisYear ? " (ปีนี้)" : "") }))} />
        </label>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[275px_minmax(0,1fr)]">
        <aside className="rounded-3xl border border-brand-200 bg-white p-3 shadow-card">
          <div className="mb-3 flex justify-between px-1"><b>พนักงาน</b><span className="text-sm text-stone-600">{filtered.length} คน</span></div>
          <Input type="search" aria-label="ค้นหาพนักงาน" placeholder="ค้นหาชื่อ รหัส หรือแผนก" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="mt-2 flex gap-1 overflow-auto xl:max-h-[590px] xl:flex-col">
            {filtered.map((p) => (
              <button type="button" key={p.id} aria-pressed={p.id === employeeId} disabled={busy} onClick={() => go(p.id, year)}
                className="flex shrink-0 items-center gap-3 rounded-2xl p-3 text-left hover:bg-brand-50 aria-pressed:bg-brand-100">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700">{p.firstName[0]}{p.lastName[0]}</span>
                <span className="text-sm font-medium">{nameOf(p)}<span className="block text-xs font-normal text-stone-600">{p.code} · {p.department ?? "ไม่ระบุแผนก"}</span></span>
                {p.id === employeeId && <span className="ml-auto text-brand-700">✓</span>}
              </button>
            ))}
            {!filtered.length && <p className="p-3 text-sm text-stone-500">ไม่พบพนักงาน</p>}
          </div>
        </aside>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="min-w-0 overflow-hidden rounded-3xl border border-brand-200 bg-white shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 p-4">
            <div><h3 className="text-lg font-semibold">{nameOf(person)}</h3><p className="text-sm text-stone-600">{person.code} · {person.department} · ปี {year + 543}</p></div>
            <div className="flex flex-wrap items-center gap-1">
              <button type="button" className={btn.ghost} onClick={() => { setHistoryOpen(true); dialog.current?.showModal(); }}>ประวัติ</button>
              <button type="button" className={btn.secondary} disabled={invalid} onClick={() => { setHistoryOpen(false); dialog.current?.showModal(); }}>มุมมองพนักงาน</button>
            </div>
          </div>
          <fieldset disabled={busy} className="min-w-0">
            <div className="hidden grid-cols-[1.35fr_1.3fr_5rem_0.6fr_0.75fr_1fr] items-center gap-2 bg-brand-50 px-4 py-3 text-center text-sm text-brand-800 md:grid">
              <span className="text-left">ประเภทการลา</span><span>วิธีกำหนดสิทธิ์</span><span>วัน/ปี</span><span>ใช้ไป</span><span>รออนุมัติ</span><span>คงเหลือ</span>
            </div>
            {items.map(({ b, mode, amount, d, issue, changed }) => {
              const ph = b.code === PH_CODE;
              const change = (m: LeaveRule["mode"], n: string) => {
                setDraft({ ...draft, [b.id]: { mode: m, amount: n } }); setMessage(""); setError("");
              };
              return (
                <div key={b.id} className={`border-b border-brand-100 p-4 ${changed ? "bg-amber-50/50" : ""}`}>
                  <div className="grid grid-cols-3 items-center gap-2 text-center text-sm md:grid-cols-[1.35fr_1.3fr_5rem_0.6fr_0.75fr_1fr]">
                    <div className="text-left font-medium">{b.name}
                      <p className="text-xs font-normal text-stone-500">{ph ? "ค่าเดิม" : "องค์กร"} {b.base === null ? ph ? "ตามปฏิทิน" : "ไม่จำกัด" : `${b.base} วัน`}</p>
                    </div>
                    <Select aria-label={`สิทธิ์ ${b.name}`} value={mode} className="w-full min-w-0 pl-2 text-sm"
                      onChange={(e) => change(e.target.value as LeaveRule["mode"], amount)}
                      options={[
                        { value: "default", label: ph ? "ตามค่าเดิม" : "ตามองค์กร" },
                        { value: "custom", label: "กำหนดเอง" },
                        ph ? { value: "calendar", label: "ตามปฏิทิน" } : { value: "unlimited", label: "ไม่จำกัด" },
                      ]} />
                    <div><span className="block text-xs text-stone-500 md:hidden">วัน/ปี</span>
                      {mode === "custom" ?
                        <Input type="number" aria-label={`จำนวนวัน ${b.name}`} required min={ph ? HOLIDAY_LEGAL_MIN : 0} max={366} step={ph ? 1 : 0.5}
                          className="px-1 text-center font-semibold" value={amount} onChange={(e) => change(mode, e.target.value)} /> : d.quota ?? "—"}
                    </div>
                    <div><span className="block text-xs text-stone-500 md:hidden">ใช้ไป</span>{b.used}</div>
                    <div className={b.pending ? "text-amber-700" : ""}><span className="block text-xs text-stone-500 md:hidden">รออนุมัติ</span>{b.pending}</div>
                    <div><span className="block text-xs text-stone-500 md:hidden">คงเหลือ</span>
                      <span className={`inline-block rounded-xl px-2 py-1 font-semibold ${issue ? "bg-rose-50 text-rose-700" : d.quota ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-stone-600"}`}>{issue ? "ตรวจสอบ" : left(d)}</span>
                    </div>
                  </div>
                  {issue && <p className="mt-1 text-sm text-rose-700">{issue}</p>}
                </div>
              );
            })}
            <div className="space-y-3 p-4">
              <p className="text-xs text-stone-600">ยอดคงเหลือหักทั้งวันที่อนุมัติและรออนุมัติแล้ว · กำหนด 0 วันเพื่อปิดสิทธิ์ลา หรือเลือกไม่จำกัด</p>
              <p className="text-xs text-stone-600">วันหยุดนักขัตฤกษ์ใช้ค่าพนักงานหรือแผนกเดิม หากกำหนดเองจะใช้จำนวนที่กรอกสำหรับปีนี้และให้เลือกวันหยุดเองแทนปฏิทินบริษัท</p>
              <label className="block space-y-1 text-sm">เหตุผลที่ปรับสิทธิ์
                <Input required maxLength={500} placeholder="ระบุเหตุผลเพื่อบันทึกลงประวัติ" value={reason} onChange={(e) => { setReason(e.target.value); setError(""); setMessage(""); }} />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div role="status" className={`text-sm ${error ? "text-rose-700" : message ? "text-emerald-700" : "text-stone-500"}`}>
                  {error || message || (changes.length ? `ยังไม่บันทึก ${changes.length} รายการ` : "")}
                </div>
                <div className="flex gap-2">
                  <button type="button" className={btn.secondary} disabled={!changes.length && !reason} onClick={reset}>ยกเลิก</button>
                  <button className={btn.primary} disabled={!changes.length || invalid || busy}>บันทึกสิทธิ์</button>
                </div>
              </div>
            </div>
          </fieldset>
        </form>
      </div>
      <dialog ref={dialog} className="m-auto max-h-[85dvh] w-[min(94vw,540px)] rounded-3xl bg-white p-5 text-brand-900 backdrop:bg-black/40">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{historyOpen ? "ประวัติการปรับสิทธิ์" : "ตัวอย่างสิทธิ์การลา"}</h2>
          <button className={btn.ghost} onClick={() => dialog.current?.close()}>ปิด ✕</button>
        </div>
        <p className="mb-3 text-sm text-stone-600">{nameOf(person)} · {person.code} · ปี {year + 543}</p>
        {historyOpen ? history.length ? history.map((h, i) => (
          <div key={i} className="space-y-1 border-t border-brand-100 py-3 text-sm">
            <p className="text-xs text-stone-500">{h.time} · {h.actor}</p>
            {h.edits.map((line, j) => <p key={j}>{line}</p>)}
            <p className="break-words text-stone-600">เหตุผล · {h.reason}</p>
          </div>
        )) : <p>ยังไม่มีประวัติในปีนี้</p> : <>
          {!!changes.length && <p className="pb-2 text-amber-700">ตัวอย่างก่อนบันทึก</p>}
          {visibility.leaveBalance ? (
            <LeaveBalanceList rows={items.map(({ b, rule }) => ({ ...b, rule }))} maternity={visibility.maternity} />
          ) : <p>องค์กรปิดการแสดงยอดคงเหลือในหน้าคำขอของพนักงาน</p>}
        </>}
      </dialog>
    </div>
  );
}
