import { asc, ne } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { departments, employees, positions } from "@/db/schema";
import { Avatar } from "@/components/avatar";
import { EmployeePicker } from "@/components/employee-picker";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { deptOptions } from "@/lib/dept-options";
import { fullName } from "@/lib/util";
import { Badge, Card, Checkbox, Field, Flash, Input, Select, Table, btn } from "@/components/ui";
import { deletePosition, saveDepartment, savePosition } from "../actions";
import { activeStaff } from "@/lib/scope";

export const metadata = { title: "แผนกและตำแหน่ง" };

export default async function DepartmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ dept?: string; pos?: string; ok?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const [depts, pos, emps] = await Promise.all([
    db.select().from(departments).orderBy(asc(departments.name)),
    db.select().from(positions).orderBy(asc(positions.name)),
    db.select().from(employees).where(activeStaff).orderBy(asc(employees.code)),
  ]);
  const deptName = new Map(depts.map((d) => [d.id, d.name]));
  const memberCount = new Map<number, number>();
  for (const e of emps) if (e.departmentId) memberCount.set(e.departmentId, (memberCount.get(e.departmentId) ?? 0) + 1);
  const editDept = depts.find((d) => d.id === Number(sp.dept));
  const editPos = pos.find((p) => p.id === Number(sp.pos));
  const parents = deptOptions(depts);

  return (
    <>
      <Flash ok={sp.ok} error={sp.error} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="แผนก" subtitle="กดที่แผนกเพื่อดูคนในแผนก หัวหน้า และหน้าที่ · เปลี่ยน/นำหัวหน้าออก · ย้ายคนเข้า-ออก">
          <form action={saveDepartment} className="mb-4 grid gap-3 sm:grid-cols-2" key={editDept?.id ?? "new"}>
            {editDept && <input type="hidden" name="id" value={editDept.id} />}
            <Field label={editDept ? "แก้ไขชื่อแผนก" : "เพิ่มแผนกใหม่"}>
              <Input name="name" required defaultValue={editDept?.name} />
            </Field>
            <Field label="สังกัดแผนก">
              <Select name="parentId" placeholder="- ไม่มี -" options={parents} defaultValue={editDept?.parentId ?? ""} />
            </Field>
            <div className="sm:col-span-2">
              <span className="mb-1 block text-sm font-medium text-brand-800">หัวหน้าแผนก (ผู้อนุมัติขั้นแรก)</span>
              <EmployeePicker
                name="headEmployeeId"
                allowClear="ไม่มี (ส่งตรงถึง HR)"
                defaultValue={editDept?.headEmployeeId ?? undefined}
                options={emps.map((e) => ({ id: e.id, code: e.code, name: fullName(e), nickname: e.nickname, sub: e.departmentId ? deptName.get(e.departmentId) : null }))}
              />
            </div>
            <div className="flex items-center gap-2 sm:col-span-2">
              <SubmitButton>{editDept ? "บันทึก" : "เพิ่มแผนก"}</SubmitButton>
              {editDept && (
                <Link href="?" className="text-sm text-stone-500 hover:text-brand-800">
                  ยกเลิก
                </Link>
              )}
            </div>
          </form>
          <div className="grid gap-3 sm:grid-cols-2">
            {depts.map((d) => {
              const h = d.headEmployeeId ? emps.find((e) => e.id === d.headEmployeeId) : undefined;
              return (
                <Link
                  key={d.id}
                  href={`/organization/departments/${d.id}`}
                  className="group flex flex-col gap-3 rounded-2xl border border-brand-200 bg-white p-4 transition hover:border-brand-300 hover:shadow-card"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span>
                      <span className="block font-semibold text-brand-900">{d.name}</span>
                      <span className="block text-xs text-stone-500">
                        {memberCount.get(d.id) ?? 0} คน{d.parentId ? ` · สังกัด ${deptName.get(d.parentId)}` : ""}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-xs font-medium text-brand-600 group-hover:text-brand-800">
                      จัดการ <Icon name="chevronRight" className="size-4" />
                    </span>
                  </div>
                  {h ? (
                    <span className="flex items-center gap-2.5 rounded-xl bg-emerald-50/70 px-3 py-2">
                      <Avatar name={fullName(h)} employeeId={h.id} size={32} />
                      <span className="min-w-0 leading-tight">
                        <span className="block text-[11px] text-emerald-700">หัวหน้าแผนก</span>
                        <span className="block truncate text-sm font-medium text-brand-900">
                          {fullName(h)}
                          {h.nickname ? ` (${h.nickname})` : ""}
                        </span>
                      </span>
                    </span>
                  ) : d.hrIsHead ? (
                    <span className="flex items-center gap-2.5 rounded-xl bg-emerald-50/70 px-3 py-2">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                        <Icon name="shield" className="size-4" />
                      </span>
                      <span className="min-w-0 leading-tight">
                        <span className="block text-[11px] text-emerald-700">หัวหน้าแผนก · อนุมัติคำขอ</span>
                        <span className="block truncate text-sm font-medium text-brand-900">ฝ่ายบุคคล (HR)</span>
                      </span>
                    </span>
                  ) : (
                    <span className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">ยังไม่มีหัวหน้า — คำขอส่งตรงถึงฝ่ายบุคคล</span>
                  )}
                </Link>
              );
            })}
            {!depts.length && <p className="text-sm text-stone-500">ยังไม่มีแผนก</p>}
          </div>
        </Card>

        <Card title="ตำแหน่ง">
          <form action={savePosition} className="mb-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" key={editPos?.id ?? "new"}>
            {editPos && <input type="hidden" name="id" value={editPos.id} />}
            <Field label={editPos ? "แก้ไขชื่อตำแหน่ง" : "ชื่อตำแหน่งใหม่"}>
              <Input name="name" required defaultValue={editPos?.name} />
            </Field>
            <Field label="แผนก">
              <Select name="departmentId" placeholder="- ไม่ระบุ -" options={parents} defaultValue={editPos?.departmentId ?? ""} />
            </Field>
            <SubmitButton>{editPos ? "บันทึก" : "เพิ่ม"}</SubmitButton>
            <div className="sm:col-span-3">
              <Checkbox name="noClock" label="ไม่ต้องลงเวลาเข้า-ออก (เช่น ผู้จัดการ) — ใช้กับทุกคนในตำแหน่งนี้ ทุกสาขา ไม่นับขาดงานและมาสาย" defaultChecked={editPos?.noClock ?? false} />
            </div>
          </form>
          <Table head={["ตำแหน่ง", "แผนก", ""]} empty={!pos.length}>
            {pos.map((p) => (
              <tr key={p.id} data-href={`/organization/departments?pos=${p.id}`}>
                <td>
                  {p.name}
                  {p.noClock && (
                    <span className="ml-2">
                      <Badge tone="blue">ไม่ต้องลงเวลา</Badge>
                    </span>
                  )}
                </td>
                <td className="text-stone-500">{p.departmentId ? deptName.get(p.departmentId) : "-"}</td>
                <td className="text-right whitespace-nowrap">
                  <Link href={`?pos=${p.id}`} className={btn.ghost}>
                    แก้ไข
                  </Link>
                  <form action={deletePosition} className="inline">
                    <input type="hidden" name="id" value={p.id} />
                    <SubmitButton variant="ghost" confirm={`ลบตำแหน่ง ${p.name}?`}>
                      ลบ
                    </SubmitButton>
                  </form>
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
