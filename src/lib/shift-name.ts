/** ปรับชื่อกะให้ตรงกับเวลา/วันทำงาน — แทนเฉพาะส่วนที่มีอยู่ในชื่อแล้ว เช่น "กะปกติ 08:00-17:00 (จ-ศ)" (ใช้ได้ทั้งหน้าเว็บและเซิร์ฟเวอร์) */
const SHORT = ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"]; // 1=จันทร์ ... 7=อาทิตย์
const TIME_RANGE = /\d{1,2}[:.]\d{2}\s*[-–]\s*\d{1,2}[:.]\d{2}/;
const DAY_PART = /\((?:ทุกวัน|(?:จ|อ|พ|พฤ|ศ|ส|อา)(?:\s*[-–,]\s*(?:จ|อ|พ|พฤ|ศ|ส|อา))*)\)/;

export function dayLabel(days: number[]) {
  const d = [...new Set(days)].filter((x) => x >= 1 && x <= 7).sort((a, b) => a - b);
  if (!d.length) return "";
  if (d.length === 7) return "ทุกวัน";
  const contiguous = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  if (contiguous && d.length >= 3) return `${SHORT[d[0] - 1]}-${SHORT[d[d.length - 1] - 1]}`;
  return d.map((x) => SHORT[x - 1]).join(",");
}

export function syncShiftName(name: string, start: string, end: string, days: number[]) {
  let s = name;
  if (start && end && TIME_RANGE.test(s)) s = s.replace(TIME_RANGE, `${start}-${end}`);
  const label = dayLabel(days);
  if (label && DAY_PART.test(s)) s = s.replace(DAY_PART, `(${label})`);
  return s;
}
