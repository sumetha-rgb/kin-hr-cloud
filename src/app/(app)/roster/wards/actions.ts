"use server";

import { and, eq, gte, inArray, max, or } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { employees, pairShiftAssignments, shiftAssignments, wards } from "@/db/schema";
import { inRosterDept } from "@/lib/approval";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { activeStaff } from "@/lib/scope";
import { bkkDateStr } from "@/lib/time";
import { withMsg } from "@/lib/util";
import { wardScopes } from "@/lib/ward";

/** ชุดเริ่มต้นตามวอร์ดและสีในชีตตารางเวรเดิม (แก้ชื่อและสีได้ทีหลัง) */
const STARTER = [
  ["RN", "#00ffff"],
  ["Ward 3", "#e06666"],
  ["Ward 4", "#8e7cc3"],
  ["Ward 5", "#f18cbd"],
  ["Ward 6", "#78bfff"],
  ["NH 2", "#00ff00"],
] as const;

/** ผู้ใช้นี้ตั้งวอร์ดของแผนก-สาขานี้ได้ไหม · ไม่ได้ = กลับหน้าตารางเวร */
async function scopeOf(fd: FormData) {
  const u = await requireUser();
  const deptId = Number(fd.get("dept"));
  const branchId = Number(fd.get("branch"));
  if (!(await wardScopes(u)).some((s) => s.deptId === deptId && s.branchId === branchId)) redirect(withMsg("/roster", { error: "คุณไม่มีสิทธิ์ตั้งวอร์ดของแผนกหรือสาขานี้" }));
  return { u, deptId, branchId, P: `/roster/wards?dept=${deptId}&branch=${branchId}` };
}

const num = (v: FormDataEntryValue | null, hi: number) => Math.max(0, Math.min(hi, Math.round(Number(v) || 0)));

/** เพิ่มวอร์ดใหม่ หรือแก้ชื่อ สี จำนวนคนไข้ และจำนวนคนขั้นต่ำ */
export async function saveWard(fd: FormData) {
  const { u, deptId, branchId, P } = await scopeOf(fd);
  const id = Number(fd.get("id")) || null;
  const name = String(fd.get("name") ?? "").replace(/\s+/g, " ").trim().slice(0, 24);
  const color = String(fd.get("color") ?? "").toLowerCase();
  const pt = String(fd.get("patients") ?? "").trim();
  if (!name) redirect(withMsg(P, { error: "ใส่ชื่อวอร์ดก่อน" }));
  if (!/^#[0-9a-f]{6}$/.test(color)) redirect(withMsg(P, { error: "เลือกสีวอร์ดก่อน" }));
  const list = await db.select().from(wards).where(and(eq(wards.departmentId, deptId), eq(wards.branchId, branchId)));
  if (id && !list.some((w) => w.id === id)) redirect(withMsg(P, { error: "ไม่พบวอร์ดนี้" }));
  if (list.some((w) => w.active && w.id !== id && w.name.toLowerCase() === name.toLowerCase())) redirect(withMsg(P, { error: `มีวอร์ดชื่อ ${name} อยู่แล้ว` }));
  const row = { name, color, patients: pt === "" ? null : num(pt, 999), minDay: num(fd.get("minDay"), 50), minNight: num(fd.get("minNight"), 50) };
  if (id) await db.update(wards).set(row).where(eq(wards.id, id));
  else await db.insert(wards).values({ ...row, departmentId: deptId, branchId, sort: Math.max(0, ...list.map((w) => w.sort)) + 1 });
  await audit(u.id, id ? "update" : "create", "ward", id ?? undefined, { ...row, branchId });
  redirect(withMsg(P, { ok: id ? `บันทึก ${name} แล้ว` : `เพิ่ม ${name} แล้ว` }));
}

/** ใส่ชุดเริ่มต้นตามชีตเดิม (เฉพาะตอนยังไม่มีวอร์ดเลย) */
export async function addStarterWards(fd: FormData) {
  const { u, deptId, branchId, P } = await scopeOf(fd);
  const [has] = await db.select({ id: wards.id }).from(wards).where(and(eq(wards.departmentId, deptId), eq(wards.branchId, branchId), eq(wards.active, true))).limit(1);
  if (has) redirect(withMsg(P, { error: "มีวอร์ดอยู่แล้ว เพิ่มทีละวอร์ดได้ด้านล่าง" }));
  const [m] = await db.select({ s: max(wards.sort) }).from(wards).where(and(eq(wards.departmentId, deptId), eq(wards.branchId, branchId)));
  await db.insert(wards).values(STARTER.map(([name, color], i) => ({ name, color, departmentId: deptId, branchId, sort: (m?.s ?? 0) + i + 1 })));
  await audit(u.id, "create", "ward", undefined, { starter: STARTER.map((x) => x[0]), branchId });
  redirect(withMsg(P, { ok: `เพิ่ม ${STARTER.length} วอร์ดแล้ว แก้ชื่อ สี และจำนวนคนขั้นต่ำได้เลย` }));
}

/** ลบวอร์ด: ยังมีคนประจำหรือมีเวรตั้งแต่วันนี้ = ลบไม่ได้ · เคยมีเวรเก่า = เลิกใช้ (เวรเก่ายังแสดงชื่อวอร์ด) · ไม่เคยใช้ = ลบจริง */
export async function removeWard(fd: FormData) {
  const { u, deptId, branchId, P } = await scopeOf(fd);
  const id = Number(fd.get("id"));
  const [w] = await db.select().from(wards).where(and(eq(wards.id, id), eq(wards.departmentId, deptId), eq(wards.branchId, branchId)));
  if (!w) return redirect(withMsg(P, { error: "ไม่พบวอร์ดนี้" }));
  const used = async (from?: string) => {
    const hit = await Promise.all(
      [shiftAssignments, pairShiftAssignments].map((t) =>
        db
          .select({ id: t.id })
          .from(t)
          .where(and(or(eq(t.wardId, id), eq(t.nightWardId, id)), from ? gte(t.date, from) : undefined))
          .limit(1),
      ),
    );
    return hit.some((x) => x.length);
  };
  const [staff] = await db.select({ id: employees.id }).from(employees).where(and(eq(employees.wardId, id), activeStaff)).limit(1);
  if (staff) redirect(withMsg(P, { error: `${w.name} ยังมีคนประจำอยู่ ย้ายคนไปวอร์ดอื่นก่อน` }));
  if (await used(bkkDateStr())) redirect(withMsg(P, { error: `${w.name} ยังมีเวรตั้งแต่วันนี้เป็นต้นไป ย้ายเวรไปวอร์ดอื่นก่อน` }));
  const keep = await used();
  if (keep) await db.update(wards).set({ active: false }).where(eq(wards.id, id));
  else await db.delete(wards).where(eq(wards.id, id));
  await audit(u.id, keep ? "disable" : "delete", "ward", id, { name: w.name, branchId });
  redirect(withMsg(P, { ok: keep ? `เลิกใช้ ${w.name} แล้ว เวรเก่ายังแสดงชื่อวอร์ดนี้` : `ลบ ${w.name} แล้ว` }));
}

/** ใครอยู่วอร์ดไหน: ส่งมาเฉพาะคนที่เปลี่ยน h_<employeeId> = วอร์ด ("" = ไม่ประจำ) · l_<employeeId> = หัวหน้าวอร์ด */
export async function saveWardPeople(fd: FormData) {
  const { u, deptId, branchId, P } = await scopeOf(fd);
  const want = new Map<number, { wardId: number | null; lead: boolean }>();
  for (const [k, v] of fd.entries()) {
    const m = /^h_(\d+)$/.exec(k);
    if (m) want.set(Number(m[1]), { wardId: Number(v) || null, lead: !!Number(v) && fd.get(`l_${m[1]}`) === "1" });
  }
  const back = `${P}&tab=people`;
  if (!want.size) return redirect(withMsg(back, { error: "ยังไม่ได้เปลี่ยนใคร" }));
  const [staff, list] = await Promise.all([
    db
      .select({ id: employees.id })
      .from(employees)
      .where(and(inArray(employees.id, [...want.keys()]), eq(employees.branchId, branchId), await inRosterDept(deptId))),
    db.select({ id: wards.id }).from(wards).where(and(eq(wards.departmentId, deptId), eq(wards.branchId, branchId), eq(wards.active, true))),
  ]);
  const ok = new Set(list.map((w) => w.id));
  if (staff.length !== want.size || [...want.values()].some((x) => x.wardId && !ok.has(x.wardId))) return redirect(withMsg(back, { error: "ข้อมูลไม่ตรงกับสาขานี้ ลองโหลดหน้าใหม่" }));
  // รวมคนที่ตั้งค่าเหมือนกันเป็นคำสั่งเดียว
  const same = new Map<string, number[]>();
  for (const [id, x] of want) same.set(`${x.wardId ?? ""}|${x.lead}`, [...(same.get(`${x.wardId ?? ""}|${x.lead}`) ?? []), id]);
  await Promise.all([...same].map(([k, ids]) => db.update(employees).set({ wardId: Number(k.split("|")[0]) || null, wardLead: k.endsWith("true") }).where(inArray(employees.id, ids))));
  await audit(u.id, "update", "ward", undefined, { people: Object.fromEntries([...want].map(([id, x]) => [id, x.wardId])), branchId });
  redirect(withMsg(back, { ok: `บันทึกวอร์ดประจำแล้ว ${want.size} คน` }));
}
