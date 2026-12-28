import Link from "next/link";
import { Icon } from "@/components/icons";
import type { Shift } from "@/db/schema";
import { offBarTone, offChipTone, offTitle, offTone, shiftShort, shiftTone } from "@/lib/roster";
import { fmtDate, isoWeekday, WEEKDAY_TH } from "@/lib/time";
import { cn } from "@/lib/util";
import { formatWard, parseWard, resolveWard, shiftHalves, type WardLite } from "@/lib/ward-rules";
import { CellWards, OtherShift, OwnShifts, type RosterRow } from "./roster-grid";
import { WardChip } from "./ward-chip";
import { ScrollSelected } from "./scroll-selected";
import { ShownLi } from "./roster-people";

const isRedDay = (d: string, holiday: Map<string, string>) => isoWeekday(d) >= 6 || holiday.has(d);
const timeOf = (s: Shift) => `${s.startTime}–${s.endTime}`;

/** ปฏิทินเวรของฉัน (จ–อา) ทั้งรอบ — กดวันเพื่อดูว่าใครขึ้นเวรวันนั้น */
export function MyCalendar({
  dates,
  shifts,
  extra,
  today,
  selected,
  holiday,
  hrefFor,
  legend = true,
  changed,
  at,
}: {
  dates: string[];
  shifts: Array<Shift | null>;
  /** คนทำ 2 ฝ่าย: เวรของอีกฝ่ายในวันเดียวกัน — แสดงต่อกันตามเวลาเริ่ม */
  extra?: Array<Shift | null | undefined>;
  today: string;
  selected: string;
  holiday: Map<string, string>;
  hrefFor: (d: string) => string;
  /** แสดงคำอธิบายรหัสเวร (เฉพาะเวรที่มีในปฏิทินนี้) ด้านล่างในกรอบเดียวกัน */
  legend?: boolean;
  /** วันที่เวรเปลี่ยน (จากแจ้งเตือน) → กรอบสีส้ม + เวรเดิม */
  changed?: Map<string, string>;
  /** วอร์ดที่ต้องไปของแต่ละวัน (เฉพาะวันที่ไม่ใช่วอร์ดประจำ) */
  at?: WardLite[][];
}) {
  const lead = dates.length ? isoWeekday(dates[0]) - 1 : 0;
  const used = [...new Map([...shifts, ...(extra ?? [])].filter((s): s is Shift => !!s).map((s) => [s.id, s])).values()].sort((a, b) => a.startTime.localeCompare(b.startTime));
  return (
    <div className="rounded-3xl border border-brand-200/80 bg-white p-2.5 shadow-card sm:p-4">
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-stone-500">
        {[1, 2, 3, 4, 5, 6, 7].map((w) => (
          <span key={w} className={cn("py-1", w >= 6 && "text-rose-600")}>
            {WEEKDAY_TH[w]}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {dates.map((d, i) => {
          const day = [shifts[i], extra?.[i]].filter((s): s is Shift => !!s).sort((a, b) => a.startTime.localeCompare(b.startTime));
          const first = i === 0 || d.slice(8) === "01";
          const chg = changed?.get(d);
          return (
            <Link
              key={d}
              href={hrefFor(d)}
              scroll={false}
              className={cn(
                "flex min-h-14 flex-col items-center gap-0.5 rounded-xl border px-0.5 pt-1 pb-1.5 transition",
                d === selected ? "border-brand-600 bg-brand-50 ring-1 ring-brand-600" : chg !== undefined ? "border-amber-400 bg-amber-50 ring-1 ring-amber-400" : "border-transparent hover:bg-brand-50/60",
                d < today && "opacity-55",
              )}
              title={[holiday.get(d), chg !== undefined ? `เวรเปลี่ยน${chg ? ` · ${chg}` : ""}` : ""].filter(Boolean).join(" · ") || undefined}
            >
              <span
                className={cn(
                  "text-xs font-medium tabular-nums",
                  isRedDay(d, holiday) ? "text-rose-600" : "text-stone-600",
                  d === today && "rounded-full bg-brand-700 px-1.5 text-white",
                )}
              >
                {first ? `${Number(d.slice(8))}/${Number(d.slice(5, 7))}` : Number(d.slice(8))}
              </span>
              {day.map((s) => (
                <span key={s.id} className={cn("w-full truncate rounded-md py-0.5 text-center text-[11px] font-semibold", shiftTone(s))}>
                  {shiftShort(s)}
                </span>
              ))}
              {!!at?.[i]?.length && at[i].map((w) => <WardChip key={w.id} ward={w} short className="w-full px-0.5 text-[10px]" />)}
              {!day.length && <span className="text-[11px] text-stone-300">หยุด</span>}
              {chg !== undefined && <span className="w-full truncate text-[9.5px] leading-tight text-amber-700">{chg.split(" · ")[0] || "เปลี่ยน"}</span>}
            </Link>
          );
        })}
      </div>
      {legend && used.length > 0 && (
        <div className="mt-2 border-t border-brand-100 px-1 pt-2.5 text-xs text-stone-600">
          <p className="mb-1.5 font-medium text-stone-500">ความหมายของป้ายในปฏิทิน</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {used.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1.5">
                <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", shiftTone(s))}>{shiftShort(s)}</span>
                <span className="tabular-nums">
                  มาทำงาน {s.startTime}–{s.endTime}
                  {s.endTime === s.startTime ? " (24 ชม.)" : s.endTime < s.startTime ? " (ถึงเช้าวันถัดไป)" : ""}
                </span>
              </span>
            ))}
            <span className="inline-flex items-center gap-1.5">
              <span className="rounded-md bg-stone-100 px-1.5 py-0.5 text-[11px] font-semibold text-stone-400">หยุด</span>
              วันหยุด ไม่ต้องมาทำงาน
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/** แถบเลือกวัน (เลื่อนซ้าย-ขวา) */
export function DayStrip({
  dates,
  selected,
  today,
  holiday,
  hrefFor,
  counts,
}: {
  dates: string[];
  selected: string;
  today: string;
  holiday: Map<string, string>;
  hrefFor: (d: string) => string;
  counts?: number[];
}) {
  return (
    <ScrollSelected className="-mx-4 flex snap-x gap-1.5 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-[repeat(auto-fill,minmax(2.9rem,1fr))] lg:overflow-visible">
      {dates.map((d, i) => (
        <Link
          key={d}
          href={hrefFor(d)}
          scroll={false}
          data-selected={d === selected || undefined}
          className={cn(
            "flex w-12 shrink-0 snap-center flex-col items-center rounded-2xl border py-1.5 text-center lg:w-auto",
            d === selected ? "border-brand-700 bg-brand-700 text-white" : "border-brand-200/80 bg-white text-brand-900",
          )}
        >
          <span className={cn("text-[10px]", d !== selected && (isRedDay(d, holiday) ? "text-rose-600" : "text-stone-500"))}>
            {d === today ? "วันนี้" : WEEKDAY_TH[isoWeekday(d)]}
          </span>
          <span className="text-base leading-tight font-semibold tabular-nums">{Number(d.slice(8))}</span>
          {counts && <span className={cn("text-[10px] tabular-nums", d === selected ? "text-brand-100" : "text-stone-400")}>{counts[i]} คน</span>}
        </Link>
      ))}
    </ScrollSelected>
  );
}

/** รายชื่อเรียงเป็นคอลัมน์ อ่านไล่ลงมาได้ */
function NameGrid({ people, i, meId }: { people: RosterRow[]; i: number; meId?: number }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-x-4">
      {people.map((p) => {
        const o = p.cells[i]?.off;
        const other = p.cells[i]?.other;
        return (
          <li key={p.id} className={cn("flex items-baseline gap-2 py-1 text-[13px] leading-snug", p.id === meId ? "font-semibold text-brand-900" : "text-stone-700")}>
            <span className="min-w-0 break-words">{p.id === meId ? `${p.name} · คุณ` : p.name}</span>
            {(p.cells[i]?.wards ?? []).map((w) => (
              <WardChip key={w.id} ward={w} className="shrink-0 self-center text-[11px]" />
            ))}
            {other &&
              (p.id === meId ? (
                <span className={cn("shrink-0 rounded-md px-1.5 text-[11px] font-semibold", shiftTone(other))}>{shiftShort(other)}</span>
              ) : (
                <OtherShift s={other} className="shrink-0 px-1.5 text-[11px]" />
              ))}
            {o && (
              <span className={cn("ml-auto shrink-0 rounded-md px-1.5 text-[11px] font-medium", offChipTone(o))} title={offTitle(o)}>
                ขอหยุด
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** รายชื่อในเวรเดียวกัน: ตัวเองขึ้นก่อน · เกิน 8 คนพับที่เหลือไว้ */
const LIST_MAX = 8;
function PeopleList({ people, i, meId }: { people: RosterRow[]; i: number; meId?: number }) {
  const sorted = [...people].sort((a, b) => Number(b.id === meId) - Number(a.id === meId));
  // เหลือแค่ 1–2 คนไม่ต้องพับ
  if (sorted.length <= LIST_MAX + 2) return <NameGrid people={sorted} i={i} meId={meId} />;
  return (
    <>
      <NameGrid people={sorted.slice(0, LIST_MAX)} i={i} meId={meId} />
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-1 pt-2.5 text-[13px] font-medium text-brand-700">
          <span className="group-open:hidden">ดูอีก {sorted.length - LIST_MAX} คน</span>
          <span className="hidden group-open:inline">ย่อรายชื่อ</span>
          <Icon name="chevronRight" className="size-4 transition group-open:rotate-90" />
        </summary>
        <div className="pt-1.5">
          <NameGrid people={sorted.slice(LIST_MAX)} i={i} meId={meId} />
        </div>
      </details>
    </>
  );
}

/** ใครขึ้นเวรวันนั้น — จัดกลุ่มตามเวร (ดูอย่างเดียว) */
export function DayList({ rows, dates, date, holiday, meId }: { rows: RosterRow[]; dates: string[]; date: string; holiday: Map<string, string>; meId?: number }) {
  const i = dates.indexOf(date);
  const groups = new Map<number, { shift: Shift; people: RosterRow[] }>();
  const off: RosterRow[] = [];
  for (const r of rows) {
    const s = r.cells[i]?.shift;
    if (!s) off.push(r);
    else {
      if (!groups.has(s.id)) groups.set(s.id, { shift: s, people: [] });
      groups.get(s.id)!.people.push(r);
    }
  }
  const sorted = [...groups.values()].sort((a, b) => a.shift.startTime.localeCompare(b.shift.startTime) || shiftShort(a.shift).localeCompare(shiftShort(b.shift)));
  return (
    <div className="space-y-2.5">
      <p className="text-sm font-semibold text-brand-900">
        {WEEKDAY_TH[isoWeekday(date)]} {fmtDate(date)}
        {holiday.get(date) && <span className="ml-2 text-xs font-normal text-rose-600">{holiday.get(date)}</span>}
      </p>
      {/* กล่องเดียว แถวละเวร: ซ้าย = เวร เวลา จำนวนคน · ขวา = รายชื่อ (ไม่เหลือช่องว่างเมื่อแต่ละเวรมีคนไม่เท่ากัน) */}
      {sorted.length > 0 && (
        <div className="divide-y divide-brand-100 overflow-hidden rounded-2xl border border-brand-200/80 bg-white shadow-card">
          {sorted.map(({ shift, people }) => (
            <div key={shift.id} className="gap-4 p-3 sm:flex sm:px-4">
              <div className="mb-1.5 flex shrink-0 items-center gap-2 sm:mb-0 sm:block sm:w-28 sm:pt-0.5">
                <span className={cn("inline-block rounded-lg px-2 py-0.5 text-sm font-semibold", shiftTone(shift))}>{shiftShort(shift)}</span>
                <span className="text-xs text-stone-500 sm:mt-1 sm:block">{timeOf(shift)}</span>
                <span className="ml-auto text-xs font-medium text-brand-700 sm:ml-0 sm:block">{people.length} คน</span>
              </div>
              <div className="min-w-0 flex-1">
                <PeopleList people={people} i={i} meId={meId} />
              </div>
            </div>
          ))}
        </div>
      )}
      {!sorted.length && <p className="rounded-2xl bg-stone-50 p-4 text-center text-sm text-stone-500">วันนี้ยังไม่มีใครมีเวร</p>}
      {off.length > 0 && (
        <details className="group rounded-2xl border border-brand-200/80 bg-white/70 text-sm">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-stone-600">
            <span className="rounded-lg bg-stone-100 px-2 py-0.5 font-semibold text-stone-500">หยุด</span>
            {off.length} คน
            <Icon name="chevronRight" className="ml-auto size-4 text-brand-400 transition group-open:rotate-90" />
          </summary>
          <div className="border-t border-brand-100 p-3">
            <NameGrid people={off} i={i} meId={meId} />
          </div>
        </details>
      )}
    </div>
  );
}

/** จัดเวรทีละวัน (มือถือ) — เลือกเวรของแต่ละคนในวันนั้น */
export function DayEditor({ rows, dates, date, shifts, wards = [], wardsHref }: { rows: RosterRow[]; dates: string[]; date: string; shifts: Shift[]; wards?: WardLite[]; wardsHref?: string }) {
  const i = dates.indexOf(date);
  const live = wards.filter((w) => w.active);
  if (!live.length) return <DayEditorList rows={rows} i={i} date={date} shifts={shifts} wards={[]} />;
  // แยกวอร์ด: จำนวนคนต่อกะนับจากเวรที่บันทึกแล้ว
  const count = (id: number, h: "d" | "n") =>
    rows.filter((r) => {
      const c = r.cells[i];
      return c.shift && !c.leave?.full && resolveWard(c.ward, r.home ?? null, shiftHalves(c.shift))[h] === id;
    }).length;
  const rest = rows.filter((r) => !r.home);
  return (
    <div className="space-y-4">
      {live.map((w) => (
        <section key={w.id}>
          <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-sm">
            <WardChip ward={w} className="px-2.5 py-0.5 text-[15px]" />
            {(
              [
                ["เช้า", count(w.id, "d"), w.minDay],
                ["ดึก", count(w.id, "n"), w.minNight],
              ] as const
            ).map(([t, n, m]) => (
              <span key={t} className={cn("tabular-nums", n < m ? "font-semibold text-rose-700" : "text-stone-700")}>
                {t} {n}
                {m > 0 && `/${m}`}
                {n < m && ` ขาด ${m - n}`}
              </span>
            ))}
          </div>
          {rows.some((r) => r.home === w.id) ? (
            <DayEditorList rows={rows.filter((r) => r.home === w.id)} i={i} date={date} shifts={shifts} wards={live} />
          ) : (
            <p className="px-1 text-sm text-stone-500">ยังไม่มีคนประจำวอร์ดนี้</p>
          )}
        </section>
      ))}
      {rest.length > 0 && (
        <section>
          <p className="mb-1.5 px-1 text-[15px] font-medium text-brand-900">ไม่ประจำวอร์ด</p>
          <DayEditorList rows={rest} i={i} date={date} shifts={shifts} wards={live} />
        </section>
      )}
      {wardsHref && (
        <Link href={wardsHref} className="inline-block px-1 text-sm font-medium text-brand-700 underline underline-offset-4">
          ตั้งวอร์ดและคนประจำ
        </Link>
      )}
    </div>
  );
}

function DayEditorList({ rows, i, date, shifts, wards }: { rows: RosterRow[]; i: number; date: string; shifts: Shift[]; wards: WardLite[] }) {
  return (
    <ul className="divide-y divide-brand-100 rounded-2xl border border-brand-200/80 bg-white shadow-card">
      {rows.map((r) => {
        const c = r.cells[i];
        const mine = wards.filter((w) => w.branchId === r.branch);
        const home = mine.find((w) => w.id === r.home);
        const saved = parseWard(c.ward);
        const top = r.top?.map((id) => shifts.find((s) => s.id === id)).filter((s): s is Shift => !!s);
        const opt = (s: Shift) => (
          <option key={s.id} value={s.id}>
            {shiftShort(s)} {timeOf(s)}
          </option>
        );
        const offOpt = !r.pair && <option value="off">หยุด</option>;
        const nameOf = (id: number | null) => wards.find((w) => w.id === id)?.name ?? home?.name ?? "วอร์ดเดิม";
        return (
          <ShownLi key={r.id} id={r.id} className="flex items-center gap-3 px-3 py-2">
            <input type="hidden" name={r.pair ? "pemp" : "emp"} value={r.id} />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] leading-snug font-medium break-words text-brand-900">{r.name}</span>
              <span className="block text-xs text-stone-500">{r.sub}</span>
              {c.other && <span className="block text-xs text-stone-500">อีกแผนก: {shiftShort(c.other)} {timeOf(c.other)}</span>}
              {c.off && (
                <span className={cn("mt-0.5 inline-block rounded-md px-1.5 text-[11px] font-medium", offChipTone(c.off))}>
                  {c.off === "must" ? "ขอหยุด · ดำ" : "ขอหยุด · เทา (สลับได้)"}
                </span>
              )}
              {c.leave && <span className="mt-0.5 block text-xs font-medium text-rose-700">อนุมัติลาแล้ว: {c.leave.name}{c.leave.full ? "" : " (บางช่วง)"}</span>}
            </span>
            <span className="flex w-[10.75rem] shrink-0 flex-col gap-1.5">
            <select
              name={`${r.pair ? "pc" : "c"}_${r.id}_${date}`}
              defaultValue={c.value}
              aria-label={`เวรของ ${r.name}`}
              className={cn(
                "w-full cursor-pointer rounded-xl border-0 py-2.5 pl-2 text-base font-semibold",
                shiftTone(c.shift),
                c.assigned && "ring-1 ring-brand-500",
              )}
            >
              <option value="">{c.regular ? `${shiftShort(c.regular)} (กะประจำ)` : "ไม่มีเวร"}</option>
              {top ? (
                <>
                  <optgroup label="เวรของแผนกนี้">
                    {top.map(opt)}
                    {offOpt}
                  </optgroup>
                  <optgroup label="เวรอื่น">{shifts.filter((s) => !top.includes(s)).map(opt)}</optgroup>
                </>
              ) : (
                <>
                  {shifts.map(opt)}
                  {offOpt}
                </>
              )}
            </select>
            {mine.length > 0 && (
              <select name={`${r.pair ? "pcw" : "cw"}_${r.id}_${date}`} defaultValue={c.ward ?? ""} aria-label={`วอร์ดของ ${r.name}`} className="w-full cursor-pointer rounded-xl border border-brand-200 bg-white py-2 pl-2 text-base">
                <option value="">{home ? `${home.name} (ประจำ)` : "เลือกวอร์ด"}</option>
                {mine
                  .filter((w) => w.id !== r.home)
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                {/* เช้า/ดึกคนละวอร์ด (ตั้งจากมุมมองตาราง) หรือวอร์ดที่เลิกใช้: คงค่าเดิมไว้ */}
                {(saved.n || (saved.d && !mine.some((w) => w.id === saved.d))) && <option value={formatWard(saved.d, saved.n)}>{saved.n ? `เช้า ${nameOf(saved.d)} ดึก ${nameOf(saved.n)}` : "วอร์ดเดิม"}</option>}
              </select>
            )}
            </span>
          </ShownLi>
        );
      })}
    </ul>
  );
}

/** มุมมองสัปดาห์: ทุกคน × 7 วัน (พอดีจอมือถือ ไม่ต้องเลื่อน) */
export function WeekGrid({
  rows,
  dates,
  today,
  holiday,
  meId,
  nameHref,
}: {
  rows: RosterRow[];
  dates: string[];
  today: string;
  holiday: Map<string, string>;
  meId?: number;
  nameHref: (id: number) => string;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-brand-200/80 bg-white shadow-card">
      <table className="w-full table-fixed border-collapse text-xs">
        <colgroup>
          <col className="w-[5.5rem] sm:w-52" />
          {dates.map((d) => (
            <col key={d} />
          ))}
        </colgroup>
        <thead>
          <tr className="bg-brand-50/60">
            <th />
            {dates.map((d) => (
              <th key={d} className={cn("py-1.5 text-center font-medium", isRedDay(d, holiday) ? "text-rose-600" : "text-brand-700", d === today && "bg-brand-100")}>
                <span className="block text-[10px] leading-tight">{WEEKDAY_TH[isoWeekday(d)]}</span>
                <span className="text-[13px] tabular-nums">{Number(d.slice(8))}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={cn("border-t border-brand-100", r.id === meId && "bg-brand-50/70")}>
              <td className="py-1.5 pr-1 pl-2.5 break-words">
                <Link href={nameHref(r.id)} scroll={false} className={cn("block text-[13px] leading-snug", r.id === meId ? "font-semibold text-brand-900" : "text-brand-800")}>
                  <span className="sm:hidden">{r.name.split(" ")[0]}</span>
                  <span className="hidden sm:inline">{r.name}</span>
                </Link>
              </td>
              {r.cells.map((c, i) => (
                <td key={dates[i]} className={cn("px-[1px] py-1", dates[i] === today && "bg-brand-50")}>
                  {r.id === meId && c.other && !c.off ? (
                    <OwnShifts c={c} className="text-[10px]" />
                  ) : c.shift || c.off ? (
                    <span
                      className={cn("block truncate rounded-md py-1 text-center text-[10px] font-semibold", c.off ? offTone(c.off) : shiftTone(c.shift))}
                      title={[c.off && offTitle(c.off), c.shift && `${c.shift.startTime}–${c.shift.endTime}`].filter(Boolean).join(" · ")}
                    >
                      {c.shift ? shiftShort(c.shift) : "หยุด"}
                    </span>
                  ) : (
                    !c.other && <span className="block py-1 text-center text-[10px] text-stone-300">-</span>
                  )}
                  {c.other && (r.id !== meId || c.off) && <OtherShift s={c.other} className="mt-0.5 py-0.5 text-[10px]" />}
                  {!!c.at?.length && <CellWards at={c.at} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** มุมมองเดือน: ทุกคน × ทั้งรอบในจอเดียว — แต่ละช่องเป็นแถบสีของเวร (กดชื่อเพื่อดูปฏิทินของคนนั้น) */
export function MonthHeat({
  rows,
  dates,
  today,
  holiday,
  meId,
  nameHref,
}: {
  rows: RosterRow[];
  dates: string[];
  today: string;
  holiday: Map<string, string>;
  meId?: number;
  nameHref: (id: number) => string;
}) {
  const showNum = (d: string, i: number) => i === 0 || Number(d.slice(8)) % 5 === 0;
  return (
    <div className="overflow-hidden rounded-2xl border border-brand-200/80 bg-white p-1.5 shadow-card sm:p-3">
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col className="w-[5.25rem] sm:w-52" />
          {dates.map((d) => (
            <col key={d} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th />
            {dates.map((d, i) => (
              <th
                key={d}
                className={cn(
                  "pb-1 text-center text-[8px] leading-none font-medium tabular-nums sm:text-[10px]",
                  isRedDay(d, holiday) ? "text-rose-500" : "text-stone-400",
                  d === today && "text-brand-800",
                )}
              >
                {d === today ? "▼" : showNum(d, i) ? Number(d.slice(8)) : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={cn(r.id === meId && "bg-brand-50")}>
              <td className="py-[3px] pr-1 break-words">
                <Link
                  href={nameHref(r.id)}
                  scroll={false}
                  className={cn("block text-[12px] leading-snug", r.id === meId ? "font-semibold text-brand-900" : "text-brand-800")}
                >
                  <span className="sm:hidden">{r.name.split(" ")[0]}</span>
                  <span className="hidden sm:inline">{r.name}</span>
                </Link>
              </td>
              {r.cells.map((c, i) => (
                <td key={dates[i]} className={cn("px-[1px] py-[3px]", isRedDay(dates[i], holiday) && "bg-rose-50/40")}>
                  {r.id === meId && c.other && !c.off ? (
                    [c.shift, c.other]
                      .filter((s): s is Shift => !!s)
                      .sort((a, b) => a.startTime.localeCompare(b.startTime))
                      .map((s) => (
                        <span key={s.id} className={cn("mb-px block rounded-[3px]", c.shift ? "h-2.5" : "h-5", heatTone(s))} title={`${fmtDate(dates[i])} · ${shiftShort(s)} ${timeOf(s)}`} />
                      ))
                  ) : (
                  <span
                    className={cn(
                      "block rounded-[3px]",
                      c.other ? "h-2.5" : "h-5",
                      c.off ? offBarTone(c.off) : c.shift ? heatTone(c.shift) : "bg-stone-100",
                      dates[i] === today && "ring-1 ring-brand-700",
                    )}
                    title={`${fmtDate(dates[i])} · ${c.shift ? `${shiftShort(c.shift)} ${c.shift.startTime}–${c.shift.endTime}` : c.other ? "ไม่มีเวรของแผนกนี้" : "หยุด"}${c.other ? ` · อีกแผนก ${shiftShort(c.other)}` : ""}${c.off ? ` · ${offTitle(c.off)}` : ""}`}
                  />
                  )}
                  {c.other && (r.id !== meId || c.off) && <span className={cn("mt-px block h-2 rounded-[3px] opacity-60", heatTone(c.other))} title={`อีกแผนก ${shiftShort(c.other)} ${timeOf(c.other)}`} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** สีทึบของแต่ละเวรสำหรับมุมมองเดือน (ช่องเล็ก ไม่มีตัวอักษร) — ตระกูลสีเดียวกับ shiftTone */
function heatTone(s: Shift) {
  if (s.endTime === s.startTime) return "bg-amber-400"; // 24 ชม.
  if (s.endTime < s.startTime) return "bg-violet-500"; // ดึก
  if (s.startTime < "08:00") return "bg-sky-400"; // เช้ามืด
  return "bg-emerald-500"; // สีเดียวกับป้ายเวรในมุมมองอื่น
}

/** คำอธิบายสีของมุมมองเดือน (เฉพาะเวรที่มีในตาราง) */
export function HeatLegend({ shifts }: { shifts: Shift[] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
      {shifts.map((s) => (
        <span key={s.id} className="inline-flex items-center gap-1">
          <span className={cn("size-3 rounded-[3px]", heatTone(s))} />
          {shiftShort(s)} {s.startTime}–{s.endTime}
        </span>
      ))}
      <span className="inline-flex items-center gap-1">
        <span className="size-3 rounded-[3px] bg-stone-100 ring-1 ring-stone-200" />
        หยุด
      </span>
    </span>
  );
}
