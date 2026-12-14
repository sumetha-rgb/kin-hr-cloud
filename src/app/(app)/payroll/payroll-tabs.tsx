"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/util";

const TABS = [
  { href: "/payroll", label: "งวดเงินเดือน", match: (p: string) => p === "/payroll" || /^\/payroll\/\d+/.test(p) },
  { href: "/payroll/bonus", label: "จ่ายโบนัส", match: (p: string) => p.startsWith("/payroll/bonus") },
  { href: "/payroll/tax", label: "ภาษีทั้งปี / 50 ทวิ", match: (p: string) => p.startsWith("/payroll/tax") },
  { href: "/payroll/sso", label: "แจ้งเข้า-ออก ประกันสังคม", match: (p: string) => p.startsWith("/payroll/sso") },
  { href: "/payroll/settings", label: "ตั้งค่าเงินเดือน", match: (p: string) => p.startsWith("/payroll/settings"), allOnly: true },
];

/**
 * แท็บของหมวดเงินเดือน
 *  - all    = สิทธิ์ทุกสาขา เห็นทุกแท็บ
 *  - branch = ฝ่ายบุคคลเฉพาะสาขา ไม่เห็น "ตั้งค่าเงินเดือน" (มีผลทั้งบริษัท)
 *  - view   = ดูอย่างเดียว (ผู้จัดการสาขา) เห็นแค่งวดเงินเดือน จึงไม่แสดงแท็บ
 */
export function PayrollTabs({ mode = "all" }: { mode?: "all" | "branch" | "view" }) {
  const path = usePathname();
  if (mode === "view") return null;
  return (
    <nav className="-mx-4 mb-6 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
      {TABS.filter((t) => mode === "all" || !("allOnly" in t)).map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={cn(
            "rounded-full px-4 py-2 text-[15px] whitespace-nowrap transition sm:text-sm",
            t.match(path) ? "bg-brand-900 font-medium text-white shadow-sm" : "border border-brand-200 bg-white text-stone-600 hover:border-brand-300 hover:text-brand-900",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
