import { asc } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { branches } from "@/db/schema";
import { DateRangeNav, FilterBar, FilterSelect } from "@/components/filter-bar";
import { DesktopOnly, MobileCard, MobileList, Stat, Table } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { loadAttendance } from "@/lib/attendance-data";
import { parseRange } from "@/lib/range";
import { visibleEmployeeIds } from "@/lib/scope";
import { bkkTimeStr } from "@/lib/time";
import { fullName } from "@/lib/util";
import { RangeSummary } from "../range-summary";
import { DayStatusBadge } from "../status-badge";

export const metadata = { title: "สรุปการลงเวลา" };

const hm = (min: number) => (min ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}` : "-");

export default async function BoardPage({ searchParams }: { searchParams: Promise<{ date?: string; from?: string; to?: string; branch?: string }> }) {
  const u = await requireRole("admin", "hr", "manager");
  const sp = await searchParams;
  const r = parseRange(sp);
  const [ids, br] = await Promise.all([visibleEmployeeIds(u), db.select().from(branches).orderBy(asc(branches.code))]);
  let rows = await loadAttendance({ start: r.from, end: r.to, employeeIds: ids });
  // หัวหน้า: ตัวเลือกสาขามีเฉพาะสาขาที่มีคนให้ดู (สาขาเดียว = ไม่ต้องแสดงตัวเลือก)
  const mine = new Set(rows.map((x) => x.employee.branchId));
  const brOptions = br.filter((b) => b.active && (ids === undefined || mine.has(b.id)));
  if (sp.branch) rows = rows.filter((x) => x.employee.branchId === Number(sp.branch));
  const branchName = new Map(br.map((b) => [b.id, b.name]));

  return (
    <>
      <FilterBar>
        <DateRangeNav
          from={r.from}
          to={r.to}
          today={r.today}
          prev={r.prev}
          next={r.next}
          label={r.label}
          sublabel={r.single ? (r.from === r.today ? "วันนี้" : undefined) : `${r.days} วัน`}
        />
        {(ids === undefined || brOptions.length > 1) && (
          <FilterSelect
            param="branch"
            value={sp.branch ?? ""}
            label="สาขา"
            options={brOptions.map((b) => ({ value: b.id, label: b.name }))}
            className="min-w-44 flex-1 sm:flex-none"
          />
        )}
        <span className="ml-auto hidden px-3 text-sm text-stone-500 md:inline">{rows.length} คน</span>
      </FilterBar>

      {r.single ? <SingleDay rows={rows} date={r.from} branchName={branchName} /> : <RangeSummary rows={rows} from={r.from} branchName={branchName} />}
    </>
  );
}

type Rows = Awaited<ReturnType<typeof loadAttendance>>;

function SingleDay({ rows, date, branchName }: { rows: Rows; date: string; branchName: Map<number, string> }) {
  const count = (s: string[]) => rows.filter((x) => s.includes(x.days[0]?.status)).length;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="มาทำงาน" value={count(["present", "late", "incomplete"])} tone="good" />
        <Stat label="มาสาย" value={count(["late"])} tone="warn" />
        <Stat label="ขาด / ยังไม่มา" value={count(["absent", "future"])} tone="bad" />
        <Stat label="ลา" value={count(["leave"])} />
        <Stat label="วันหยุด" value={count(["off", "holiday"])} />
      </div>

      <MobileList empty={!rows.length}>
        {rows.map(({ employee: e, days: [d] }) => (
          <MobileCard key={e.id} href={`/attendance/me?employee=${e.id}&month=${date.slice(0, 7)}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-semibold text-brand-900">{fullName(e)}</div>
                <div className="text-sm text-stone-500">{e.branchId ? branchName.get(e.branchId) : "-"}</div>
              </div>
              {d && <DayStatusBadge d={d} />}
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 rounded-xl bg-brand-50 p-2 text-center text-sm">
              <div>
                <div className="text-xs text-stone-500">เข้า</div>
                <div className="font-semibold tabular-nums">{d?.firstIn ? bkkTimeStr(d.firstIn) : "-"}</div>
              </div>
              <div>
                <div className="text-xs text-stone-500">ออก</div>
                <div className="font-semibold tabular-nums">{d?.lastOut ? bkkTimeStr(d.lastOut) : "-"}</div>
              </div>
              <div>
                <div className="text-xs text-stone-500">ชั่วโมง</div>
                <div className="font-semibold tabular-nums">{hm(d?.workedMinutes ?? 0)}</div>
              </div>
            </div>
          </MobileCard>
        ))}
      </MobileList>
      <DesktopOnly>
        <Table head={["รหัส", "พนักงาน", "สาขา", "กะ", "เข้า", "ออก", "ชั่วโมงงาน", "สถานะ"]} empty={!rows.length}>
          {rows.map(({ employee: e, mode, days: [d] }) => (
            <tr key={e.id} data-href={`/attendance/me?employee=${e.id}&month=${date.slice(0, 7)}`}>
              <td>{e.code}</td>
              <td>
                <Link href={`/attendance/me?employee=${e.id}&month=${date.slice(0, 7)}`} className="text-brand-600">
                  {fullName(e)}
                </Link>
              </td>
              <td>{e.branchId ? branchName.get(e.branchId) : "-"}</td>
              <td className="text-xs text-stone-500">
                {mode === "exempt" ? "ไม่ต้องลงเวลา" : d?.shift ? `${d.shift.code ? `${d.shift.code} ` : ""}${d.shift.startTime}-${d.shift.endTime}` : "หยุด"}
              </td>
              <td className="tabular-nums">{d?.firstIn ? bkkTimeStr(d.firstIn) : "-"}</td>
              <td className="tabular-nums">{d?.lastOut ? bkkTimeStr(d.lastOut) : "-"}</td>
              <td>{hm(d?.workedMinutes ?? 0)}</td>
              <td>{d && <DayStatusBadge d={d} />}</td>
            </tr>
          ))}
        </Table>
      </DesktopOnly>
    </>
  );
}
