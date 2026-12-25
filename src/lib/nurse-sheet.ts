import { inflateRawSync } from "node:zlib";
import { nurseKind } from "./ward-rules";

/**
 * อ่านชีตตารางเวรของฝ่ายการพยาบาล (Google Sheet ที่แชร์แบบ "ทุกคนที่มีลิงก์ดูได้") — ดูอย่างเดียว ไม่เขียนอะไรลงชีต
 * โหลดเฉพาะแท็บของรอบนั้นเป็น xlsx เพราะต้องใช้สีช่อง (สี = ไปลงวอร์ดไหน) · ใช้เฉพาะฝั่งเซิร์ฟเวอร์
 *
 * ความหมายของช่องในชีต (แต่ละวันมี 2 ช่อง: เช้า / ดึก)
 *   D, *D, Dp = เวรเช้า · N, *N, Np = เวรดึก (p = เฝ้าไข้ · * = ไป F/U ในเวร)
 *   X, Off, Vac, กิจ, Sick, C (เวรที่ยกเลิก), Ds/Ns (Stand by), Dh/Nh (F/U นอกเวร), ว่าง = ไม่มีเวร
 */

/* ------------------------------ ดึงไฟล์ ------------------------------ */
export const sheetIdOf = (url: string) => /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,100})(?:[/?#]|$)/.exec(url.trim())?.[1] ?? null;
export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

export class SheetError extends Error {}
const MAX_BYTES = 15_000_000;

async function get(path: string): Promise<Buffer> {
  let res: Response;
  try {
    res = await fetch(`https://docs.google.com/spreadsheets/d/${path}`, { cache: "no-store", signal: AbortSignal.timeout(25_000) });
  } catch (e) {
    throw new SheetError((e as Error).name === "TimeoutError" ? "ชีตตอบช้าเกินไป ลองใหม่อีกครั้ง" : "ติดต่อ Google Sheet ไม่ได้ ลองใหม่อีกครั้ง");
  }
  // ไม่ได้แชร์แบบมีลิงก์ = Google พาไปหน้าเข้าสู่ระบบ
  if (!res.ok || new URL(res.url).hostname === "accounts.google.com") throw new SheetError("เปิดชีตไม่ได้ ตรวจว่าลิงก์ถูก และแชร์เป็น “ทุกคนที่มีลิงก์” แบบดูได้");
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new SheetError("ชีตใหญ่เกินไป");
  return buf;
}

export type SheetTab = { name: string; gid: string };
/** แท็บที่ไม่ได้ซ่อน */
export async function sheetTabs(id: string): Promise<SheetTab[]> {
  const html = (await get(`${id}/htmlview`)).toString("utf8");
  return [...html.matchAll(/items\.push\(\{name: ("(?:[^"\\]|\\.)*")[\s\S]*?gid: "(\d+)"/g)].map((m) => {
    let name = m[1].slice(1, -1);
    try {
      name = JSON.parse(m[1].replace(/\\x([0-9a-f]{2})/gi, "\\u00$1"));
    } catch {}
    return { name: name.trim(), gid: m[2] };
  });
}
export const loadTab = async (id: string, gid: string) => readXlsx(await get(`${id}/export?format=xlsx&gid=${gid}`));

const TH_MONTH = ["มค", "กพ", "มีค", "เมย", "พค", "มิย", "กค", "สค", "กย", "ตค", "พย", "ธค"];
/** แท็บของรอบเวร เช่น 2027-01 = "ม.ค.2570" หรือ "ม.ค. 70" */
export function tabOfCycle(tabs: SheetTab[], year: number, month: number) {
  const be = String(year + 543);
  const want = [TH_MONTH[month - 1] + be, TH_MONTH[month - 1] + be.slice(2)];
  return tabs.find((t) => want.includes(t.name.replace(/[\s.]/g, "")));
}

/* ------------------------------ อ่าน xlsx ------------------------------ */
export type Cell = { v: string; /** สีพื้น "ff9900" · ว่าง = ไม่มีสี */ f: string };
export type SheetRow = { r: number; hidden: boolean; c: Map<number, Cell> };

/** แตก zip เฉพาะไฟล์ที่ต้องใช้ (อ่านจากสารบัญท้ายไฟล์) */
function unzip(buf: Buffer, want: RegExp) {
  const out = new Map<string, string>();
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new SheetError("ไฟล์จากชีตอ่านไม่ได้");
  let p = buf.readUInt32LE(e + 16);
  for (let i = buf.readUInt16LE(e + 10); i > 0; i--) {
    const [size, nl, xl, cl, at] = [buf.readUInt32LE(p + 20), buf.readUInt16LE(p + 28), buf.readUInt16LE(p + 30), buf.readUInt16LE(p + 32), buf.readUInt32LE(p + 42)];
    const name = buf.toString("utf8", p + 46, p + 46 + nl);
    if (want.test(name)) {
      const from = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      const raw = buf.subarray(from, from + size);
      out.set(name, (buf.readUInt16LE(p + 10) === 0 ? raw : inflateRawSync(raw, { maxOutputLength: 60_000_000 })).toString("utf8"));
    }
    p += 46 + nl + xl + cl;
  }
  return out;
}

const decode = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(lt|gt|quot|apos|amp));/gi, (_, d, h, n) => (d ? String.fromCodePoint(+d) : h ? String.fromCodePoint(parseInt(h, 16)) : ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" } as Record<string, string>)[n.toLowerCase()]));
const texts = (x: string) => decode([...x.matchAll(/<t(?: [^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));
const colNo = (s: string) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

/** อ่านแท็บแรกของไฟล์ (ไฟล์ที่ขอมีแท็บเดียว) */
export function readXlsx(buf: Buffer): SheetRow[] {
  const z = unzip(buf, /^xl\/(sharedStrings|styles|worksheets\/sheet\d+)\.xml$/);
  const sheet = [...z].filter(([n]) => n.includes("worksheets/")).sort(([a], [b]) => a.length - b.length || a.localeCompare(b))[0]?.[1];
  const styles = z.get("xl/styles.xml");
  if (!sheet || !styles) throw new SheetError("ไฟล์จากชีตอ่านไม่ได้");
  const strings = [...(z.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => texts(m[1] ?? ""));
  const fills = [...(/<fills[\s\S]*?<\/fills>/.exec(styles)?.[0] ?? "").matchAll(/<fill>([\s\S]*?)<\/fill>/g)].map((m) => /<fgColor [^>]*rgb="\w{2}(\w{6})"/.exec(m[1])?.[1].toLowerCase() ?? "");
  const xf = [...(/<cellXfs[\s\S]*?<\/cellXfs>/.exec(styles)?.[0] ?? "").matchAll(/<xf [^>]*>/g)].map((m) => fills[Number(/fillId="(\d+)"/.exec(m[0])?.[1] ?? 0)] ?? "");
  const rows: SheetRow[] = [];
  for (const r of sheet.matchAll(/<row ([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const c = new Map<number, Cell>();
    for (const m of (r[2] ?? "").matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const type = /t="(\w+)"/.exec(m[2])?.[1];
      const raw = /<v>([\s\S]*?)<\/v>/.exec(m[3] ?? "")?.[1];
      const v = type === "inlineStr" ? texts(m[3] ?? "") : raw === undefined ? "" : type === "s" ? (strings[Number(raw)] ?? "") : decode(raw);
      c.set(colNo(m[1]), { v: v.trim(), f: xf[Number(/s="(\d+)"/.exec(m[2])?.[1] ?? 0)] ?? "" });
    }
    rows.push({ r: Number(/r="(\d+)"/.exec(r[1])?.[1] ?? 0), hidden: /hidden="1"/.test(r[1]), c });
  }
  return rows;
}

/* ------------------------------ แปลงเป็นเวร ------------------------------ */
export type SheetWard = { id: number; name: string };
/** เวรหนึ่งวันของหนึ่งคน · ward = วอร์ดตามสีช่อง ถ้าไม่มีสีใช้วอร์ดของกลุ่มแถวนั้น (null = ไม่รู้) · unknown = รหัสที่ระบบไม่รู้จัก */
export type SheetDay = { day: boolean; night: boolean; dw: number | null; nw: number | null; unknown?: string };
export type SheetPerson = { row: number; name: string; rn: boolean; days: SheetDay[]; count: number };

const wardKey = (s: string) => s.toLowerCase().replace(/nursing\s*home/, "nh").replace(/[^a-z0-9ก-๙]/g, "");
/** สีที่ใช้ในช่อง แต่ไม่ตรงกับสีหัวกลุ่มวอร์ด */
const EXTRA_COLOR: Record<string, string> = { "00ff00": "nh2", "674ea7": "ward4" };
const DAY = /^\*?D(p\*?)?$/i, NIGHT = /^\*?N(p\*?)?$/i;
const NONE = /^(x|off|vac|sick|กิจ|c|[dn](s|h)\*?|ot|a|med|in|stu)?$/i;

export function parseRoster(rows: SheetRow[], dates: string[], wards: SheetWard[]): { people: SheetPerson[]; short: number } {
  // หัวตาราง = แถวที่มีเลขวันที่ของรอบเรียงกัน วันละ 2 ช่อง
  const nums = dates.map((d) => Number(d.slice(8)));
  let head = -1, c0 = 0;
  for (let i = 0; i < Math.min(rows.length, 15) && head < 0; i++)
    for (let c = 4; c <= 12; c++)
      if (nums.every((n, k) => Number(rows[i].c.get(c + 2 * k)?.v || NaN) === n)) {
        head = i;
        c0 = c;
        break;
      }
  if (head < 0) throw new SheetError("รูปแบบแท็บไม่ตรงกับที่ระบบอ่านได้ (หาแถววันที่ 26 – 25 ไม่เจอ)");
  const byKey = new Map(wards.map((w) => [wardKey(w.name), w.id]));
  const byColor = new Map<string, number>();
  for (const [f, k] of Object.entries(EXTRA_COLOR)) if (byKey.has(k)) byColor.set(f, byKey.get(k)!);
  const at = (r: SheetRow, c: number): Cell => r.c.get(c) ?? { v: "", f: "" };
  const section = (t: string): number | null | undefined => {
    if (/^(ward\s*\d+|nursing\s*home\s*\d+)/i.test(t)) return byKey.get(wardKey(/^(ward\s*\d+|nursing\s*home\s*\d+)/i.exec(t)![0])) ?? null;
    if (/\(RN\)/i.test(t)) return byKey.get("rn") ?? null;
    if (/part\s*time/i.test(t)) return null;
    return undefined;
  };
  const body = rows.slice(head + 1);
  // สีของแต่ละวอร์ดดูจากหัวกลุ่ม
  for (const r of body) {
    const h = at(r, c0);
    const id = /^(ward|nursing)/i.test(h.v) ? section(h.v) : undefined;
    if (id && h.f && !byColor.has(h.f)) byColor.set(h.f, id);
  }
  const people: SheetPerson[] = [];
  let sec: number | null = null, short = 0;
  for (const r of body) {
    const t = at(r, c0).v;
    if (/^ตาราง(ฝึกงาน|เฝ้าไข้)/.test(t)) break;
    const s = section(t);
    if (s !== undefined) {
      sec = s;
      continue;
    }
    const name = at(r, c0 - 1).v.replace(/\s+/g, " ");
    const pos = at(r, c0 - 3).v;
    if (r.hidden || !name || !/^(RN|NA|PN|PTA?|CG)/i.test(pos)) continue;
    let count = 0;
    const days = dates.map((_, k): SheetDay => {
      const d = at(r, c0 + 2 * k), n = at(r, c0 + 2 * k + 1);
      const day = DAY.test(d.v), night = NIGHT.test(n.v);
      count += Number(day) + Number(night);
      const bad = [!day && !NONE.test(d.v) ? d.v : "", !night && !NONE.test(n.v) ? n.v : ""].filter(Boolean).join("/");
      return { day, night, dw: day ? (byColor.get(d.f) ?? sec) : null, nw: night ? (byColor.get(n.f) ?? sec) : null, ...(bad ? { unknown: bad.slice(0, 20) } : {}) };
    });
    if (/ขาด/.test(name)) short += count; // แถว "ขาด" = กะที่ยังหาคนไม่ได้
    else people.push({ row: r.r, name, rn: /^RN/i.test(pos), days, count });
  }
  return { people, short };
}

/* ------------------------------ จับคู่ชื่อ ------------------------------ */
export type Candidate = { id: number; firstName: string; lastName: string; nickname: string | null; pos: string | null };
export const nameKey = (s: string) => s.replace(/\s+/g, "").toLowerCase().slice(0, 120);

const plain = (s: string) => s.toLowerCase().replace(/เเ/g, "แ").replace(/[่้๊๋์็.]/g, "");
const tokens = (s: string) => plain(s).replace(/ทดลอง|สัญญาจ้าง/g, " ").split(/[^a-z0-9ก-๙]+/).map((t) => t.replace(/^(นาวสาว|นางสาว|พี่|ms|mrs|mr)(?=.{2})/, "")).filter((t) => t.length > 1);
function sim(a: string, b: string) {
  if (a === b) return 1;
  if (Math.min(a.length, b.length) < 4) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}
const best = (xs: string[], ys: string[], min: number) => xs.reduce((m, x) => ys.reduce((k, y) => Math.max(k, sim(x, y)), m), 0) >= min ? xs.reduce((m, x) => ys.reduce((k, y) => Math.max(k, sim(x, y)), m), 0) : 0;

/** คะแนนความตรงของชื่อ: ชื่อจริง 3 · นามสกุล 3 · ชื่อเล่น 2 (สะกดต่างกันเล็กน้อยได้คะแนนลดลง) */
export function nameScore(sheetName: string, e: Candidate) {
  const t = tokens(sheetName);
  return 3 * best(t, tokens(e.firstName), 0.7) + 3 * best(t, tokens(e.lastName), 0.75) + 2 * best(t, tokens(e.nickname ?? ""), 0.75);
}

export type Match = { person: SheetPerson; id: number | null; /** ตรงแค่บางส่วน ให้คนเลือกเอง */ guess?: number; skip?: boolean };
/** จับคู่แถวในชีตกับพนักงาน · saved = ที่เคยเลือกไว้ (0 = ข้ามแถวนี้) */
export function matchPeople(people: SheetPerson[], staff: Candidate[], saved: Record<string, number>): Match[] {
  const ids = new Set(staff.map((e) => e.id));
  const taken = new Set<number>();
  const out = people.map((person): Match & { score: number } => {
    const s = saved[nameKey(person.name)];
    if (s === 0) return { person, id: null, skip: true, score: 0 };
    if (s && ids.has(s)) return { person, id: s, score: 99 };
    const list = staff
      .filter((e) => (nurseKind(e.pos) === "rn") === person.rn)
      .map((e) => ({ e, s: nameScore(person.name, e) }))
      .filter((x) => x.s >= 1.5)
      .sort((a, b) => b.s - a.s);
    const [a, b] = list;
    if (!a) return { person, id: null, score: 0 };
    const clear = a.s - (b?.s ?? 0) >= 0.7;
    // ตรงแค่ชื่อเล่น ทั้งที่ในชีตมีชื่อจริงด้วย = ไม่แน่ใจ
    const sure = clear && (a.s >= 2.4 || (a.s >= 2 && tokens(person.name).length === 1));
    return sure ? { person, id: a.e.id, score: a.s } : { person, id: null, ...(clear ? { guess: a.e.id } : {}), score: a.s };
  });
  // คนเดียวกันสองแถว: เก็บแถวที่ตรงกว่า อีกแถวให้เลือกเอง
  for (const m of [...out].sort((a, b) => b.score - a.score)) {
    if (!m.id) continue;
    if (taken.has(m.id)) m.id = null;
    else taken.add(m.id);
  }
  return out.map(({ score: _score, ...m }) => m);
}
