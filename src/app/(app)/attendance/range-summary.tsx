import Link from "next/link";
import { Badge, DesktopOnly, MobileCard, MobileList, Table } from "@/components/ui";
import { totals } from "@/lib/attendance";
import type { loadAttendance } from "@/lib/attendance-data";
import { cn, fullName } from "@/lib/util";
import { AttendanceBar, AttendanceBarLegend, Frac } from "./summary-bar";

type Rows = Awaited<ReturnType<typeof loadAttendance>>;
const hm = (min: number) => (min ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}` : "-");

/** สรุปทั้งช่วง: รายคน แสดงเป็นสัดส่วนของวันทำงานทั้งหมด เช่น มา 20/26 · สาย 2/26 · ขาด 4/26 */
export function RangeSummary({ rows, from, branchName }: { rows: Rows; from: string; branchName: Map<number, string> }) {
  const list = rows
    .map((x) => {
      const t = totals(x.days);
      const minutes = x.days.reduce((s, d) => s + d.workedMinutes, 0);
      const exempt = x.mode === "exempt";
      // อัตรามา = มา ÷ วันที่ถึงแล้วและนับแล้ว (มา + ขาด) — ไม่เอาวันที่ยังไม่ถึงมาหาร
      const rate = !exempt && t.worked + t.absent ? Math.round((t.worked / (t.worked + t.absent)) * 100) : null;
      return { ...x, t, minutes, rate, exempt };
    })
    // คนที่ขาดมากขึ้นก่อน แล้วสายมาก แล้วคนที่ไม่ต้องลงเวลาไว้ท้าย
    .sort((a, b) => Number(a.exempt) - Number(b.exempt) || b.t.absent - a.t.absent || b.t.lateCount - a.t.lateCount);
  const month = from.slice(0, 7);
  const rateTone = (p: number | null) => (p == null ? "gray" : p >= 95 ? "green" : p >= 80 ? "amber" : "red");
  const href = (id: number) => `/attendance/me?employee=${id}&month=${month}`;

  return (
    <>
      <AttendanceBarLegend className="mb-3 px-1" />

      <MobileList empty={!list.length}>
        {list.map(({ employee: e, t, rate, exempt }) => (
          <MobileCard key={e.id} href={href(e.id)}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-semibold text-brand-900">{fullName(e)}</div>
                <div className="text-sm text-stone-500">{e.branchId ? branchName.get(e.branchId) : "-"}</div>
              </div>
              {exempt ? <Badge tone="blue">ไม่ต้องลงเวลา</Badge> : <Badge tone={rateTone(rate)}>{rate == null ? "ยังไม่มีวันที่นับ" : `มา ${rate}%`}</Badge>}
            </div>
            {!exempt && (
              <>
                <AttendanceBar t={t} className="mt-2.5" />
                <div className="mt-2 grid grid-cols-4 gap-2 rounded-xl bg-brand-50 p-2 text-center text-sm">
                  {(
                    [
                      ["มา", t.worked, "text-emerald-700"],
                      ["สาย", t.lateCount, "text-amber-700"],
                      ["ขาด", t.absent, "text-rose-700"],
                      ["ลา", t.paidLeave + t.unpaidLeave, "text-sky-700"],
                    ] as const
                  ).map(([k, n, tone]) => (
                    <div key={k}>
                      <div className="text-xs text-stone-500">{k}</div>
                      <Frac n={n} d={t.scheduled} className={cn("font-semibold", n ? tone : "text-stone-500")} />
                    </div>
                  ))}
                </div>
              </>
            )}
          </MobileCard>
        ))}
      </MobileList>
      <DesktopOnly>
        <Table head={["รหัส", "พนักงาน", "สาขา", "วันทำงาน", "มาแล้ว", "สาย", "ขาด", "ลา", "ภาพรวม", "อัตรามา"]} empty={!list.length}>
          {list.map(({ employee: e, t, minutes, rate, exempt }) => (
            <tr key={e.id} data-href={href(e.id)}>
              <td>{e.code}</td>
              <td>
                <Link href={href(e.id)} className="text-brand-600">
                  {fullName(e)}
                </Link>
              </td>
              <td>{e.branchId ? branchName.get(e.branchId) : "-"}</td>
              {exempt ? (
                <td colSpan={7} className="text-stone-500">
                  ไม่ต้องลงเวลา (ไม่นับขาดงานและมาสาย)
                </td>
              ) : (
                <>
                  <td className="tabular-nums">{t.scheduled} วัน</td>
                  <td>
                    <Frac n={t.worked} d={t.scheduled} className="font-medium text-emerald-700" />
                  </td>
                  <td title={t.lateMinutes ? `รวม ${t.lateMinutes} นาที` : undefined}>
                    <Frac n={t.lateCount} d={t.scheduled} className={t.lateCount ? "font-medium text-amber-700" : "text-stone-400"} />
                  </td>
                  <td>
                    <Frac n={t.absent} d={t.scheduled} className={t.absent ? "font-medium text-rose-700" : "text-stone-400"} />
                  </td>
                  <td>
                    <Frac n={t.paidLeave + t.unpaidLeave} d={t.scheduled} className={t.paidLeave + t.unpaidLeave ? "font-medium text-sky-700" : "text-stone-400"} />
                  </td>
                  <td className="w-40" title={`ชั่วโมงงานรวม ${hm(minutes)}`}>
                    <AttendanceBar t={t} />
                  </td>
                  <td>
                    <Badge tone={rateTone(rate)}>{rate == null ? "-" : `${rate}%`}</Badge>
                  </td>
                </>
              )}
            </tr>
          ))}
        </Table>
      </DesktopOnly>
    </>
  );
}
