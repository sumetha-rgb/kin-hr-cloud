import { and, asc, desc, eq, getTableColumns, ne, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import Link from "next/link";
import { db } from "@/db";
import { departments, employees, holidays, positions, shiftSwaps, shifts } from "@/db/schema";
import { DateInput } from "@/components/date-time-input";
import { EmployeePicker } from "@/components/employee-picker";
import { FilterBar, StepNav } from "@/components/filter-bar";
import { CsvIcon, Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Card, Field, Flash, Input, PageHeader, SectionHeader, Tabs } from "@/components/ui";
import { deptSide, inRosterDept, myRosterDept } from "@/lib/approval";
import { requireUser } from "@/lib/auth";
import { dayOffDeadlineInfo, dayOffMap, dayOffQuota, loadDayOffs } from "@/lib/dayoff";
import { deptCells, effectiveMode, effectiveShiftId, loadPairRoster, loadRoster, type rosterCells, rosterCycle, shiftShort, shiftTone } from "@/lib/roster";
import { activeStaff } from "@/lib/scope";
import { addDays, bkkDateStr, eachDate, fmtDate, fmtMonth, isoWeekday, WEEKDAY_TH } from "@/lib/time";
import { cn, fullName, rosterName } from "@/lib/util";
import { loadPairWards, loadRosterWards, loadWards, wardsOfShift } from "@/lib/ward";
import type { WardLite } from "@/lib/ward-rules";
import { cancelSwap, requestSwap, respondSwap } from "../actions";
import { RosterGrid } from "../roster-grid";
import { WardChip } from "../ward-chip";
import { DayList, DayStrip, HeatLegend, MonthHeat, MyCalendar, WeekGrid } from "../roster-views";

export const metadata = { title: "ตารางเวร" };

const STATUS = {
  pending_partner: { label: "รอเพื่อนตอบรับ", tone: "amber" },
  pending_head: { label: "รอหัวหน้าอนุมัติ", tone: "blue" },
  approved: { label: "อนุมัติแล้ว", tone: "green" },
  rejected: { label: "ไม่อนุมัติ", tone: "red" },
  cancelled: { label: "ยกเลิก", tone: "gray" },
} as const;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export default async function MyRoster({
  searchParams,
}: {
  searchParams: Promise<{
    ok?: string;
    error?: string;
    ym?: string;
    dept?: string;
    day?: string;
    tv?: string;
    wk?: string;
    who?: string;
    /** "1" = แสดงทั้งหมด (ทุกคนในแผนก) · ไม่มี = เฉพาะเวรของฉัน (ค่าเริ่มต้น) */
    all?: string;
    /** วันที่เวรเปลี่ยน (จากลิงก์ในแจ้งเตือน): "YYYY-MM-DD~เดิม D · ทำแทน นภา|…" */
    chg?: string;
  }>;
}) {
  const u = await requireUser();
  const sp = await searchParams;
  if (!u.employeeId) return <p className="text-stone-500">บัญชีนี้ไม่ได้ผูกกับพนักงาน</p>;
  const today = bkkDateStr();
  const cyc = rosterCycle(today, sp.ym);
  const dates = eachDate(cyc.start, cyc.end);
  // วันที่เวรเปลี่ยนจากแจ้งเตือน → กรอบสีส้มในปฏิทินของฉัน (เฉพาะวันในรอบที่แสดง)
  const changed = new Map(
    (sp.chg ?? "")
      .split("|")
      .slice(0, 20)
      .map((x) => [x.slice(0, 10), x.slice(11, 90).trim()] as const)
      .filter(([d]) => DAY_RE.test(d) && dates.includes(d)),
  );
  const day = DAY_RE.test(sp.day ?? "") && dates.includes(sp.day!) ? sp.day! : dates.includes(today) ? today : dates[0];

  const [[me], allShifts, hol, depts] = await Promise.all([
    db.select().from(employees).where(eq(employees.id, u.employeeId)),
    db.select().from(shifts).orderBy(asc(shifts.startTime)),
    db.select().from(holidays),
    db.select({ id: departments.id, name: departments.name, planning: departments.dayOffPlanning, simple: departments.dayOffSimple, cutoffDay: departments.dayOffCutoffDay }).from(departments).orderBy(asc(departments.name)),
  ]);
  // เห็นเฉพาะตารางของแผนกตัวเอง · คนที่ติ๊ก "ทำงานได้ทั้ง 2 ฝ่าย" เห็นทั้งการพยาบาลและวิชาชีพ
  const { deptId, deptIds } = await myRosterDept(me, Number(sp.dept) || null);
  const myDepts = deptIds.map((id) => depts.find((d) => d.id === id)).filter((d) => !!d);
  const deptName = myDepts.find((d) => d.id === deptId)?.name;
  const byId = new Map(allShifts.map((s) => [s.id, s]));
  const holiday = new Map(hol.map((h) => [h.date, h.name]));

  // คนในแผนก (สาขาเดียวกัน) — ทุกคนเห็นเวรของตัวเองและเพื่อน
  const [teamRows, peers] = await Promise.all([
    deptId
      ? db
          .select({
            e: employees,
            pos: positions.name,
            noClock: positions.noClock,
          })
          .from(employees)
          .leftJoin(positions, eq(employees.positionId, positions.id))
          .where(and(await inRosterDept(deptId), activeStaff, me.branchId ? eq(employees.branchId, me.branchId) : undefined))
          .orderBy(asc(employees.attendanceMode), asc(employees.positionId), asc(employees.code))
      : Promise.resolve([]),
    me.departmentId
      ? db
          .select({ ...getTableColumns(employees), pos: positions.name })
          .from(employees)
          .leftJoin(positions, eq(employees.positionId, positions.id))
          .where(and(eq(employees.departmentId, me.departmentId), ne(employees.id, me.id), activeStaff, me.branchId ? eq(employees.branchId, me.branchId) : undefined))
          .orderBy(asc(employees.code))
      : Promise.resolve([]),
  ]);
  const team = teamRows.filter((x) => effectiveMode(x.e, x.noClock) !== "exempt");
  // เวรของฉันช่วงรอบนี้ + 14 วันข้างหน้า (หาเวรถัดไป)
  const horizon = addDays(today, 14) > cyc.end ? addDays(today, 14) : cyc.end;
  // มุมมองทีม: วัน / สัปดาห์ / เดือน / ตาราง
  const tv = (["day", "week", "month", "table"] as const).find((x) => x === sp.tv) ?? "day";
  const wkBase = DAY_RE.test(sp.wk ?? "") ? sp.wk! : day;
  const weekStart = addDays(wkBase, -(isoWeekday(wkBase) - 1));
  const weekDates = eachDate(weekStart, addDays(weekStart, 6));
  const minD = [cyc.start, today, weekStart].sort()[0];
  const maxD = [horizon, weekDates[6]].sort().at(-1)!;
  const teamIds = [...new Set([me.id, ...team.map((x) => x.e.id)])];
  // คำขอหยุด (ดำ/เทา) ของทุกคนในทีม — ทุกคนเห็นเหมือนกัน (ช่องสีดำ/เทา) หัวหน้าเป็นคนอนุมัติ
  // คนทำ 2 ฝ่ายมีเวรได้ 2 ชุด: เวรแผนกตัวเอง + เวรที่ทำให้อีกฝ่าย
  const dualIds = [...new Set([...(me.dualTeam ? [me.id] : []), ...team.filter((x) => x.e.dualTeam).map((x) => x.e.id)])];
  // วอร์ดมีเฉพาะเวรของแผนกการพยาบาล
  const nurseDept = myDepts.find((d) => deptSide(d.name) === "nurse")?.id ?? null;
  const [roster, pairRoster, offRows, wardList, ownWards, pairWards] = await Promise.all([
    loadRoster(minD, maxD, teamIds),
    loadPairRoster(minD, maxD, dualIds),
    loadDayOffs(minD, maxD, teamIds),
    nurseDept ? loadWards([nurseDept], me.branchId) : Promise.resolve([]),
    nurseDept ? loadRosterWards(minD, maxD, teamIds) : Promise.resolve(new Map() as Awaited<ReturnType<typeof loadRosterWards>>),
    nurseDept ? loadPairWards(minD, maxD, dualIds) : Promise.resolve(new Map() as Awaited<ReturnType<typeof loadPairWards>>),
  ]);
  const wardById = new Map(wardList.map((w) => [w.id, w]));
  const homeWard = (e: { wardId: number | null }) => (e.wardId && wardById.get(e.wardId)?.active ? wardById.get(e.wardId)! : null);
  /** วอร์ดของเวรพยาบาลวันนั้น (เวรแผนกตัวเอง หรือเวรที่ไปช่วยการพยาบาลของคนวิชาชีพ) */
  const wardsOn = (e: (typeof me), d: string) => {
    if (!nurseDept) return [];
    const own = e.departmentId === nurseDept;
    const sid = own ? effectiveShiftId(e, d, roster, byId) : pairRoster.get(e.id)?.get(d);
    return wardsOfShift(sid ? byId.get(sid) : null, (own ? ownWards : pairWards).get(e.id)?.get(d), homeWard(e)?.id ?? null, wardById);
  };
  /** เฉพาะวันที่ต้องไปวอร์ดอื่น (ไม่ประจำวอร์ด = ทุกวันที่มีเวร) */
  const awayOn = (e: (typeof me), d: string) => { const l = wardsOn(e, d); return l.some((w) => w.id !== homeWard(e)?.id) ? l : []; };
  const cellsOf = (e: (typeof team)[number]["e"], ds: string[]) => deptCells(e, ds, roster, pairRoster, byId, e.dualTeam && e.departmentId !== deptId);
  const offs = dayOffMap(offRows);
  const withOff = (e: (typeof team)[number]["e"], ds: string[], cells: ReturnType<typeof deptCells>) =>
    cells.map((c, i) => ({ ...c, off: offs.get(e.id)?.get(ds[i]), ...(deptId === nurseDept && c.shift ? { wards: wardsOn(e, ds[i]), at: awayOn(e, ds[i]) } : {}) }));
  const allRows = team.map(({ e, pos }) => ({
    id: e.id,
    name: rosterName(e),
    sub: pos ?? "-",
    highlight: e.id === me.id,
    cells: withOff(e, dates, cellsOf(e, dates)),
  }));

  const allWeekRows = team.map(({ e }, i) => ({
    ...allRows[i],
    cells: withOff(e, weekDates, cellsOf(e, weekDates)),
  }));
  // แสดงเฉพาะคนที่มีเวรจัดไว้ (หรือขอหยุดดำ/เทา) ในรอบ/สัปดาห์นี้ — ใครยังไม่ได้จัดเวรไม่แสดง (ไฟล์ CSV ใช้กติกาเดียวกัน)
  const planned = new Set([...allRows, ...allWeekRows].filter((r) => r.cells.some((c) => c.assigned || c.off)).map((r) => r.id));
  // ชื่อตัวเองอยู่แถวบนสุดเสมอ ที่เหลือเรียงตามเดิม
  const meFirst = <T extends { id: number }>(rows: T[]) => [...rows.filter((r) => r.id === me.id), ...rows.filter((r) => r.id !== me.id)];
  const gridRows = meFirst(allRows.filter((r) => planned.has(r.id)));
  const weekRows = meFirst(allWeekRows.filter((r) => planned.has(r.id)));

  // เปิดมาเห็นเฉพาะเวรของตัวเองก่อน · กดปุ่ม "แสดงทั้งหมด" จึงเห็นทั้งแผนก
  const all = sp.all === "1";
  const viewRows = all ? gridRows : gridRows.filter((r) => r.id === me.id);
  const viewWeek = all ? weekRows : weekRows.filter((r) => r.id === me.id);

  // คนทำงานตามกะประจำ: วันนักขัตฤกษ์ = หยุด (คนทำงานตามตารางเวร ถ้าจัดเวรไว้ต้องมาทำงาน)
  const rosterMe = me.attendanceMode === "roster";
  const shiftOf = (d: string) => {
    if (!rosterMe && holiday.has(d) && !roster.get(me.id)?.has(d)) return null;
    const id = effectiveShiftId(me, d, roster, byId);
    return id ? (byId.get(id) ?? null) : null;
  };
  const myShifts = dates.map(shiftOf);
  // เวรที่ฉันทำให้อีกฝ่าย (คนทำ 2 ฝ่าย) — แสดงต่อจากเวรแผนกตัวเองในวันเดียวกัน ไม่ว่าจะเปิดตารางของแผนกไหน
  const pairOf = (d: string) => byId.get(pairRoster.get(me.id)?.get(d) ?? 0) ?? null;
  const allOf = (d: string) => [shiftOf(d), pairOf(d)].filter((s) => !!s).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const myPairs = dates.map(pairOf);
  const nextDate = eachDate(addDays(today, 1), horizon).find((d) => allOf(d).length);
  const myCount = myShifts.filter(Boolean).length;
  const pairCount = myPairs.filter(Boolean).length;
  const pairName = myDepts.find((d) => d.id !== me.departmentId)?.name;
  const homeName = myDepts.find((d) => d.id === me.departmentId)?.name;

  /** ลิงก์ที่คงค่าเดิมไว้ (undefined = ใช้ค่าเดิม · null = เอาออก) */
  const q = (p: { dept?: string | null; ym?: string | null; day?: string | null; tv?: string | null; wk?: string | null; who?: string | null; all?: string | null; chg?: string | null }) => {
    const cur: Record<string, string | undefined> = {
      ym: cyc.ym,
      dept: deptId && deptId !== me.departmentId ? String(deptId) : undefined,
      day: sp.day,
      tv: sp.tv,
      wk: sp.wk,
      who: sp.who,
      all: all ? "1" : undefined,
      chg: sp.chg,
    };
    const o = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...cur, ...p })) if (v) o.set(k, v);
    return `?${o.toString()}`;
  };
  const dayHref = (d: string) => `${q({ day: d, tv: "day", who: null })}#team`;
  // กดวันในปฏิทินของฉัน = ดูว่าใครทำงานวันนั้น → เปิดแบบทุกคน
  const whoHref = (d: string) => `${q({ day: d, tv: "day", who: null, all: "1" })}#team`;
  const nameHref = (id: number) => `${q({ who: String(id) })}#team`;
  const perDay = dates.map((_, i) => gridRows.filter((r) => r.cells[i]?.shift).length);
  // ปุ่มสลับ: แค่ของตัวเอง / ทั้งหมด (ใช้ทั้งด้านบนและหัวตารางสัปดาห์)
  const scopeToggle = (
    <div className="inline-grid w-full grid-cols-2 gap-1 rounded-2xl border border-brand-200 bg-white p-1 sm:w-auto" role="group" aria-label="เลือกว่าจะแสดงเวรของใคร">
      {(
        [
          [false, "calendar", "แสดงแค่ของฉัน"],
          [true, "people", `แสดงทั้งหมด (${gridRows.length} คน)`],
        ] as const
      ).map(([on, icon, label]) => (
        <Link
          key={label}
          href={`${q({ all: on ? "1" : null, who: null })}#team`}
          scroll={false}
          aria-current={all === on ? "true" : undefined}
          className={cn("inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[13px] font-medium whitespace-nowrap transition", all === on ? "bg-brand-700 text-white" : "text-brand-800 hover:bg-brand-50")}
        >
          <Icon name={icon} className="size-4 shrink-0" />
          {label}
        </Link>
      ))}
    </div>
  );
  const who = viewRows.find((r) => String(r.id) === sp.who && r.id !== me.id);
  const usedShifts = allShifts.filter((s) => viewRows.some((r) => r.cells.some((c) => c.shift?.id === s.id || c.other?.id === s.id)));

  const req = alias(employees, "req");
  const par = alias(employees, "par");
  const swaps = await db
    .select({ s: shiftSwaps, req, par })
    .from(shiftSwaps)
    .innerJoin(req, eq(shiftSwaps.requesterId, req.id))
    .innerJoin(par, eq(shiftSwaps.partnerId, par.id))
    .where(or(eq(shiftSwaps.requesterId, me.id), eq(shiftSwaps.partnerId, me.id)))
    .orderBy(desc(shiftSwaps.createdAt))
    .limit(30);
  const incoming = swaps.filter((x) => x.s.partnerId === me.id && x.s.status === "pending_partner");

  // ขอวันหยุดรอบถัดไป (ดำ/เทา) — สถานะของฉัน
  // เฉพาะแผนกที่ใช้การขอวันหยุดดำ/เทา (วิชาชีพ/กายภาพ)
  // ขอวันหยุด / ขอแลกเวร: เฉพาะคนที่ทำงานตามตารางเวร (พยาบาล ผู้ช่วย วิชาชีพ Part time) — คนทำงานตามกะประจำ (เช่น HR) ไม่ต้องมี
  const rosterStaff = me.attendanceMode === "roster";
  const myDept = depts.find((d) => d.id === me.departmentId);
  const planning = rosterStaff && !!myDept?.planning;
  const planSimple = !!myDept?.simple;
  const planCyc = rosterCycle(today, rosterCycle(today).next);
  const planRows = await loadDayOffs(planCyc.start, planCyc.end, [me.id]);
  const planDeadline = dayOffDeadlineInfo(planCyc.start, myDept?.cutoffDay, today);
  const planStatus = planRows.some((r) => r.status === "approved")
    ? "หัวหน้าอนุมัติแล้ว"
    : planRows.some((r) => r.status === "rejected")
      ? "ส่งกลับให้แก้"
      : planRows.length
        ? "รอหัวหน้าอนุมัติ"
        : "ยังไม่ได้เลือก";
  const planQuota = dayOffQuota(me);

  return (
    <>
      <PageHeader title="ตารางเวร" subtitle="เวรของฉันและเพื่อนในแผนก · ขอแลกเวรได้ (เพื่อนตอบรับ แล้วหัวหน้าอนุมัติ)" />
      <p className="-mt-3 mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <Icon name="play" className="size-4 text-brand-600" />
        <span className="text-stone-500">คลิปสอนใช้งาน:</span>
        <Link href="/help/video?v=roster-nurse" className="font-medium text-brand-700 underline-offset-4 hover:underline">
          พยาบาล
        </Link>
        <Link href="/help/video?v=roster-pt" className="font-medium text-brand-700 underline-offset-4 hover:underline">
          นักกายภาพ
        </Link>
      </p>
      <Flash ok={sp.ok} error={sp.error} />

      {incoming.length > 0 && (
        <section className="mb-5 space-y-3">
          {incoming.map(({ s, req: a }) => (
            <div key={s.id} className="rounded-3xl border border-amber-200 bg-amber-50/60 p-4 shadow-card">
              <p className="font-medium text-brand-900">{fullName(a)} ขอแลกเวรกับคุณ</p>
              <p className="text-sm text-stone-600">
                {s.requesterDate === s.partnerDate ? `สลับกะกันวันที่ ${fmtDate(s.requesterDate)}` : `คุณทำแทนวันที่ ${fmtDate(s.requesterDate)} · เขาทำแทนคุณวันที่ ${fmtDate(s.partnerDate)}`}
                {s.reason ? ` · ${s.reason}` : ""}
              </p>
              <form action={respondSwap} className="mt-3 flex gap-2">
                <input type="hidden" name="id" value={s.id} />
                <SubmitButton name="decision" value="accept" variant="success">
                  ตอบรับ
                </SubmitButton>
                <SubmitButton name="decision" value="decline" variant="secondary">
                  ปฏิเสธ
                </SubmitButton>
              </form>
            </div>
          ))}
        </section>
      )}

      {/* ทำงาน 2 ฝ่าย: สลับดูตารางของทั้งสองแผนก (คนอื่นเห็นเฉพาะแผนกตัวเอง ไม่มีแท็บ) */}
      {myDepts.length > 1 && (
        <div className="mb-3">
          <Tabs active={String(deptId)} items={myDepts.map((d) => ({ key: String(d.id), label: `ตาราง${d.name}`, href: q({ dept: d.id === me.departmentId ? null : String(d.id), who: null }) }))} />
        </div>
      )}
      <FilterBar>
        <StepNav
          prev={q({ ym: cyc.prev, day: undefined })}
          next={q({ ym: cyc.next, day: undefined })}
          label={
            <span className="block leading-tight">
              รอบเวร {fmtMonth(cyc.year, cyc.month)}
              <span className="block text-xs font-normal text-stone-500">
                {fmtDate(cyc.start)} – {fmtDate(cyc.end)}
              </span>
            </span>
          }
        />
      </FilterBar>

      {/* คอม: ซ้าย = ของฉัน (เวรวันนี้ ปฏิทิน แลกเวร) · ขวา = ทั้งแผนก · มือถือ: เรียงลงมา */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:items-start xl:grid-cols-[440px_minmax(0,1fr)]">
        <section className="min-w-0 lg:col-start-1 lg:row-start-1">
          <div className="mb-5 grid grid-cols-2 gap-3">
            <NextCard label="วันนี้" date={today} shifts={allOf(today)} wards={wardsOn(me, today)} />
            <NextCard label="เวรถัดไป" date={nextDate} shifts={nextDate ? allOf(nextDate) : []} wards={nextDate ? wardsOn(me, nextDate) : []} />
          </div>
          {/* ขอวันหยุด / แลกเวร: อยู่ใต้เวรวันนี้ ไม่ต้องเลื่อนลงไปหาล่างสุด */}
          {rosterStaff && (
            <div className="mb-6 space-y-3">
              {planning && (
                <Link
                  href={`/roster/dayoff?ym=${planCyc.ym}`}
                  className="flex items-center gap-3 rounded-3xl border border-brand-200/80 bg-white p-4 shadow-card transition hover:bg-brand-50/50 sm:p-5"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center gap-0.5 rounded-2xl bg-brand-50">
                    <span className="size-3 rounded-sm bg-stone-900" />
                    <span className="size-3 rounded-sm bg-stone-400" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-brand-900">ขอวันหยุดรอบ {fmtMonth(planCyc.year, planCyc.month)}</span>
                    <span className="block text-sm text-stone-500">
                      {planStatus} · เลือกแล้ว {planRows.filter((r) => r.status !== "rejected").length}/{planQuota.must + planQuota.prefer} วัน
                      {!planSimple && ` (ดำ ${planQuota.must} · เทา ${planQuota.prefer})`}
                    </span>
                    {planDeadline && !planRows.some((r) => r.status === "approved") && (
                      <span className="mt-0.5 block text-sm font-semibold text-rose-600">
                        {planDeadline.closed ? `ปิดรับแล้ว (${fmtDate(planDeadline.date)})` : `ปิดรับวันที่ ${fmtDate(planDeadline.date)}${planDeadline.days === 0 ? " · วันนี้วันสุดท้าย" : ` · อีก ${planDeadline.days} วัน`}`}
                      </span>
                    )}
                  </span>
                  <Icon name="chevronRight" className="size-5 shrink-0 text-brand-400" />
                </Link>
              )}
              {rosterStaff && (
                <details className="group rounded-3xl border border-brand-200/80 bg-white shadow-card" open={!!sp.error}>
                  <summary className="flex cursor-pointer list-none items-center gap-3 p-4 sm:p-5">
                    <span className="flex size-10 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                      <Icon name="calendar" className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-brand-900">ขอแลกเวรกับเพื่อน</span>
                      <span className="block text-sm text-stone-500">เพื่อนตอบรับ แล้วหัวหน้าอนุมัติ ตารางจะเปลี่ยนให้เอง</span>
                    </span>
                    <Icon name="chevronRight" className="size-5 text-brand-400 transition group-open:rotate-90" />
                  </summary>
                  <div className="border-t border-brand-100 p-4 sm:p-5">
                    {peers.length === 0 ? (
                      <p className="text-sm text-stone-500">ไม่มีเพื่อนในแผนกที่แลกเวรได้</p>
                    ) : (
                      <form action={requestSwap} className="space-y-3">
                        <div>
                          <span className="mb-1 block text-sm font-medium text-brand-800">แลกกับ</span>
                          <EmployeePicker
                            name="partnerId"
                            options={peers.map((p) => ({
                              id: p.id,
                              code: p.code,
                              name: fullName(p),
                              nickname: p.nickname,
                              sub: p.pos,
                            }))}
                          />
                        </div>
                        <Field label="เวรของฉันวันที่">
                          <DateInput name="requesterDate" required near min={today} defaultValue={day >= today ? day : today} />
                        </Field>
                        <Field label="แลกกับเวรของเพื่อนวันที่" hint="เว้นว่าง หรือวันเดียวกัน = สลับเวรกันวันนั้น · คนละวัน = ทำแทนกัน">
                          <DateInput name="partnerDate" near min={today} />
                        </Field>
                        <Field label="เหตุผล">
                          <Input name="reason" placeholder="เช่น ติดธุระครอบครัว" />
                        </Field>
                        <SubmitButton>ส่งคำขอแลกเวร</SubmitButton>
                      </form>
                    )}
                  </div>
                </details>
              )}
            </div>
          )}
          <SectionHeader
            title={rosterMe ? "เวรของฉัน" : "วันทำงานของฉัน"}
            subtitle={`${homeWard(me) ? `ประจำ ${homeWard(me)!.name} · ` : ""}รอบนี้${rosterMe ? "มีเวร" : "ทำงาน"} ${pairCount ? `${homeName} ${myCount} เวร และ${pairName} ${pairCount} เวร` : `${myCount} วัน`} · กดที่วันเพื่อดูว่าใครทำงานวันนั้นบ้าง`}
          />
          {changed.size > 0 && (
            <div role="status" className="mb-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <div className="flex items-start justify-between gap-3">
                <p className="font-medium">เวรของคุณเปลี่ยน {changed.size} วัน · วันที่มีกรอบสีส้ม</p>
                <Link href={q({ chg: null })} scroll={false} className="shrink-0 text-xs text-amber-800 underline-offset-4 hover:underline">
                  ซ่อน
                </Link>
              </div>
              <ul className="mt-1 space-y-0.5 text-[13px]">
                {[...changed].map(([d, note]) => (
                  <li key={d}>
                    {fmtDate(d)}: {allOf(d).map(shiftShort).join(" + ") || "หยุด"}
                    {note && <span className="text-amber-800"> ({note})</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <MyCalendar dates={dates} shifts={myShifts} extra={myPairs} today={today} selected={day} holiday={holiday} hrefFor={whoHref} changed={changed} at={dates.map((d) => awayOn(me, d))} />
        </section>

        <section id="team" className="min-w-0 scroll-mt-20 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:rounded-3xl lg:border lg:border-brand-200/70 lg:bg-white/60 lg:p-5">
          {/* มือถือ: ปฏิทินข้างบนคือเวรของฉันอยู่แล้ว ไม่แสดงซ้ำ — เหลือปุ่มเปิดดูทั้งแผนก */}
          {!all && (
            <div className="space-y-3 lg:hidden">
              {gridRows.length > 0 && (
                <Link href={`${q({ all: "1", who: null })}#team`} scroll={false} className="flex items-center gap-3 rounded-3xl border border-brand-200/80 bg-white p-4 shadow-card">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                    <Icon name="people" className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-brand-900">ดูเวรของทุกคนในแผนก</span>
                    <span className="block text-sm text-stone-500">{gridRows.length} คน · เลือกดูเป็นวัน สัปดาห์ หรือเดือน</span>
                  </span>
                  <Icon name="chevronRight" className="size-5 shrink-0 text-brand-400" />
                </Link>
              )}
              <a href={`/roster/me/csv?ym=${cyc.ym}${deptId ? `&dept=${deptId}` : ""}`} download className="inline-flex items-center gap-1.5 px-1 py-1 text-sm font-medium text-brand-800">
                <CsvIcon />
                ดาวน์โหลดเวรของฉัน (CSV)
              </a>
            </div>
          )}
          <div className={cn(!all && "hidden lg:block")}>
          <SectionHeader
            title={all ? (deptName ? `เวรของแผนก${deptName}` : "เวรของทั้งแผนก") : `ตารางเวรของฉัน${myDepts.length > 1 && deptName ? ` · ${deptName}` : ""}`}
            subtitle={all ? "แสดงเฉพาะคนที่จัดเวรแล้ว · เลือกดูเป็นวัน สัปดาห์ หรือทั้งเดือน" : "แสดงเฉพาะเวรของคุณ · กด “แสดงทั้งหมด” เพื่อดูเวรของทุกคนในแผนก"}
            actions={
              <a
                href={`/roster/me/csv?ym=${cyc.ym}${deptId ? `&dept=${deptId}` : ""}`}
                download
                className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-white px-3 py-1.5 text-sm font-medium text-brand-800 shadow-sm hover:bg-brand-50"
              >
                <CsvIcon />
                ดาวน์โหลด CSV
              </a>
            }
          />
          <div className="mb-3 grid grid-cols-4 gap-1 rounded-2xl bg-brand-100/70 p-1" role="tablist">
            {(
              [
                ["day", "วัน"],
                ["week", "สัปดาห์"],
                ["month", "เดือน"],
                ["table", "ตาราง"],
              ] as const
            ).map(([k, label]) => (
              <Link
                key={k}
                href={`${q({ tv: k, who: null })}#team`}
                scroll={false}
                role="tab"
                aria-selected={tv === k}
                className={cn("rounded-xl py-2 text-center text-sm font-medium transition", tv === k ? "bg-white text-brand-900 shadow-sm" : "text-brand-700 hover:bg-white/50")}
              >
                {label}
              </Link>
            ))}
          </div>

          {gridRows.length > 0 && <div className="mb-3">{scopeToggle}</div>}
          {gridRows.length > 0 && !viewRows.length && (
            <p className="mb-3 rounded-2xl border border-brand-200/80 bg-white p-4 text-center text-sm text-stone-500">รอบนี้คุณยังไม่มีเวรในตารางนี้</p>
          )}
          {gridRows.length === 0 && (
            <p className="mb-3 rounded-2xl border border-brand-200/80 bg-white p-4 text-center text-sm text-stone-500">รอบนี้ยังไม่มีใครในแผนกถูกจัดเวร · จัดแล้วจะแสดงที่นี่</p>
          )}

          {who && (
            <div className="mb-4 rounded-3xl border border-brand-300 bg-brand-50/50 p-2.5 sm:p-3">
              <div className="mb-2 flex items-center justify-between px-1">
                <p className="font-semibold text-brand-900">
                  เวรของ {who.name} <span className="text-xs font-normal text-stone-500">{who.cells.filter((c) => c.shift).length} วัน</span>
                </p>
                <Link href={`${q({ who: null })}#team`} scroll={false} className="text-sm text-brand-700">
                  ปิด
                </Link>
              </div>
              <MyCalendar dates={dates} shifts={who.cells.map((c) => c.shift)} extra={who.cells.map((c) => c.other)} at={who.cells.map((c) => c.at ?? [])} today={today} selected="" holiday={holiday} hrefFor={dayHref} />
            </div>
          )}

          {viewRows.some((r) => r.cells.some((c) => c.off)) && (
            <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="rounded-md bg-stone-900 px-1.5 py-0.5 text-[11px] font-semibold text-red-500">ดำ</span>ขอหยุด ต้องหยุดจริง
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="rounded-md bg-stone-300 px-1.5 py-0.5 text-[11px] font-semibold text-red-600">เทา</span>ขอหยุด สลับได้
              </span>
              <span className="text-stone-500">ทุกคนเห็นเหมือนกัน · หัวหน้าเป็นคนอนุมัติ</span>
            </p>
          )}

          {viewRows.some((r) => r.id !== me.id && r.cells.some((c) => c.other)) && (
            <p className="mb-3 flex items-center gap-1.5 text-xs text-stone-600">
              <span className="rounded-md border border-dashed border-stone-400 bg-white px-1.5 py-0.5 text-[11px] font-medium">เวร</span>กรอบเส้นประ = เวรที่ทำให้อีกแผนกในวันเดียวกัน ไม่นับรวมในจำนวนคนของแผนกนี้
            </p>
          )}

          {tv === "day" && (
            <>
              <DayStrip dates={dates} selected={day} today={today} holiday={holiday} hrefFor={dayHref} counts={all ? perDay : undefined} />
              {all && <DayList rows={gridRows} dates={dates} date={day} holiday={holiday} meId={me.id} />}
              {/* จอใหญ่: แสดงทั้งสัปดาห์ของวันที่เลือกต่อท้าย ไม่ให้พื้นที่โล่ง */}
              <div className={cn(all ? "mt-6 hidden lg:block" : "mt-3", !viewRows.length && "hidden")}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-brand-900">
                  {dates.includes(today) && today >= weekStart && today <= weekDates[6] ? "สัปดาห์นี้" : "สัปดาห์ของวันที่เลือก"}{" "}
                  <span className="font-normal text-stone-500">
                    {fmtDate(weekStart)} – {fmtDate(weekDates[6])}
                  </span>
                </p>
                {all && scopeToggle}
                </div>
                <WeekGrid rows={viewWeek} dates={weekDates} today={today} holiday={holiday} meId={me.id} nameHref={nameHref} />
              </div>
            </>
          )}

          {tv === "week" && (
            <>
              <div className="mb-2 flex items-center justify-between rounded-full border border-brand-200 bg-white p-0.5">
                <Link href={`${q({ wk: addDays(weekStart, -7) })}#team`} scroll={false} className="rounded-full p-2 text-brand-700 hover:bg-brand-50" aria-label="สัปดาห์ก่อน">
                  <Icon name="chevronLeft" className="size-5" />
                </Link>
                <span className="text-sm font-semibold text-brand-900">
                  {fmtDate(weekStart)} – {fmtDate(weekDates[6])}
                </span>
                <Link href={`${q({ wk: addDays(weekStart, 7) })}#team`} scroll={false} className="rounded-full p-2 text-brand-700 hover:bg-brand-50" aria-label="สัปดาห์ถัดไป">
                  <Icon name="chevronRight" className="size-5" />
                </Link>
              </div>
              <WeekGrid rows={viewWeek} dates={weekDates} today={today} holiday={holiday} meId={me.id} nameHref={nameHref} />
              <p className="mt-2 text-xs text-stone-500">กดชื่อเพื่อดูปฏิทินเวรของคนนั้นทั้งเดือน</p>
            </>
          )}

          {tv === "month" && (
            <>
              <MonthHeat rows={viewRows} dates={dates} today={today} holiday={holiday} meId={me.id} nameHref={nameHref} />
              <div className="mt-2 space-y-1">
                <HeatLegend shifts={usedShifts} />
                <p className="text-xs text-stone-500">▼ = วันนี้ · กดชื่อเพื่อดูปฏิทินของคนนั้นพร้อมรหัสเวร · อยากเห็นรหัสทุกช่อง ใช้มุมมองสัปดาห์</p>
              </div>
            </>
          )}

          {tv === "table" && (
            <>
              <RosterGrid rows={viewRows} dates={dates} today={today} holiday={holiday} shifts={allShifts} />
              <p className="mt-2 text-xs text-stone-500">ทั้งรอบแบบ Excel · เลื่อนตารางไปทางขวาเพื่อดูวันที่เหลือ · แถวที่มีพื้นสี = คุณ</p>
            </>
          )}
          </div>
        </section>

        <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-2">
          {swaps.length > 0 && (
            <Card title="ประวัติการแลกเวร">
              <ul className="divide-y divide-brand-100 text-sm">
                {swaps.map(({ s, req: a, par: b }) => (
                  <li key={s.id} className="flex items-start justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <span className="block text-brand-900">{s.requesterId === me.id ? `กับ ${fullName(b)}` : `${fullName(a)} ขอแลก`}</span>
                      <span className="text-xs text-stone-500">
                        {fmtDate(s.requesterDate)}
                        {s.partnerDate !== s.requesterDate && ` ↔ ${fmtDate(s.partnerDate)}`}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge>
                      {s.requesterId === me.id && (s.status === "pending_partner" || s.status === "pending_head") && (
                        <form action={cancelSwap}>
                          <input type="hidden" name="id" value={s.id} />
                          <SubmitButton variant="ghost" confirm="ยกเลิกคำขอแลกเวร? ตารางเวรจะคงเดิม">
                            ยกเลิกคำขอ
                          </SubmitButton>
                        </form>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function NextCard({ label, date, shifts, wards = [] }: { label: string; date?: string; wards?: WardLite[]; shifts: Array<{ id: number; code: string | null; startTime: string; endTime: string }> }) {
  return (
    <div className="rounded-3xl border border-brand-200/80 bg-white p-3.5 shadow-card sm:p-4">
      <p className="text-xs text-stone-500">
        {label}
        {date && label !== "วันนี้" && ` · ${WEEKDAY_TH[isoWeekday(date)]} ${fmtDate(date)}`}
      </p>
      {shifts.length ? (
        shifts.map((shift) => (
          <div key={shift.id}>
            <p className={cn("mt-1.5 inline-block rounded-lg px-2.5 py-0.5 text-lg font-bold", shiftTone(shift))}>{shiftShort(shift)}</p>
            <p className="mt-1 text-sm font-medium text-brand-900 tabular-nums">
              {shift.startTime} – {shift.endTime}
            </p>
          </div>
        ))
      ) : (
        <p className="mt-1.5 text-lg font-semibold text-stone-400">{date || label === "วันนี้" ? "หยุด" : "ยังไม่มีเวร"}</p>
      )}
      {wards.length > 0 && (
        <p className="mt-1.5 flex flex-wrap gap-1">
          {wards.map((w) => (
            <WardChip key={w.id} ward={w} className="px-2 py-0.5 text-sm" />
          ))}
        </p>
      )}
    </div>
  );
}
