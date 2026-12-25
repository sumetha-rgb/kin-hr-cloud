/**
 * กติกาวอร์ดในตารางเวร (ใช้ได้ทั้งหน้าเว็บและเซิร์ฟเวอร์ ไม่แตะฐานข้อมูล)
 *
 * วอร์ดของเวรแต่ละช่องเก็บเป็นข้อความสั้น w:
 *   ""     = วอร์ดประจำของคนนั้น
 *   "5"    = ไปลงวอร์ด 5 ทั้งเวร
 *   "5-7"  = เวร 24 ชม. เช้าวอร์ด 5 ดึกวอร์ด 7
 *   "0-7"  = เวร 24 ชม. เช้าวอร์ดประจำ ดึกวอร์ด 7
 */
export type WardLite = { id: number; name: string; color: string; branchId: number; patients: number | null; minDay: number; minNight: number; active: boolean };
export type Halves = { day: boolean; night: boolean };
export const WARD_RE = /^(\d+(-\d+)?)?$/;

/** เวรนี้มีช่วงเช้า/ช่วงดึกไหม — D = เช้า · N = ดึก · D+N (24 ชม.) = ทั้งคู่ */
export function shiftHalves(s: { startTime: string; endTime: string }): Halves {
  return { day: s.startTime < "16:00", night: s.endTime <= s.startTime };
}

export function parseWard(w: string | null | undefined): { d: number | null; n: number | null } {
  const [a, b] = (w ?? "").split("-");
  return { d: Number(a) || null, n: Number(b) || null };
}
export const formatWard = (d: number | null | undefined, n: number | null | undefined) => (n ? `${d || 0}-${n}` : d ? String(d) : "");

/** วอร์ดจริงของแต่ละช่วง (undefined = ไม่มีช่วงนั้น · null = ยังไม่ระบุวอร์ด) */
export function resolveWard(w: string | null | undefined, home: number | null, h: Halves): { d?: number | null; n?: number | null } {
  const p = parseWard(w);
  const day = p.d ?? home;
  return { ...(h.day ? { d: day } : {}), ...(h.night ? { n: h.day ? (p.n ?? day) : day } : {}) };
}

/** วอร์ดจริง → ข้อความสั้น (ตัดส่วนที่ตรงกับวอร์ดประจำออก ย้ายวอร์ดประจำแล้วเวรที่ไม่ได้เลือกวอร์ดเฉพาะวันจะตามไป) */
export function packWard(r: { d?: number | null; n?: number | null }, home: number | null, h: Halves): string {
  const main = h.day ? r.d : r.n;
  const d = main && main !== home ? main : null;
  const n = h.day && h.night && r.n && r.n !== (main ?? home) ? r.n : null;
  return formatWard(d, n);
}

/** ย้ายเวรไปให้อีกคน: วอร์ดของเวรตามไปด้วย (คนรับประจำคนละวอร์ด = บันทึกเป็นไปลงวอร์ดนั้น) */
export function carryWard(w: string | null | undefined, fromHome: number | null, toHome: number | null, h: Halves): string {
  return packWard(resolveWard(w, fromHome, h), toHome, h);
}

/** สีตัวหนังสือที่อ่านออกบนพื้นสีวอร์ด */
export function onColor(hex: string): string {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  return 1.05 / (l + 0.05) > (l + 0.05) / 0.063 ? "#ffffff" : "#1b1208";
}

/** ชื่อสั้นในช่องเล็ก: "Ward 3" → "W3" · "NH 2" → "NH2" */
export const wardShort = (name: string) => name.replace(/^ward\s*/i, "W").replace(/\s+/g, "").slice(0, 5);

/** กลุ่มวิชาชีพ (กันสลับเวรข้ามกลุ่ม): rn = พยาบาลวิชาชีพ · na = ผู้ช่วย/บริบาล · ไม่เข้ากลุ่ม (แพทย์ คลังยา) = ไม่ต้องลงวอร์ด */
export function nurseKind(position: string | null | undefined): "rn" | "na" | undefined {
  if (!position) return undefined;
  if (/พยาบาลวิชาชีพ|หัวหน้าฝ่ายการพยาบาล|\bRN\b/.test(position)) return "rn";
  return /\b(NA|PN|CG)\b|บริบาล|ผู้ช่วยพยาบาล|ผู้ช่วยเหลือ|ดูแล/.test(position) ? "na" : undefined;
}

/* ---------------------------- ย้าย / สลับเวร ---------------------------- */
/** ช่องหนึ่งช่องของคนหนึ่งคน · v = "" ไม่มีเวร / "off" หยุด / id กะ · halves = null ถ้าไม่มีเวร */
export type TradeCell = { v: string; w: string; halves: Halves | null; /** ลาเต็มวันที่อนุมัติแล้ว */ leave?: boolean; /** ขอหยุดแบบต้องหยุดจริง */ must?: boolean; past?: boolean; day: string };
export type TradeRow = { id: number; name: string; home: number | null; kind?: "rn" | "na"; /** แผนก-สาขาที่กำลังจัด */ scope: string; /** ไม่มีเวร = ค่าอะไร ("off" สำหรับคนที่มีกะประจำ) */ empty: string };
export type TradeResult = { error: string } | { text: string; set: Array<{ who: "a" | "b"; day: "i" | "j"; v: string; w: string }> };

/**
 * ลากเวรของ a วันที่ i ไปวางที่ b วันที่ j
 *  - วันเดียวกันหรือคนเดียวกัน: ปลายทางว่าง = ย้าย · มีเวร/หยุด = สลับกัน
 *  - คนละคนและคนละวัน = แลกเวร: b ทำแทนวันที่ i และ a ทำแทนวันที่ j (ต้องมีเวรทั้งสองช่อง และแต่ละคนว่างในวันที่ต้องไปทำแทน)
 */
export function tradeCells(a: TradeRow, b: TradeRow, at: { ai: TradeCell; bj: TradeCell; aj: TradeCell; bi: TradeCell }, sameDay: boolean): TradeResult | null {
  const same = a.id === b.id;
  if (same && sameDay) return null;
  const { ai, bj, aj, bi } = at;
  const cross = !same && !sameDay;
  if (!ai.halves) return { error: "ช่องนี้ไม่มีเวรให้ย้าย" };
  if (a.scope !== b.scope) return { error: "อยู่คนละแผนกหรือคนละสาขา สลับเวรกันไม่ได้" };
  if (!same && a.kind && b.kind && a.kind !== b.kind) return { error: "พยาบาลวิชาชีพกับผู้ช่วยพยาบาลสลับเวรกันไม่ได้" };
  for (const c of cross ? [ai, bj, aj, bi] : [ai, bj]) if (c.past) return { error: "ย้ายเวรของวันที่ผ่านมาแล้วไม่ได้ ถ้าต้องแก้ ให้กดที่ช่องแล้วเลือกเวร" };
  // คนที่จะได้เวรเพิ่ม ต้องไม่ลาและไม่ได้ขอหยุดวันนั้น
  const gains: Array<[TradeRow, TradeCell]> = cross ? [[b, bi], [a, aj]] : [[b, bj], ...(bj.halves ? ([[a, ai]] as Array<[TradeRow, TradeCell]>) : [])];
  for (const [p, c] of gains) {
    if (c.leave) return { error: `${p.name} ลาวันที่ ${c.day} ย้ายเวรมาไม่ได้` };
    if (c.must) return { error: `${p.name} ขอหยุดวันที่ ${c.day} ไว้ ถ้าตกลงกันแล้วให้กดที่ช่องนั้นแก้เอง` };
  }
  const give = (c: TradeCell, from: TradeRow, to: TradeRow) => ({ v: c.v, w: c.halves ? carryWard(c.w, from.home, to.home, c.halves) : "" });
  if (cross) {
    if (!bj.halves) return { error: "คนละคนและคนละวัน ต้องมีเวรทั้งสองช่องจึงแลกกันได้ ถ้าให้ทำแทน ให้วางในวันเดียวกัน" };
    if (bi.halves) return { error: `${b.name} มีเวรวันที่ ${bi.day} อยู่แล้ว ทำแทนไม่ได้` };
    if (aj.halves) return { error: `${a.name} มีเวรวันที่ ${aj.day} อยู่แล้ว ทำแทนไม่ได้` };
    return {
      text: `แลกเวรแล้ว: ${b.name} ทำแทนวันที่ ${ai.day} · ${a.name} ทำแทนวันที่ ${bj.day}`,
      set: [
        { who: "a", day: "i", v: a.empty, w: "" },
        { who: "b", day: "i", ...give(ai, a, b) },
        { who: "b", day: "j", v: b.empty, w: "" },
        { who: "a", day: "j", ...give(bj, b, a) },
      ],
    };
  }
  const swap = !!bj.halves;
  const back = swap ? give(bj, b, a) : { v: bj.v === "off" && a.empty === "" ? "off" : a.empty, w: "" };
  const to = give(ai, a, b);
  if (swap && ai.v === bj.v && to.w === bj.w && back.w === ai.w) return { error: "สองช่องนี้เป็นเวรเดียวกันอยู่แล้ว" };
  return {
    text: same
      ? swap
        ? `สลับวันแล้ว: ${a.name} วันที่ ${ai.day} กับ ${bj.day}`
        : `ย้ายวันแล้ว: ${a.name} จากวันที่ ${ai.day} ไป ${bj.day}`
      : swap
        ? `สลับเวรวันที่ ${ai.day} แล้ว: ${a.name} กับ ${b.name}`
        : `ย้ายเวรวันที่ ${ai.day} แล้ว: จาก ${a.name} ไป ${b.name}`,
    set: [
      { who: "a", day: "i", ...back },
      { who: "b", day: "j", ...to },
    ],
  };
}
