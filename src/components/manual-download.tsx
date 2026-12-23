import { cn } from "@/lib/util";
import { Icon } from "./icons";

/** ไฟล์คู่มือพนักงาน (public/manual) — ข้อมูลในภาพเป็นบัญชีตัวอย่าง เปิดได้โดยไม่ต้องเข้าสู่ระบบ */
const FILE = "/manual/kin-hr-manual.pdf";

/** การ์ดคู่มือใช้งาน PDF: เปิดอ่าน หรือดาวน์โหลดเก็บไว้ในเครื่อง */
export function ManualDownload({ className }: { className?: string }) {
  return (
    <section className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 rounded-3xl bg-white p-4 ring-1 ring-brand-100 sm:p-5", className)}>
      <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
        <Icon name="document" className="size-5" />
      </span>
      <span className="min-w-0 flex-1 basis-48 leading-snug">
        <span className="block font-semibold text-brand-900">คู่มือใช้งานสำหรับพนักงาน (PDF)</span>
        <span className="block text-sm text-stone-600">ลงเวลา ลา OT ขอแก้เวลา ตารางเวร สลิป พร้อมภาพประกอบ</span>
      </span>
      <span className="flex w-full gap-2 sm:w-auto">
        <a href={FILE} target="_blank" rel="noopener" className="flex min-h-11 flex-1 items-center justify-center rounded-xl border border-brand-300 px-4 text-sm font-medium text-brand-800 hover:bg-brand-50">
          เปิดอ่าน
        </a>
        <a href={FILE} download="คู่มือใช้งาน-KIN-HR-พนักงาน.pdf" className="flex min-h-11 flex-1 items-center justify-center rounded-xl bg-brand-700 px-4 text-sm font-medium text-white hover:bg-brand-800">
          ดาวน์โหลด
        </a>
      </span>
    </section>
  );
}
