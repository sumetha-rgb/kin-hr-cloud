import { onColor, wardShort } from "@/lib/ward-rules";
import { cn } from "@/lib/util";

/** ป้ายวอร์ด (พื้น = สีวอร์ด) · short = ชื่อย่อสำหรับช่องเล็ก เช่น W3 */
export function WardChip({ ward, short, className }: { ward: { name: string; color: string }; short?: boolean; className?: string }) {
  return (
    <span className={cn("inline-block truncate rounded-md px-1.5 text-center font-medium", className)} style={{ background: ward.color, color: onColor(ward.color) }} title={ward.name}>
      {short ? wardShort(ward.name) : ward.name}
    </span>
  );
}
