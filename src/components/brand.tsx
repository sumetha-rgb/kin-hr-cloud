/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/util";

/** โลโก้ KIN ทางการ (จาก kinrehab.com) + ชื่อระบบ */
export function KinLogo({ size = 40, dark = false, showText = true, className }: { size?: number; dark?: boolean; showText?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      {/* โลโก้วางตรง ๆ ไม่มีกรอบ */}
      <img src="/kin-logo.png?v=3" alt="KIN Rehabilitation & Homecare" width={size} height={size} className="shrink-0" />
      {showText && (
        <span className="leading-tight">
          <span className={cn("block font-semibold tracking-wide", dark ? "text-brand-100" : "text-brand-900")}>KIN HR</span>
          <span className={cn("block text-[11px]", dark ? "text-brand-300/80" : "text-brand-700")}>Rehabilitation &amp; Homecare</span>
        </span>
      )}
    </span>
  );
}
