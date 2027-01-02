import { eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { attendancePhotos, branches, employees } from "@/db/schema";
import { Icon } from "@/components/icons";
import { Card } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { exemptToday, loadPunchView, offsiteAfterFirst, punchRounds } from "@/lib/punch";
import { bkkTimeStr, fmtDate, fmtDateTime } from "@/lib/time";
import { cn } from "@/lib/util";
import { CheckinClient } from "./checkin-client";

export const metadata = { title: "ลงเวลาเข้า-ออก" };

export default async function CheckinPage({ searchParams }: { searchParams: Promise<{ scan?: string }> }) {
  const user = await requireUser();
  const { scan } = await searchParams;
  if (!user.employeeId) redirect("/?error=" + encodeURIComponent("บัญชีนี้ไม่ได้ผูกกับพนักงาน จึงลงเวลาไม่ได้"));
  const employeeId = user.employeeId;
  const [view, br, [emp], exempt] = await Promise.all([
    loadPunchView(employeeId),
    db
      .select({ id: branches.id, name: branches.name, latitude: branches.latitude, longitude: branches.longitude, radiusM: branches.radiusM })
      .from(branches)
      .where(eq(branches.active, true)),
    db.select({ allowRemoteCheckin: employees.allowRemoteCheckin, departmentId: employees.departmentId, firstName: employees.firstName, nickname: employees.nickname }).from(employees).where(eq(employees.id, employeeId)),
    exemptToday(employeeId),
  ]);
  const { open, run, logs, rounds, firstIn, lastOut, pending, upcoming, state, dayStart, now } = view;
  const next = open ? "out" : "in";
  const t = (d: Date | null) => (d ? bkkTimeStr(d) : null);
  const doneToday =
    state === "done" && firstIn && lastOut
      ? {
          in: bkkTimeStr(firstIn.punchedAt),
          out: bkkTimeStr(lastOut.punchedAt),
          rounds: punchRounds(rounds).map((x) => ({ in: t(x.in), out: t(x.out), offsite: x.offsite })),
        }
      : null;
  // รายการที่มีรูปสแกนหน้า (แสดงว่า "สแกนหน้า" แทน "สแกนนิ้ว")
  const withPhoto = new Set(
    logs.length ? (await db.select({ id: attendancePhotos.logId }).from(attendancePhotos).where(inArray(attendancePhotos.logId, logs.map((l) => l.id)))).map((r) => r.id) : [],
  );

  return (
    <div className="space-y-5">
      {exempt && (
        <div className="mx-auto flex max-w-md items-start gap-3 rounded-3xl bg-sky-50 p-4 text-sky-900 ring-1 ring-sky-200">
          <Icon name="info" className="mt-0.5 size-5 shrink-0 text-sky-600" />
          <div className="text-sm">
            <p className="font-semibold">วันนี้ไม่ต้องลงเวลา · {exempt.reason}</p>
            <p className="mt-0.5 text-sky-800">
              ฝ่ายบุคคลตั้งไว้{exempt.endDate ? ` ถึง ${fmtDate(exempt.endDate)}` : " (ไม่มีกำหนด)"} · นับเป็นมาทำงานให้อัตโนมัติ ถ้าจะสแกนก็สแกนได้ทุกที่
            </p>
          </div>
        </div>
      )}
      {open && run && run.count > 1 && (
        <section className="mx-auto max-w-md rounded-3xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
          <h2 className="font-semibold">กำลังปฏิบัติงานต่อเนื่อง · {run.count} เวร</h2>
          <p className="text-sm">สแกนเข้า {fmtDateTime(open.punchedAt)}</p>
          <p className="text-sm">สิ้นสุดเวร {fmtDateTime(run.end)} · รวมตามตาราง {Math.floor(run.minutes / 60)} ชม.{run.minutes % 60 ? ` ${run.minutes % 60} นาที` : ""}</p>
          <p className="mt-1 text-sm">สแกนออกครั้งเดียวเมื่อจบเวรสุดท้าย</p>
        </section>
      )}
      {pending && !exempt && (
        <section className="mx-auto max-w-md rounded-3xl border border-brand-200 bg-white p-4 shadow-card">
          <h2 className="font-semibold">ยังไม่ได้สแกนเข้าเวร {pending.code} {pending.startTime}–{pending.endTime}</h2>
          <p className="text-sm text-brand-700">เริ่ม {fmtDateTime(pending.start)} · สิ้นสุด {fmtDateTime(pending.end)}</p>
          {logs.some((l) => l.type === "out" && l.punchedAt < pending.from) && (
            <p className="mt-1 text-sm text-stone-600">เวลาออกก่อนหน้านี้เป็นของรอบก่อน สแกนเข้าเวรนี้ได้เลย</p>
          )}
          {now >= pending.start && (
            <Link className="mt-2 inline-block text-sm font-medium text-brand-700 underline" href={`/requests/new?type=time_correction&kind=in&date=${pending.date}`}>
              เริ่มงานไปแล้วแต่ไม่ได้สแกน? ขอแก้เวลาเข้า
            </Link>
          )}
        </section>
      )}
      {state === "done" && upcoming && !exempt && (
        <p className="mx-auto max-w-md text-center text-sm text-brand-700">
          เวรถัดไป {upcoming.code} เริ่ม {fmtDateTime(upcoming.start)} · สแกนเข้าได้ตั้งแต่ {fmtDateTime(upcoming.from)}
        </p>
      )}
      <CheckinClient
        key={view.windowKey}
        autoScan={scan === "1"}
        firstName={emp?.nickname || emp?.firstName || user.displayName}
        branches={br}
        allowRemote={(emp?.allowRemoteCheckin ?? false) || !!exempt}
        offsite={emp && !emp.allowRemoteCheckin && !exempt ? await offsiteAfterFirst(employeeId, emp.departmentId) : "off"}
        next={next}
        inAt={open ? bkkTimeStr(open.punchedAt) : null}
        inAtMs={open ? +open.punchedAt : null}
        doneToday={doneToday}
      />
      <Card title={open && open.punchedAt < dayStart ? "การลงเวลาในเวรนี้" : "การลงเวลาวันนี้"} className="mx-auto max-w-md">
        {logs.length === 0 ? (
          <p className="text-sm text-stone-500">ยังไม่มีการลงเวลา</p>
        ) : (
          <ol className="relative space-y-4 pl-1">
            {logs.map((l, i) => (
              <li key={l.id} className="relative flex items-center gap-3">
                {i < logs.length - 1 && <span className="absolute top-8 left-[15px] h-[calc(100%-8px)] w-px bg-brand-200" aria-hidden />}
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", l.type === "in" ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600")}>
                  <Icon name={l.type === "in" ? "logIn" : "logOut"} className="size-4" />
                </span>
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block text-[15px] font-medium text-brand-900">{l.type === "in" ? "เข้างาน" : "ออกงาน"}{l.punchedAt < dayStart && ` · ${fmtDate(l.punchedAt)}`}</span>
                  <span className="block text-xs text-stone-500">
                    {l.method === "biometric" ? (l.note ?? (withPhoto.has(l.id) ? "สแกนหน้า" : "สแกนนิ้ว")) : l.method === "correction" ? "แก้ไขเวลา" : "HR บันทึก"}
                  </span>
                </span>
                <span className="text-lg font-semibold text-brand-900 tabular-nums">{bkkTimeStr(l.punchedAt)}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
