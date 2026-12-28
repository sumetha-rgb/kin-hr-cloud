import { and, asc, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { branches, departments, employees, holidays, positions, shiftSwaps, shifts } from "@/db/schema";
import { FilterBar, FilterSelect, StepNav } from "@/components/filter-bar";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Flash, Input, LinkButton, PageHeader, SectionHeader, Tabs } from "@/components/ui";
import { deptOptions } from "@/lib/dept-options";
import { approversOf, deptSide, inRosterDept, rosterGrantDepts, rosterTeamOf } from "@/lib/approval";
import { isHR, requireUser } from "@/lib/auth";
import { deptCells, effectiveMode, loadPairRoster, loadRoster, MODE_LABEL, rosterCycle, shiftShort, shiftTone } from "@/lib/roster";
import { addDays, bkkDateStr, eachDate, fmtDate, fmtMonth, isoWeekday, WEEKDAY_TH } from "@/lib/time";
import { cn, fullName, rosterName } from "@/lib/util";
import { loadLeaveDays, loadPairWards, loadRosterWards, loadWards, wardScopes } from "@/lib/ward";
import { shiftHalves } from "@/lib/ward-rules";
import { decideDayOff, decideSwap, saveDayOffCutoff, saveRoster } from "./actions";
import { dayOffDeadlineInfo, dayOffMap, loadDayOffs } from "@/lib/dayoff";
import { RosterLegend } from "./roster-grid";
import { RosterEditor } from "./roster-editor";
import { headers } from "next/headers";
import { DayEditor, DayStrip } from "./roster-views";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { activeStaff } from "@/lib/scope";
import { PeoplePicker, PeopleProvider, type Person } from "./roster-people";

export const metadata = { title: "จัดตารางเวร" };

export default async function RosterPage({
  searchParams,
}: {
  searchParams: Promise<{ ym?: string; dept?: string; branch?: string; day?: string; view?: string; ok?: string; error?: string }>;
}) {
  const u = await requireUser();
  if (u.role === "employee") redirect("/roster/me");
  const sp = await searchParams;
  const hr = isHR(u);
  const today = bkkDateStr();
  const cyc = rosterCycle(today, sp.ym);
  const { start, end } = cyc;
  const dates = eachDate(start, end);
  const deptId = Number(sp.dept) || null;
  const day = sp.day && dates.includes(sp.day) ? sp.day : dates.includes(today) ? today : dates[0];
  // มือถือ = จัดทีละวัน (เว้นแต่กดดูแบบตาราง) · คอม = ตารางทั้งรอบ — โหลดแบบเดียว ไม่ส่งทั้งสองแบบไปพร้อมกัน
  const mobile = /Mobi|Android|iPhone|iPod/i.test((await headers()).get("user-agent") ?? "");
  const showTable = !mobile || sp.view === "table";

  // หัวหน้า: ลูกทีม + เวรของตัวเอง + แผนก×สาขาที่ได้สิทธิ์จัดเวรเพิ่ม (เช่น ผู้จัดการสาขา)
  const team = hr ? null : u.employeeId ? [u.employeeId, ...(await rosterTeamOf(u.employeeId))] : [];
  const grantDepts = !hr && u.employeeId ? await rosterGrantDepts(u.employeeId) : [];
  // เลือกแผนกการพยาบาล/วิชาชีพ = รวมคนแผนกคู่ที่ติ๊ก "ทำงานได้ทั้ง 2 ฝ่าย" ด้วย
  const inDept = deptId ? await inRosterDept(deptId) : undefined;
  const [scopes, allDepts, branchRows, [mine]] = await Promise.all([
    wardScopes(u),
    db.select({ id: departments.id, name: departments.name }).from(departments).orderBy(asc(departments.name)),
    db.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.active, true)).orderBy(asc(branches.id)),
    u.employeeId ? db.select({ departmentId: employees.departmentId }).from(employees).where(eq(employees.id, u.employeeId)) : Promise.resolve([]),
  ]);
  // แยกวอร์ดเฉพาะตารางของแผนกการพยาบาลแผนกเดียว (เปิดหลายแผนกพร้อมกันนับคนต่อวอร์ดไม่ครบ เพราะไม่เห็นเวรของคนที่มาช่วย)
  const viewDept = deptId ?? (!hr && !grantDepts.length ? (mine?.departmentId ?? null) : null);
  const nurseDept = scopes.some((s) => s.deptId === viewDept) ? viewDept : null;
  // HR ดูแผนกการพยาบาลได้ทีละสาขา
  const branchId = hr && nurseDept && branchRows.some((b) => b.id === Number(sp.branch)) ? Number(sp.branch) : null;
  const [empRows, allShifts, hol] = await Promise.all([
    db
      .select({ e: employees, dept: departments.name, planning: departments.dayOffPlanning, simple: departments.dayOffSimple, pos: positions.name, noClock: positions.noClock })
      .from(employees)
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .where(and(activeStaff, team ? inArray(employees.id, team.length ? team : [-1]) : undefined, inDept, branchId ? eq(employees.branchId, branchId) : undefined))
      .orderBy(asc(employees.departmentId), asc(employees.attendanceMode), asc(employees.positionId), asc(employees.code)),
    db.select().from(shifts).orderBy(asc(shifts.startTime), asc(shifts.code)),
    db.select().from(holidays),
  ]);
  const depts = hr ? allDepts : grantDepts;
  // คนที่ไม่ต้องลงเวลา (เช่น ผู้จัดการ) ไม่ต้องจัดเวร
  const nonExempt = empRows.filter((x) => effectiveMode(x.e, x.noClock) !== "exempt");
  // ส่งทุกคนไปหน้าเว็บ แล้วให้หัวหน้าค้นหาและติ๊กเลือกคนที่จะแสดง (ค่าเริ่มต้น = คนที่มีเวร)
  const emps = nonExempt;
  // คนทำ 2 ฝ่ายที่มาจากแผนกคู่: ในตารางนี้จัด "เวรที่ทำให้แผนกนี้" (ไม่ทับเวรแผนกตัวเอง) · ทุกแผนกของ HR = จัดเวรแผนกตัวเอง
  const homeDepts = new Set(emps.filter((x) => !x.e.dualTeam || x.e.id === u.employeeId).map((x) => x.e.departmentId));
  const asPair = (e: (typeof emps)[number]["e"]) => e.dualTeam && (deptId ? e.departmentId !== deptId : !hr && !homeDepts.has(e.departmentId));
  const dualIds = emps.filter((x) => x.e.dualTeam).map((x) => x.e.id);
  const [pairRoster, prevPair] = await Promise.all([loadPairRoster(start, end, dualIds), loadPairRoster(addDays(start, -28), addDays(start, -1), dualIds)]);
  const [roster, prevRoster, offRows] = await Promise.all([
    loadRoster(
      start,
      end,
      emps.map((x) => x.e.id),
    ),
    // เวร 4 สัปดาห์ก่อน: ไว้คัดลอกมาเป็นตั้งต้น (เทียบวันเดียวกันของสัปดาห์) และดูว่าใครยังทำงานอยู่จริงตอนเริ่มจัดรอบใหม่
    loadRoster(
      addDays(start, -28),
      addDays(start, -1),
      emps.filter((x) => x.e.attendanceMode === "roster").map((x) => x.e.id),
    ),
    loadDayOffs(
      start,
      end,
      emps.map((x) => x.e.id),
    ),
  ]);
  const offs = dayOffMap(offRows);
  // วอร์ดของแต่ละเวร (รอบนี้ + 4 สัปดาห์ก่อนไว้คัดลอก) และใบลาที่อนุมัติแล้ว
  const empIds = emps.map((x) => x.e.id);
  const from = addDays(start, -28);
  const [wardList, ownWards, pairWards, leaves] = await Promise.all([
    nurseDept ? loadWards([nurseDept], branchId) : Promise.resolve([]),
    nurseDept ? loadRosterWards(from, end, empIds) : Promise.resolve(new Map() as Awaited<ReturnType<typeof loadRosterWards>>),
    nurseDept ? loadPairWards(from, end, dualIds) : Promise.resolve(new Map() as Awaited<ReturnType<typeof loadPairWards>>),
    loadLeaveDays(start, end, empIds),
  ]);
  const empBranches = new Set(emps.map((x) => x.e.branchId));
  const wards = wardList.filter((w) => empBranches.has(w.branchId));
  const wardOn = wards.some((w) => w.active);
  const branchName = Object.fromEntries(branchRows.filter((b) => empBranches.has(b.id)).map((b) => [b.id, b.name]));
  const myScopes = scopes.filter((s) => !nurseDept || s.deptId === nurseDept);
  const setScope = myScopes.find((s) => s.branchId === branchId) ?? myScopes[0];
  const wardsHref = setScope ? `/roster/wards?dept=${setScope.deptId}&branch=${setScope.branchId}` : undefined;
  const byId = new Map(allShifts.map((s) => [s.id, s]));
  const holiday = new Map(hol.map((h) => [h.date, h.name]));
  // เวรที่แต่ละแผนกใช้จัดจริง (รอบนี้ + 4 สัปดาห์ก่อน) → ขึ้นก่อนในรายการเลือกเวรบนมือถือ
  const usedBy = new Map<number | null, Set<number>>();
  for (const { e } of emps) {
    const p = asPair(e);
    const key = p ? (deptId ?? [...homeDepts][0] ?? null) : e.departmentId;
    const set = usedBy.get(key) ?? new Set<number>();
    for (const m of p ? [pairRoster, prevPair] : [roster, prevRoster]) for (const id of m.get(e.id)?.values() ?? []) if (id) set.add(id);
    usedBy.set(key, set);
  }
  /** เวรของแผนก เรียงตามเวลา เวร 24 ชม. ไว้ท้าย · ไม่มี = ยังไม่เคยจัด หรือใช้ครบทุกเวร (ไม่ต้องแยกกลุ่ม) */
  const topOf = (e: (typeof emps)[number]["e"]) => {
    const set = usedBy.get(asPair(e) ? (deptId ?? [...homeDepts][0] ?? null) : e.departmentId);
    if (!set?.size) return undefined;
    const top = allShifts.filter((s) => set.has(s.id)).sort((a, b) => Number(a.startTime === a.endTime) - Number(b.startTime === b.endTime));
    return top.length && top.length < allShifts.length ? top.map((s) => s.id) : undefined;
  };
  const rows = emps.map(({ e, dept, pos }) => ({
    top: topOf(e),
    id: e.id,
    name: rosterName(e),
    sub: [pos ?? dept ?? "-", e.attendanceMode === "roster" ? MODE_LABEL.roster : null, e.dualTeam ? "2 ฝ่าย" : null].filter(Boolean).join(" · "),
    pair: asPair(e),
    home: wardList.find((w) => w.id === e.wardId && w.active && w.branchId === e.branchId)?.id ?? null,
    lead: e.wardLead,
    branch: e.branchId,
    pos: pos ?? undefined,
    cells: deptCells(e, dates, roster, pairRoster, byId, asPair(e)).map((c, i) => ({ ...c, off: offs.get(e.id)?.get(dates[i]), ward: (asPair(e) ? pairWards : ownWards).get(e.id)?.get(dates[i]) ?? "", leave: leaves.get(e.id)?.get(dates[i]) })),
  }));
  // วันหยุดที่พนักงานขอมาในรอบนี้ (รายคน)
  const offPeople = emps
    .map(({ e }) => {
      const mine = offRows.filter((r) => r.employeeId === e.id).sort((a, b) => a.date.localeCompare(b.date));
      const status = mine.some((r) => r.status === "pending") ? "pending" : mine.some((r) => r.status === "approved") ? "approved" : mine.length ? "rejected" : null;
      return { e, mine, status };
    })
    .filter((x) => x.status)
    .sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1));
  const offPending = offPeople.filter((x) => x.status === "pending").length;
  // กล่องวันหยุดดำ/เทา แสดงเมื่อมีแผนกที่ใช้การขอวันหยุดล่วงหน้า (วิชาชีพ/กายภาพ) อยู่ในตารางนี้
  const showDayOff = offPeople.length > 0 || emps.some((x) => x.planning);

  // วันปิดรับขอวันหยุด: แผนกที่ใช้ดำ/เทา ในตารางนี้ · หัวหน้าแผนก/HR ตั้งได้
  const planDeptIds = [...new Set(emps.filter((x) => x.planning && x.e.departmentId).map((x) => x.e.departmentId!))];
  const planDepts = planDeptIds.length
    ? await db.select({ id: departments.id, name: departments.name, head: departments.headEmployeeId, cutoffDay: departments.dayOffCutoffDay }).from(departments).where(inArray(departments.id, planDeptIds))
    : [];
  const cutoffs = planDepts.map((d) => ({ ...d, info: dayOffDeadlineInfo(start, d.cutoffDay, today), editable: hr || (!!u.employeeId && d.head === u.employeeId) }));

  // คำขอแลกเวรที่รอ "คุณ" อนุมัติ
  const req = alias(employees, "req");
  const par = alias(employees, "par");
  const swaps = await db
    .select({ s: shiftSwaps, req, par })
    .from(shiftSwaps)
    .innerJoin(req, eq(shiftSwaps.requesterId, req.id))
    .innerJoin(par, eq(shiftSwaps.partnerId, par.id))
    .where(eq(shiftSwaps.status, "pending_head"));
  const mySwaps = [];
  for (const x of swaps) {
    const { headId, actingId } = await approversOf(x.s.requesterId);
    if (headId ? u.employeeId === headId || u.employeeId === actingId : hr) mySwaps.push(x);
  }

  const q = (ym: string, extra = "") => `?ym=${ym}${deptId ? `&dept=${deptId}` : ""}${branchId ? `&branch=${branchId}` : ""}${extra}`;
  const people: Person[] = emps.map(({ e, dept, pos }, k) => ({
    id: e.id,
    name: rows[k].name,
    sub: pos ?? dept ?? "-",
    code: e.code,
    search: [e.code, e.firstName, e.lastName, e.nickname, pos, dept].filter(Boolean).join(" ").toLowerCase().replace(/\s+/g, "").replace(/[่้๊๋์]/g, ""),
    roster: e.attendanceMode === "roster",
    busy: rows[k].cells.some((c) => c.shift || c.value || c.off || c.other) || !!prevRoster.get(e.id)?.size || !!prevPair.get(e.id)?.size,
  }));
  const dayHref = (d: string) => q(cyc.ym, `&day=${d}${showTable ? "&view=table" : ""}`);
  const perDay = dates.map((_, i) => rows.filter((r) => r.cells[i]?.shift).length);
  /** เวรที่จะคัดลอกจากรอบที่แล้ว: วันเดียวกันของสัปดาห์เมื่อ 4 สัปดาห์ก่อน (เกิน 28 วันใช้รูปแบบเดิมซ้ำ) */
  const copyOf = (empId: number, pair: boolean) => {
    const prev = (pair ? prevPair : prevRoster).get(empId);
    if (!prev?.size) return undefined;
    const p: (string | undefined)[] = [];
    dates.forEach((d, i) => {
      if (i >= 28) return void (p[i] = p[i - 28]);
      const s = addDays(d, -28);
      p[i] = prev.has(s) ? (prev.get(s) === null ? "off" : String(prev.get(s))) : undefined;
    });
    return p;
  };
  /** วอร์ดที่คัดลอกมาพร้อมเวร (วอร์ดที่เลิกใช้แล้วไม่เอามา) */
  const liveWard = new Set(wards.filter((w) => w.active).map((w) => String(w.id)));
  const copyWard = (empId: number, pair: boolean, i: number) => {
    const w = (pair ? pairWards : ownWards).get(empId)?.get(addDays(dates[i >= 28 ? i - 28 : i], -28));
    return w && w.split("-").every((x) => x === "0" || liveWard.has(x)) ? w : undefined;
  };

  return (
    <>
      <PageHeader
        title="จัดตารางเวร"
        subtitle="จัดเวรรอบ 26 – 25 · ระบบนับขาดและสายเฉพาะวันที่มีเวร วันที่ไม่ได้จัดถือว่าหยุด"
        actions={
          nurseDept && setScope ? (
            <LinkButton href={`/roster/sheet?dept=${setScope.deptId}&branch=${setScope.branchId}&ym=${cyc.ym}`} variant="secondary">
              <Icon name="refresh" className="size-4" /> อัพเดทตามชีต
            </LinkButton>
          ) : undefined
        }
      />
      <p className="-mt-3 mb-4 text-sm">
        <Link href="/help/video?v=roster-head" className="inline-flex items-center gap-1.5 font-medium text-brand-700 underline-offset-4 hover:underline">
          <Icon name="play" className="size-4" /> ดูคลิปสอนจัดตารางเวร (สำหรับหัวหน้า)
        </Link>
      </p>
      <Flash ok={sp.ok} error={sp.error} />
      {mySwaps.length > 0 && (
        <section className="mb-5 space-y-3">
          <SectionHeader title={`คำขอแลกเวรรอคุณอนุมัติ ${mySwaps.length} รายการ`} className="mb-0" />
          {mySwaps.map(({ s, req: a, par: b }) => (
            <div key={s.id} className="rounded-3xl border border-brand-200/80 bg-white p-4 shadow-card">
              <p className="font-medium text-brand-900">
                {fullName(a)} ↔ {fullName(b)}
              </p>
              <p className="text-sm text-stone-600">
                {s.requesterDate === s.partnerDate
                  ? `สลับกะกันวันที่ ${fmtDate(s.requesterDate)}`
                  : `${b.firstName} ทำแทน ${a.firstName} วันที่ ${fmtDate(s.requesterDate)} · ${a.firstName} ทำแทน ${b.firstName} วันที่ ${fmtDate(s.partnerDate)}`}
                {s.reason ? ` · เหตุผล: ${s.reason}` : ""}
              </p>
              <form action={decideSwap} className="mt-3 flex flex-wrap items-center gap-2">
                <input type="hidden" name="id" value={s.id} />
                <Input name="note" placeholder="หมายเหตุ (ถ้ามี)" className="max-w-xs min-w-48 flex-1" />
                <SubmitButton name="decision" value="approved" variant="success">
                  อนุมัติ
                </SubmitButton>
                <SubmitButton name="decision" value="rejected" variant="secondary" confirm="ไม่อนุมัติการแลกเวรนี้? ทั้งสองคนจะได้รับแจ้ง และตารางเวรคงเดิม">
                  ไม่อนุมัติ
                </SubmitButton>
              </form>
            </div>
          ))}
        </section>
      )}

      {(() => {
        // ช่องเลือกดูตาราง: ตารางการพยาบาล / ตารางกายภาพ (แผนกแรกของแต่ละฝ่าย ไม่นับแผนกตัวอย่าง)
        const pick = (side: "nurse" | "rehab") => depts.find((d) => deptSide(d.name) === side && !d.name.startsWith("ตัวอย่าง"));
        const n = pick("nurse"), r = pick("rehab");
        if (!n || !r) return null;
        const at = (id: number | null) => `?ym=${sp.ym ?? ""}${id ? `&dept=${id}` : ""}`;
        return (
          <div className="mb-3">
            <Tabs
              active={deptId === n.id ? "nurse" : deptId === r.id ? "rehab" : deptId ? "" : "all"}
              items={[
                { key: "all", label: "ทุกแผนก", href: at(null) },
                { key: "nurse", label: "ตารางการพยาบาล", href: at(n.id) },
                { key: "rehab", label: "ตารางกายภาพ", href: at(r.id) },
              ]}
            />
          </div>
        );
      })()}
      <FilterBar>
        <StepNav
          prev={q(cyc.prev)}
          next={q(cyc.next)}
          label={
            <span className="block leading-tight">
              รอบเวร {fmtMonth(cyc.year, cyc.month)}
              <span className="block text-xs font-normal text-stone-500">
                {fmtDate(start)} – {fmtDate(end)}
              </span>
            </span>
          }
        />
        {depts.length > 0 && (
          <FilterSelect param="dept" value={sp.dept ?? ""} label="แผนก" placeholder="ทุกแผนก" options={deptOptions(depts)} className="min-w-44" />
        )}
        {hr && nurseDept && branchRows.length > 1 && (
          <FilterSelect param="branch" value={branchId ? String(branchId) : ""} label="สาขา" placeholder="ทุกสาขา" options={branchRows.map((b) => ({ value: b.id, label: b.name }))} className="min-w-44" />
        )}
      </FilterBar>
      {/* ยังไม่ได้ตั้งวอร์ด / เปิดหลายแผนกพร้อมกัน → บอกทางไปหน้าแยกวอร์ด */}
      {!wardOn && myScopes.length > 0 && (
        <p className="-mt-2 mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-brand-200/80 bg-white px-4 py-3 text-sm text-stone-700">
          {nurseDept ? (
            <>
              ตารางนี้ยังไม่แยกวอร์ด
              <Link href={wardsHref!} className="font-medium text-brand-700 underline underline-offset-4">
                ตั้งวอร์ดของแผนกการพยาบาล
              </Link>
            </>
          ) : (
            <>
              ตารางการพยาบาลแยกวอร์ดได้
              <Link href={`?ym=${cyc.ym}&dept=${myScopes[0].deptId}`} className="font-medium text-brand-700 underline underline-offset-4">
                เปิดตารางการพยาบาล
              </Link>
            </>
          )}
        </p>
      )}
      <PeopleProvider key={deptId ?? "all"} people={people} storageKey={`kin-roster-pick:${u.id}:${deptId ?? "all"}`}>
      {/* วันหยุดที่ขอ (ดำ/เทา) + วันปิดรับ */}
        {showDayOff && (
          <section id="dayoff" className="mb-4 scroll-mt-20">
            <details className="group rounded-2xl border border-brand-200/80 bg-white shadow-card" open={offPending > 0}>
              <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-stone-900 text-sm font-bold text-white">{offPending || offPeople.length}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-brand-900">วันหยุดที่ขอ (ดำ/เทา) รอบ {fmtMonth(cyc.year, cyc.month)}</span>
                  <span className="block text-xs text-stone-500">
                    {offPending ? `รอคุณอนุมัติ ${offPending} คน` : offPeople.length ? `ส่งแล้ว ${offPeople.length} คน` : "ยังไม่มีใครส่ง"} · ดำ = ต้องหยุดจริง · เทา = สลับได้
                  </span>
                  {cutoffs.map((c) => (
                    <span key={c.id} className={cn("block text-xs font-semibold", c.info ? "text-rose-600" : "text-stone-400")}>
                      {cutoffs.length > 1 ? `${c.name}: ` : ""}
                      {c.info ? (c.info.closed ? `ปิดรับแล้ว (${fmtDate(c.info.date)})` : `ปิดรับวันที่ ${fmtDate(c.info.date)}${c.info.days === 0 ? " · วันนี้วันสุดท้าย" : c.info.days > 0 ? ` · อีก ${c.info.days} วัน` : ""}`) : "ยังไม่ได้ตั้งวันปิดรับ"}
                    </span>
                  ))}
                </span>
                <Icon name="chevronRight" className="size-5 shrink-0 text-brand-400 transition group-open:rotate-90" />
              </summary>
              <div className="space-y-3 border-t border-brand-100 px-4 pt-3 pb-4">
                <p className="rounded-xl bg-brand-50/70 px-3 py-2 text-xs text-brand-800">
                  หัวหน้าใส่ดำ/เทาให้ลูกทีมได้: กดช่องในตาราง แล้วเลือก <b>ดำ</b> / <b>เทา</b> / <b>ไม่มี</b> ใต้รายการเวร แล้วกดบันทึก — พนักงานเห็นทันทีและได้รับแจ้งเตือน
                </p>
                {cutoffs
                  .filter((c) => c.editable)
                  .map((c) => (
                    <form key={c.id} action={saveDayOffCutoff} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="departmentId" value={c.id} />
                      <input type="hidden" name="back" value={`/roster${q(cyc.ym, sp.view ? `&view=${sp.view}` : "")}`} />
                      <label className="min-w-0 flex-1">
                        <span className="mb-1 block text-sm font-medium text-brand-800">ปิดรับขอวันหยุด{cutoffs.length > 1 ? ` (${c.name})` : ""} ทุกรอบ วันที่</span>
                        <span className="flex items-center gap-2">
                          <Input name="cutoffDay" type="number" min={1} max={25} defaultValue={c.cutoffDay ?? ""} placeholder="ไม่ปิด" className="w-24" />
                          <span className="text-xs text-stone-500">ของเดือนก่อนรอบเริ่ม (1–25) · เว้นว่าง = ไม่ปิดรับ</span>
                        </span>
                      </label>
                      <SubmitButton variant="secondary">บันทึก</SubmitButton>
                    </form>
                  ))}
                <p className="text-xs text-stone-500">พนักงานเห็นวันปิดรับเป็นตัวหนังสือสีแดง และได้รับแจ้งเตือนเมื่อหัวหน้าตั้ง/เปลี่ยน · เลยวันปิดรับแล้วพนักงานเลือกวันหยุดเองไม่ได้</p>
                {offPeople.length > 0 && (
                  <ul className="-mx-4 divide-y divide-brand-100 border-t border-brand-100">
                    {offPeople.map(({ e, mine, status }) => (
                      <li key={e.id} className="p-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-brand-900">{rosterName(e)}</span>
                          <Badge tone={status === "pending" ? "blue" : status === "approved" ? "green" : "red"}>
                            {status === "pending" ? "รออนุมัติ" : status === "approved" ? "อนุมัติแล้ว" : "ส่งกลับให้แก้"}
                          </Badge>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {mine.map((r) => (
                            <span
                              key={r.date}
                              className={cn("rounded-lg px-2 py-0.5 text-xs font-medium text-white", r.kind === "must" ? "bg-stone-900" : "bg-stone-400")}
                              title={r.kind === "must" ? "ดำ · ต้องหยุดจริง" : "เทา · สลับได้"}
                            >
                              {WEEKDAY_TH[isoWeekday(r.date)]} {Number(r.date.slice(8))}/{Number(r.date.slice(5, 7))}
                            </span>
                          ))}
                        </div>
                        {status === "pending" && (
                          <form action={decideDayOff} className="mt-3 flex flex-wrap items-center gap-2">
                            <input type="hidden" name="employeeId" value={e.id} />
                            <input type="hidden" name="ym" value={cyc.ym} />
                            <Input name="note" placeholder="เหตุผล (ถ้าส่งกลับให้แก้)" className="max-w-xs min-w-48 flex-1" />
                            <SubmitButton name="decision" value="approved" variant="success">
                              อนุมัติ
                            </SubmitButton>
                            <SubmitButton name="decision" value="rejected" variant="secondary">
                              ส่งกลับให้แก้
                            </SubmitButton>
                          </form>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </details>
          </section>
        )}
      <PeoplePicker />
      {showTable && !mobile && (
        <div className="mb-3">
          <RosterLegend shifts={allShifts} />
        </div>
      )}

      {!showTable ? (
        /* มือถือ: จัดเวรทีละวัน */
        <section>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm text-stone-600">เลือกวัน แล้วเลือกเวรของแต่ละคน</p>
            <Link href={q(cyc.ym, `&day=${day}&view=table`)} className="text-sm font-medium text-brand-700">
              ดูแบบตาราง
            </Link>
          </div>
          <DayStrip dates={dates} selected={day} today={today} holiday={holiday} hrefFor={dayHref} counts={perDay} />
          <form action={saveRoster} key={`d-${day}-${Date.now()}`} className="space-y-3">
            <input type="hidden" name="start" value={day} />
            <input type="hidden" name="end" value={day} />
            <input type="hidden" name="back" value={`/roster${dayHref(day)}`} />
            <p className="text-sm font-semibold text-brand-900">
              {WEEKDAY_TH[isoWeekday(day)]} {fmtDate(day)}
              {holiday.get(day) && <span className="ml-2 text-xs font-normal text-rose-600">{holiday.get(day)}</span>}
            </p>
            <DayEditor rows={rows} dates={dates} date={day} shifts={allShifts} wards={wardOn ? wards : []} wardsHref={wardsHref} />
            <div className="sticky bottom-24 z-10 flex items-center justify-between gap-2 rounded-2xl border border-brand-200/80 bg-white/95 p-2 pl-3 shadow-lift backdrop-blur">
              <span className="text-xs leading-snug text-stone-500">ระบบแจ้งคนที่เวรเปลี่ยนให้เอง</span>
              <SubmitButton className="shrink-0 whitespace-nowrap">บันทึกเวรวันนี้</SubmitButton>
            </div>
          </form>
        </section>
      ) : (
        <>
          {mobile && (
            <p className="mb-2 text-sm">
              <Link href={q(cyc.ym, `&day=${day}`)} className="font-medium text-brand-700">
                กลับไปจัดทีละวัน
              </Link>
            </p>
          )}
          {/* key ใหม่ทุกครั้งที่โหลด: ล้างช่องที่แก้ค้างไว้หลังบันทึก/อนุมัติแลกเวร */}
          <RosterEditor
            key={`${start}-${Date.now()}`}
            rows={rows.map((r, k) => {
              const p = copyOf(r.id, r.pair);
              const x = emps[k];
              return {
                id: r.id,
                name: r.name,
                sub: r.sub,
                home: r.home,
                branch: r.branch,
                pos: r.pos,
                scope: `${r.pair ? "pair" : x.e.departmentId}-${r.branch}`,
                ...(r.top ? { top: r.top } : {}),
                ...(r.lead ? { lead: true } : {}),
                ...(r.pair ? { pair: true } : {}),
                ...(x.planning && !r.pair && x.e.attendanceMode === "roster" ? { dk: x.simple ? ("simple" as const) : ("full" as const) } : {}),
                cells: r.cells.map((c, i) => ({ v: c.value, r: c.regular?.id ?? null, ...(c.off ? { o: c.off } : {}), ...(p?.[i] ? { p: p[i], ...(copyWard(r.id, r.pair, i) ? { pw: copyWard(r.id, r.pair, i) } : {}) } : {}), ...(c.ward ? { w: c.ward } : {}), ...(c.leave ? { l: c.leave.name, ...(c.leave.full ? {} : { lh: true as const }) } : {}), ...(c.other ? { x: shiftShort(c.other) } : {}) })),
              };
            })}
            dates={dates}
            today={today}
            holidays={Object.fromEntries(holiday)}
            shifts={allShifts.map((s) => ({ id: s.id, label: shiftShort(s), time: `${s.startTime}–${s.endTime}`, tone: shiftTone(s), h: shiftHalves(s) }))}
            wards={wardOn ? wards : []}
            branchNames={branchName}
            wardsHref={wardsHref}
            back={`/roster${q(cyc.ym, sp.view ? `&view=${sp.view}` : "")}`}
          />
        </>
      )}
      </PeopleProvider>
    </>
  );
}
