import { and, asc, desc, eq, gte, lt, ne } from "drizzle-orm";
import { db } from "@/db";
import { attendanceLogs, attendancePhotos, branches, employees, users } from "@/db/schema";
import { DateInput, TimeInput } from "@/components/date-time-input";
import { SubmitButton } from "@/components/submit-button";
import { EmployeePicker } from "@/components/employee-picker";
import { DateRangeNav, FilterBar } from "@/components/filter-bar";
import { Badge, Card, Field, Flash, Input, Select, Table, btn } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { parseRange } from "@/lib/range";
import { addDays, atBkk, bkkDateStr, bkkTimeStr, fmtDate } from "@/lib/time";
import { fullName } from "@/lib/util";
import { addManualPunch } from "../actions";
import { DeletePunchButton, type DeleteImpact } from "./delete-punch";
import { activeStaff } from "@/lib/scope";

export const metadata = { title: "บันทึกการสแกน" };

export default async function LogsPage({ searchParams }: { searchParams: Promise<{ date?: string; from?: string; to?: string; employee?: string; ok?: string; error?: string }> }) {
  await requireRole("admin", "hr");
  const sp = await searchParams;
  const r = parseRange(sp, 62);
  const date = r.to; // ค่าเริ่มต้นของฟอร์ม "HR บันทึกเวลาแทน"
  const [rows, emps] = await Promise.all([
    db
      .select({ l: attendanceLogs, e: employees, branch: branches.name, by: users.username, photo: attendancePhotos.logId })
      .from(attendanceLogs)
      .innerJoin(employees, eq(attendanceLogs.employeeId, employees.id))
      .leftJoin(branches, eq(attendanceLogs.branchId, branches.id))
      .leftJoin(users, eq(attendanceLogs.createdBy, users.id))
      .leftJoin(attendancePhotos, eq(attendancePhotos.logId, attendanceLogs.id))
      .where(
        and(
          gte(attendanceLogs.punchedAt, atBkk(r.from)),
          lt(attendanceLogs.punchedAt, atBkk(addDays(r.to, 1))),
          sp.employee ? eq(attendanceLogs.employeeId, Number(sp.employee)) : undefined,
        ),
      )
      .orderBy(desc(attendanceLogs.punchedAt)),
    db.select().from(employees).where(activeStaff).orderBy(asc(employees.code)),
  ]);
  const empOptions = emps.map((e) => ({ id: e.id, code: e.code, name: fullName(e), nickname: e.nickname }));
  // ผลของการลบแต่ละรายการ: ดูว่าพนักงานคนนั้นวันนั้นจะเหลือเวลาเข้า/ออกอะไรบ้าง
  const dayKey = (l: (typeof rows)[number]["l"]) => `${l.employeeId}|${bkkDateStr(l.punchedAt)}`;
  const byDay = new Map<string, (typeof rows)[number]["l"][]>();
  for (const { l } of rows) byDay.set(dayKey(l), [...(byDay.get(dayKey(l)) ?? []), l]);
  const impactOf = (l: (typeof rows)[number]["l"]): DeleteImpact => {
    const rest = (byDay.get(dayKey(l)) ?? []).filter((x) => x.id !== l.id);
    if (!rest.length) return "absent";
    return rest.some((x) => x.type === "in") && rest.some((x) => x.type === "out") ? "ok" : "incomplete";
  };
  const back = r.single ? `/attendance/logs?date=${r.from}` : `/attendance/logs?from=${r.from}&to=${r.to}`;

  return (
    <>
        <Flash ok={sp.ok} error={sp.error} />
        <FilterBar>
          <DateRangeNav
            from={r.from}
            to={r.to}
            today={r.today}
            prev={r.prev}
            next={r.next}
            label={r.label}
            maxDays={62}
            sublabel={r.single ? (r.from === r.today ? "วันนี้" : undefined) : `${r.days} วัน`}
          />
          <EmployeePicker
            key={sp.employee ?? "all"}
            variant="filter"
            syncParam="employee"
            allowClear="พนักงาน: ทั้งหมด"
            defaultValue={Number(sp.employee) || undefined}
            options={empOptions}
            className="min-w-60 flex-1 sm:max-w-80"
          />
        </FilterBar>
    <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
      <Card title={`รายการลงเวลา ${rows.length} รายการ`} subtitle={r.label} padded={false}>
        {/* 8 ค่าเดิม รวมเหลือ 5 คอลัมน์ให้พอดีกรอบ (ไม่ต้องเลื่อนซ้าย-ขวา) */}
        <Table flush head={["เวลา", "พนักงาน", "ประเภท", "สถานที่", ""]} empty={!rows.length}>
          {rows.map(({ l, e, branch, by, photo }) => (
            <tr key={l.id}>
              <td>
                <span className="block text-base font-semibold text-brand-900 tabular-nums">{bkkTimeStr(l.punchedAt)}</span>
                {!r.single && <span className="block text-xs font-normal text-stone-500">{fmtDate(l.punchedAt)}</span>}
              </td>
              <td>
                <span className="flex items-center gap-2.5">
                  {photo ? (
                    <a href={`/api/attendance/photo/${l.id}`} target="_blank" title="ดูรูปตอนสแกน" className="shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/attendance/photo/${l.id}`} alt="รูปตอนสแกน" loading="lazy" className="size-10 rounded-xl object-cover ring-1 ring-brand-100" />
                    </a>
                  ) : null}
                  <span className="min-w-0">
                <span className="block">{fullName(e)}</span>
                <span className="block text-xs text-stone-400">{e.code}</span>
                  </span>
                </span>
              </td>
              <td>
                <span className="flex flex-wrap justify-end gap-1 md:justify-start">
                  <Badge tone={l.type === "in" ? "green" : "red"}>{l.type === "in" ? "เข้า" : "ออก"}</Badge>
                  {l.method === "biometric" ? (
                    <Badge tone="blue">{photo ? "สแกนหน้า" : "สแกนบนมือถือ"}</Badge>
                  ) : (
                    <Badge tone="amber">
                      {l.method === "manual" ? "HR บันทึก" : "แก้ไขเวลา"}
                      {by ? ` · ${by}` : ""}
                    </Badge>
                  )}
                </span>
              </td>
              <td>
                <span className="block">
                  {branch ?? <span className="text-amber-700">นอกสาขา</span>}
                  {l.distanceM != null && <span className="text-xs text-stone-400"> · {Math.round(l.distanceM)} ม.</span>}
                </span>
                <span className="block text-xs text-stone-500">
                  {l.latitude != null && (
                    <a className="text-brand-600 underline underline-offset-2" target="_blank" href={`https://maps.google.com/?q=${l.latitude},${l.longitude}`}>
                      ดูแผนที่ ±{Math.round(l.accuracyM ?? 0)} ม.
                    </a>
                  )}
                  {l.note && <span className="ml-1.5">{l.note}</span>}
                </span>
              </td>
              <td className="text-right">
                <DeletePunchButton
                  id={l.id}
                  back={back}
                  summary={`${l.type === "in" ? "เข้า" : "ออก"} ${bkkTimeStr(l.punchedAt)} ของ ${fullName(e)} (${fmtDate(l.punchedAt)})`}
                  impact={impactOf(l)}
                />
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="บันทึกเวลาแทนพนักงาน">
        <form action={addManualPunch} className="space-y-3">
          <div>
            <span className="mb-1 block text-sm font-medium text-brand-800">พนักงาน</span>
            <EmployeePicker name="employeeId" required options={empOptions} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="ประเภท">
              <Select
                name="type"
                options={[
                  { value: "in", label: "เข้า" },
                  { value: "out", label: "ออก" },
                ]}
              />
            </Field>
            <Field label="วันที่" className="col-span-2">
              <DateInput name="date" required defaultValue={date} />
            </Field>
          </div>
          <Field label="เวลา">
            <TimeInput name="time" required />
          </Field>
          <Field label="เหตุผล">
            <Input name="note" required placeholder="เช่น มือถือพนักงานเสีย" />
          </Field>
          <SubmitButton>บันทึก</SubmitButton>
          <p className="text-xs text-stone-400">ระบบเก็บประวัติว่าใครเป็นผู้บันทึกแทน · ปกติให้พนักงานยื่น “ขอแก้เวลา” เองแล้วอนุมัติที่เมนูอนุมัติคำขอ</p>
        </form>
      </Card>
    </div>
    </>
  );
}
