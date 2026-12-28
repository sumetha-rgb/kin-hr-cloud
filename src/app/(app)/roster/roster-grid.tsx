import type { Shift } from "@/db/schema";
import { offBarTone, offTitle, offTone, shiftShort, shiftTone } from "@/lib/roster";
import { isoWeekday, WEEKDAY_TH } from "@/lib/time";
import { cn } from "@/lib/util";
import type { WardLite } from "@/lib/ward-rules";
import { WardChip } from "./ward-chip";

export type RosterCell = {
  /** กะที่ต้องทำวันนั้น (null = หยุด) */
  shift: Shift | null;
  /** จัดเวรไว้ในตารางวันนั้น (ไม่ใช่กะประจำ) */
  assigned: boolean;
  /** ค่าในตัวเลือก: "" = ไม่ได้จัด · "off" = หยุด · id ของกะ */
  value: string;
  /** กะประจำวันนั้น (สำหรับตัวเลือกแรก) — null = ไม่มี/หยุด */
  regular: Shift | null;
  /** พนักงานขอหยุดวันนี้: must = ดำ (ต้องหยุดจริง) · prefer = เทา (สลับได้) */
  off?: "must" | "prefer";
  /** คนทำ 2 ฝ่าย: เวรของอีกแผนกในวันเดียวกัน (แสดงต่อท้าย ไม่นับรวมในจำนวนคนของแผนกนี้) */
  other?: Shift | null;
  /** วอร์ดของเวรนี้ (รูปแบบใน ward-rules · "" = วอร์ดประจำ) — ใช้ในหน้าจัดเวร */
  ward?: string;
  /** ใบลาที่อนุมัติแล้ว */
  leave?: { name: string; full: boolean };
  /** วอร์ดที่ต้องไป (แสดงเฉพาะเมื่อไม่ใช่วอร์ดประจำ) — ใช้ในหน้าตารางเวรของพนักงาน */
  at?: WardLite[];
  /** วอร์ดของเวรนี้ทั้งหมด รวมวอร์ดประจำ (รายชื่อรายวัน) */
  wards?: WardLite[];
};

/** ป้ายเวรของอีกแผนก: กรอบเส้นประ แยกจากเวรของแผนกที่กำลังดู */
export function OtherShift({ s, className }: { s: Shift; className?: string }) {
  return (
    <span className={cn("block truncate rounded-md border border-dashed border-stone-400 bg-white text-center font-medium text-stone-600", className)} title={`เวรของอีกแผนก · ${s.name}`}>
      {shiftShort(s)}
    </span>
  );
}

/** pair = คนของแผนกคู่ (ทำ 2 ฝ่าย) ที่กำลังดูในตารางของแผนกนี้ — ช่องที่แก้ = เวรที่ทำให้แผนกนี้ ไม่ใช่เวรแผนกตัวเอง */
/** แถวของตัวเอง (คนทำ 2 ฝ่าย): เวรของทั้งสองแผนกเป็นเวรที่ต้องไปทำเหมือนกัน → สีปกติทั้งคู่ เรียงตามเวลาเริ่ม */
export function OwnShifts({ c, className }: { c: RosterCell; className?: string }) {
  const day = [c.shift, c.other].filter((s): s is Shift => !!s).sort((a, b) => a.startTime.localeCompare(b.startTime));
  return (
    <span className="flex flex-col gap-0.5">
      {day.map((s) => (
        <span key={s.id} className={cn("block truncate rounded-md py-1 text-center font-semibold", shiftTone(s), className)} title={`${s.name} ${s.startTime}-${s.endTime}`}>
          {shiftShort(s)}
        </span>
      ))}
    </span>
  );
}

export type RosterRow = { id: number; name: string; sub: string; highlight?: boolean; pair?: boolean; /** วอร์ดประจำ */ home?: number | null; lead?: boolean; branch?: number | null; pos?: string; /** เวรที่แผนกของคนนี้ใช้จัด (id): ขึ้นก่อนในรายการเลือกเวรบนมือถือ */ top?: number[]; cells: RosterCell[] };

/**
 * ตารางเวรแบบตาราง (คน × วัน) — ใช้ทั้งหน้าจัดเวร (แก้ได้) และหน้าดูตารางของแผนก (ดูอย่างเดียว)
 * แถวล่างสุดนับจำนวนคนขึ้นเวรต่อวัน เหมือนแถว "รวมขึ้นเวร" ใน Excel
 */
export function RosterGrid({
  rows,
  dates,
  today,
  holiday,
  shifts,
  editable,
}: {
  rows: RosterRow[];
  dates: string[];
  today: string;
  holiday: Map<string, string>;
  shifts: Shift[];
  editable?: boolean;
}) {
  const perDay = dates.map((_, i) => rows.filter((r) => r.cells[i]?.shift).length);
  const offDay = dates.map((_, i) => rows.filter((r) => r.cells[i]?.off).length);
  const anyOff = offDay.some(Boolean);
  return (
    <div className="overflow-x-auto rounded-3xl border border-brand-200/80 bg-white shadow-card">
      <table className={cn("w-full table-fixed border-collapse text-xs", dates.length > 16 ? "min-w-[1420px]" : "min-w-[860px]")}>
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
                className={cn("px-0.5 py-1.5 text-center font-medium", (isoWeekday(d) >= 6 || holiday.has(d)) && "text-rose-600", d === today && "bg-brand-100")}
                title={holiday.get(d)}
              >
                <span className="block text-[10px]">{WEEKDAY_TH[isoWeekday(d)]}</span>
                {Number(d.slice(8))}
              </th>
            ))}
            <th className="px-1 py-1.5 text-center text-[10px] font-medium" title="จำนวนวันที่มีเวรในช่วงนี้">
              เวร
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={cn("border-t border-brand-100", r.highlight && "bg-brand-50/50")}>
              <td className={cn("sticky left-0 z-10 px-3 py-1.5 break-words", r.highlight ? "bg-brand-50" : "bg-white")}>
                {editable && <input type="hidden" name="emp" value={r.id} />}
                <span className="block leading-snug font-medium text-brand-900">{r.name}</span>
                <span className="block text-[10px] leading-snug text-stone-500">{r.sub}</span>
              </td>
              {r.cells.map((c, i) => {
                const d = dates[i];
                return (
                  <td key={d} className={cn("relative p-0.5", d === today && "bg-brand-50/70")}>
                    {c.off && editable && (
                      <span
                        className={cn(
                          "absolute top-0 right-0 z-[1] size-2 rounded-full ring-1 ring-white",
                          offBarTone(c.off),
                          c.off === "must" && c.shift && "ring-2 ring-rose-500",
                        )}
                        title={c.off === "must" ? "ขอหยุด (ดำ · ต้องหยุดจริง)" : "ขอหยุด (เทา · สลับได้)"}
                      />
                    )}
                    {editable ? (
                      <select
                        name={`c_${r.id}_${d}`}
                        defaultValue={c.value}
                        title={c.shift?.name ?? "หยุด"}
                        className={cn(
                          "w-full cursor-pointer appearance-none rounded-md py-1 text-center text-[11px] font-medium",
                          shiftTone(c.shift),
                          c.assigned && "ring-1 ring-brand-500",
                          c.off === "must" && c.shift && "ring-2 ring-rose-500",
                        )}
                      >
                        <option value="">{c.regular ? shiftShort(c.regular) : "ว่าง"}</option>
                        {shifts.map((s) => (
                          <option key={s.id} value={s.id}>
                            {shiftShort(s)}
                          </option>
                        ))}
                        <option value="off">หยุด</option>
                      </select>
                    ) : r.highlight && c.other && !c.off ? (
                      <OwnShifts c={c} className="text-[11px]" />
                    ) : (
                      <span
                        className={cn("block truncate rounded-md py-1 text-center text-[11px] font-medium", c.off ? offTone(c.off) : c.shift ? shiftTone(c.shift) : "text-stone-400")}
                        title={[c.off && offTitle(c.off), c.shift ? `${c.shift.name} ${c.shift.startTime}-${c.shift.endTime}` : c.value === "off" ? "หยุด" : "ไม่มีเวร"].filter(Boolean).join(" · ")}
                      >
                        {c.shift ? shiftShort(c.shift) : c.value === "off" || c.off ? "หยุด" : " "}
                      </span>
                    )}
                    {c.other && !(r.highlight && !editable && !c.off) && <OtherShift s={c.other} className="mt-0.5 py-0.5 text-[10px]" />}
                    {!editable && !!c.at?.length && <CellWards at={c.at} />}
                  </td>
                );
              })}
              <td className="px-1 text-center font-medium text-brand-800">{r.cells.filter((c) => c.shift).length}</td>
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
          {anyOff && (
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
  );
}

/** ป้ายวอร์ดใต้เวรในช่องเล็ก */
export function CellWards({ at, className }: { at: WardLite[]; className?: string }) {
  return (
    <span className={cn("mt-0.5 grid gap-px", className)}>
      {at.map((w) => (
        <WardChip key={w.id} ward={w} short className="min-w-0 rounded-[4px] px-0 text-[10px] leading-[1.35]" />
      ))}
    </span>
  );
}

/** แถบอธิบายรหัสเวร */
export function RosterLegend({ shifts }: { shifts: Shift[] }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs">
      {shifts.map((s) => (
        <span key={s.id} className={cn("rounded-md px-1.5 py-0.5", shiftTone(s))} title={s.name}>
          {shiftShort(s)}
          {s.code && <span className="ml-1 opacity-70">{`${s.startTime}-${s.endTime}`}</span>}
        </span>
      ))}
      <span className={cn("rounded-md px-1.5 py-0.5", shiftTone(null))}>หยุด</span>
    </span>
  );
}
