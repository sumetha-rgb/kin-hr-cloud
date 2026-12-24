import { and, asc, eq, gte, inArray } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { departments, employeePhotos, employees, positions, users } from "@/db/schema";
import { Avatar } from "@/components/avatar";
import { EmployeePicker } from "@/components/employee-picker";
import { Icon } from "@/components/icons";
import { SelectAll } from "@/components/select-all";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Card, Checkbox, Field, Flash, Input, Select, Table } from "@/components/ui";
import { activeStaff } from "@/lib/scope";
import { bkkDateStr, fmtDate } from "@/lib/time";
import { fullName, ROLE_LABEL } from "@/lib/util";
import { deleteDepartment, moveEmployeesDept, saveDepartment, setDepartmentHead } from "../../actions";

export const metadata = { title: "จัดการแผนก" };

const DUTIES = [
  "อนุมัติใบลาและคำขอแก้เวลา เป็นขั้นแรก (แล้วส่งต่อฝ่ายบุคคล)",
  "อนุมัติคำขอ OT (จบที่หัวหน้า)",
  "ดูเวลาเข้า-ออกงานของลูกทีม",
  "จัดตารางเวร และอนุมัติแลกเวร",
];

export default async function DepartmentDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const [dept] = await db.select().from(departments).where(eq(departments.id, Number(id)));
  if (!dept) notFound();
  const today = bkkDateStr();

  const [all, depts, pos, hrUsers] = await Promise.all([
    db
      .select({ e: employees, pos: positions.name, role: users.role, photoAt: employeePhotos.updatedAt })
      .from(employees)
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .leftJoin(users, eq(users.employeeId, employees.id))
      .leftJoin(employeePhotos, eq(employeePhotos.employeeId, employees.id))
      .where(activeStaff)
      .orderBy(asc(employees.code)),
    db.select().from(departments).orderBy(asc(departments.name)),
    db.select().from(positions).where(eq(positions.departmentId, dept.id)).orderBy(asc(positions.name)),
    db
      .select({ e: employees })
      .from(users)
      .innerJoin(employees, eq(users.employeeId, employees.id))
      .where(and(inArray(users.role, ["hr", "admin"]), eq(users.active, true), activeStaff)),
  ]);
  const byId = new Map(all.map((r) => [r.e.id, r]));
  const members = all.filter((r) => r.e.departmentId === dept.id);
  const head = dept.headEmployeeId ? byId.get(dept.headEmployeeId) : undefined;
  const acting = head?.e.actingApproverId && head.e.actingUntil && head.e.actingUntil >= today ? byId.get(head.e.actingApproverId) : undefined;
  const personal = members.filter((r) => r.e.managerId && r.e.managerId !== dept.headEmployeeId);
  const posCount = new Map<string, number>();
  for (const m of members) posCount.set(m.pos ?? "ไม่ระบุตำแหน่ง", (posCount.get(m.pos ?? "ไม่ระบุตำแหน่ง") ?? 0) + 1);
  const deptName = new Map(depts.map((d) => [d.id, d.name]));
  const pickerAll = all.map((r) => ({ id: r.e.id, code: r.e.code, name: fullName(r.e), nickname: r.e.nickname, sub: r.e.departmentId ? deptName.get(r.e.departmentId) : "ยังไม่มีแผนก" }));
  const outsiders = pickerAll.filter((o) => byId.get(o.id)?.e.departmentId !== dept.id);
  const otherDepts = depts.filter((d) => d.id !== dept.id);

  const approverOf = (r: (typeof members)[number]) => {
    if (r.e.id === dept.headEmployeeId) return { text: "ฝ่ายบุคคล (เป็นหัวหน้าเอง)", tone: "gray" as const };
    if (r.e.managerId && byId.get(r.e.managerId)) return { text: `${fullName(byId.get(r.e.managerId)!.e)} (หัวหน้ารายคน)`, tone: "blue" as const };
    if (head && head.e.branchId === r.e.branchId) return { text: `${head.e.nickname || head.e.firstName} → ฝ่ายบุคคล (HR)`, tone: "green" as const };
    if (dept.hrIsHead) return { text: "ฝ่ายบุคคล (HR)", tone: "green" as const };
    if (head) return { text: "ฝ่ายบุคคล (หัวหน้าแผนกอยู่คนละสาขา)", tone: "amber" as const };
    return { text: "ฝ่ายบุคคล (ยังไม่มีหัวหน้า)", tone: "amber" as const };
  };

  return (
    <>
      <Link href="/organization/departments" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-900">
        <Icon name="chevronLeft" className="size-4" /> แผนกทั้งหมด
      </Link>
      <Flash ok={sp.ok} error={sp.error} />

      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold text-brand-900">{dept.name}</h2>
          <p className="text-sm text-stone-500">
            {members.length} คน · {posCount.size} ตำแหน่ง
          </p>
        </div>
      </div>

      <div className="mb-5 grid gap-5 lg:grid-cols-[1.1fr_1fr]">
        {/* หัวหน้าแผนก */}
        <Card title="หัวหน้าแผนก" subtitle={dept.hrIsHead ? "ผู้อนุมัติคำขอของคนในแผนกนี้" : "ดูแลและเห็นเฉพาะคนสาขาเดียวกับหัวหน้า · อนุมัติขั้นที่ 1 แล้วส่งต่อฝ่ายบุคคล (HR)"}>
          {head ? (
            <div className="flex items-center gap-4 rounded-2xl bg-emerald-50/60 p-4 ring-1 ring-emerald-100">
              <Avatar name={fullName(head.e)} employeeId={head.e.id} version={head.photoAt?.getTime()} size={56} />
              <div className="min-w-0 flex-1">
                <p className="text-lg font-semibold text-brand-900">
                  {fullName(head.e)} {head.e.nickname && <span className="text-sm font-normal text-stone-500">({head.e.nickname})</span>}
                </p>
                <p className="text-sm text-stone-600">
                  {head.e.code} · {head.pos ?? "-"} {head.e.phone ? `· ${head.e.phone}` : ""}
                </p>
                {acting && <p className="mt-1 text-xs text-amber-700">ช่วงนี้ให้ {fullName(acting.e)} อนุมัติแทน ถึง {fmtDate(head.e.actingUntil)}</p>}
              </div>
              <Badge tone="green">{ROLE_LABEL[head.role ?? "employee"]}</Badge>
            </div>
          ) : dept.hrIsHead ? (
            <div className="flex items-center gap-4 rounded-2xl bg-emerald-50/60 p-4 ring-1 ring-emerald-100">
              <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                <Icon name="shield" className="size-7" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-lg font-semibold text-brand-900">ฝ่ายบุคคล (HR)</p>
                <p className="text-sm text-stone-600">อนุมัติคำขอ ลา / OT / แก้เวลา ของทุกคนในแผนกนี้ ขั้นเดียวจบ</p>
                <p className="mt-0.5 text-xs text-stone-500">ผู้อนุมัติ: {hrUsers.length ? hrUsers.map((h) => h.e.nickname || h.e.firstName).join(", ") : "-"}</p>
              </div>
              <Badge tone="green">HR</Badge>
            </div>
          ) : (
            <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">ยังไม่มีหัวหน้าแผนก — คำขอของทุกคนในแผนกนี้ส่งตรงถึงฝ่ายบุคคล</p>
          )}

          <form action={setDepartmentHead} className="mt-4 space-y-2">
            <input type="hidden" name="deptId" value={dept.id} />
            <span className="block text-sm font-medium text-brand-800">{head || dept.hrIsHead ? "เปลี่ยนหัวหน้าแผนก" : "ตั้งหัวหน้าแผนก"}</span>
            <EmployeePicker name="headEmployeeId" options={pickerAll} placeholder="พิมพ์ชื่อ ชื่อเล่น หรือรหัส" />
            <div className="flex flex-wrap gap-2">
              <SubmitButton>{head ? "เปลี่ยนหัวหน้า" : "ตั้งเป็นหัวหน้า"}</SubmitButton>
              {!dept.hrIsHead && (
                <SubmitButton name="hr" value="1" variant="secondary" confirm={`ให้ฝ่ายบุคคล (HR) เป็นหัวหน้าแผนก${dept.name}? คำขอ ลา / OT / แก้เวลา ของทุกคนในแผนกจะให้ HR อนุมัติขั้นเดียว`} confirmLabel="ตั้ง HR เป็นหัวหน้า">
                  ให้ HR เป็นหัวหน้าแผนก
                </SubmitButton>
              )}
              {(head || dept.hrIsHead) && (
                <SubmitButton name="remove" value="1" variant="ghost" confirm={`นำ ${head ? fullName(head.e) : "ฝ่ายบุคคล (HR)"} ออกจากหัวหน้าแผนก${dept.name}? คำขอของแผนกนี้จะส่งตรงถึงฝ่ายบุคคล`} confirmLabel="นำออก">
                  นำหัวหน้าออก
                </SubmitButton>
              )}
            </div>
            <p className="text-xs text-stone-500">ตั้งเป็นหัวหน้าแล้ว ระบบปรับสิทธิ์เป็น “หัวหน้างาน” ให้เอง · นำออกแล้ว ถ้าไม่ได้ดูแลใครอีก จะกลับเป็นสิทธิ์พนักงาน</p>
          </form>
        </Card>

        {/* ใครดูแลอะไร */}
        <Card title="ใครดูแลอะไร">
          <div className="space-y-4 text-sm">
            <div>
              <p className="font-semibold text-brand-900">หัวหน้าแผนก · {head ? fullName(head.e) : dept.hrIsHead ? "ฝ่ายบุคคล (HR)" : <span className="text-amber-700">ยังไม่มี</span>}</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-stone-600">
                {DUTIES.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-semibold text-brand-900">ฝ่ายบุคคล · {hrUsers.length ? hrUsers.map((h) => h.e.nickname || h.e.firstName).join(", ") : "-"}</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-stone-600">
                <li>อนุมัติขั้นสุดท้ายของใบลาและคำขอแก้เวลา หลังหัวหน้าอนุมัติ (HR คนไหนก็ได้)</li>
                <li>อนุมัติคำขอของหัวหน้าแผนกเอง</li>
                <li>เงินเดือน สัญญาจ้าง หนังสือรับรอง ใบเตือน</li>
              </ul>
            </div>
            {personal.length > 0 && (
              <div>
                <p className="font-semibold text-brand-900">ขึ้นกับหัวหน้ารายคน ({personal.length} คน)</p>
                <p className="text-stone-600">
                  {personal.map((r) => `${r.e.nickname || r.e.firstName} → ${fullName(byId.get(r.e.managerId!)?.e ?? r.e)}`).join(" · ")}
                </p>
                <Link href={`/organization/approvals?dept=${dept.id}`} className="text-xs font-medium text-brand-700 underline underline-offset-4">
                  ปรับที่หน้าสายการอนุมัติ
                </Link>
              </div>
            )}
            <div>
              <p className="font-semibold text-brand-900">ตำแหน่งในแผนก</p>
              <p className="text-stone-600">{[...posCount].map(([p, n]) => `${p} ${n}`).join(" · ") || "-"}</p>
            </div>
          </div>
        </Card>
      </div>

      {/* สมาชิก */}
      <Card title={`คนในแผนก (${members.length})`} subtitle="ติ๊กเลือก แล้วย้ายไปแผนกอื่น หรือนำออกจากแผนก · กด “ตั้งเป็นหัวหน้า” ที่แถวได้เลย" padded={false} className="mb-5">
        <form action={moveEmployeesDept}>
          <input type="hidden" name="deptId" value={dept.id} />
          <div className="flex flex-wrap items-end gap-2 px-5 pt-2 pb-3">
            <Field label="ย้ายคนที่เลือกไป" className="min-w-56">
              <Select
                name="toDept"
                required
                placeholder="- เลือก -"
                options={[...otherDepts.map((d) => ({ value: d.id, label: `แผนก ${d.name}` })), { value: "none", label: "นำออกจากแผนก (ไม่มีแผนก)" }]}
              />
            </Field>
            <SubmitButton variant="secondary" confirm="ย้ายพนักงานที่เลือก?" confirmLabel="ย้าย">
              ย้าย
            </SubmitButton>
          </div>
          <Table flush head={[<SelectAll key="all" />, "พนักงาน", "ตำแหน่ง", "ผู้อนุมัติ (ขั้นที่ 1 → ขั้นสุดท้าย)", "สิทธิ์", ""]} empty={members.length ? false : "ยังไม่มีคนในแผนกนี้"}>
            {members.map((r) => {
              const ap = approverOf(r);
              const isHead = r.e.id === dept.headEmployeeId;
              return (
                <tr key={r.e.id} className={isHead ? "bg-emerald-50/50" : undefined}>
                  <td className="w-10">
                    <input type="checkbox" name="ids" value={r.e.id} aria-label={`เลือก ${fullName(r.e)}`} className="size-5 rounded border-brand-300 accent-brand-600 sm:size-4" />
                  </td>
                  <td>
                    <Link href={`/personnel/${r.e.id}`} className="flex items-center gap-3">
                      <Avatar name={fullName(r.e)} employeeId={r.e.id} version={r.photoAt?.getTime()} size={36} />
                      <span className="leading-tight">
                        <span className="block font-medium text-brand-900">
                          {fullName(r.e)} {r.e.nickname && <span className="font-normal text-stone-500">({r.e.nickname})</span>}
                        </span>
                        <span className="block text-xs text-stone-500">{r.e.code}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="text-stone-700">{r.pos ?? "-"}</td>
                  <td>
                    <Badge tone={ap.tone}>{ap.text}</Badge>
                  </td>
                  <td className="text-stone-600">{isHead ? <Badge tone="green">หัวหน้าแผนก</Badge> : ROLE_LABEL[r.role ?? "employee"]}</td>
                  <td className="text-right whitespace-nowrap">
                    {!isHead && (
                      <button
                        type="submit"
                        form={`head-${r.e.id}`}
                        className="rounded-full border border-brand-200 px-3 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50"
                      >
                        ตั้งเป็นหัวหน้า
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
        </form>
        {/* ฟอร์มแยกต่อแถว (ปุ่ม "ตั้งเป็นหัวหน้า" ชี้มาด้วย form=...) — ฟอร์มซ้อนกันไม่ได้ */}
        {members
          .filter((r) => r.e.id !== dept.headEmployeeId)
          .map((r) => (
            <form key={r.e.id} id={`head-${r.e.id}`} action={setDepartmentHead} hidden>
              <input type="hidden" name="deptId" value={dept.id} />
              <input type="hidden" name="headEmployeeId" value={r.e.id} />
            </form>
          ))}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="เพิ่มคนเข้าแผนกนี้" subtitle="ย้ายพนักงานจากแผนกอื่น หรือคนที่ยังไม่มีแผนก">
          <form action={moveEmployeesDept} className="space-y-3">
            <input type="hidden" name="deptId" value={dept.id} />
            <input type="hidden" name="toDept" value={dept.id} />
            <EmployeePicker name="ids" required options={outsiders} placeholder="พิมพ์ชื่อ ชื่อเล่น หรือรหัส" />
            <SubmitButton>เพิ่มเข้าแผนก</SubmitButton>
          </form>
        </Card>
        <Card title="ตั้งค่าแผนก">
          <form action={saveDepartment} className="space-y-3">
            <input type="hidden" name="id" value={dept.id} />
            <input type="hidden" name="headEmployeeId" value={dept.headEmployeeId ?? ""} />
            <input type="hidden" name="back" value={`/organization/departments/${dept.id}`} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="ชื่อแผนก">
                <Input name="name" required defaultValue={dept.name} />
              </Field>
              <Field label="สังกัดแผนก">
                <Select name="parentId" placeholder="- ไม่มี -" options={otherDepts.map((d) => ({ value: d.id, label: d.name }))} defaultValue={dept.parentId ?? ""} />
              </Field>
              <Field label="คนขั้นต่ำที่ต้องอยู่เวรต่อวัน" hint="ใช้กับการขอวันหยุดล่วงหน้า: วันที่คนขอหยุดจนเหลือน้อยกว่านี้ จะเลือกหยุดเพิ่มไม่ได้ · เว้นว่าง = ไม่จำกัด">
                <Input name="minOnDuty" type="number" min={0} max={200} defaultValue={dept.minOnDuty ?? ""} placeholder="เช่น 3" />
              </Field>
            </div>
            <Field label="การขอวันหยุดล่วงหน้า (คนที่ทำงานตามตารางเวร)" hint="พนักงานเลือกวันหยุดของรอบถัดไปในแอป แล้วหัวหน้าอนุมัติ · Full time 8 วัน Part time 6 วันต่อรอบ">
              <Select
                name="dayOffMode"
                defaultValue={!dept.dayOffPlanning ? "none" : dept.dayOffSimple ? "simple" : "tiered"}
                options={[
                  { value: "none", label: "ไม่ใช้ — หัวหน้าจัดวันหยุดให้" },
                  { value: "simple", label: "ขอวันหยุดแบบธรรมดา (เช่น ฝ่ายการพยาบาล)" },
                  { value: "tiered", label: "ขอวันหยุดแบบ ดำ/เทา (เช่น วิชาชีพ/กายภาพ)" },
                ]}
              />
            </Field>
            <input type="hidden" name="offsiteRule" value="1" />
            <Checkbox
              name="offsiteAfterFirstRound"
              defaultChecked={dept.offsiteAfterFirstRound}
              label="สแกนเข้านอกพื้นที่ได้ หลังลงเวลารอบแรกที่สาขาแล้ว (เช่น พาผู้ป่วยหรือญาติไปโรงพยาบาล) · ต้องสแกนเข้าและออกรอบแรกในพื้นที่สาขาก่อน"
            />
            <SubmitButton>บันทึก</SubmitButton>
          </form>
          <form action={deleteDepartment} className="mt-4 border-t border-brand-100 pt-4">
            <input type="hidden" name="id" value={dept.id} />
            <SubmitButton variant="ghost" confirm={members.length ? `แผนกนี้ยังมี ${members.length} คน — ย้ายทุกคนออกก่อนจึงลบได้` : `ลบแผนก ${dept.name}?`} confirmLabel="ลบแผนก">
              ลบแผนก
            </SubmitButton>
            {pos.length > 0 && <span className="ml-2 text-xs text-stone-500">ตำแหน่งในแผนกนี้ {pos.length} ตำแหน่งจะไม่ผูกแผนก</span>}
          </form>
        </Card>
      </div>
    </>
  );
}
