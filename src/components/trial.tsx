import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui";
import { addDays, fmtDateLong } from "@/lib/time";
import { goLiveDate, inTrial, isTrialRequest } from "@/lib/trial";

/** แถบบอกว่ายังเป็นช่วงทดลองใช้ — หายไปเองในวันเริ่มใช้งานจริง */
export async function TrialBanner({ className = "mb-5" }: { className?: string }) {
  const live = await goLiveDate();
  if (!live || !inTrial(live)) return null;
  return (
    <div role="status" className={`flex items-start gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-3.5 text-sm text-sky-900 ${className}`}>
      <Icon name="info" className="mt-0.5 size-5 shrink-0 text-sky-600" />
      <div className="min-w-0">
        <b>ช่วงทดลองใช้ ถึง {fmtDateLong(addDays(live, -1))}</b>
        <p className="mt-0.5">
          การลา OT แก้เวลา และการลงเวลาที่กดตอนนี้ยังไม่นับจริง · เริ่มนับจริง {fmtDateLong(live)} (ถ้าจะลาหรือทำ OT หลังวันนั้น ให้ส่งคำขอใหม่ตั้งแต่วันนั้น) · ข้อมูลส่วนตัวและรูปภาพเก็บจริง
        </p>
      </div>
    </div>
  );
}

/** ป้ายข้างสถานะคำขอที่ส่งในช่วงทดลอง */
export async function TrialTag({ r }: { r: { createdAt: Date; decisionNote: string | null } }) {
  return isTrialRequest(r, await goLiveDate()) ? <Badge tone="blue">ทดลอง ไม่นับจริง</Badge> : null;
}
