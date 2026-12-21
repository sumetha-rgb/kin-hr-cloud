import { loadAttendance } from "./attendance-data";
import type { OtDayKind } from "./ot";

/**
 * วันทำงาน/วันหยุดของพนักงานรายวัน (ตามกะประจำ ตารางเวร วันหยุดบริษัท) ใช้เลือกอัตรา OT ให้อัตโนมัติ
 * วันที่ไม่ได้อยู่ในช่วงจ้างงานจะไม่มีในผลลัพธ์
 */
export async function otDayKinds(employeeId: number, start: string, end: string): Promise<Record<string, OtDayKind>> {
  const [a] = await loadAttendance({ start, end, employeeIds: [employeeId], includeResigned: true });
  const out: Record<string, OtDayKind> = {};
  for (const d of a?.days ?? []) if (d.status !== "not_employed") out[d.date] = d.scheduled ? "work" : "off";
  return out;
}
