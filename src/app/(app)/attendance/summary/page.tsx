import { asc } from "drizzle-orm";
import { db } from "@/db";
import { branches } from "@/db/schema";
import { FilterBar, FilterSelect, StepNav } from "@/components/filter-bar";
import { requireRole } from "@/lib/auth";
import { loadAttendance } from "@/lib/attendance-data";
import { visibleEmployeeIds } from "@/lib/scope";
import { bkkDateStr, fmtMonth, monthRange } from "@/lib/time";
import { RangeSummary } from "../range-summary";

export const metadata = { title: "สรุปการมาทำงานรายเดือน" };

const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/** สรุปการมาทำงานของทุกคนทั้งเดือน: มา / สาย / ขาด / ลา เทียบกับวันทำงานทั้งหมดของแต่ละคน */
export default async function SummaryPage({ searchParams }: { searchParams: Promise<{ month?: string; branch?: string }> }) {
  const u = await requireRole("admin", "hr", "manager");
  const sp = await searchParams;
  const ym = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : bkkDateStr().slice(0, 7);
  const [y, m] = ym.split("-").map(Number);
  const { start, end } = monthRange(y, m);
  const [ids, br] = await Promise.all([visibleEmployeeIds(u), db.select().from(branches).orderBy(asc(branches.code))]);
  let rows = await loadAttendance({ start, end, employeeIds: ids });
  // หัวหน้า: ตัวเลือกสาขามีเฉพาะสาขาที่มีคนให้ดู (สาขาเดียว = ไม่ต้องแสดงตัวเลือก)
  const mine = new Set(rows.map((x) => x.employee.branchId));
  const brOptions = br.filter((b) => b.active && (ids === undefined || mine.has(b.id)));
  if (sp.branch) rows = rows.filter((x) => x.employee.branchId === Number(sp.branch));
  const q = (month: string) => `?month=${month}${sp.branch ? `&branch=${sp.branch}` : ""}`;

  return (
    <>
      <FilterBar>
        <StepNav label={fmtMonth(y, m)} prev={q(shiftMonth(ym, -1))} next={q(shiftMonth(ym, 1))} />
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
      <RangeSummary rows={rows} from={start} branchName={new Map(br.map((b) => [b.id, b.name]))} />
    </>
  );
}
