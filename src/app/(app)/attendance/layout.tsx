import { RouteTabs } from "@/components/route-tabs";
import { TrialBanner } from "@/components/trial";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";

export default async function AttendanceLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const mgr = u.role !== "employee";
  const hr = u.role === "admin" || u.role === "hr";
  return (
    <>
      {mgr ? (
        <PageHeader title="เวลาทำงาน" subtitle={hr ? "ดูการเข้า-ออกงาน มาสาย ขาด ลา ของพนักงาน" : "ดูการเข้า-ออกงาน มาสาย ขาด ลา ของลูกทีม"} />
      ) : (
        <PageHeader title="เวลาทำงานของฉัน" subtitle="เข้า-ออก สาย ลา รายเดือน" />
      )}
      {mgr && (
        <RouteTabs
          items={[
            { href: "/attendance/summary", label: "สรุปรายเดือน" },
            { href: "/attendance/board", label: "รายวัน" },
            ...(hr ? [{ href: "/attendance/logs", label: "รายการลงเวลา" }, { href: "/attendance/exempt", label: "ไม่ต้องลงเวลา" }] : []),
            { href: "/attendance/me", label: "รายคน" },
          ]}
        />
      )}
      <TrialBanner />
      {children}
    </>
  );
}
