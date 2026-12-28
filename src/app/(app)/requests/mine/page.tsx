import Link from "next/link";
import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { leaveTypes, requests } from "@/db/schema";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { Card, DesktopOnly, Flash, MobileCard, MobileList, Table } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { bkkDateStr, fmtDateTime } from "@/lib/time";
import { holidayBalance, PH_CODE } from "@/lib/holiday-entitlement";
import { employeeView } from "@/lib/employee-view";
import { getSettings } from "@/lib/payroll-run";
import { cancelRequest } from "../actions";
import { TrialTag } from "@/components/trial";
import { countsReal } from "@/lib/trial";
import { approversOf, namesOf, stageOf } from "@/lib/approval";
import { ApprovalTrail, RequestSummary, StatusBadge, TypeBadge } from "../request-detail";

export const metadata = { title: "คำขอของฉัน" };

const NEW = [
  { type: "leave", label: "ยื่นลา", sub: "ลาป่วย ลากิจ ลาพักร้อน", icon: "calendar" },
  { type: "ot", label: "ขอ OT", sub: "ทำเกินเวลา หรือมาวันหยุด", icon: "clock" },
  { type: "time_correction", label: "ขอแก้เวลา", sub: "ลืมสแกน หรือเวลาไม่ถูก", icon: "pencil" },
];

export default async function MyRequests({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  if (!u.employeeId) return <p className="text-stone-500">บัญชีนี้ไม่ได้ผูกกับพนักงาน</p>;
  const year = bkkDateStr().slice(0, 4);

  const [rows, allBalance, hb, settings] = await Promise.all([
    db
      .select({ r: requests, leaveName: leaveTypes.name })
      .from(requests)
      .leftJoin(leaveTypes, eq(requests.leaveTypeId, leaveTypes.id))
      .where(eq(requests.employeeId, u.employeeId))
      .orderBy(desc(requests.createdAt))
      .limit(100),
    db
      .select({
        id: leaveTypes.id,
        name: leaveTypes.name,
        code: leaveTypes.code,
        quota: leaveTypes.daysPerYear,
        used: sql<string>`coalesce(sum(${requests.days}) filter (where ${requests.status} = 'approved'), 0)`,
        pending: sql<string>`coalesce(sum(${requests.days}) filter (where ${requests.status} = 'pending'), 0)`,
      })
      .from(leaveTypes)
      .leftJoin(
        requests,
        and(
          eq(requests.leaveTypeId, leaveTypes.id),
          eq(requests.employeeId, u.employeeId),
          inArray(requests.status, ["approved", "pending"]),
          gte(requests.startDate, `${year}-01-01`),
          lte(requests.startDate, `${year}-12-31`),
          countsReal,
        ),
      )
      .groupBy(leaveTypes.id)
      .orderBy(leaveTypes.id),
    holidayBalance(u.employeeId, Number(year)),
    getSettings(),
  ]);
  const view = employeeView(settings);
  // วันหยุดนักขัตฤกษ์แบบเลือกวันเอง: แสดงเฉพาะคนที่ได้สิทธิ์ตามจำนวน · สิทธิ์ตามที่ HR ตั้งให้คน/แผนก
  const balance = allBalance
    .filter((b) => b.code !== PH_CODE || (hb?.mode === "quota" && hb.quota > 0))
    // ลาคลอด: แสดงเฉพาะคนที่ใช้หรือยื่นไว้ (ยังเลือกได้ตอนยื่นลา)
    .filter((b) => view.maternity || b.code !== "ML" || Number(b.used) > 0 || Number(b.pending) > 0)
    .map((b) => (b.code === PH_CODE ? { ...b, quota: hb?.quota ?? 0 } : b));

  // ตอนนี้รอใคร: หัวหน้าของฉัน (รายคน/หัวหน้าแผนก) + ชื่อคนที่อนุมัติไปแล้ว
  const { headId, actingId } = await approversOf(u.employeeId, true);
  const names = await namesOf({
    employees: [headId, actingId],
    users: rows.flatMap(({ r }) => [r.headApprovedBy, r.decidedBy]),
  });
  // หัวหน้าลาอยู่และตั้งคนอนุมัติแทน → แสดงทั้งสองชื่อ
  const headName = headId ? (names.employee.get(headId) ?? "") + (actingId ? ` หรือ ${names.employee.get(actingId)} (แทน)` : "") || null : null;

  return (
    <>
      <Flash ok={sp.ok} error={sp.error} />
      {/* ยื่นคำขอใหม่: เรื่องหลักของหน้านี้ อยู่บนสุด */}
      <nav aria-label="ยื่นคำขอใหม่" className="mb-5 grid gap-3 sm:grid-cols-3">
        {NEW.map((n) => (
          <Link
            key={n.type}
            href={`/requests/new?type=${n.type}`}
            className="group flex min-h-16 items-center gap-3.5 rounded-3xl bg-gradient-to-br from-brand-600 to-brand-800 p-3 sm:min-h-20 sm:p-4 text-white shadow-card transition hover:from-brand-700 hover:to-brand-900 focus-visible:ring-4 focus-visible:ring-brand-200 focus-visible:outline-none active:scale-[.99]"
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-white/15">
              <Icon name={n.icon} className="size-6" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg leading-tight font-semibold">{n.label}</span>
              <span className="mt-0.5 block text-sm text-white/85">{n.sub}</span>
            </span>
            <Icon name="chevronRight" className="size-5 text-white/70 transition group-hover:translate-x-0.5" />
          </Link>
        ))}
      </nav>
      {view.leaveBalance && (
        <Card title={`สิทธิ์การลาปี ${Number(year) + 543}`} className="mb-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {balance.map((b) => (
              <div key={b.id} className="rounded-lg bg-stone-50 p-3">
                <div className="text-sm text-stone-500">{b.name}</div>
                <div className="text-lg font-semibold">
                  {b.quota && Number(b.used) >= b.quota ? (
                    // ใช้ครบหรือเกิน: ไม่แสดงเลขติดลบ
                    <>
                      ใช้ครบแล้ว
                      <span className="block text-sm font-normal text-stone-500">
                        สิทธิ์ {b.quota} วัน{" "}
                        {Number(b.used) > b.quota && <span className="whitespace-nowrap">ใช้เกิน {Number(b.used) - b.quota} วัน</span>}
                      </span>
                    </>
                  ) : b.quota ? (
                    <>
                      <span className="text-sm font-normal">เหลือ</span> {b.quota - Number(b.used)} <span className="text-sm font-normal whitespace-nowrap text-stone-500">จาก {b.quota} วัน</span>
                    </>
                  ) : (
                    <>
                      <span className="text-sm font-normal">ใช้ไป</span> {Number(b.used)} <span className="text-sm font-normal">วัน</span>
                    </>
                  )}
                </div>
                {Number(b.pending) > 0 && <div className="text-xs text-amber-600">รออนุมัติ {Number(b.pending)} วัน</div>}
              </div>
            ))}
          </div>
        </Card>
      )}
      <h2 className="mb-2.5 font-semibold text-brand-900">คำขอที่ส่งไปแล้ว</h2>
      <MobileList empty={!rows.length && "ยังไม่มีคำขอ — กดปุ่มด้านบนเพื่อเริ่ม"}>
        {rows.map(({ r, leaveName }) => (
          <MobileCard key={r.id}>
            <div className="flex items-center justify-between gap-2">
              <TypeBadge type={r.type} />
              <span className="flex flex-wrap justify-end gap-1">
                <TrialTag r={r} />
                <StatusBadge r={r} stage={stageOf(r, headId)} />
              </span>
            </div>
            <div className="mt-2 text-[15px] text-brand-900">
              <RequestSummary r={r} leaveName={leaveName} hideRate />
            </div>
            <ApprovalTrail r={r} headName={headName} userName={names.user} />
            {r.reason && <div className="mt-1 text-sm text-stone-500">“{r.reason}”</div>}
            {r.decisionNote && <div className="mt-1 text-sm text-stone-500">หมายเหตุผู้อนุมัติ: {r.decisionNote}</div>}
            <div className="mt-2 flex items-center justify-between text-xs text-stone-400">
              <span>ยื่นเมื่อ {fmtDateTime(r.createdAt)}</span>
              {r.status === "pending" && (
                <form action={cancelRequest}>
                  <input type="hidden" name="id" value={r.id} />
                  <SubmitButton variant="ghost" confirm="ยกเลิกคำขอนี้? คำขอจะถูกถอนออก ผู้อนุมัติจะไม่เห็นอีก">
                    ยกเลิกคำขอ
                  </SubmitButton>
                </form>
              )}
            </div>
          </MobileCard>
        ))}
      </MobileList>
      <DesktopOnly>
        <Table head={["ยื่นเมื่อ", "ประเภท", "รายละเอียด", "เหตุผล", "สถานะ", ""]} empty={!rows.length && "ยังไม่มีคำขอ — กดปุ่มด้านบนเพื่อเริ่ม"}>
          {rows.map(({ r, leaveName }) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap text-stone-500">{fmtDateTime(r.createdAt)}</td>
              <td>
                <TypeBadge type={r.type} />
              </td>
              <td>
                <RequestSummary r={r} leaveName={leaveName} hideRate />
              </td>
              <td className="max-w-56 truncate text-stone-500">{r.reason}</td>
              <td>
                <StatusBadge r={r} stage={stageOf(r, headId)} /> <TrialTag r={r} />
                <ApprovalTrail r={r} headName={headName} userName={names.user} />
                {r.decisionNote && <div className="text-xs text-stone-400">{r.decisionNote}</div>}
              </td>
              <td>
                {r.status === "pending" && (
                  <form action={cancelRequest}>
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton variant="ghost" confirm="ยกเลิกคำขอนี้? คำขอจะถูกถอนออก ผู้อนุมัติจะไม่เห็นอีก">
                      ยกเลิกคำขอ
                    </SubmitButton>
                  </form>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </DesktopOnly>
    </>
  );
}
