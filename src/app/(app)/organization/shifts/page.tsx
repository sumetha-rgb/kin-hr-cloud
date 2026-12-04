import { asc } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { shifts } from "@/db/schema";
import { TimeInput } from "@/components/date-time-input";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Card, Field, Flash, Input, Table, btn } from "@/components/ui";
import { shiftShort, shiftTone } from "@/lib/roster";
import { WEEKDAY_TH } from "@/lib/time";
import { cn } from "@/lib/util";
import { deleteShift, saveShift } from "../actions";
import { ShiftNameSync } from "./shift-name-sync";

export const metadata = { title: "กะการทำงาน" };

export default async function ShiftsPage({ searchParams }: { searchParams: Promise<{ edit?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const rows = await db.select().from(shifts).orderBy(asc(shifts.startTime));
  const edit = rows.find((r) => r.id === Number(sp.edit));
  const editDays = new Set((edit?.workDays ?? "1,2,3,4,5").split(","));

  return (
    <>
    <Flash ok={sp.ok} error={sp.error} />
    <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
      <Card title={`กะการทำงาน ${rows.length} กะ`} subtitle="กะประจำของพนักงาน และกะที่ใช้ในตารางเวร (D, N, Kn3 …) · วันทำงานมีผลเฉพาะกะประจำ" padded={false}>
        <Table flush head={["ชื่อกะ", "รหัสในตารางเวร", "เวลา", "พัก", "สายได้", "วันทำงาน", ""]} empty={!rows.length}>
          {rows.map((s) => (
            <tr key={s.id} data-href={`/organization/shifts?edit=${s.id}`}>
              <td className="font-medium">{s.name}</td>
              <td>
                <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-medium", shiftTone(s))}>{shiftShort(s)}</span>
              </td>
              <td>
                {s.startTime} – {s.endTime} {s.endTime <= s.startTime && <Badge tone="amber">ข้ามวัน</Badge>}
              </td>
              <td>{s.breakMinutes} นาที</td>
              <td>{s.lateGraceMinutes} นาที</td>
              <td className="text-xs">
                {s.workDays
                  .split(",")
                  .map((d) => WEEKDAY_TH[Number(d)])
                  .join(" ")}
              </td>
              <td className="text-right whitespace-nowrap">
                <Link href={`?edit=${s.id}`} className={btn.ghost}>
                  แก้ไข
                </Link>
                <form action={deleteShift} className="inline">
                  <input type="hidden" name="id" value={s.id} />
                  <SubmitButton variant="ghost" confirm={`ลบกะ ${s.name}?`}>
                    ลบ
                  </SubmitButton>
                </form>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title={edit ? "แก้ไขกะ" : "เพิ่มกะ"} actions={edit && <Link href="?" className="text-sm text-stone-500">ยกเลิก</Link>}>
        <form action={saveShift} className="space-y-3" key={edit?.id ?? "new"}>
          {edit && <input type="hidden" name="id" value={edit.id} />}
          <ShiftNameSync />
          <Field label="ชื่อกะ" hint="ถ้าชื่อมีเวลา (เช่น 08:00-17:00) หรือวัน (เช่น (จ-ศ)) จะเปลี่ยนตามที่ตั้งด้านล่างให้เอง">
            <Input name="name" required defaultValue={edit?.name} />
          </Field>
          <Field label="รหัสในตารางเวร" hint="สั้น ๆ ตามที่ใช้ในตาราง Excel เช่น D, N, D+N, Kn3 · เว้นว่าง = แสดงเป็นเวลา เช่น 09-18">
            <Input name="code" maxLength={12} defaultValue={edit?.code ?? ""} placeholder="เช่น D" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="เวลาเข้า">
              <TimeInput name="startTime" required defaultValue={edit?.startTime ?? "08:00"} />
            </Field>
            <Field label="เวลาออก" hint="น้อยกว่าเวลาเข้า = กะข้ามวัน">
              <TimeInput name="endTime" required defaultValue={edit?.endTime ?? "17:00"} />
            </Field>
            <Field label="พัก (นาที)">
              <Input name="breakMinutes" type="number" min={0} defaultValue={edit?.breakMinutes ?? 60} />
            </Field>
            <Field label="อนุโลมสาย (นาที)">
              <Input name="lateGraceMinutes" type="number" min={0} defaultValue={edit?.lateGraceMinutes ?? 0} />
            </Field>
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-stone-700">วันทำงาน</legend>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <label key={d} className="flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 text-sm">
                  <input type="checkbox" name="workDays" value={d} defaultChecked={editDays.has(String(d))} className="accent-brand-600" />
                  {WEEKDAY_TH[d]}
                </label>
              ))}
            </div>
          </fieldset>
          <SubmitButton>บันทึก</SubmitButton>
        </form>
      </Card>
    </div>
    </>
  );
}
