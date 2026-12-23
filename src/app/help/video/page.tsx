import Link from "next/link";
import { Icon } from "@/components/icons";
import { ManualDownload } from "@/components/manual-download";
import { btn } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/payroll-run";
import { youtubeId } from "@/lib/tutorial-videos";
import { cn } from "@/lib/util";

export const metadata = { title: "วิดีโอสอนใช้งาน" };

/** คลิปสอนใช้งาน (เก็บในแอป · ซับไทย) — ข้อมูลในคลิปเป็นพนักงานตัวอย่าง ไม่ใช่ข้อมูลจริง */
const VIDEOS = {
  checkin: {
    tab: "ลงเวลา",
    title: "เข้าสู่ระบบ และสแกนหน้าเข้า-ออกงาน",
    len: "ประมาณ 2 นาทีครึ่ง",
    file: "checkin-face",
    steps: [
      "เข้าสู่ระบบด้วยรหัสพนักงานและรหัสผ่าน ติ๊ก จดจำไว้ (ไม่ต้องเข้าใหม่ 90 วัน)",
      "กด สแกนเข้างาน ตรงกลางแถบด้านล่าง กล้องเปิดทันที",
      "มือถือถามขอใช้ตำแหน่งและกล้อง กด อนุญาต (ครั้งแรกครั้งเดียว)",
      "อยู่ในพื้นที่สาขา มองกล้องหน้า ระบบถ่ายให้เอง",
      "เลิกงานกด สแกนออกงาน (สแกนได้ทุกที่)",
      "ครั้งต่อไปเปิดแอปอยู่หน้าหลักเลย กดสแกนที่แถบล่าง = ลงเวลาทันที",
      "ดูสลิปเงินเดือนและเมนูอื่น: ปุ่ม เมนู มุมขวาล่าง",
      "ลืมสแกน ปุ่ม ลา/OT → ขอแก้เวลา",
    ],
  },
  "roster-nurse": {
    tab: "ตารางเวร พยาบาล",
    title: "ตารางเวร สำหรับพยาบาลและผู้ช่วย",
    len: "ประมาณ 3 นาที",
    file: "roster-nurse",
    steps: [
      "หน้าหลักบอกเวรวันนี้และพรุ่งนี้",
      "เมนู ตารางเวร: เวรวันนี้ เวรถัดไป และปฏิทินทั้งรอบ (26–25)",
      "สีเวร: D เขียว · N ม่วง · D+N เหลือง (24 ชม.) · หยุด",
      "กดวันในปฏิทิน ดูว่าใครขึ้นเวรวันนั้น",
      "เวรของทั้งแผนก: เลือกดูเป็น วัน / สัปดาห์ / เดือน / ตาราง · กดชื่อดูปฏิทินของเพื่อน",
      "ลงเวลาเฉพาะวันที่มีเวร · เข้าช้าเกิน 16 นาที = สาย",
      "ขอแลกเวร: เพื่อนตอบรับ แล้วหัวหน้าอนุมัติ",
      "กด เปิดการแจ้งเตือน ครั้งแรก แล้วมือถือจะเด้งแจ้งเตือนเอง",
      "แจ้งเตือนเมื่ออนุมัติ หรือเมื่อเวรถูกเปลี่ยน",
    ],
  },
  "roster-pt": {
    tab: "ตารางเวร นักกายภาพ",
    title: "ตารางเวร สำหรับนักกายภาพและทีมฟื้นฟู",
    len: "ประมาณ 2 นาที",
    file: "roster-pt",
    steps: [
      "หน้าหลักบอกเวรวันนี้และพรุ่งนี้",
      "รหัสเวร: Kn3 09:00–18:00 · KnO (OPD) 09:00–18:00 · Kn2 08:30–17:30",
      "กดวันในปฏิทิน ดูว่าใครอยู่ OPD / IPD / หยุด",
      "มุมมองสัปดาห์ / เดือน เห็นเวรทั้งทีมในจอเดียว",
      "ลงเวลาเฉพาะวันที่มีเวร ไม่มีเวรไม่นับขาด",
      "ได้รับเวรแทนเพื่อน จะมีแจ้งเตือนเด้งบนมือถือ บอกวันและเวร",
      "ขอวันหยุดล่วงหน้า: ดำ = ต้องหยุดจริง · เทา = สลับได้ (Full time 8 วัน · Part time 6 วัน)",
      "ห้ามหยุดตรงกันกับเพื่อน วันที่ \"เต็ม\" เลือกไม่ได้ · ส่งให้หัวหน้าอนุมัติ",
    ],
  },
  "roster-head": {
    tab: "ตารางเวร หัวหน้า",
    title: "จัดตารางเวรและอนุมัติแลกเวร สำหรับหัวหน้า",
    len: "ประมาณ 2.5 นาที",
    file: "roster-head",
    steps: [
      "เมนู จัดตารางเวร",
      "มือถือ: เลือกวัน แล้วเลือกเวรของแต่ละคน",
      "ย้ายเวรให้คนอื่นทำแทน แล้วกด บันทึกเวรวันนี้",
      "ระบบแจ้งทั้งคนที่ถูกย้ายออกและคนที่ทำแทน",
      "อนุมัติ / ไม่อนุมัติคำขอแลกเวร ตารางสลับให้เอง",
      "วันหยุดดำ/เทาของแผนกวิชาชีพ: อนุมัติแล้ววันดำเป็นวันหยุดอัตโนมัติ หรือส่งกลับให้แก้",
      "แจ้งเตือนเด้งบนมือถือของหัวหน้าและพนักงาน",
      "จัดทั้งรอบแบบตาราง Excel: กด ดูแบบตาราง หรือใช้คอมพิวเตอร์",
    ],
  },
} as const;
type Key = keyof typeof VIDEOS;

/** วิดีโอสอนใช้งาน — เปิดได้โดยไม่ต้องเข้าสู่ระบบ · ?v=checkin | roster-nurse | roster-pt | roster-head */
export default async function TutorialVideoPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const [u, sp, settings] = await Promise.all([getCurrentUser(), searchParams, getSettings().catch(() => null)]);
  const key: Key = sp.v && sp.v in VIDEOS ? (sp.v as Key) : "checkin";
  const v = VIDEOS[key];
  // คลิปบน YouTube (HR ใส่ลิงก์ที่ ดูแลระบบ › ตั้งค่าระบบ) · ไม่มีลิงก์ = ใช้ไฟล์ในแอป (มีเฉพาะคลิปลงเวลา)
  const yt = youtubeId(settings?.tutorialVideos?.[key]);
  const local = key === "checkin";
  return (
    <main className="min-h-dvh bg-[linear-gradient(#fbf8f4,#f7f2ec)] px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-3xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-brand-900">วิดีโอสอนใช้งาน</h1>
          <Link href={u ? "/" : "/login"} className={btn.secondary}>
            <Icon name="chevronLeft" className="size-4" /> {u ? "กลับหน้าหลัก" : "กลับไปหน้าเข้าสู่ระบบ"}
          </Link>
        </div>

        <ManualDownload className="mb-5" />

        <nav className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" aria-label="เลือกคลิป">
          {(Object.keys(VIDEOS) as Key[]).map((k) => (
            <Link
              key={k}
              href={`/help/video?v=${k}`}
              scroll={false}
              className={cn(
                "shrink-0 rounded-full px-4 py-2 text-sm font-medium whitespace-nowrap ring-1",
                k === key ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-brand-800 ring-brand-200 hover:bg-brand-50",
              )}
            >
              {VIDEOS[k].tab}
            </Link>
          ))}
        </nav>

        <div className="grid gap-6 md:grid-cols-[minmax(0,360px)_1fr] md:items-start">
          {yt ? (
            <iframe
              key={key}
              className="mx-auto aspect-[9/16] w-full max-w-[360px] rounded-[28px] bg-stone-900 shadow-[0_24px_48px_-24px_rgba(60,40,20,0.55)]"
              src={`https://www.youtube-nocookie.com/embed/${yt}?rel=0&playsinline=1&cc_load_policy=1&hl=th`}
              title={v.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              loading="lazy"
            />
          ) : local ? (
          <video
            key={key}
            className="mx-auto aspect-[9/16] w-full max-w-[360px] rounded-[28px] bg-stone-900 shadow-[0_24px_48px_-24px_rgba(60,40,20,0.55)]"
            src={`/video/${v.file}.mp4`}
            poster={`/video/${v.file}.jpg`}
            controls
            playsInline
            preload="metadata"
          >
            <track kind="captions" srcLang="th" label="ไทย" src={`/video/${v.file}.th.vtt`} />
          </video>
          ) : (
            <div className="mx-auto flex aspect-[9/16] w-full max-w-[360px] flex-col items-center justify-center gap-3 rounded-[28px] border border-dashed border-brand-200 bg-white p-6 text-center text-stone-500">
              <Icon name="play" className="size-10 text-brand-300" />
              <p className="font-medium text-brand-900">คลิปนี้กำลังจะมาเร็ว ๆ นี้</p>
              <p className="text-sm">อ่านขั้นตอนด้านข้างไปก่อนได้</p>
              {u && (u.role === "hr" || u.role === "admin") && (
                <Link href="/admin/settings" className="text-sm font-medium text-brand-700 underline underline-offset-4">
                  ใส่ลิงก์ YouTube ของคลิปนี้
                </Link>
              )}
            </div>
          )}

          <section className="rounded-3xl bg-white p-5 ring-1 ring-brand-100">
            <h2 className="font-semibold text-brand-900">{v.title}</h2>
            <p className="text-sm text-stone-500">{v.len}</p>
            <ol className="mt-3 space-y-2.5 text-[15px] text-stone-700 sm:text-sm">
              {v.steps.map((t, i) => (
                <li key={t} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">{i + 1}</span>
                  {t}
                </li>
              ))}
            </ol>
            {key === "checkin" ? (
              <Link href="/help/checkin" className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-brand-700 underline-offset-4 hover:underline">
                อ่านวิธีลงเวลาแบบละเอียด <Icon name="chevronRight" className="size-4" />
              </Link>
            ) : (
              <p className="mt-5 text-xs text-stone-500">ชื่อและตารางเวรในคลิปเป็นข้อมูลตัวอย่าง ไม่ใช่พนักงานจริง</p>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
