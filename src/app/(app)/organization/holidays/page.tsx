import { and, asc, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { holidays } from "@/db/schema";
import { DateInput } from "@/components/date-time-input";
import { SubmitButton } from "@/components/submit-button";
import { StepNav } from "@/components/filter-bar";
import { Card, Field, Flash, Input, Table } from "@/components/ui";
import { bkkDateStr, fmtDate, isoWeekday, WEEKDAY_TH } from "@/lib/time";
import { deleteHoliday, saveHoliday } from "../actions";

export const metadata = { title: "วันหยุด" };

export default async function HolidaysPage({ searchParams }: { searchParams: Promise<{ year?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const year = Number(sp.year) || Number(bkkDateStr().slice(0, 4));
  const rows = await db
    .select()
    .from(holidays)
    .where(and(gte(holidays.date, `${year}-01-01`), lte(holidays.date, `${year}-12-31`)))
    .orderBy(asc(holidays.date));

  return (
    <>
    <Flash ok={sp.ok} error={sp.error} />
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <Card
        title={`วันหยุดประจำปี ${year + 543} · ${rows.length} วัน`}
        subtitle="กฎหมายกำหนดไม่น้อยกว่า 13 วัน/ปี รวมวันแรงงาน"
        padded={false}
        actions={<StepNav label={`ปี ${year + 543}`} prev={`?year=${year - 1}`} next={`?year=${year + 1}`} />}
      >
        <Table flush head={["วันที่", "วัน", "ชื่อวันหยุด", ""]} empty={!rows.length}>
          {rows.map((h) => (
            <tr key={h.id}>
              <td>{fmtDate(h.date)}</td>
              <td>{WEEKDAY_TH[isoWeekday(h.date)]}</td>
              <td>{h.name}</td>
              <td className="text-right">
                <form action={deleteHoliday}>
                  <input type="hidden" name="id" value={h.id} />
                  <SubmitButton variant="ghost" confirm={`ลบวันหยุด ${h.name}?`}>
                    ลบ
                  </SubmitButton>
                </form>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="เพิ่มวันหยุด">
        <form action={saveHoliday} className="space-y-3">
          <Field label="วันที่">
            <DateInput name="date" required />
          </Field>
          <Field label="ชื่อวันหยุด">
            <Input name="name" required placeholder="เช่น วันสงกรานต์" />
          </Field>
          <SubmitButton>บันทึก</SubmitButton>
        </form>
      </Card>
    </div>
    </>
  );
}
