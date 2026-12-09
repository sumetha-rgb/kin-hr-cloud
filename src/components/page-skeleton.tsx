import { cn } from "@/lib/util";

/** ก้อนสีจางแทนข้อความ/ตัวเลขที่กำลังโหลด (มีแสงวิ่งผ่าน · เครื่องที่ตั้งลดภาพเคลื่อนไหว = นิ่ง) */
function Bone({ className }: { className?: string }) {
  return <span aria-hidden className={cn("skeleton block rounded-lg bg-brand-100/70", className)} />;
}

/**
 * โครงหน้าระหว่างรอข้อมูล (ใช้ใน loading.tsx) — กดเมนูแล้วเปลี่ยนหน้าทันที ไม่ค้างหน้าเดิม
 * header = แสดงหัวข้อหน้าด้วย (หน้าที่หัวข้ออยู่ใน layout เช่น เวลาทำงาน/คำขอ ไม่ต้องแสดงซ้ำ)
 */
export function PageSkeleton({ header = true }: { header?: boolean }) {
  return (
    <div role="status" aria-live="polite" className="animate-in">
      <span className="sr-only">กำลังโหลด…</span>
      {header && (
        <div className="mb-6">
          <Bone className="h-7 w-48 sm:h-8 sm:w-64" />
          <Bone className="mt-2.5 h-4 w-64 max-w-full sm:w-96" />
        </div>
      )}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={cn("rounded-3xl border border-brand-200/80 bg-white p-4 shadow-card sm:p-5", i > 1 && "hidden md:block")}>
            <Bone className="h-3.5 w-20" />
            <Bone className="mt-3 h-7 w-14" />
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-3xl border border-brand-200/80 bg-white shadow-card">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center gap-3 border-b border-brand-100 px-4 py-3.5 last:border-0">
            <Bone className="size-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1">
              <Bone className="h-3.5 w-2/5" />
              <Bone className="mt-2 h-3 w-1/4" />
            </div>
            <Bone className="h-6 w-16 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
