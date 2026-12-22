import Link from "next/link";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { Card, Checkbox, Field, Flash, Input, Textarea } from "@/components/ui";
import { LOCK_MAX, LOCK_MIN } from "@/lib/lockout";
import { getSettings } from "@/lib/payroll-run";
import { fmtDateLong, fmtDateTime } from "@/lib/time";
import { DateInput } from "@/components/date-time-input";
import { count } from "drizzle-orm";
import { db } from "@/db";
import { sheetCodes } from "@/db/schema";
import { SHEET_STALE_DAYS, sheetConflicts } from "@/lib/sheet-codes";
import { sheetScript } from "@/lib/sheet-script";
import { SheetSync } from "./sheet-sync";
import { clearAnnouncement, disconnectSheet, publishAnnouncement, saveAttendanceFrom, saveLoginSettings, saveSignupCode, saveTutorialVideos } from "../actions";
import { TUTORIAL_KEYS, TUTORIAL_LABEL } from "@/lib/tutorial-videos";

export const metadata = { title: "ดูแลระบบ · ตั้งค่าระบบ" };

export default async function SystemSettings({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const [s, [sheet], conflicts] = await Promise.all([getSettings(), db.select({ n: count() }).from(sheetCodes), sheetConflicts()]);
  const stale = !!s.sheetSyncedAt && Date.now() - s.sheetSyncedAt.getTime() > SHEET_STALE_DAYS * 86_400_000;
  return (
    <div className="max-w-3xl">
      <Flash ok={sp.ok} error={sp.error} />
      <div className="space-y-5">
        <Card title="ประกาศถึงพนักงาน" subtitle="กด “ประกาศ” แล้วข้อความจะขึ้นเป็นแถบด้านบนของหน้าหลักทุกคน และส่งแจ้งเตือนถึงทุกบัญชี (ในระบบ + เด้งบนมือถือที่เปิดรับไว้)">
          {s.announcement && (
            <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
              <p className="text-xs font-medium text-amber-700">กำลังแสดงอยู่ที่หน้าหลัก · ประกาศเมื่อ {fmtDateTime(s.updatedAt)}</p>
              <p className="mt-1 text-[15px] whitespace-pre-line text-brand-900">{s.announcement}</p>
              <form action={clearAnnouncement} className="mt-3">
                <SubmitButton variant="secondary" confirm="เอาประกาศนี้ออกจากหน้าหลัก?">
                  เอาประกาศลง
                </SubmitButton>
              </form>
            </div>
          )}
          <form action={publishAnnouncement} className="space-y-3" key={s.updatedAt.getTime()}>
            <Textarea name="announcement" rows={3} maxLength={500} required placeholder="เช่น วันที่ 5 ธ.ค. หยุดชดเชย · กรุณาสแกนหน้าลงเวลาผ่านมือถือตั้งแต่วันจันทร์นี้" />
            <SubmitButton confirm="ส่งประกาศนี้ถึงพนักงานทุกคน?">
              <Icon name="megaphone" className="size-4" />
              ประกาศ
            </SubmitButton>
          </form>
        </Card>

        <Card title="วันเริ่มใช้ระบบลงเวลาจริง" subtitle="ก่อนวันนี้ วันที่ไม่มีเวลาลงไว้จะแสดง “-” ไม่นับเป็นขาดงาน และไม่หักเงินเดือน (เวลาที่สแกนไว้ก่อนหน้ายังแสดงตามปกติ)">
          <div className="mb-3 rounded-2xl border border-brand-100 bg-brand-50/60 p-3.5 text-sm text-brand-800">
            {s.attendanceFrom ? (
              <>
                ตอนนี้: เริ่มนับขาดงานตั้งแต่ <b>{fmtDateLong(s.attendanceFrom)}</b>
              </>
            ) : (
              "ตอนนี้: ยังไม่ได้ตั้ง — นับขาดงานทุกวันตั้งแต่วันเริ่มงานของพนักงาน"
            )}
          </div>
          <form action={saveAttendanceFrom} className="flex flex-wrap items-end gap-3" key={`af-${s.updatedAt.getTime()}`}>
            <Field label="เริ่มนับขาดงานตั้งแต่วันที่" hint="เว้นว่าง = นับทุกวัน" className="min-w-56 flex-1">
              <DateInput name="attendanceFrom" defaultValue={s.attendanceFrom ?? undefined} />
            </Field>
            <SubmitButton>บันทึก</SubmitButton>
          </form>
        </Card>

        <Card title="คลิปสอนใช้งาน (YouTube)" subtitle="อัปโหลดคลิปขึ้น YouTube แบบ ไม่เป็นสาธารณะ (Unlisted) แล้ววางลิงก์ที่นี่ · คลิปจะขึ้นในหน้า วิดีโอสอนใช้งาน ของแอป">
          <form action={saveTutorialVideos} className="space-y-3" key={`tv-${s.updatedAt.getTime()}`}>
            {TUTORIAL_KEYS.map((k) => (
              <Field key={k} label={TUTORIAL_LABEL[k]} hint={k === "checkin" ? "เว้นว่าง = ใช้คลิปที่อยู่ในแอป" : "เว้นว่าง = ยังไม่แสดงคลิปนี้"}>
                <Input name={`v_${k}`} type="url" inputMode="url" defaultValue={s.tutorialVideos?.[k] ?? ""} placeholder="https://youtube.com/shorts/..." />
              </Field>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton>บันทึก</SubmitButton>
              <Link href="/help/video" target="_blank" className="text-sm font-medium text-brand-600 underline underline-offset-4">
                ดูหน้าวิดีโอสอนใช้งาน
              </Link>
            </div>
          </form>
        </Card>

        <Card title="หน้าเข้าสู่ระบบ" subtitle="ปุ่มที่พนักงานเห็นก่อนเข้าระบบ">
          <form action={saveLoginSettings} className="space-y-3" key={s.updatedAt.getTime()}>
            <Field label="ลิงก์วิดีโอสอนใช้งาน" hint="เช่น ลิงก์ YouTube แบบไม่เป็นสาธารณะ · เว้นว่าง = ใช้วิดีโอที่อยู่ในแอป">
              <Input name="tutorialVideoUrl" type="url" inputMode="url" defaultValue={s.tutorialVideoUrl ?? ""} placeholder="https://youtu.be/..." />
            </Field>
            <Checkbox name="demoLogin" label="แสดงปุ่มทดลองใช้งาน (บัญชี HR / พนักงานทดลอง) — ปิดเมื่อเริ่มใช้งานจริง" defaultChecked={s.demoLogin} />
            <Checkbox name="loginLock" label={`ล็อกบัญชีชั่วคราว ${LOCK_MIN} นาที เมื่อใส่รหัสผิด ${LOCK_MAX} ครั้ง (กันคนเดารหัส) — ปิดไว้ช่วงพนักงานเพิ่งเริ่มใช้`} defaultChecked={s.loginLock} />
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton>บันทึก</SubmitButton>
              <Link href="/login" target="_blank" className="text-sm font-medium text-brand-600 underline underline-offset-4">
                ดูหน้าเข้าสู่ระบบ
              </Link>
            </div>
          </form>
        </Card>

        <Card
          title="สมัครใช้งานเอง (พนักงานใหม่)"
          subtitle="พนักงานฝ่ายการพยาบาลและทีมวิชาชีพสมัครเองได้ที่หน้า /signup — กรอกข้อมูลส่วนตัว เลือกตำแหน่ง ตั้งรหัสผ่าน แล้วใช้งานได้ทันที (HR ได้รับแจ้งทุกครั้ง)"
        >
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand-100 bg-brand-50/60 p-3.5 text-sm text-brand-800">
            <span className="min-w-0 flex-1">
              {s.signupCode ? (
                <>
                  <b>เปิดรับสมัครอยู่</b> · พนักงานกดปุ่ม “สมัครใช้งาน” ที่หน้าเข้าสู่ระบบ (ลิงก์ <span className="font-mono">/signup</span>) ไม่ต้องกรอกรหัสสมัคร · รหัสพนักงานระบบรันต่อให้เอง
                </>
              ) : (
                <>
                  <b>ปิดรับสมัครอยู่</b> · กดเปิดเมื่อพร้อมให้พนักงานใหม่สมัครเอง
                </>
              )}
            </span>
            <form action={saveSignupCode}>
              <input type="hidden" name="open" value={s.signupCode ? "0" : "1"} />
              <SubmitButton variant={s.signupCode ? "secondary" : undefined}>{s.signupCode ? "ปิดรับสมัคร" : "เปิดรับสมัคร"}</SubmitButton>
            </form>
          </div>
        </Card>

        <Card title="รหัสพนักงานจาก Google Sheet" subtitle="ชีตทะเบียนพนักงานส่งรหัสที่ใช้ไปแล้วมาให้ระบบเอง ทุกชั่วโมงและทันทีที่แก้ช่องรหัส คนสมัครใหม่จึงได้เลขที่ไม่ซ้ำทั้งใน HR และในชีต">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand-100 bg-brand-50/60 p-3.5 text-sm text-brand-800">
            <span className="min-w-0 flex-1">
              {!s.sheetKeyHash ? (
                <>
                  <b>ยังไม่เชื่อมต่อ</b>
                  {sheet.n > 0 && <> · ใช้รหัสจากชีตที่บันทึกไว้ {sheet.n} รหัส</>}
                </>
              ) : !s.sheetSyncedAt ? (
                <>
                  <b>สร้างกุญแจแล้ว</b> · รอชีตส่งรหัสครั้งแรก
                </>
              ) : (
                <>
                  <b className={stale ? "text-red-600" : undefined}>{stale ? `ชีตไม่ได้ส่งมาเกิน ${SHEET_STALE_DAYS} วัน` : "เชื่อมต่ออยู่"}</b> · {sheet.n} รหัส · ล่าสุด {fmtDateTime(s.sheetSyncedAt)}
                </>
              )}
            </span>
            {s.sheetKeyHash && (
              <form action={disconnectSheet}>
                <SubmitButton variant="secondary" confirm="เลิกเชื่อมต่อ Google Sheet? ชีตจะส่งรหัสเข้ามาไม่ได้จนกว่าจะสร้างกุญแจใหม่">
                  เลิกเชื่อมต่อ
                </SubmitButton>
              </form>
            )}
          </div>
          {conflicts.length > 0 && (
            <div className="mt-3 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
              <b>เลขซ้ำกับในชีต {conflicts.length} รหัส</b> ในชีตเป็นชื่ออื่น ให้แก้เลขในชีต หรือแก้ชื่อให้ตรงกัน
              <ul className="mt-1">
                {conflicts.map((c) => (
                  <li key={c.id}>
                    <Link href={`/personnel/${c.id}`} className="underline underline-offset-4">
                      <span className="font-mono">{c.code}</span> · {c.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <SheetSync script={sheetScript(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "kin-hr-cloud.vercel.app"}`)} connected={!!s.sheetKeyHash} />
        </Card>

        <Card title="การเข้าสู่ระบบ">
          <div className="rounded-2xl border border-brand-100 bg-brand-50/60 p-4 text-sm text-brand-800">
            <b>ล็อกบัญชีอัตโนมัติ: {s.loginLock ? "เปิดอยู่" : "ปิดอยู่"}</b> ·{" "}
            {s.loginLock ? `ใส่รหัสผิด ${LOCK_MAX} ครั้งภายใน ${LOCK_MIN} นาที บัญชีจะถูกล็อก ${LOCK_MIN} นาที — HR ปลดล็อกได้ที่ ` : "ใส่รหัสผิดกี่ครั้งก็ไม่ล็อก (เปิดได้ที่การ์ดหน้าเข้าสู่ระบบ) · ดูบัญชีได้ที่ "}
            <Link href="/admin/users?filter=locked" className="font-medium text-brand-600 underline underline-offset-4">
              บัญชีผู้ใช้
            </Link>
          </div>
        </Card>
      </div>

      <Card title="การตั้งค่าอื่น ๆ" className="mt-6">
        <div className="grid gap-2 text-sm sm:grid-cols-2">
          {[
            ["/organization/settings", "ข้อมูลบริษัท · ความแม่นยำ GPS"],
            ["/payroll/settings", "ประกันสังคม · วันจ่ายเงินเดือน · OT"],
            ["/organization/branches", "สาขาและพิกัดลงเวลา"],
            ["/organization/shifts", "กะการทำงาน"],
            ["/organization/leave-types", "ประเภทการลาและโควตา"],
          ].map(([href, label]) => (
            <Link key={href} href={href} className="flex items-center justify-between rounded-2xl border border-brand-200 px-4 py-3 font-medium text-brand-800 transition hover:bg-brand-50">
              {label} <Icon name="chevronRight" className="size-4 text-brand-400" />
            </Link>
          ))}
        </div>
      </Card>
    </div>
  );
}
