import type { IncomeCategory, IncomeItem } from "@/db/schema";
import { SubmitButton } from "@/components/submit-button";
import { Card } from "@/components/ui";
import { deleteIncomeCategory, deleteIncomeItem, saveIncomeCategory, saveIncomeItem } from "../actions";

const UNITS = [
  { value: "hour", label: "ต่อชั่วโมง" },
  { value: "day", label: "ต่อวัน" },
  { value: "time", label: "ต่อครั้ง" },
  { value: "amount", label: "ยอดเงิน (ก้อน)" },
] as const;

const field = "w-full min-w-0 rounded-lg border border-brand-200 bg-white px-2 py-1.5 text-sm focus:border-brand-400 focus:outline-none";

function UnitSelect({ value }: { value?: string }) {
  return (
    <select name="unit" defaultValue={value ?? "hour"} aria-label="หน่วย" className={field}>
      {UNITS.map((u) => (
        <option key={u.value} value={u.value}>
          {u.label}
        </option>
      ))}
    </select>
  );
}

/** หมวดหมู่ > รายการย่อย ของรายได้เพิ่ม — แสดงใน dropdown “+ เพิ่มรายได้ / OT” ของงวดเงินเดือน */
export function IncomeCatalog({ cats, items }: { cats: IncomeCategory[]; items: IncomeItem[] }) {
  const grid = "grid grid-cols-2 items-center gap-1.5 sm:grid-cols-[1fr_140px_110px_64px_84px]";

  return (
    <div id="income" className="mt-5 scroll-mt-20">
      <Card
        title="รายการรายได้เพิ่ม"
        subtitle="ตั้งหมวดหมู่และรายการย่อยพร้อมราคา เช่น ค่าเวร > เวรดึก 60 บาท/ชม. · แสดงในช่อง “+ เพิ่มรายได้ / OT” ของงวดเงินเดือน (ราคาแก้ได้ทุกครั้งที่ใส่)"
      >
        <div className="space-y-4">
          {cats.map((c) => {
            const mine = items.filter((x) => x.categoryId === c.id);
            return (
              <section key={c.id} className="rounded-2xl border border-brand-100 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <form action={saveIncomeCategory} className="flex min-w-0 flex-1 items-center gap-1.5">
                    <input type="hidden" name="id" value={c.id} />
                    <input name="name" defaultValue={c.name} required maxLength={80} aria-label="ชื่อหมวดหมู่" className={`${field} max-w-72 font-semibold text-brand-900`} />
                    <SubmitButton variant="ghost">บันทึกชื่อ</SubmitButton>
                  </form>
                  <form action={deleteIncomeCategory}>
                    <input type="hidden" name="id" value={c.id} />
                    <SubmitButton variant="ghost" confirm={`ลบหมวด "${c.name}" และรายการย่อยทั้งหมด?\nรายการที่ใส่ในงวดก่อนหน้ายังอยู่ครบ`}>
                      ลบหมวด
                    </SubmitButton>
                  </form>
                </div>

                <div className="mt-2 space-y-1.5">
                  <div className={`hidden px-0.5 text-xs text-stone-500 sm:mr-[62px] sm:grid sm:grid-cols-[1fr_140px_110px_64px_84px] sm:gap-1.5`}>
                    <span>รายการย่อย</span>
                    <span>หน่วย</span>
                    <span className="text-right">ราคา (บาท)</span>
                    <span className="text-center">ใช้งาน</span>
                    <span />
                  </div>
                  {mine.map((it) => (
                    <div key={it.id} className="flex items-center gap-1.5">
                      <form action={saveIncomeItem} className={`${grid} flex-1`}>
                        <input type="hidden" name="id" value={it.id} />
                        <input name="name" defaultValue={it.name} required maxLength={80} aria-label="ชื่อรายการ" className={`${field} col-span-2 sm:col-span-1`} />
                        <UnitSelect value={it.unit} />
                        <input name="price" type="number" step="0.01" min={0} defaultValue={Number(it.price)} aria-label="ราคา" className={`${field} text-right tabular-nums`} />
                        <label className="flex justify-center">
                          <span className="sr-only">ใช้งาน</span>
                          <input type="checkbox" name="active" defaultChecked={it.active} className="size-5 rounded border-brand-300 accent-brand-600 sm:size-4" />
                        </label>
                        <SubmitButton variant="secondary">บันทึก</SubmitButton>
                      </form>
                      <form action={deleteIncomeItem} className="w-14 shrink-0">
                        <input type="hidden" name="id" value={it.id} />
                        <SubmitButton variant="ghost" className="w-full px-0" confirm={`ลบ "${it.name}"?\nรายการที่ใส่ในงวดก่อนหน้ายังอยู่ครบ`}>
                          ลบ
                        </SubmitButton>
                      </form>
                    </div>
                  ))}
                  <form action={saveIncomeItem} className={`${grid} rounded-xl bg-brand-50/60 p-1.5 sm:mr-[62px]`}>
                    <input type="hidden" name="categoryId" value={c.id} />
                    <input name="name" required maxLength={80} placeholder={`เพิ่มรายการใน ${c.name}`} aria-label="ชื่อรายการใหม่" className={`${field} col-span-2 sm:col-span-1`} />
                    <UnitSelect />
                    <input name="price" type="number" step="0.01" min={0} placeholder="0.00" aria-label="ราคา" className={`${field} text-right tabular-nums`} />
                    <span className="hidden sm:block" />
                    <SubmitButton variant="secondary">เพิ่ม</SubmitButton>
                  </form>
                </div>
              </section>
            );
          })}

          <form action={saveIncomeCategory} className="flex flex-wrap items-center gap-2">
            <input name="name" required maxLength={80} placeholder="ชื่อหมวดหมู่ใหม่ เช่น ค่าเวร / ค่าตอบแทนพิเศษ" aria-label="ชื่อหมวดหมู่ใหม่" className={`${field} max-w-80`} />
            <SubmitButton>+ เพิ่มหมวดหมู่</SubmitButton>
          </form>
          {!cats.length && <p className="text-sm text-stone-500">ยังไม่มีหมวดหมู่ เพิ่มหมวดหมู่ก่อน แล้วเพิ่มรายการย่อยในหมวดนั้น</p>}
          <p className="text-xs text-stone-500">
            ต่อชั่วโมง / ต่อวัน / ต่อครั้ง = ใส่จำนวนแล้วระบบคูณให้ (1 วัน = ชั่วโมงต่อวันของคนนั้น) · ยอดเงิน = พิมพ์ยอดเอง · ปิด “ใช้งาน” = ไม่แสดงในรายการให้เลือก
            · รายได้เพิ่มคิดภาษี (รวมกับเงินได้อื่นในงวด)
          </p>
        </div>
      </Card>
    </div>
  );
}
