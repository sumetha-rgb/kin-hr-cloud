import { eq, sql } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { companySettings, requests } from "@/db/schema";
import { atBkk } from "./time";

/**
 * ช่วงทดลองใช้ = ก่อน "วันเริ่มใช้งานจริง" (company_settings.attendance_from · ตั้งที่ ดูแลระบบ → ตั้งค่าระบบ)
 *  - คำขอ ลา / OT / แก้เวลา ที่ส่งในช่วงทดลอง ไม่นับจริง: ไม่ตัดสิทธิ์วันลา ไม่เข้าเงินเดือน ไม่ขึ้นรายงาน — ข้อมูลไม่ถูกลบ
 *  - ระหว่างช่วงทดลองยังคิดให้ดูตามปกติ เฉพาะรายการที่มีผลก่อนวันเริ่มใช้งานจริง (จะได้ลองระบบได้)
 *  - ใบลาจริงที่ HR นำเข้าจากทะเบียนการลา นับเสมอ
 *  - ข้อมูลส่วนตัว รูปภาพ และตารางเวร ไม่เกี่ยว เก็บจริงทุกอย่าง
 */
export const IMPORT_NOTE = "นำเข้าจากทะเบียน";

const goLive = sql`(select cs.attendance_from from company_settings cs where cs.id = 1)`;
const goLiveAt = sql`(${goLive}::timestamp at time zone 'Asia/Bangkok')`;
const trialRow = sql`coalesce(${requests.createdAt} < ${goLiveAt} and coalesce(${requests.decisionNote}, '') not like ${IMPORT_NOTE + "%"}, false)`;
const effective = sql`coalesce(${requests.otDate}, ${requests.startDate}, (${requests.correctionAt} at time zone 'Asia/Bangkok')::date)`;

/** เงื่อนไข where: คำขอที่นำไปคิดได้ (สิทธิ์วันลา เงินเดือน รายงาน เวลาทำงาน) — ใช้ทุกที่ที่รวมยอดจาก requests */
export const countsReal = sql`(not ${trialRow} or (now() < ${goLiveAt} and ${effective} < ${goLive}))`;
/** เงื่อนไข where: คำขอที่ยังต้องตัดสิน — พอเริ่มใช้งานจริง คำขอทดลองที่ค้างอยู่หายจากกล่องอนุมัติ */
export const stillOpen = sql`(not ${trialRow} or now() < ${goLiveAt})`;

export const goLiveDate = cache(async () => {
  const [s] = await db.select({ d: companySettings.attendanceFrom }).from(companySettings).where(eq(companySettings.id, 1));
  return s?.d ?? null;
});

export const isTrialRequest = (r: { createdAt: Date; decisionNote: string | null }, live: string | null) => !!live && r.createdAt < atBkk(live) && !r.decisionNote?.startsWith(IMPORT_NOTE);
export const inTrial = (live: string | null) => !!live && Date.now() < atBkk(live).getTime();
