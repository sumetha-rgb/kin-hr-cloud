import Link from "next/link";
import { Icon } from "@/components/icons";
import { ManualDownload } from "@/components/manual-download";
import { PageHeader, btn } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { PUNCH_PHOTO_DAYS } from "@/lib/device";

export const metadata = { title: "วิธีลงเวลา" };

const STEPS: Array<[string, string]> = [
  ["เข้าสู่ระบบบนมือถือของตัวเอง", "ใช้รหัสพนักงานและรหัสผ่านที่ได้จากฝ่ายบุคคล"],
  ["กด “สแกนเข้างาน”", "ปุ่มสีเขียวตรงกลางแถบด้านล่าง"],
  ["อนุญาตกล้องและตำแหน่ง", "มือถือจะถามแค่ครั้งแรก ให้กด อนุญาต ทั้งสองอย่าง"],
  ["มองกล้องหน้า", "เห็นหน้าชัดแล้วกด “ถ่ายรูป” · ดูรูปก่อน ไม่ชัดกด “ถ่ายใหม่” ได้ แล้วกดยืนยัน"],
  ["เลิกงานกด “สแกนออกงาน”", "ปุ่มเปลี่ยนเป็นสีแดงหลังสแกนเข้างานแล้ว"],
];

const FAQ: Array<[string, string]> = [
  [
    "ครั้งต่อไปต้องใส่รหัสผ่านอีกไหม",
    "ไม่ต้อง ถ้าติ๊ก “จดจำการเข้าสู่ระบบ” ตอนเข้าสู่ระบบ มือถือเครื่องนั้นจะอยู่ในระบบได้ 90 วัน เปิดแอปมาก็อยู่หน้าหลัก กดสแกนที่แถบด้านล่างได้เลย · สแกนหน้าใช้ลงเวลาเท่านั้น ไม่ได้ใช้เข้าสู่ระบบ",
  ],
  [
    "กดแล้วขึ้นว่าใช้กล้องหรือตำแหน่งไม่ได้",
    "iPhone: ตั้งค่า › Safari › กล้อง และ ตำแหน่งที่ตั้ง › เลือก อนุญาต · Android (Chrome): แตะไอคอนหน้าช่องที่อยู่เว็บ › สิทธิ์ › เปิดกล้องและตำแหน่ง แล้วกดสแกนอีกครั้ง",
  ],
  [
    "รูปที่ถ่ายไปไหน",
    `เก็บเป็นหลักฐานการลงเวลาครั้งนั้น ฝ่ายบุคคลและหัวหน้าดูได้ ระบบลบรูปเองหลัง ${PUNCH_PHOTO_DAYS} วัน · ระบบไม่ได้เก็บข้อมูลใบหน้าไว้จดจำ`,
  ],
  ["สแกนเข้างานแล้วขึ้นว่าอยู่นอกพื้นที่", "สแกนเข้างานต้องอยู่ในรัศมีของสาขา และเปิดตำแหน่ง (GPS) · สแกนออกงานทำได้ทุกที่ · ถ้าทำงานนอกสถานที่เป็นประจำ ให้แจ้งฝ่ายบุคคลเปิดสิทธิ์ลงเวลานอกสถานที่"],
  ["เปลี่ยนมือถือ หรือมือถือหาย", "เครื่องใหม่: เข้าสู่ระบบด้วยรหัสผ่าน แล้วสแกนลงเวลาได้เลย · เครื่องเก่าหาย: แจ้งฝ่ายบุคคล"],
  ["ลืมลงเวลา หรือกล้องเสีย", "ยื่น “ขอแก้เวลา” ที่เมนู ลา / OT / แก้เวลา แล้วรอหัวหน้าและฝ่ายบุคคลอนุมัติ"],
  ["ไม่มีสมาร์ตโฟน", "แจ้งฝ่ายบุคคล ฝ่ายบุคคลจะบันทึกเวลาเข้า-ออกให้ หรือยื่น “ขอแก้เวลา” จากคอมพิวเตอร์ได้"],
];

export default async function CheckinHelpPage() {
  // เปิดได้โดยไม่ต้องเข้าสู่ระบบ · ปุ่มกลับไปตามสถานะ
  const u = await getCurrentUser();
  return (
    <main className="min-h-dvh bg-[linear-gradient(#fbf8f4,#f7f2ec)] px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-3xl">
        <PageHeader
          title="วิธีลงเวลา"
          subtitle="สแกนหน้าด้วยกล้องหน้ามือถือ ระบบบันทึกเวลาและพื้นที่ให้เอง"
          actions={
            <Link href={u ? "/checkin" : "/login"} className={btn.secondary}>
              <Icon name="chevronLeft" className="size-4" /> {u ? "กลับไปลงเวลา" : "กลับไปหน้าเข้าสู่ระบบ"}
            </Link>
          }
        />

        <ol className="space-y-3 rounded-3xl border border-brand-200/80 bg-white p-5 shadow-card sm:p-6">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="flex gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700">{i + 1}</span>
              <span className="leading-snug">
                <span className="block font-medium text-brand-900">{t}</span>
                <span className="block text-sm text-stone-600">{d}</span>
              </span>
            </li>
          ))}
        </ol>

        <ManualDownload className="mt-6" />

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
