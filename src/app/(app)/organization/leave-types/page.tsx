import { asc } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { leaveTypes } from "@/db/schema";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Card, Checkbox, Field, Flash, Input, Table, btn } from "@/components/ui";
import { deleteLeaveType, saveLeaveType } from "../actions";
import { PH_CODE } from "@/lib/holiday-rules";

export const metadata = { title: "ประเภทการลา" };

export default async function LeaveTypesPage({ searchParams }: { searchParams: Promise<{ edit?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const rows = await db.select().from(leaveTypes).orderBy(asc(leaveTypes.id));
  const edit = rows.find((r) => r.id === Number(sp.edit));
  return (
    <>
    <Flash ok={sp.ok} error={sp.error} />
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-stone-600">ค่าเริ่มต้นขององค์กร ใช้เมื่อไม่ได้กำหนดสิทธิ์รายบุคคลในปีนั้น</p>
      <Link className={btn.secondary} href="/organization/leave-entitlements">กำหนดสิทธิ์การลารายบุคคล</Link>
    </div>
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <Card title={`ประเภทการลา ${rows.length} ประเภท`} subtitle="สิทธิ์ต่อปีและการได้รับค่าจ้าง ใช้คิดวันลาคงเหลือและเงินเดือน" padded={false}>
        <Table flush head={["ประเภทการลา", "สิทธิ์/ปี", "ค่าจ้าง", ""]} empty={!rows.length}>
          {rows.map((l) => (
            <tr key={l.id} data-href={`/organization/leave-types?edit=${l.id}`}>
              <td>
                <span className="inline-flex items-center gap-2.5">
                  <span className="inline-flex h-6 min-w-9 items-center justify-center rounded-lg bg-brand-100 px-1.5 text-xs font-semibold tracking-wide text-brand-800">{l.code}</span>
                  <span className="font-medium text-brand-900">{l.name}</span>
                </span>
              </td>
              <td>
                {l.code === PH_CODE ? (
                  <Link href="/organization/holidays?tab=quota" className="text-brand-700 underline-offset-2 hover:underline">
                    ตามแผนก/รายคน
                  </Link>
                ) : l.daysPerYear ? (
                  `${l.daysPerYear} วัน`
                ) : (
                  "ไม่จำกัด"
                )}
              </td>
              <td>{l.paid ? <Badge tone="green">ได้รับค่าจ้าง</Badge> : <Badge tone="amber">ไม่ได้รับ</Badge>}</td>
              <td className="text-right whitespace-nowrap">
                <Link href={`?edit=${l.id}`} className={btn.ghost}>
                  แก้ไข
                </Link>
                {l.code !== PH_CODE && (
                <form action={deleteLeaveType} className="inline">
                  <input type="hidden" name="id" value={l.id} />
                  <SubmitButton variant="ghost" confirm={`ลบ ${l.name}?`}>
                    ลบ
                  </SubmitButton>
                </form>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title={edit ? "แก้ไขประเภทการลา" : "เพิ่มประเภทการลา"}>
        <form action={saveLeaveType} className="space-y-3" key={edit?.id ?? "new"}>
          {edit && <input type="hidden" name="id" value={edit.id} />}
          <div className="grid grid-cols-3 gap-3">
            <Field label="ตัวย่อ" hint="2-4 ตัว เช่น SL">
              <Input name="code" required maxLength={4} autoCapitalize="characters" className="uppercase" defaultValue={edit?.code} />
            </Field>
            <Field label="ชื่อ" className="col-span-2">
              <Input name="name" required defaultValue={edit?.name} />
            </Field>
          </div>
          <Field label="สิทธิ์ต่อปี (วัน)" hint="0 = ไม่จำกัด">
            <Input name="daysPerYear" type="number" min={0} defaultValue={edit?.daysPerYear ?? 0} />
          </Field>
          <Checkbox name="paid" label="ได้รับค่าจ้างระหว่างลา" defaultChecked={edit?.paid ?? true} />
          <div>
            <SubmitButton>บันทึก</SubmitButton>
          </div>
        </form>
      </Card>
    </div>
    </>
  );
}
