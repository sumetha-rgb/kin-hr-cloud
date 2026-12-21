import { and, eq, gte, lte } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { employees, holidays, positions } from "@/db/schema";
import { FilterBar, StepNav } from "@/components/filter-bar";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Flash, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { dayOffDeadlineInfo, dayOffQuota, dayOffTeam, loadDayOffs, maxOffPerDay } from "@/lib/dayoff";
import { effectiveMode, rosterCycle } from "@/lib/roster";
import { bkkDateStr, eachDate, fmtDate, fmtMonth } from "@/lib/time";
import { saveDayOff } from "../actions";
import { DayOffPicker, type OtherOff } from "./dayoff-picker";

export const metadata = { title: "ขอวันหยุดล่วงหน้า" };

/** พนักงานเลือกวันหยุดของรอบเวร (ดำ/เทา) แล้วส่งให้หัวหน้าอนุมัติ — ค่าเริ่มต้นคือรอบถัดไป */
export default async function DayOffPage({ searchParams }: { searchParams: Promise<{ ym?: string; ok?: string; error?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  if (!u.employeeId) return <p className="text-stone-500">บัญชีนี้ไม่ได้ผูกกับพนักงาน</p>;
  const today = bkkDateStr();
  const current = rosterCycle(today);
  const cyc = rosterCycle(today, sp.ym ?? current.next);
  const dates = eachDate(cyc.start, cyc.end);

  const [[row], hol] = await Promise.all([
    db
      .select({ e: employees, noClock: positions.noClock })
      .from(employees)
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .where(eq(employees.id, u.employeeId)),
    db
      .select()
      .from(holidays)
      .where(and(gte(holidays.date, cyc.start), lte(holidays.date, cyc.end))),
  ]);
  const me = row.e;
  if (effectiveMode(me, row.noClock) !== "roster")
    return (
      <>
        <PageHeader title="ขอวันหยุดล่วงหน้า" />
        <p className="text-stone-500">คุณทำงานตามกะประจำ จึงไม่ต้องขอวันหยุดผ่านตารางเวร (ถ้าจะลา ยื่นที่เมนูลา)</p>
      </>
    );

  const team = await dayOffTeam(me);
  if (!team.planning)
    return (
      <>
        <PageHeader title="ขอวันหยุดล่วงหน้า" />
        <p className="text-stone-500">แผนก{team.deptName ? ` ${team.deptName}` : "ของคุณ"} ไม่ได้ใช้การขอวันหยุดดำ/เทา หัวหน้าเป็นคนจัดวันหยุดให้ ถ้าต้องการหยุดวันไหน แจ้งหัวหน้า หรือยื่นขอแลกเวรกับเพื่อน</p>
      </>
    );
  const rows = await loadDayOffs(
    cyc.start,
    cyc.end,
    team.members.map((m) => m.id),
  );
  const nameOf = new Map(team.members.map((m) => [m.id, m.name]));
  const mine = rows.filter((r) => r.employeeId === me.id);
  const others: Record<string, OtherOff[]> = {};
  for (const r of rows)
    if (r.employeeId !== me.id && r.status !== "rejected") (others[r.date] ??= []).push({ name: nameOf.get(r.employeeId) ?? "", kind: r.kind, approved: r.status === "approved" });
  for (const list of Object.values(others)) list.sort((x, y) => (x.kind === y.kind ? x.name.localeCompare(y.name, "th") : x.kind === "must" ? -1 : 1));
  const quota = dayOffQuota(me);
  const maxOff = maxOffPerDay(team.members.length, team.minOnDuty);
  const status = mine.some((r) => r.status === "approved") ? "approved" : mine.some((r) => r.status === "rejected") ? "rejected" : mine.length ? "pending" : "none";
  const note = mine.find((r) => r.note)?.note;
  const dl = dayOffDeadlineInfo(cyc.start, team.cutoffDay, today);
  const closed = cyc.end < today || !!dl?.closed;
  const locked = status === "approved" || closed;
  const initial = Object.fromEntries(mine.filter((r) => r.status !== "rejected" || status === "rejected").map((r) => [r.date, r.kind]));

  return (
    <>
      <PageHeader title="ขอวันหยุดล่วงหน้า" subtitle="เลือกวันหยุดของรอบเวร แล้วส่งให้หัวหน้าอนุมัติ ก่อนหัวหน้าจัดตารางเวร" />
      <p className="-mt-3 mb-4 text-sm">
        <Link href="/roster/me" className="inline-flex items-center gap-1 font-medium text-brand-700 underline-offset-4 hover:underline">
          <Icon name="chevronLeft" className="size-4" /> กลับไปตารางเวร
        </Link>
      </p>
      <Flash ok={sp.ok} error={sp.error} />

      <FilterBar>
        <StepNav
          prev={`?ym=${cyc.prev}`}
          next={`?ym=${cyc.next}`}
          label={
            <span className="block leading-tight">
              รอบเวร {fmtMonth(cyc.year, cyc.month)}
              <span className="block text-xs font-normal text-stone-500">
                {fmtDate(cyc.start)} – {fmtDate(cyc.end)}
              </span>
            </span>
          }
        />
        <span className="flex items-center gap-2 px-2 text-sm">
          {status === "approved" && <Badge tone="green">หัวหน้าอนุมัติแล้ว</Badge>}
          {status === "pending" && <Badge tone="blue">รอหัวหน้าอนุมัติ</Badge>}
          {status === "rejected" && <Badge tone="red">ส่งกลับให้แก้</Badge>}
          {status === "none" && <Badge tone="gray">ยังไม่ได้ส่ง</Badge>}
        </span>
      </FilterBar>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <form action={saveDayOff} key={`${cyc.ym}-${mine.length}-${status}`}>
          <input type="hidden" name="ym" value={cyc.ym} />
          {status === "rejected" && note && <p className="mb-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800">หัวหน้าส่งกลับให้แก้: {note}</p>}
          {status === "approved" && <p className="mb-3 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">อนุมัติแล้ว ถ้าต้องการเปลี่ยน ติดต่อหัวหน้า หรือยื่นขอแลกเวรกับเพื่อน</p>}
          {dl && status !== "approved" && cyc.end >= today && (
            <p className="mb-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
              {dl.closed
                ? `ปิดรับขอวันหยุดรอบนี้แล้ว (ปิดรับวันที่ ${fmtDate(dl.date)}) — ถ้าต้องการหยุด ติดต่อหัวหน้า`
                : `หัวหน้าปิดรับขอวันหยุดรอบนี้วันที่ ${fmtDate(dl.date)}${dl.days === 0 ? " (วันนี้วันสุดท้าย)" : ` (อีก ${dl.days} วัน)`}`}
            </p>
          )}
          {cyc.end < today && <p className="mb-3 rounded-2xl bg-stone-100 px-4 py-3 text-sm text-stone-600">รอบนี้ผ่านไปแล้ว</p>}
          <DayOffPicker dates={dates} today={today} holidays={Object.fromEntries(hol.map((h) => [h.date, h.name]))} initial={initial} quota={quota} others={others} maxOff={maxOff} locked={locked} simple={team.simple} />
          {!locked && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <SubmitButton>{status === "none" ? "ส่งให้หัวหน้าอนุมัติ" : "บันทึกและส่งใหม่"}</SubmitButton>
              <span className="text-xs text-stone-500">แก้ได้จนกว่าหัวหน้าจะอนุมัติ</span>
            </div>
          )}
        </form>

        <aside className="space-y-3 rounded-3xl border border-brand-200/80 bg-white p-4 text-sm text-stone-700 shadow-card sm:p-5">
          <p className="font-semibold text-brand-900">กติกา</p>
          {team.simple ? (
            <p>
              แตะวันที่อยากหยุดในรอบเวรถัดไป แล้วส่งให้หัวหน้าอนุมัติ อนุมัติแล้ววันนั้นเป็นวันหยุดในตารางเวรให้เอง · คุณเป็น <b>{quota.label}</b> ขอได้ไม่เกิน{" "}
              <b>{quota.must + quota.prefer} วัน</b>ต่อรอบ
            </p>
          ) : (
            <>
              <p className="flex gap-2">
                <span className="mt-0.5 size-4 shrink-0 rounded bg-stone-900" />
                <span>
                  <b>ดำ</b> = ต้องการหยุดจริง ได้หยุดแน่นอน
                </span>
              </p>
              <p className="flex gap-2">
                <span className="mt-0.5 size-4 shrink-0 rounded bg-stone-400" />
                <span>
                  <b>เทา</b> = อยากหยุด ถ้าคนไม่พอ หัวหน้าอาจสลับให้มาทำงาน
                </span>
              </p>
              <p>
                คุณเป็น <b>{quota.label}</b> เลือกได้ <b>{quota.must + quota.prefer} วัน</b> (ดำ {quota.must} · เทา {quota.prefer})
              </p>
            </>
          )}
          <p>
            อย่าลงวันหยุดตรงกันกับเพื่อน
            {team.minOnDuty != null ? (
              <>
                {" "}
                แผนก {team.deptName} ต้องมีคนอยู่เวรอย่างน้อย <b>{team.minOnDuty} คน</b>ต่อวัน วันที่ขึ้นว่า &quot;เต็ม&quot; เลือกไม่ได้
              </>
            ) : (
              " จุดใต้วันที่คือเพื่อนที่ขอหยุดวันนั้น (1 จุดต่อ 1 คน)"
            )}
          </p>
          <p className="text-xs text-stone-500">หัวหน้าอนุมัติแล้วคุณจะได้รับแจ้งเตือน วันที่ขอหยุดจะแสดงในตารางที่หัวหน้าใช้จัดเวร</p>
        </aside>
      </div>
    </>
  );
}
