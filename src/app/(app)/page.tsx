import { and, asc, count, countDistinct, desc, eq, gte, inArray, lt, ne } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { attendanceLogs, branches, employeePhotos, employees, holidays, leaveTypes, payrollItems, payrollRuns, positions, requests } from "@/db/schema";
import { effectiveMode, effectiveShiftId, loadPairRoster, loadRoster, shiftShort, shiftsById, shiftTone } from "@/lib/roster";
import { DayStatusBadge } from "./attendance/status-badge";
import { Avatar } from "@/components/avatar";
import { BarChart, type BarDatum } from "@/components/bar-chart";
import { Icon } from "@/components/icons";
import { PushPrompt } from "@/components/push-prompt";
import { Badge, Card, DesktopOnly, Flash, MobileList, MoreLink, Stat, Table } from "@/components/ui";
import { pendingForUser } from "@/lib/approval";
import { requireUser } from "@/lib/auth";
import { isOvernight } from "@/lib/attendance";
import { loadAttendance } from "@/lib/attendance-data";
import { openIn, punchLookback } from "@/lib/punch";
import { getSettings } from "@/lib/payroll-run";
import { addDays, atBkk, bkkDateStr, bkkTimeStr, fmtDate, fmtMonth, isoWeekday, WEEKDAY_TH } from "@/lib/time";
import { cn, fullName } from "@/lib/util";
import { RequestSummary, TypeBadge } from "./requests/request-detail";
import { activeStaff } from "@/lib/scope";
import { TrialBanner } from "@/components/trial";
import { stillOpen } from "@/lib/trial";

export const metadata = { title: "หน้าหลัก" };

/** open = สแกนเข้าที่ยังอยู่ในเวร (เวรดึก / 24 ชม.) ยังไม่นับว่าลืมสแกนออก · outDate = วันที่เลิกเวร (เวรข้ามคืน = วันถัดไป) */
async function findMissedScanOut(employeeId: number, today: string, open: Date | null): Promise<{ date: string; outDate: string } | null> {
  const [att] = await loadAttendance({ start: addDays(today, -7), end: addDays(today, -1), employeeIds: [employeeId] });
  if (!att || att.mode === "exempt") return null; // ไม่ต้องลงเวลา = ไม่ต้องเตือน
  const day = att.days.findLast((d) => d.firstIn && !d.lastOut && !d.exemptReason && !(open && bkkDateStr(open) === d.date));
  if (!day) return null;
  const [req] = await db
    .select({ id: requests.id })
    .from(requests)
    .where(
      and(
        eq(requests.employeeId, employeeId),
        eq(requests.type, "time_correction"),
        inArray(requests.status, ["pending", "approved"]),
        gte(requests.correctionAt, atBkk(day.date)),
        lt(requests.correctionAt, atBkk(addDays(day.date, 2))),
      ),
    )
    .limit(1);
  return req ? null : { date: day.date, outDate: day.shift && isOvernight(day.shift) ? addDays(day.date, 1) : day.date };
}

/** เวรวันนี้และพรุ่งนี้ของพนักงาน (ตามตารางเวร/กะประจำ) — แสดงในการ์ดลงเวลาหน้าหลัก */
async function myShifts(employeeId: number, today: string) {
  const [[me], roster, pair, byId, hol] = await Promise.all([
    db
      .select({ id: employees.id, shiftId: employees.shiftId, attendanceMode: employees.attendanceMode, workDays: employees.workDays, noClock: positions.noClock })
      .from(employees)
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .where(eq(employees.id, employeeId)),
    loadRoster(today, addDays(today, 1), [employeeId]),
    loadPairRoster(today, addDays(today, 1), [employeeId]),
    shiftsById(),
    db
      .select({ date: holidays.date, name: holidays.name })
      .from(holidays)
      .where(inArray(holidays.date, [today, addDays(today, 1)])),
  ]);
  if (!me) return null;
  const mode = effectiveMode(me, me.noClock);
  if (mode === "exempt") return { exempt: true as const };
  const word = mode === "roster" ? "เวร" : "กะ";
  const holName = new Map(hol.map((h) => [h.date, h.name]));
  const label = (d: string) => {
    // คนทำงานตามกะประจำ: วันนักขัตฤกษ์ = หยุด (คนทำงานตามตารางเวร ถ้าจัดเวรไว้ต้องมาทำงาน)
    if (mode !== "roster" && holName.has(d) && !roster.get(me.id)?.has(d)) return `หยุด (${holName.get(d)})`;
    // คนทำ 2 ฝ่าย: เวรของอีกฝ่ายต่อท้ายเวรแผนกตัวเอง
    const day = [effectiveShiftId(me, d, roster, byId), pair.get(me.id)?.get(d)]
      .map((id) => (id ? byId.get(id) : null))
      .filter((s) => !!s)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    return day.map((s) => `${s.code ? `${s.code} ` : ""}${s.startTime}–${s.endTime}`).join(" + ") || "หยุด";
  };
  return { exempt: false as const, word, today: label(today), tomorrow: label(addDays(today, 1)) };
}

function greeting() {
  const h = Number(bkkTimeStr(new Date()).slice(0, 2));
  return h < 12 ? "สวัสดีตอนเช้า" : h < 17 ? "สวัสดีตอนบ่าย" : "สวัสดีตอนเย็น";
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const today = bkkDateStr();
  const from = atBkk(today);
  const to = atBkk(addDays(today, 1));
  const hr = user.role === "admin" || user.role === "hr";
  const approver = user.role !== "employee";

  const [settings, punches, [pendingMine], [lastSlip], pendingForMe, shiftLine] = await Promise.all([
    getSettings(),
    user.employeeId
      ? db
          .select()
          .from(attendanceLogs)
          .where(and(eq(attendanceLogs.employeeId, user.employeeId), gte(attendanceLogs.punchedAt, punchLookback()), lt(attendanceLogs.punchedAt, to)))
          .orderBy(attendanceLogs.punchedAt)
      : Promise.resolve([]),
    user.employeeId
      ? db
          .select({ n: count() })
          .from(requests)
          .where(and(eq(requests.employeeId, user.employeeId), eq(requests.status, "pending"), stillOpen))
      : Promise.resolve([{ n: 0 }]),
    user.employeeId
      ? db
          .select({ run: payrollRuns })
          .from(payrollItems)
          .innerJoin(payrollRuns, eq(payrollItems.runId, payrollRuns.id))
          .where(and(eq(payrollItems.employeeId, user.employeeId), eq(payrollRuns.status, "finalized")))
          .orderBy(desc(payrollRuns.year), desc(payrollRuns.month))
          .limit(1)
      : Promise.resolve([]),
    approver ? pendingForUser(user) : Promise.resolve([]),
    user.employeeId ? myShifts(user.employeeId, today) : Promise.resolve(null),
  ]);
  // สัปดาห์นี้ของฉัน (จ–อา): เวร/กะ เวลาเข้า-ออก สถานะ — ไม่แสดงสำหรับคนที่ไม่ต้องลงเวลา
  const weekStart = addDays(today, -(isoWeekday(today) - 1));
  const [myWeek] = user.employeeId && !shiftLine?.exempt ? await loadAttendance({ start: weekStart, end: addDays(weekStart, 6), employeeIds: [user.employeeId] }) : [];
  // รายการของวันนี้ + สแกนเข้าเมื่อวานที่ยังไม่ได้ออก (เวรข้ามคืน)
  const open = user.employeeId ? await openIn(user.employeeId, punches) : null;
  const mine = punches.filter((l) => l.punchedAt >= from || l === open);
  const lastIn = mine.findLast((l) => l.type === "in");
  const lastOut = mine.findLast((l) => l.type === "out");
  const firstIn = mine.find((l) => l.type === "in");
  const roundsToday = mine.filter((l) => l.type === "in").length;
  // วันนี้ครบแล้ว = สแกนล่าสุดเป็นออก และมีเข้าแล้ว → การ์ดบอกว่าครบ + จำนวนรอบ (เวลา = เข้าครั้งแรก – ออกครั้งสุดท้าย)
  const doneToday = !!firstIn && mine.at(-1)?.type === "out";
  const working = mine.at(-1)?.type === "in";
  const nextAction = doneToday ? (roundsToday > 1 ? `ลงเวลาครบ ${roundsToday} รอบ` : "ลงเวลาครบแล้ว") : working ? "สแกนออกงาน" : "สแกนเข้างาน";
  // ลืมสแกนออก: วันทำงานล่าสุดใน 7 วันก่อนหน้าที่มีเวลาเข้าแต่ไม่มีเวลาออก และยังไม่ได้ยื่นขอแก้เวลา
  const missedOut = user.employeeId ? await findMissedScanOut(user.employeeId, today, open?.punchedAt ?? null) : null;

  return (
    <>
      <Flash ok={sp.ok} error={sp.error} />
      {/* ชวนเปิดแจ้งเตือนบนเครื่องนี้ (ตารางเวรเปลี่ยน ขอแลกเวร สลิป ใบลา) · แสดงเฉพาะเครื่องที่ยังไม่ได้เปิด */}
      {user.employeeId && <PushPrompt />}
      {missedOut && (
        <Link
          href={`/requests/new?type=time_correction&kind=out&date=${missedOut.outDate}`}
          className="mb-5 flex items-center gap-3 rounded-3xl border border-rose-200 bg-gradient-to-r from-rose-50 to-white p-4 shadow-card transition hover:border-rose-300"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-700">
            <Icon name="clock" className="size-5" />
          </span>
          <span className="min-w-0">
            <span className="block font-medium text-brand-900">วันที่ {fmtDate(missedOut.date)} คุณสแกนเข้าแต่ไม่ได้สแกนออก</span>
            <span className="block text-sm text-stone-600">วันนั้นจะถูกนับว่าลงเวลาไม่ครบ — กดเพื่อยื่นขอแก้เวลาออก</span>
          </span>
          <Icon name="chevronRight" className="ml-auto size-5 shrink-0 text-rose-400" />
        </Link>
      )}
      <TrialBanner />
      {settings.announcement && (
        <div role="status" className="mb-5 flex items-start gap-3 rounded-3xl border border-amber-200 bg-gradient-to-r from-amber-50 to-white p-4 shadow-card">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
            <Icon name="megaphone" className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium tracking-wide text-amber-700">ประกาศจากฝ่ายบุคคล</p>
            <p className="mt-0.5 text-[15px] whitespace-pre-line text-brand-900">{settings.announcement}</p>
          </div>
          {hr && (
            <Link href="/admin/settings" className="ml-auto shrink-0 text-xs text-amber-700 underline-offset-4 hover:underline">
              แก้ไข
            </Link>
          )}
        </div>
      )}
      {/* ส่วนต้อนรับ */}
      <section className="relative mb-6 overflow-hidden rounded-[28px] bg-[radial-gradient(circle_at_85%_0%,rgba(220,196,160,.45),transparent_45%),linear-gradient(125deg,#5e4830_0%,#3a2817_50%,#2c1e0f_100%)] p-5 text-white shadow-lift sm:p-7">
        <div className="pointer-events-none absolute -right-10 -bottom-16 size-56 rounded-full border-[28px] border-white/[.04]" />
        <div className="relative flex items-center gap-4">
          <Link href="/account" className="shrink-0" aria-label="โปรไฟล์ของฉัน">
            <Avatar name={user.displayName} employeeId={user.employeeId} version={user.photoVersion} size={64} className="ring-3 ring-brand-300/60" />
          </Link>
          <div className="min-w-0">
            <p className="text-sm text-brand-200/90">
              {WEEKDAY_TH[isoWeekday(today)]} {fmtDate(today)}
            </p>
            <h1 className="truncate text-[22px] font-semibold tracking-tight sm:text-[26px]">
              {greeting()}, {user.nickname || user.displayName.split(" ")[0]}
            </h1>
            {!user.photoVersion && user.employeeId && (
              <Link href="/account" className="mt-1 inline-block text-sm text-brand-200 underline-offset-4 hover:underline">
                + เพิ่มรูปโปรไฟล์ของคุณ
              </Link>
            )}
          </div>
        </div>

        {user.employeeId && (
          <div className="relative mt-5 grid gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
            <Link
              href="/checkin"
              className="block rounded-3xl bg-white p-4 text-brand-900 shadow-lg shadow-black/20 transition active:scale-[.99] sm:p-5"
            >
              <span className="flex items-center gap-4">
              <span
                className={cn(
                  "flex size-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow",
                  doneToday ? "from-emerald-400 to-emerald-700" : "from-brand-400 to-brand-700",
                )}
              >
                {doneToday ? <Icon name="tick" className="size-8" strokeWidth={2.4} /> : <Icon name="faceScan" className="size-8" />}
              </span>
              <span className="min-w-0">
                <span className="block text-lg font-semibold">{nextAction}</span>
                <span className="block text-sm text-brand-700">
                  {working && lastIn
                    ? `เข้างาน${lastIn.punchedAt < from ? "เมื่อวาน" : ""} ${bkkTimeStr(lastIn.punchedAt)} น.${roundsToday > 1 ? ` · รอบที่ ${roundsToday}` : ""}`
                    : `เข้า ${firstIn ? `${bkkTimeStr(firstIn.punchedAt)} น.` : "—"} · ออก ${lastOut ? `${bkkTimeStr(lastOut.punchedAt)} น.` : "—"}`}
                </span>
                {shiftLine?.exempt && <span className="mt-0.5 block text-sm text-stone-500">ไม่ต้องลงเวลา</span>}
              </span>
              <Icon name="chevronRight" className="ml-auto size-6 shrink-0 text-brand-400" />
              </span>
              {/* เวรวันนี้/พรุ่งนี้: ตัวใหญ่ อ่านได้ทันทีที่เปิดเว็บ */}
              {shiftLine && !shiftLine.exempt && (
                <span className="mt-4 grid grid-cols-2 gap-2">
                  {(
                    [
                      ["วันนี้", shiftLine.today],
                      ["พรุ่งนี้", shiftLine.tomorrow],
                    ] as const
                  ).map(([day, text], i) => (
                    <span key={day} className={cn("block rounded-2xl px-3 py-2.5", i ? "bg-stone-50" : "bg-brand-50 ring-1 ring-brand-200")}>
                      <span className="block text-sm text-stone-600">
                        {shiftLine.word}{day}
                      </span>
                      <span className={cn("block text-[17px] leading-snug font-semibold tabular-nums", text.startsWith("หยุด") && "text-stone-500")}>
                        {/* ช่วงเวลาไม่ตัดกลาง: "D" ขึ้นบรรทัดหนึ่ง "08:00–20:00" อีกบรรทัดได้ */}
                        {text.split(" ").map((t, j) => (
                          <span key={j} className="mr-1.5 inline-block whitespace-nowrap">
                            {t}
                          </span>
                        ))}
                      </span>
                    </span>
                  ))}
                </span>
              )}
            </Link>
            <Link href="/requests/mine" className="rounded-3xl bg-white/[.08] p-4 ring-1 ring-white/15 backdrop-blur transition hover:bg-white/[.12] sm:p-5">
              <span className="block text-sm text-brand-200/90">คำขอที่รออนุมัติ</span>
              <span className="mt-0.5 block text-[26px] font-semibold tabular-nums">{pendingMine.n} รายการ</span>
              <span className="inline-flex items-center gap-0.5 text-sm text-brand-200">
                ยื่นลา / OT / แก้เวลา <Icon name="chevronRight" className="size-4" />
              </span>
            </Link>
            <Link href="/payroll/my" className="rounded-3xl bg-white/[.08] p-4 ring-1 ring-white/15 backdrop-blur transition hover:bg-white/[.12] sm:p-5">
              {/* ไม่แสดงยอดเงินในหน้าหลัก — คนข้างๆ อาจเห็น ดูยอดได้ในสลิป */}
              <span className="block text-sm text-brand-200/90">สลิปล่าสุด</span>
              <span className="mt-0.5 block text-[26px] font-semibold tabular-nums">{lastSlip ? fmtMonth(lastSlip.run.year, lastSlip.run.month) : "—"}</span>
              <span className="inline-flex items-center gap-0.5 text-sm text-brand-200">
                ดูสลิปเงินเดือน <Icon name="chevronRight" className="size-4" />
              </span>
            </Link>
          </div>
        )}
      </section>

      {myWeek && (
        <Card
          title="สัปดาห์นี้ของฉัน"
          subtitle={myWeek.mode === "roster" ? "เวร เวลาเข้า-ออก และสถานะของแต่ละวัน" : "กะ เวลาเข้า-ออก และสถานะของแต่ละวัน"}
          actions={<MoreLink href="/attendance/me">ดูทั้งเดือน</MoreLink>}
          className="mb-6"
        >
          <div className="-mx-2 grid grid-cols-7 gap-1 sm:mx-0 sm:gap-2">
            {myWeek.days.map((d) => (
              <div
                key={d.date}
                className={cn(
                  "flex min-w-0 flex-col items-center gap-1 rounded-xl border px-0.5 py-2 text-center sm:rounded-2xl sm:px-2",
                  d.date === today ? "border-brand-500 bg-brand-50/60" : "border-brand-100",
                )}
              >
                <span className={cn("text-[11px] font-medium whitespace-nowrap sm:text-xs", isoWeekday(d.date) >= 6 || d.holiday ? "text-rose-600" : "text-stone-500")}>
                  {WEEKDAY_TH[isoWeekday(d.date)]} {Number(d.date.slice(8))}
                </span>
                <span className={cn("w-full truncate rounded-md py-0.5 text-xs font-semibold tracking-tight", d.scheduled && d.shift ? shiftTone(d.shift) : "bg-stone-100 text-stone-400")}>
                  {d.scheduled && d.shift ? shiftShort(d.shift) : "หยุด"}
                </span>
                <span className="hidden text-xs text-stone-600 tabular-nums md:block">
                  {d.firstIn ? bkkTimeStr(d.firstIn) : "–"} · {d.lastOut ? bkkTimeStr(d.lastOut) : "–"}
                </span>
                <span className="hidden w-full min-w-0 md:block">
                  <DayStatusBadge d={d} compact />
                </span>
                <span
                  className={cn(
                    "size-2 rounded-full md:hidden",
                    { present: "bg-emerald-500", late: "bg-amber-500", incomplete: "bg-amber-500", absent: "bg-rose-500", leave: "bg-sky-500" }[d.status as string] ?? "bg-transparent",
                  )}
                  aria-hidden
                />
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-stone-500 md:hidden">จุดสี: เขียว = มาทำงาน · เหลือง = สาย/ลงเวลาไม่ครบ · แดง = ขาด · ฟ้า = ลา</p>
        </Card>
      )}

      {approver && pendingForMe.length > 0 && (
        <Card
          title={
            <span className="flex items-center gap-2">
              รออนุมัติจากคุณ <Badge tone="red">{pendingForMe.length}</Badge>
            </span>
          }
          actions={<MoreLink href="/requests/inbox">ไปอนุมัติ</MoreLink>}
          className="mb-5"
        >
          <ul className="divide-y divide-brand-100">
            {pendingForMe.slice(0, 4).map(({ r, e, leaveName, photoAt }) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-[15px] sm:text-sm">
                <Avatar name={fullName(e)} employeeId={e.id} version={photoAt?.getTime()} size={32} />
                <TypeBadge type={r.type} />
                <span className="font-medium text-brand-900">{fullName(e)}</span>
                <span className="text-stone-600">
                  <RequestSummary r={r} leaveName={leaveName} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {hr && <HrOverview today={today} from={from} to={to} />}
    </>
  );
}

async function HrOverview({ today, from, to }: { today: string; from: Date; to: Date }) {
  const start = addDays(today, -21);
  const [[emp], [present], byBranch, recent, att] = await Promise.all([
    db.select({ n: count() }).from(employees).where(activeStaff),
    db
      .select({ n: countDistinct(attendanceLogs.employeeId) })
      .from(attendanceLogs)
      .where(and(gte(attendanceLogs.punchedAt, from), lt(attendanceLogs.punchedAt, to), eq(attendanceLogs.type, "in"))),
    db
      .select({ id: branches.id, name: branches.name, n: count(employees.id) })
      .from(branches)
      .leftJoin(employees, and(eq(employees.branchId, branches.id), activeStaff))
      .where(eq(branches.active, true))
      .groupBy(branches.id)
      .orderBy(desc(count(employees.id))),
    db
      .select({ log: attendanceLogs, e: employees, branch: branches.name, photoAt: employeePhotos.updatedAt })
      .from(attendanceLogs)
      .innerJoin(employees, eq(attendanceLogs.employeeId, employees.id))
      .leftJoin(employeePhotos, eq(employeePhotos.employeeId, employees.id))
      .leftJoin(branches, eq(attendanceLogs.branchId, branches.id))
      .where(and(gte(attendanceLogs.punchedAt, from), lt(attendanceLogs.punchedAt, to)))
      .orderBy(desc(attendanceLogs.punchedAt))
      .limit(12),
    loadAttendance({ start, end: addDays(today, -1) }),
  ]);

  // อัตรามาทำงาน = มาทำงาน / ต้องมาทำงาน (ไม่รวมวันลา) ของ 14 วันทำการล่าสุด (ไม่นับวันนี้ที่ยังไม่จบวัน)
  const daily = new Map<string, { scheduled: number; worked: number }>();
  for (const a of att)
    for (const d of a.days) {
      if (!d.scheduled || (d.leave && d.leave.portion >= 1)) continue;
      const cur = daily.get(d.date) ?? { scheduled: 0, worked: 0 };
      cur.scheduled++;
      if (d.status === "present" || d.status === "late" || d.status === "incomplete") cur.worked++;
      daily.set(d.date, cur);
    }
  const rate: BarDatum[] = [...daily.entries()]
    .filter(([, v]) => v.scheduled >= 3)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([date, v]) => {
      const pct = Math.round((v.worked / v.scheduled) * 100);
      return {
        key: date,
        label: `${Number(date.slice(8))}`,
        value: pct,
        display: `${pct}%`,
        detail: `${WEEKDAY_TH[isoWeekday(date)]} ${fmtDate(date)} · มา ${v.worked}/${v.scheduled} คน`,
      };
    });
  const avg = rate.length ? Math.round(rate.reduce((s, d) => s + d.value, 0) / rate.length) : 0;
  const branchData: BarDatum[] = byBranch.map((b) => ({ key: String(b.id), label: b.name, value: b.n, display: String(b.n), detail: `${b.name} ${b.n} คน` }));
  const notIn = Math.max(0, emp.n - present.n);

  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="พนักงานทั้งหมด" value={emp.n} icon={<Icon name="people" className="size-4" />} />
        <Stat label="ลงเวลาเข้าวันนี้" value={present.n} tone="good" icon={<Icon name="faceScan" className="size-4" />} />
        <Stat label="ยังไม่ลงเวลา" value={notIn} tone="warn" hint="รวมคนที่วันนี้หยุด/ลา/กะดึก" icon={<Icon name="clock" className="size-4" />} />
        <Stat label="มาทำงานเฉลี่ย 14 วัน" value={`${avg}%`} icon={<Icon name="chart" className="size-4" />} />
      </div>

      <div className="mb-5 grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <Card title="อัตรามาทำงาน 14 วันทำการล่าสุด">
          <BarChart data={rate} max={100} ariaLabel="อัตรามาทำงานรายวัน (%)" />
        </Card>
        <Card title="พนักงานแยกตามสาขา">
          <BarChart data={branchData} orientation="horizontal" ariaLabel="จำนวนพนักงานแยกตามสาขา" />
        </Card>
      </div>

      <Card title="ลงเวลาล่าสุดวันนี้" actions={<MoreLink href="/attendance/board">ดูทั้งหมด</MoreLink>} padded={false}>
        <MobileList empty={recent.length === 0}>
          <ul className="divide-y divide-brand-100">
            {recent.map(({ log, e, branch, photoAt }) => (
              <li key={log.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={fullName(e)} employeeId={e.id} version={photoAt?.getTime()} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-brand-900">{fullName(e)}</span>
                  <span className="block truncate text-sm text-stone-500">
                    {bkkTimeStr(log.punchedAt)} น. · {branch ?? log.note ?? "-"}
                  </span>
                </span>
                <Badge tone={log.type === "in" ? "green" : "gold"}>{log.type === "in" ? "เข้า" : "ออก"}</Badge>
              </li>
            ))}
          </ul>
        </MobileList>
        <DesktopOnly>
          <div className="p-4">
            <Table head={["เวลา", "พนักงาน", "ประเภท", "สาขา", "ระยะจากสาขา"]} empty={recent.length === 0}>
              {recent.map(({ log, e, branch, photoAt }) => (
                <tr key={log.id} data-href={`/attendance/me?employee=${e.id}`}>
                  <td className="font-medium tabular-nums">{bkkTimeStr(log.punchedAt)}</td>
                  <td>
                    <span className="flex items-center gap-2.5">
                      <Avatar name={fullName(e)} employeeId={e.id} version={photoAt?.getTime()} size={30} />
                      <span>
                        {fullName(e)} <span className="text-xs text-stone-400">{e.code}</span>
                      </span>
                    </span>
                  </td>
                  <td>
                    <Badge tone={log.type === "in" ? "green" : "gold"}>{log.type === "in" ? "เข้า" : "ออก"}</Badge>
                  </td>
                  <td>{branch ?? <span className="text-amber-700">{log.note ?? "-"}</span>}</td>
                  <td className="tabular-nums">{log.distanceM != null ? `${Math.round(log.distanceM)} ม.` : "-"}</td>
                </tr>
              ))}
            </Table>
          </div>
        </DesktopOnly>
      </Card>
    </>
  );
}
