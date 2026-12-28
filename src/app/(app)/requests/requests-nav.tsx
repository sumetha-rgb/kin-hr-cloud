"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/icons";
import { RouteTabs } from "@/components/route-tabs";
import { PageHeader } from "@/components/ui";

/**
 * หน้าคำขอแยกเป็น 2 ส่วนตามเมนู:
 *  - คำขอของฉัน  (/requests/mine, /requests/new)       — เรื่องของตัวเอง
 *  - อนุมัติคำขอ (/requests/inbox, /requests/history)  — ทำให้คนอื่น (หัวหน้า/HR)
 */
export function RequestsNav({ canSubmit, approver, hr }: { canSubmit: boolean; approver: boolean; hr: boolean }) {
  const path = usePathname();
  const approving = path.startsWith("/requests/inbox") || path.startsWith("/requests/history") || path.startsWith("/requests/calendar");

  if (approving && approver)
    return (
      <>
        <PageHeader title="อนุมัติคำขอ" subtitle={hr ? "ลา OT และแก้เวลาของพนักงานที่รอคุณอนุมัติ" : "ลา OT และแก้เวลาของลูกทีมที่รอคุณอนุมัติ"} />
        <RouteTabs
          items={[
            { href: "/requests/inbox", label: "รออนุมัติ" },
            { href: "/requests/calendar", label: "ปฏิทินการลา" },
            { href: "/requests/history", label: "ประวัติการอนุมัติ" },
          ]}
        />
      </>
    );

  return (
    <>
      <PageHeader title="ลา / OT / แก้เวลา" subtitle="ยื่นและติดตามใบลา OT แก้เวลา ว่าถึงขั้นไหนแล้ว" />
      {canSubmit && path.startsWith("/requests/new") && (
        <Link href="/requests/mine" className="-mt-2 mb-4 inline-flex items-center gap-1 py-1 text-[15px] font-medium text-brand-700 hover:text-brand-900">
          <Icon name="chevronLeft" className="size-5" />
          คำขอของฉัน
        </Link>
      )}
    </>
  );
}
