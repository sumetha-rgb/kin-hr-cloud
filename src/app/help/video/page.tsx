import Link from "next/link";
import { Icon } from "@/components/icons";
import { btn } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "วิดีโอสอนใช้งาน" };

/** วิดีโอสอนใช้งาน (เก็บในแอป) — เปิดได้โดยไม่ต้องเข้าสู่ระบบ */
export default async function TutorialVideoPage() {
  const u = await getCurrentUser();
  return (
    <main className="min-h-dvh bg-[linear-gradient(#fbf8f4,#f7f2ec)] px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-3xl">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-brand-900">วิดีโอสอนใช้งาน</h1>
            <p className="text-sm text-stone-600">เข้าสู่ระบบ ลงทะเบียนมือถือ และลงเวลาเข้า-ออกงาน · ประมาณ 2 นาที</p>
          </div>
          <Link href={u ? "/" : "/login"} className={btn.secondary}>
            <Icon name="chevronLeft" className="size-4" /> {u ? "กลับหน้าหลัก" : "กลับไปหน้าเข้าสู่ระบบ"}
          </Link>
        </div>

        <div className="grid gap-6 md:grid-cols-[minmax(0,360px)_1fr] md:items-start">
          <video
            className="mx-auto aspect-[9/16] w-full max-w-[360px] rounded-[28px] bg-stone-900 shadow-[0_24px_48px_-24px_rgba(60,40,20,0.55)]"
            src="/video/checkin-guide.mp4"
            poster="/video/checkin-guide.jpg"
            controls
            playsInline
            preload="metadata"
          >
            <track kind="captions" srcLang="th" label="ไทย" src="/video/checkin-guide.th.vtt" />
          </video>

          <section className="rounded-3xl bg-white p-5 ring-1 ring-brand-100">
            <h2 className="font-semibold text-brand-900">ในวิดีโอนี้</h2>
            <ol className="mt-3 space-y-2.5 text-[15px] text-stone-700 sm:text-sm">
              {[
                "เข้าสู่ระบบด้วยรหัสพนักงานและรหัสผ่าน",
                "กดปุ่ม ลงเวลา ตรงกลางแถบด้านล่าง",
                "ลงทะเบียนมือถือครั้งแรก (สแกนนิ้วหรือใบหน้า)",
                "กด สแกนเข้างาน / สแกนออกงาน",
                "มือถือไม่มีสแกน ใช้รหัสปลดล็อกเครื่องแทน",
                "ลืมลงเวลา ยื่นขอแก้เวลา",
              ].map((t, i) => (
                <li key={t} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">{i + 1}</span>
                  {t}
                </li>
              ))}
            </ol>
            <Link href="/help/checkin" className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-brand-700 underline-offset-4 hover:underline">
              อ่านวิธีลงเวลาแบบละเอียด <Icon name="chevronRight" className="size-4" />
            </Link>
          </section>
        </div>
      </div>
    </main>
  );
}
