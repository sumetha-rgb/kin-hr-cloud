import {
  and,
  eq,
  gte,
  inArray,
  isNotNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import {
  attendancePhotos,
  companySettings,
  employeeLicenses,
  employees,
  notifications,
  requests,
} from "@/db/schema";
import { pendingWithStage } from "./approval";
import { PUNCH_PHOTO_DAYS } from "./device";
import { loadAttendance } from "./attendance-data";
import { LICENSE_REMIND_DAYS } from "./license";
import { adminUserIds, hrUserIds, notify, userIdsOfEmployees } from "./notify";
import { SHEET_STALE_DAYS } from "./sheet-codes";
import { ssoInDue, ssoOutDue } from "./tax-docs";
import { isOvernight, type DayRecord } from "./attendance";
import { addDays, atBkk, bkkDateStr, fmtDate } from "./time";
import { fullName, REQUEST_TYPE_LABEL } from "./util";
import { activeStaff, branchVisible } from "@/lib/scope";

/** คำขอค้างที่หัวหน้านานกว่านี้ → แจ้ง HR */
const STALE_DAYS = 2;

/**
 * งานประจำวัน (รันวันละครั้ง ~08:00 น.)
 *  1) สรุปคำขอรออนุมัติให้ผู้อนุมัติแต่ละคน + แจ้ง HR เมื่อคำขอค้างที่หัวหน้าเกิน 2 วัน
 *  2) เตือนใบอนุญาต/ใบรับรองใกล้หมดอายุ (60 / 30 / 7 / วันหมดอายุ)
 *  3) เตือนพนักงานที่เมื่อวานสแกนเข้าแต่ไม่ได้สแกนออก ให้ขอแก้เวลา (เวรข้ามคืน: ของเมื่อวานซืน)
 *  4) เตือน HR แจ้งเข้า/ออกประกันสังคม (เหลือ 7 / 3 วัน และวันครบกำหนด)
 *  5) เตือนผู้ดูแลระบบเมื่อ Google Sheet ไม่ส่งรหัสพนักงานมาเกิน 2 วัน
 * กันรันซ้ำ: จองวันที่ใน company_settings แบบอะตอมมิก — ถ้าวันนี้รันไปแล้วจะไม่ทำซ้ำ
 */
export async function runDailyJobs(opts: { force?: boolean } = {}) {
  const today = bkkDateStr();
  const claimed = await db
    .update(companySettings)
    .set({ dailyJobDate: today })
    .where(
      and(
        eq(companySettings.id, 1),
        opts.force
          ? undefined
          : or(
              sql`${companySettings.dailyJobDate} is null`,
              sql`${companySettings.dailyJobDate} < ${today}`,
            ),
      ),
    )
    .returning({ id: companySettings.id });
  if (!claimed.length) return { skipped: true as const };

  const [approvals, licenses, scanOut, sso, cleaned, photos] = await Promise.all([
    remindApprovals(),
    remindLicenses(today),
    remindMissingScanOut(today),
    remindSsoFiling(today),
    cleanOldNotifications(),
    cleanOldPunchPhotos(),
    remindSheetSync(),
  ]);
  return { skipped: false as const, approvals, licenses, scanOut, sso, cleaned, photos };
}

let checkedOn = "";
/** เรียกจากหน้าเว็บ (หลังส่งหน้าเสร็จ) — สำรองกรณี cron ไม่ได้ตั้ง: หลัง 08:00 คนแรกที่เปิดเว็บจะทำให้งานประจำวันรัน */
export async function maybeRunDailyJobs() {
  const today = bkkDateStr();
  if (checkedOn === today) return;
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: "Asia/Bangkok",
    }).format(new Date()),
  );
  if (hour < 8) return;
  checkedOn = today;
  try {
    await runDailyJobs();
  } catch (e) {
    checkedOn = "";
    console.error("[daily-jobs]", e);
  }
}

/** ชีตเงียบไปนาน = รหัสถัดไปอาจไม่ล่าสุด */
async function remindSheetSync() {
  const [s] = await db.select({ hash: companySettings.sheetKeyHash, at: companySettings.sheetSyncedAt }).from(companySettings).where(eq(companySettings.id, 1));
  if (!s?.hash || !s.at || Date.now() - s.at.getTime() < SHEET_STALE_DAYS * 86_400_000) return;
  await notify(await adminUserIds(), {
    kind: "system",
    title: `Google Sheet ไม่ได้ส่งรหัสพนักงานมาเกิน ${SHEET_STALE_DAYS} วัน`,
    body: "รหัสของคนสมัครใหม่อาจซ้ำกับในชีต · เปิดชีตแล้วกดเมนู KIN HR → ส่งรหัสตอนนี้",
    href: "/admin/settings",
  });
}

/* --------------------------- 1) คำขอรออนุมัติ --------------------------- */
async function remindApprovals() {
  const all = await pendingWithStage();
  if (!all.length) return 0;
  const hr = await hrUserIds();
  const empUser = await userIdsOfEmployees([
    ...new Set(
      all
        .flatMap((x) => [x.headId, x.actingId])
        .filter((v): v is number => !!v),
    ),
  ]);

  // นับว่าแต่ละคนมีคำขอรอตัดสินกี่รายการ
  const countBy = new Map<number, number>();
  const add = (uid: number | undefined) =>
    uid && countBy.set(uid, (countBy.get(uid) ?? 0) + 1);
  for (const x of all) {
    if (x.stage === "head") {
      add(empUser.get(x.headId!));
      if (x.actingId) add(empUser.get(x.actingId));
    } else for (const h of hr) if (h !== empUser.get(x.e.id)) add(h);
  }
  for (const [uid, n] of countBy)
    await notify([uid], {
      kind: "request_new",
      title: `มีคำขอรอคุณอนุมัติ ${n} รายการ`,
      body: "สรุปประจำเช้า · ลา OT แก้เวลา",
      href: "/requests/inbox",
    });

  // ค้างที่หัวหน้าเกิน 2 วัน → แจ้ง HR พร้อมชื่อหัวหน้า
  const cutoff = new Date(Date.now() - STALE_DAYS * 86_400_000);
  const stale = all.filter((x) => x.stage === "head" && x.r.createdAt < cutoff);
  if (stale.length) {
    const heads = await db
      .select({
        id: employees.id,
        firstName: employees.firstName,
        lastName: employees.lastName,
      })
      .from(employees)
      .where(inArray(employees.id, [...new Set(stale.map((x) => x.headId!))]));
    const name = new Map(
      heads.map((h) => [h.id, `${h.firstName} ${h.lastName}`]),
    );
    const byHead = new Map<string, number>();
    for (const x of stale)
      byHead.set(
        name.get(x.headId!) ?? "-",
        (byHead.get(name.get(x.headId!) ?? "-") ?? 0) + 1,
      );
    await notify(hr, {
      kind: "request_new",
      title: `คำขอค้างที่หัวหน้าเกิน ${STALE_DAYS} วัน: ${stale.length} รายการ`,
      body: [...byHead].map(([h, n]) => `${h} ${n} รายการ`).join(" · "),
      href: "/requests/inbox",
    });
    // เตือนหัวหน้าซ้ำแบบเจาะจง
    for (const x of stale) {
      const uid = empUser.get(x.headId!);
      if (uid)
        await notify([uid], {
          kind: "request_new",
          title: `คำขอของ ${fullName(x.e)} รอคุณเกิน ${STALE_DAYS} วันแล้ว`,
          body: `${REQUEST_TYPE_LABEL[x.r.type]} · ยื่นเมื่อ ${fmtDate(x.r.createdAt)}`,
          href: "/requests/inbox",
        });
    }
  }
  return countBy.size;
}

/* ----------------------- 2) ใบอนุญาตใกล้หมดอายุ ----------------------- */
async function remindLicenses(today: string) {
  const targets = LICENSE_REMIND_DAYS.map((d) => addDays(today, d));
  const rows = await db
    .select({ l: employeeLicenses, e: employees })
    .from(employeeLicenses)
    .innerJoin(employees, eq(employeeLicenses.employeeId, employees.id))
    .where(
      and(
        isNotNull(employeeLicenses.expiresAt),
        inArray(employeeLicenses.expiresAt, targets),
        activeStaff,
      ),
    );
  if (!rows.length) return 0;
  const hr = await hrUserIds();
  const userOf = await userIdsOfEmployees(rows.map((r) => r.e.id));
  for (const { l, e } of rows) {
    const days = Math.round(
      (Date.parse(l.expiresAt!) - Date.parse(today)) / 86_400_000,
    );
    const when =
      days === 0
        ? "หมดอายุวันนี้"
        : `จะหมดอายุในอีก ${days} วัน (${fmtDate(l.expiresAt)})`;
    const self = userOf.get(e.id);
    if (self)
      await notify([self], {
        kind: "system",
        title: `${l.name} ${when}`,
        body: "กรุณาต่ออายุและส่งสำเนาให้ฝ่ายบุคคล",
        href: "/account",
      });
    await notify(hr, {
      kind: "system",
      title: `ใบอนุญาตใกล้หมดอายุ: ${fullName(e)}`,
      body: `${l.name} ${when}`,
      href: `/personnel/${e.id}#licenses`,
    });
  }
  return rows.length;
}

/* ------------------------- 3) ลืมสแกนออกเมื่อวาน ------------------------ */
/** คนที่ต้องเตือนว่าลืมสแกนออก · เวรข้ามคืน (N, D+N) เลิกเช้านี้ ตอนงานนี้รัน (~08:00) ยังไม่ทันสแกนออก → ตรวจของเมื่อวานซืนแทน */
export function missingScanOuts(att: { employee: { id: number }; mode: string; days: DayRecord[] }[], yesterday: string) {
  return att.flatMap((a) =>
    a.mode === "exempt"
      ? []
      : a.days.flatMap((d) => {
          const overnight = !!d.shift && isOvernight(d.shift);
          if (!d.firstIn || d.lastOut || d.activeRun || d.exemptReason || (d.date === yesterday) === overnight) return [];
          return [{ id: a.employee.id, date: d.date, outDate: overnight ? addDays(d.date, 1) : d.date }];
        }),
  );
}

async function remindMissingScanOut(today: string) {
  const y = addDays(today, -1);
  const att = await loadAttendance({ start: addDays(today, -2), end: y });
  const missing = missingScanOuts(att, y);
  if (!missing.length) return 0;
  // ข้ามคนที่ยื่นขอแก้เวลาวันนั้นไว้แล้ว
  const sent = await db
    .select({ employeeId: requests.employeeId, at: requests.correctionAt })
    .from(requests)
    .where(
      and(
        eq(requests.type, "time_correction"),
        inArray(
          requests.employeeId,
          missing.map((m) => m.id),
        ),
        gte(requests.correctionAt, atBkk(addDays(today, -2))),
        lte(requests.correctionAt, atBkk(today, "12:00")),
      ),
    );
  const userOf = await userIdsOfEmployees(missing.map((m) => m.id));
  let n = 0;
  for (const m of missing) {
    const uid = userOf.get(m.id);
    if (!uid || sent.some((s) => s.employeeId === m.id && s.at! >= atBkk(m.date) && s.at! <= atBkk(addDays(m.date, 1), "12:00"))) continue;
    await notify([uid], {
      kind: "system",
      title: `${m.date === y ? "เมื่อวาน" : "เวรวันที่"} (${fmtDate(m.date)}) ไม่ได้สแกนออก`,
      body: "กดเพื่อยื่นขอแก้เวลาออก",
      href: `/requests/new?type=time_correction&kind=out&date=${m.outDate}`,
    });
    n++;
  }
  return n;
}

/* -------------------- 4) แจ้งเข้า-ออก ประกันสังคม -------------------- */
const SSO_REMIND_DAYS = [7, 3, 0];
/** ลบรูปสแกนหน้าที่เก่ากว่า PUNCH_PHOTO_DAYS วัน (รูปใหญ่กว่าข้อมูลอื่นมาก ไม่ให้ฐานข้อมูลโตเกิน) · เวลาลงงานยังอยู่ครบ */
async function cleanOldPunchPhotos() {
  const gone = await db
    .delete(attendancePhotos)
    .where(sql`${attendancePhotos.createdAt} < now() - make_interval(days => ${PUNCH_PHOTO_DAYS})`)
    .returning({ id: attendancePhotos.logId });
  return gone.length;
}

/** ล้างการแจ้งเตือนเก่า: อ่านแล้วเกิน 6 เดือน · ยังไม่อ่านแต่เก่าเกิน 1 ปี (กันตารางโตไม่หยุด) */
async function cleanOldNotifications() {
  const gone = await db
    .delete(notifications)
    .where(
      or(
        and(isNotNull(notifications.readAt), sql`${notifications.createdAt} < now() - interval '180 days'`),
        sql`${notifications.createdAt} < now() - interval '365 days'`,
      ),
    )
    .returning({ id: notifications.id });
  return gone.length;
}

async function remindSsoFiling(today: string) {
  const since = addDays(today, -60);
  const rows = await db
    .select()
    .from(employees)
    .where(
      and(
        branchVisible,
        eq(employees.isTest, false),
        or(
          and(
            eq(employees.ssoEnabled, true),
            sql`${employees.ssoInFiledAt} is null`,
            gte(employees.startDate, since),
            lte(employees.startDate, today),
          ),
          and(
            sql`${employees.ssoOutFiledAt} is null`,
            isNotNull(employees.endDate),
            gte(employees.endDate, since),
            lte(employees.endDate, today),
          ),
        ),
      ),
    );
  const due = (d: string) =>
    Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);
  const items: string[] = [];
  for (const e of rows) {
    if (e.ssoEnabled && !e.ssoInFiledAt && e.startDate >= since) {
      const d = due(ssoInDue(e.startDate));
      if (SSO_REMIND_DAYS.includes(d))
        items.push(
          `แจ้งเข้า ${fullName(e)} ${d ? `เหลือ ${d} วัน` : "ครบกำหนดวันนี้"}`,
        );
    }
    if (e.endDate && !e.ssoOutFiledAt) {
      const d = due(ssoOutDue(e.endDate));
      if (SSO_REMIND_DAYS.includes(d))
        items.push(
          `แจ้งออก ${fullName(e)} ${d ? `เหลือ ${d} วัน` : "ครบกำหนดวันนี้"}`,
        );
    }
  }
  if (!items.length) return 0;
  await notify(await hrUserIds(), {
    kind: "system",
    title: `ใกล้ครบกำหนดแจ้งประกันสังคม ${items.length} คน`,
    body: items.join(" · "),
    href: "/payroll/sso",
  });
  return items.length;
}
