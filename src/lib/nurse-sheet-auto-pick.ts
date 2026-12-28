import type { SheetPending } from "@/db/schema";
import type { SheetPlan } from "./nurse-sheet-plan";
import type { RosterCell } from "./roster-save";

export type Seen = Record<string, Record<string, string>>;
export type Held = { name: string; date: string; leave: string };

/**
 * เลือกช่องที่ชีตเพิ่งเปลี่ยนตั้งแต่ครั้งก่อน (ไม่แตะช่องที่ชีตไม่ได้แก้ เช่น เวรที่แลกกันหรือหัวหน้าแก้ใน KIN HR)
 *  ชนใบลาที่อนุมัติแล้ว = ไม่เปลี่ยน และไม่จำไว้ ครั้งหน้าตรวจใหม่ · แถวที่หายหรือรหัสที่ไม่รู้จัก = คงค่าที่จำไว้
 */
export function pickCells(seen: Seen, plan: Pick<SheetPlan, "people" | "sheet">, from: string): { cells: RosterCell[]; held: Held[]; seen: Seen } {
  const next: Seen = {};
  for (const [id, v] of Object.entries(seen)) {
    const keep = Object.entries(v).filter(([d]) => d >= from);
    if (keep.length) next[id] = Object.fromEntries(keep);
  }
  for (const p of plan.sheet) next[p.id] = { ...next[p.id], ...p.v };
  const cells: RosterCell[] = [];
  const held: Held[] = [];
  for (const p of plan.people)
    for (const c of p.changes) {
      if (seen[p.id]?.[c.date] === `${c.now}@${c.nowW}`) continue;
      if (c.leave) {
        held.push({ name: p.name, date: c.date, leave: c.leave });
        delete next[p.id][c.date];
      } else cells.push({ employeeId: p.id, date: c.date, v: p.pair && c.now === "off" ? "" : c.now, pair: p.pair, w: c.nowW });
    }
  return { cells, held, seen: next };
}

/** รวมเวรก่อนแก้ที่รอแจ้ง: ช่องที่แก้หลายครั้งเก็บค่าแรกสุดไว้ */
export function addPending(all: SheetPending, more: SheetPending): SheetPending {
  const out = { ...all };
  for (const [id, p] of Object.entries(more)) out[id] = { pair: out[id]?.pair ?? p.pair, d: { ...p.d, ...out[id]?.d } };
  return out;
}

/** เวรหายพร้อมกันผิดปกติ (เช่น ตารางถูกล้างหรือคอลัมน์เลื่อน) = ไม่ทำตาม: หายเกินครึ่งของเวรที่มี และอย่างน้อย 20 ช่อง */
export function looksWiped(plan: Pick<SheetPlan, "people" | "sheet">, cells: RosterCell[]) {
  const works = (v: string) => /^\d+@/.test(v);
  const inSheet = plan.sheet.reduce((n, p) => n + Object.values(p.v).filter(works).length, 0);
  const gone = cells.filter((c) => c.v === "" || c.v === "off").length;
  return gone >= 20 && gone > inSheet;
}
