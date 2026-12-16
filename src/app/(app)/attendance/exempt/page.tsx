import Link from "next/link";
import { and, asc, count, desc, eq, gte, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { attendanceExemptions, branches, departments, employees, positions, users } from "@/db/schema";
import { DateInput } from "@/components/date-time-input";
import { EmployeePicker } from "@/components/employee-picker";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Card, Field, Flash, Input, Table } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { activeStaff } from "@/lib/scope";
import { addDays, bkkDateStr, fmtDate } from "@/lib/time";
import { fullName } from "@/lib/util";
import { addExemption, endExemption } from "../actions";

export const metadata = { title: "ไม่ต้องลงเวลา" };

const REASONS = ["ปฏิบัติงานนอกสถานที่", "เฝ้าผู้ป่วยที่โรงพยาบาล", "ดูแลผู้ป่วยที่บ้าน", "อบรม / สัมมนา", "ไปต่างจังหวัด"];

export default async function ExemptPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireRole("admin", "hr");
  const sp = await searchParams;
  const today = bkkDateStr();

  const base = db
    .select({ x: attendanceExemptions, e: employees, by: users.username })
    .from(attendanceExemptions)
    .innerJoin(employees, eq(attendanceExemptions.employeeId, employees.id))
    .leftJoin(users, eq(attendanceExemptions.createdBy, users.id));
  const staff = () =>
    db
      .select({ e: employees, position: positions.name, noClock: positions.noClock, branch: branches.name })
      .from(employees)
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .leftJoin(branches, eq(employees.branchId, branches.id));
  const [current, past, emps, noClockStaff, noClockPos, remote, offsiteDepts] = await Promise.all([
    base.where(or(isNull(attendanceExemptions.endDate), gte(attendanceExemptions.endDate, today))).orderBy(asc(attendanceExemptions.startDate)),
    db
      .select({ x: attendanceExemptions, e: employees, by: users.username })
      .from(attendanceExemptions)
      .innerJoin(employees, eq(attendanceExemptions.employeeId, employees.id))
      .leftJoin(users, eq(attendanceExemptions.createdBy, users.id))
      .where(and(lt(attendanceExemptions.endDate, today), gte(attendanceExemptions.endDate, addDays(today, -90))))
      .orderBy(desc(attendanceExemptions.endDate)),
    db.select().from(employees).where(activeStaff).orderBy(asc(employees.code)),
    staff()
      .where(and(activeStaff, or(eq(employees.attendanceMode, "exempt"), eq(positions.noClock, true))))
      .orderBy(asc(employees.code)),
    db
      .select({ id: positions.id, name: positions.name, n: count(employees.id) })
      .from(positions)
      .leftJoin(employees, and(eq(employees.positionId, positions.id), activeStaff))
      .where(eq(positions.noClock, true))
      .groupBy(positions.id, positions.name)
      .orderBy(asc(positions.name)),
    staff().where(and(activeStaff, eq(employees.allowRemoteCheckin, true))).orderBy(asc(employees.code)),
    db
      .select({ id: departments.id, name: departments.name, n: count(employees.id) })
      .from(departments)
      .leftJoin(employees, and(eq(employees.departmentId, departments.id), activeStaff))
      .where(eq(departments.offsiteAfterFirstRound, true))
      .groupBy(departments.id, departments.name)
      .orderBy(asc(departments.name)),
  ]);
  type Why = { tone: "gold" | "amber" | "blue"; text: string; href: string };
  const noClock = new Map<number, { e: typeof employees.$inferSelect; position: string | null; branch: string | null; why: Why[] }>();
  for (const r of noClockStaff) {
    const why: Why[] = [];
    if (r.e.attendanceMode === "exempt") why.push({ tone: "gold", text: "ตั้งรายคน", href: `/personnel/${r.e.id}` });
    if (r.noClock) why.push({ tone: "amber", text: "ตามตำแหน่ง", href: "/organization/departments" });
    noClock.set(r.e.id, { e: r.e, position: r.position, branch: r.branch, why });
  }
  const todayStaff = current.filter(({ x }) => x.startDate <= today);
  if (todayStaff.length) {
    const extra = await staff().where(and(activeStaff, or(...todayStaff.map(({ x }) => eq(employees.id, x.employeeId)))));
    for (const { x } of todayStaff) {
      const r = extra.find((y) => y.e.id === x.employeeId);
      if (!r) continue;
      const row = noClock.get(r.e.id) ?? { e: r.e, position: r.position, branch: r.branch, why: [] };
      row.why.push({ tone: "blue", text: `${x.reason} · ${x.endDate ? "ถึง " + fmtDate(x.endDate) : "ไม่มีกำหนด"}`, href: "#range" });
      noClock.set(r.e.id, row);
    }
  }
  const noClockRows = [...noClock.values()].sort((a, b) => a.e.code.localeCompare(b.e.code));
  const empOptions = emps.map((e) => ({ id: e.id, code: e.code, name: fullName(e), nickname: e.nickname }));
  const range = (s: string, e: string | null) => (e ? (s === e ? fmtDate(s) : `${fmtDate(s)} – ${fmtDate(e)}`) : `ตั้งแต่ ${fmtDate(s)} (ไม่มีกำหนด)`);
  const who = (e: typeof employees.$inferSelect) => (
    <Link href={`/personnel/${e.id}`} className="text-brand-600">
      {fullName(e)}
      {e.nickname ? ` (${e.nickname})` : ""}
    </Link>
  );

  return (
    <>
      <Flash ok={sp.ok} error={sp.error} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <div id="range" />
          <Card
            title={`ไม่ต้องลงเวลาเป็นช่วงวัน · ${current.length} คน`}
            subtitle="วันทำงานในช่วงนี้นับเป็นมาทำงาน ไม่คิดขาด / สาย / ลืมสแกนออก · ถ้าพนักงานสแกนไว้ก็ยังเห็นเวลา"
            padded={false}
          >
            <Table flush head={["พนักงาน", "ช่วงวันที่", "เหตุผล", "ตั้งโดย", ""]} empty={!current.length ? "ยังไม่มีใครถูกตั้งไว้ — เพิ่มได้ที่ฟอร์ม ตั้งไม่ต้องลงเวลา" : undefined}>
              {current.map(({ x, e, by }) => {
                const now = x.startDate <= today;
                return (
                  <tr key={x.id}>
                    <td>
                      {who(e)}
                      <span className="block text-xs text-stone-500">{e.code}</span>
                    </td>
                    <td className="whitespace-nowrap">
                      {range(x.startDate, x.endDate)}
                      <span className="block">{now ? <Badge tone="blue">กำลังใช้อยู่</Badge> : <Badge>ยังไม่ถึง</Badge>}</span>
                    </td>
                    <td>{x.reason}</td>
                    <td className="text-xs text-stone-500">{by ?? "-"}</td>
                    <td className="text-right">
                      <form action={endExemption}>
                        <input type="hidden" name="id" value={x.id} />
                        <SubmitButton
                          variant="ghost"
                          confirm={now ? `ยกเลิกให้ ${fullName(e)} กลับมาลงเวลาตั้งแต่วันนี้?` : `ลบรายการของ ${fullName(e)}?`}
                        >
                          {now ? "ยกเลิก" : "ลบ"}
                        </SubmitButton>
                      </form>
                    </td>
                  </tr>
                );
              })}
            </Table>
          </Card>

          {past.length > 0 && (
            <Card title="สิ้นสุดแล้ว (90 วันล่าสุด)" padded={false}>
              <Table flush head={["พนักงาน", "ช่วงวันที่", "เหตุผล", ""]}>
                {past.map(({ x, e }) => (
                  <tr key={x.id}>
                    <td>{who(e)}</td>
                    <td className="whitespace-nowrap">{range(x.startDate, x.endDate)}</td>
                    <td>{x.reason}</td>
                    <td className="text-right">
                      <form action={endExemption}>
                        <input type="hidden" name="id" value={x.id} />
                        <input type="hidden" name="mode" value="delete" />
                        <SubmitButton variant="ghost" confirm={`ลบรายการของ ${fullName(e)}? วันในช่วงนั้นจะกลับไปคิดขาด/สายตามเวลาที่สแกนจริง`}>
                          ลบ
                        </SubmitButton>
                      </form>
                    </td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}

          <Card
            title={`ใครไม่ต้องลงเวลาวันนี้ · ${noClockRows.length} คน`}
            subtitle="รวมทั้งที่ตั้งถาวรรายคน ตั้งทั้งตำแหน่ง และตั้งเป็นช่วงวัน · กดป้ายในช่อง “เพราะ” เพื่อไปแก้"
            padded={false}
          >
            <Table flush head={["รหัส", "ชื่อ / ตำแหน่ง", "สาขา", "ไม่ต้องลงเวลาเพราะ"]} empty={!noClockRows.length ? "ทุกคนต้องลงเวลา" : undefined}>
              {noClockRows.map(({ e, position, branch, why }) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap tabular-nums">{e.code}</td>
                  <td>
                    {who(e)}
                    <span className="block text-xs text-stone-500">{position ?? "-"}</span>
                  </td>
                  <td className="text-sm">{branch ?? "-"}</td>
                  <td>
                    <span className="flex flex-wrap gap-1">
                      {why.map((w) => (
                        <Link key={w.text} href={w.href}>
                          <Badge tone={w.tone}>{w.text}</Badge>
                        </Link>
                      ))}
                    </span>
                  </td>
                </tr>
              ))}
            </Table>
            {noClockPos.length > 0 && (
              <p className="border-t border-brand-100 px-4 py-3 text-xs text-stone-500">
                ตำแหน่งที่ตั้งว่าไม่ต้องลงเวลา: {noClockPos.map((p) => `${p.name} (${p.n} คน)`).join(" · ")} — แก้ที่ โครงสร้างองค์กร → ตำแหน่ง
              </p>
            )}
          </Card>

          <Card
            title={`ลงเวลาได้ทุกที่ · ${remote.length} คน`}
            subtitle="ยังต้องสแกนหน้าเข้า-ออก แต่ไม่ต้องอยู่ในรัศมีสาขา · ตั้งที่ ข้อมูลพนักงาน → อนุญาตให้ลงเวลานอกสถานที่"
            padded={false}
          >
            <Table flush head={["รหัส", "ชื่อ / ตำแหน่ง", "สาขา"]} empty={!remote.length ? "ไม่มี" : undefined}>
              {remote.map(({ e, position, branch }) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap tabular-nums">{e.code}</td>
                  <td>
                    {who(e)}
                    <span className="block text-xs text-stone-500">{position ?? "-"}</span>
                  </td>
                  <td className="text-sm">{branch ?? "-"}</td>
                </tr>
              ))}
            </Table>
            {offsiteDepts.length > 0 && (
              <p className="border-t border-brand-100 px-4 py-3 text-xs text-stone-500">
                แผนกที่สแกนเข้านอกพื้นที่ได้หลังลงรอบแรกที่สาขา:{" "}
                {offsiteDepts.map((d, i) => (
                  <span key={d.id}>
                    {i > 0 && " · "}
                    <Link href={`/organization/departments/${d.id}`} className="text-brand-600">
                      {d.name}
                    </Link>{" "}
                    ({d.n} คน)
                  </span>
                ))}
              </p>
            )}
          </Card>
        </div>

        <Card title="ตั้งไม่ต้องลงเวลา" subtitle="เช่น ไปปฏิบัติงานนอกสถานที่ทั้งวันหรือหลายวัน">
          <form action={addExemption} className="space-y-3">
            <div>
              <span className="mb-1 block text-sm font-medium text-brand-800">พนักงาน</span>
              <EmployeePicker name="employeeId" required options={empOptions} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="ตั้งแต่วันที่">
                <DateInput name="startDate" required defaultValue={today} />
              </Field>
              <Field label="ถึงวันที่" hint="เว้นว่าง = จนกว่าจะยกเลิก">
                <DateInput name="endDate" />
              </Field>
            </div>
            <Field label="เหตุผล">
              <Input name="reason" required maxLength={120} list="exempt-reasons" placeholder="เช่น ปฏิบัติงานนอกสถานที่" />
              <datalist id="exempt-reasons">
                {REASONS.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </Field>
            <SubmitButton>บันทึก</SubmitButton>
            <p className="text-xs text-stone-400">วันในช่วงนี้นับเป็นมาทำงานเต็มวันตามกะ/เวร ไม่ต้องยื่นขอแก้เวลา · วันหยุดและวันลายังนับตามปกติ · ระบบเก็บประวัติว่าใครตั้ง</p>
          </form>
        </Card>
      </div>
    </>
  );
}
