import { Badge, badgeTone } from "@/components/ui";
import { continuationLabel, DAY_STATUS_LABEL, type DayRecord } from "@/lib/attendance";
import { fmtDateTime } from "@/lib/time";
import { cn } from "@/lib/util";

/**
 * ป้ายสถานะของวัน · compact = ช่องแคบ (เช่น แถบสัปดาห์หน้าหลัก) แสดงแค่สถานะหลัก ตัดคำถ้ายาวเกินช่อง
 * วันไม่ต้องลงเวลา: เหตุผลแยกเป็นข้อความเล็กใต้ป้าย (ไม่ยัดรวมในป้ายจนล้น)
 */
export function DayStatusBadge({ d, compact = false, minutes = true }: { d: DayRecord; compact?: boolean; /** false = ไม่บอกจำนวนนาทีที่สาย */ minutes?: boolean }) {
  const tone = (
    {
      present: "green",
      late: "amber",
      incomplete: "amber",
      absent: "red",
      leave: "blue",
      holiday: "blue",
      off: "gray",
      future: "gray",
      not_employed: "gray",
      untracked: "gray",
      exempt: "blue",
    } as const
  )[d.status];
  const label = d.status === "leave" && d.leave ? d.leave.name + (d.leave.portion < 1 ? " (ครึ่งวัน)" : "") : d.status === "holiday" ? d.holiday : DAY_STATUS_LABEL[d.status];
  const reason = d.status === "exempt" ? d.exemptReason : undefined;
  const continuation = continuationLabel(d);
  const review = d.repeatedIn ? `ตรวจสอบสแกนเข้าหลังจบกะ ${fmtDateTime(d.repeatedIn)}` : "";

  if (compact) {
    return (
      <span
        title={[label, reason, continuation, review].filter(Boolean).join(" · ")}
        className={cn("block max-w-full truncate rounded-full px-2 py-0.5 text-[11px] font-medium", badgeTone[tone])}
      >
        {continuation && d.status === "present" ? "ต่อเวร" : label}
      </span>
    );
  }
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-1">
      <Badge tone={tone}>{label}</Badge>
      {continuation && <Badge tone="blue">{continuation}</Badge>}
      {review && <Badge tone="amber">{review}</Badge>}
      {reason && <span className="min-w-0 text-xs leading-snug text-sky-700">{reason}</span>}
      {d.status !== "leave" && d.leave && <Badge tone="blue">{d.leave.name} (ครึ่งวัน)</Badge>}
      {d.lateMinutes > 0 && d.status !== "late" && <Badge tone="amber">{minutes ? `สาย ${d.lateMinutes} นาที` : "สาย"}</Badge>}
    </span>
  );
}
