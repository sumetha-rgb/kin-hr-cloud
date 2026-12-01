import Link from "next/link";
import { Icon } from "@/components/icons";
import { PageHeader, btn } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { OsGuide } from "./os-guide";

export const metadata = { title: "วิธีลงเวลา" };

const FAQ: Array<[string, string]> = [
  ["ระบบเห็นรหัส ลายนิ้วมือ หรือใบหน้าของเราไหม", "ไม่เห็น มือถือตรวจเองในเครื่อง แล้วส่งแค่ผลว่า “ยืนยันแล้ว” มาที่ระบบ ข้อมูลเหล่านี้ไม่ออกจากมือถือ"],
  ["เปลี่ยนรหัสปลดล็อกเครื่องภายหลังได้ไหม", "ได้ ลงเวลาต่อได้ตามปกติ ถ้าปิดรหัสล็อกหน้าจอทิ้ง ต้องตั้งใหม่และอาจต้องลงทะเบียนมือถืออีกครั้ง"],
  ["เปลี่ยนมือถือเครื่องใหม่ทำยังไง", "เข้าแอปจากเครื่องใหม่ แล้วกดลงทะเบียนมือถือเครื่องนี้อีกครั้ง ถ้าเครื่องเก่าหาย แจ้งฝ่ายบุคคลให้ลบเครื่องเก่าออก"],
  ["กดลงเวลาแล้วขึ้นว่าอยู่นอกพื้นที่", "ต้องอยู่ในรัศมีของสาขา และเปิดตำแหน่ง (GPS) ให้ Safari หรือ Chrome ถ้าทำงานนอกสถานที่เป็นประจำ ให้แจ้งฝ่ายบุคคลเปิดสิทธิ์ลงเวลานอกสถานที่"],
  ["ลืมลงเวลา", "ยื่น “ขอแก้เวลา” ที่เมนู ลา / OT / แก้เวลา แล้วรอหัวหน้าและฝ่ายบุคคลอนุมัติ"],
  ["ไม่มีสมาร์ตโฟน หรือมือถือเก่ามาก", "แจ้งฝ่ายบุคคล ฝ่ายบุคคลจะบันทึกเวลาเข้า-ออกให้ หรือยื่น “ขอแก้เวลา” จากคอมพิวเตอร์ได้"],
];

export default async function CheckinHelpPage() {
  // เปิดได้โดยไม่ต้องเข้าสู่ระบบ (ลิงก์จากหน้าเข้าสู่ระบบ) · ปุ่มกลับไปตามสถานะ
  const u = await getCurrentUser();
  return (
    <main className="min-h-dvh bg-[linear-gradient(#fbf8f4,#f7f2ec)] px-4 py-8 sm:px-6">
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="วิธีลงเวลา"
        subtitle="มือถือไม่มีสแกนนิ้วหรือสแกนหน้า ก็ลงเวลาได้ ใช้รหัสปลดล็อกเครื่องแทน ขอแค่ตั้งรหัสล็อกหน้าจอไว้ครั้งเดียว"
        actions={
          <Link href={u ? "/checkin" : "/login"} className={btn.secondary}>
            <Icon name="chevronLeft" className="size-4" /> {u ? "กลับไปลงเวลา" : "กลับไปหน้าเข้าสู่ระบบ"}
          </Link>
        }
      />
      <div className="mb-6 flex flex-wrap gap-2 text-sm">
        {["สแกนนิ้ว", "สแกนหน้า", "PIN / รูปแบบ / รหัสผ่านเครื่อง"].map((t) => (
          <span key={t} className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-white px-3 py-1">
            <Icon name="checkCircle" className="size-4 text-emerald-600" />
            {t}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-amber-800">
          <Icon name="alert" className="size-4" />
          ไม่มีรหัสล็อกเลย ต้องตั้งก่อน
        </span>
      </div>

      <OsGuide />

      <section className="mt-6">
        <h2 className="mb-3 text-lg font-semibold text-brand-900">คำถามที่พบบ่อย</h2>
        <div className="space-y-2">
          {FAQ.map(([q, a]) => (
            <details key={q} className="rounded-2xl border border-brand-200/80 bg-white px-4 py-3 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-brand-900">
                {q}
                <Icon name="chevronRight" className="size-4 shrink-0 rotate-90 text-brand-500" />
              </summary>
              <p className="mt-2 text-sm text-stone-600">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
    </main>
  );
}
