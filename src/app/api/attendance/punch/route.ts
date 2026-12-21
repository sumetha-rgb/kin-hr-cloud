import { and, desc, eq, gte } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { attendanceLogs, attendancePhotos, branches, employees } from "@/db/schema";
import { getRealUser as getCurrentUser } from "@/lib/auth"; // ผูกกับเครื่อง/บัญชีจริง (ไม่ใช้มุมมองที่ผู้ดูแลเลือกดู)
import { bindDevice, currentDevice, parsePunchPhoto, touchDevice } from "@/lib/device";
import { nearestBranch } from "@/lib/geo";
import { getSettings } from "@/lib/payroll-run";
import { lastRecentPunch, nextPunchType, exemptToday, offsiteAfterFirst } from "@/lib/punch";

const bodySchema = z.object({
  /** รูปจากการสแกนหน้า (data URL JPEG) — ต้องมีทุกครั้ง เป็นหลักฐานว่าใครลงเวลา */
  photo: z.string().max(300_000).optional(),
  deviceName: z.string().max(100).optional(),
  type: z.enum(["in", "out"]),
  /** ตำแหน่ง: ต้องมีตอนสแกนเข้า · สแกนออกไม่บังคับ (ถ้ามีก็บันทึกไว้ให้ HR ดู) */
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracy: z.number().min(0).optional(),
});

const err = (error: string, status = 400, extra?: Record<string, unknown>) => NextResponse.json({ error, ...extra }, { status });

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user?.employeeId) return err("กรุณาเข้าสู่ระบบด้วยบัญชีพนักงาน", 401);

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return err("ข้อมูลไม่ครบ — กดสแกนอีกครั้ง");
  const b = parsed.data;
  const hasPos = b.latitude != null && b.longitude != null;

  // 0) ลำดับต้องถูก: ต้องสแกนเข้างานก่อนจึงสแกนออกได้ และสแกนเข้าซ้ำระหว่างยังไม่ออกไม่ได้
  const expected = nextPunchType(await lastRecentPunch(user.employeeId));
  if (b.type !== expected) {
    return err(b.type === "out" ? "ยังไม่ได้สแกนเข้างาน — กรุณาสแกนเข้างานก่อน" : "คุณสแกนเข้างานแล้ว — ครั้งถัดไปให้สแกนออกงาน", 409);
  }

  // 1) ต้องมีรูปสแกนหน้า (ไม่ตรวจว่าเป็นหน้าใคร — HR ดูรูปย้อนหลังได้)
  const photo = parsePunchPhoto(b.photo);
  if (!photo) return err("ไม่ได้รับรูปจากการสแกนหน้า — กดสแกนแล้วมองกล้องอีกครั้ง");
  const device = await currentDevice();

  // 2) ตรวจตำแหน่ง (geofence) — เฉพาะสแกนเข้า · สแกนออกได้ทุกที่
  const [settings, [emp], activeBranches] = await Promise.all([
    getSettings(),
    db.select().from(employees).where(eq(employees.id, user.employeeId)),
    db.select().from(branches).where(eq(branches.active, true)),
  ]);
  if (!emp) return err("ไม่พบข้อมูลพนักงาน", 404);
  const isIn = b.type === "in";
  if (isIn && !hasPos) return err("หาตำแหน่งไม่ได้ — เปิดตำแหน่ง (GPS) ในมือถือ แล้วกดสแกนเข้างานอีกครั้ง");
  if (isIn && b.accuracy != null && b.accuracy > settings.maxGpsAccuracyM) {
    return err(`ตำแหน่งยังไม่แม่น (คลาดเคลื่อน ${Math.round(b.accuracy)} ม.) — ออกไปที่โล่งหรือเปิด Wi-Fi แล้วลองใหม่`);
  }
  const near = hasPos ? nearestBranch(b.latitude!, b.longitude!, activeBranches) : null;
  const inside = !!near && near.distance <= near.branch.radiusM;
  // สแกนเข้านอกพื้นที่: ได้รับสิทธิ์ลงเวลานอกสถานที่ หรือแผนกเปิดกฎ "หลังรอบแรกที่สาขา" และวันนี้ลงรอบแรกครบแล้ว
  // วันที่ HR ตั้งว่าไม่ต้องลงเวลา (เช่น ปฏิบัติงานนอกสถานที่) — ถ้าจะสแกนก็สแกนได้ทุกที่
  const anywhere = emp.allowRemoteCheckin || (isIn && !inside && !!(await exemptToday(emp.id)));
  const offsite = isIn && !inside && !anywhere ? await offsiteAfterFirst(emp.id, emp.departmentId) : "off";
  if (offsite === "locked") {
    return err("สแกนเข้านอกพื้นที่ได้หลังจากสแกนเข้าและสแกนออกรอบแรกที่สาขาแล้ว — วันนี้ให้สแกนรอบแรกในพื้นที่สาขาก่อน", 403);
  }
  if (isIn && !inside && !anywhere && offsite !== "unlocked") {
    if (!near) return err("ยังไม่ได้ตั้งพิกัดสาขา — แจ้งฝ่ายบุคคล");
    return err(
      `คุณอยู่ห่าง ${near.branch.name} ${Math.round(near.distance)} ม. (ลงเวลาได้ในระยะ ${near.branch.radiusM} ม.) — เดินเข้าใกล้สาขาแล้วลองใหม่ ถ้าทำงานนอกสถานที่ ให้ยื่น "ขอแก้เวลา" ภายหลัง`,
      403,
    );
  }

  // 3) กันกดซ้ำภายใน 2 นาที
  const [last] = await db
    .select()
    .from(attendanceLogs)
    .where(and(eq(attendanceLogs.employeeId, emp.id), gte(attendanceLogs.punchedAt, new Date(Date.now() - 2 * 60_000))))
    .orderBy(desc(attendanceLogs.punchedAt))
    .limit(1);
  if (last && last.type === b.type) return err("ลงเวลาไปแล้วเมื่อสักครู่");

  const now = new Date();
  const [log] = await db
    .insert(attendanceLogs)
    .values({
      employeeId: emp.id,
      type: b.type,
      punchedAt: now,
      method: "biometric",
      branchId: inside ? near!.branch.id : null,
      latitude: b.latitude ?? null,
      longitude: b.longitude ?? null,
      accuracyM: b.accuracy ?? null,
      distanceM: near?.distance ?? null,
      credentialId: null,
      userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
      ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      note: inside ? null : isIn ? (offsite === "unlocked" ? "ลงเวลานอกสถานที่ (หลังรอบแรกที่สาขา)" : "ลงเวลานอกสถานที่") : hasPos ? "ออกงานนอกพื้นที่" : "ออกงาน (ไม่มีตำแหน่ง)",
    })
    .returning({ id: attendanceLogs.id });
  await Promise.all([
    db.insert(attendancePhotos).values({ logId: log.id, data: photo }),
    // จำมือถือเครื่องนี้ไว้ (HR ดูได้ว่าพนักงานใช้มือถือเครื่องไหนลงเวลา)
    device && device.userId === user.id ? touchDevice(device.id) : bindDevice(user.id, b.deviceName ?? null),
  ]);

  return NextResponse.json({
    ok: true,
    type: b.type,
    punchedAt: now.toISOString(),
    branch: inside ? near!.branch.name : isIn ? null : hasPos ? "นอกพื้นที่" : "ไม่มีตำแหน่ง",
    distance: near ? Math.round(near.distance) : null,
    remote: !inside,
  });
}
