import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { branches, employees } from "@/db/schema";
import { StepNav } from "@/components/filter-bar";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Card, Flash, PageHeader, Table, btn } from "@/components/ui";
import { financeWhere, requireFinanceEdit } from "@/lib/finance";
import { branchVisible } from "@/lib/staff";
import { ssoInDue, ssoOutDue } from "@/lib/tax-docs";
import { addDays, bkkDateStr, fmtDate, fmtMonth, monthRange } from "@/lib/time";
import { fmtMoney, fullName } from "@/lib/util";
import { markSsoFiled } from "../actions";
import { PayrollTabs } from "../payroll-tabs";

export const metadata = { title: "แจ้งเข้า-ออก ประกันสังคม" };

type Emp = typeof employees.$inferSelect;

function DueBadge({ due, filed, today }: { due: string; filed: string | null; today: string }) {
  if (filed) return <Badge tone="green">แจ้งแล้ว {fmtDate(filed)}</Badge>;
  const days = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
  if (days < 0) return <Badge tone="red">เลยกำหนด {-days} วัน</Badge>;
  if (days <= 7) return <Badge tone="amber">เหลือ {days} วัน</Badge>;
  return <Badge tone="gray">ภายใน {fmtDate(due)}</Badge>;
}

function FiledButton({ e, kind, filed, back }: { e: Emp; kind: "in" | "out"; filed: string | null; back: string }) {
  return (
    <form action={markSsoFiled}>
      <input type="hidden" name="employeeId" value={e.id} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="undo" value={filed ? "1" : ""} />
      <input type="hidden" name="back" value={back} />
      {filed ? (
        <SubmitButton variant="ghost" confirm={`ยกเลิกสถานะ "แจ้งแล้ว" ของ ${fullName(e)}?`} confirmLabel="ยกเลิก">
          ยกเลิก
        </SubmitButton>
      ) : (
        <SubmitButton variant="secondary">ทำเครื่องหมายว่าแจ้งแล้ว</SubmitButton>
      )}
    </form>
  );
}

export default async function SsoMovementPage({ searchParams }: { searchParams: Promise<{ m?: string; ok?: string; error?: string }> }) {
  const { scope } = await requireFinanceEdit();
  const sp = await searchParams;
  const today = bkkDateStr();
  const [y, m] = (/^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : today.slice(0, 7)).split("-").map(Number);
  const { start, end } = monthRange(y, m);
  const ym = (yy: number, mm: number) => `${mm === 0 ? yy - 1 : mm === 13 ? yy + 1 : yy}-${String(mm === 0 ? 12 : mm === 13 ? 1 : mm).padStart(2, "0")}`;

  const all = await db
    .select({ e: employees, branch: branches.name })
    .from(employees)
    .leftJoin(branches, eq(employees.branchId, branches.id))
    .where(and(branchVisible, eq(employees.isTest, false), financeWhere(scope)))
    .orderBy(asc(employees.code));
  const ins = all.filter(({ e }) => e.ssoEnabled && e.startDate >= start && e.startDate <= end);
  const outs = all.filter(({ e }) => e.endDate && e.endDate >= start && e.endDate <= end);
  // ค้างแจ้งทุกเดือน (ย้อนหลัง 120 วัน) — ไม่ให้หลุดเพราะดูผิดเดือน
  const since = addDays(today, -120);
  const pendingIn = all.filter(({ e }) => e.ssoEnabled && !e.ssoInFiledAt && e.startDate >= since && e.startDate <= today);
  const pendingOut = all.filter(({ e }) => e.endDate && !e.ssoOutFiledAt && e.endDate >= since && e.endDate <= today);
  const pending = pendingIn.length + pendingOut.length;

  const who = (e: Emp, branch: string | null) => (
    <>
      <span className="block font-medium text-brand-900">{fullName(e)}</span>
      <span className="block text-xs text-stone-500">
        {e.code} · {e.nationalId ?? <span className="text-rose-600">ไม่มีเลขบัตรประชาชน</span>}
        {branch ? ` · ${branch}` : ""}
      </span>
    </>
  );

  return (
    <>
      <PageHeader title="แจ้งเข้า-ออก ประกันสังคม" subtitle="รายชื่อที่ต้องยื่น สปส.1-03 (พนักงานใหม่) และ สปส.6-09 (พนักงานลาออก) พร้อมกำหนดส่ง" />
      <PayrollTabs mode={scope.all ? "all" : "branch"} />
      <Flash ok={sp.ok} error={sp.error} />

      {pending > 0 ? (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Icon name="alert" className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-medium">ยังไม่ได้แจ้งประกันสังคม {pending} คน (ย้อนหลัง 4 เดือน)</p>
            <p className="text-amber-800">
              {[...pendingIn.map(({ e }) => `${fullName(e)} (เข้า ครบกำหนด ${fmtDate(ssoInDue(e.startDate))})`), ...pendingOut.map(({ e }) => `${fullName(e)} (ออก ครบกำหนด ${fmtDate(ssoOutDue(e.endDate!))})`)].join(" · ")}
            </p>
          </div>
        </div>
      ) : (
        <div className="mb-5 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <Icon name="checkCircle" className="size-5" /> ไม่มีรายการค้างแจ้งประกันสังคม
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <StepNav label={fmtMonth(y, m)} prev={`?m=${ym(y, m - 1)}`} next={`?m=${ym(y, m + 1)}`} />
        {scope.all && (
          <a href={`/api/reports/sso-movement?m=${ym(y, m)}`} className={btn.secondary}>
            ไฟล์ Excel เดือนนี้
          </a>
        )}
      </div>

      <Card title={`พนักงานใหม่ ${fmtMonth(y, m)} — สปส.1-03`} subtitle="แจ้งขึ้นทะเบียนผู้ประกันตนภายใน 30 วันนับจากวันเริ่มงาน" padded={false} className="mb-5">
        <Table flush head={["พนักงาน", "วันเริ่มงาน", "ค่าจ้าง", "กำหนดแจ้ง", ""]} empty={ins.length ? false : "ไม่มีพนักงานเริ่มงานในเดือนนี้"}>
          {ins.map(({ e, branch }) => (
            <tr key={e.id}>
              <td>{who(e, branch)}</td>
              <td className="tabular-nums">{fmtDate(e.startDate)}</td>
              <td className="tabular-nums">{fmtMoney(e.baseSalary)}</td>
              <td>
                <DueBadge due={ssoInDue(e.startDate)} filed={e.ssoInFiledAt} today={today} />
              </td>
              <td className="text-right">
                <FiledButton e={e} kind="in" filed={e.ssoInFiledAt} back={`/payroll/sso?m=${ym(y, m)}`} />
              </td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card title={`พนักงานลาออก ${fmtMonth(y, m)} — สปส.6-09`} subtitle="แจ้งผู้ประกันตนสิ้นสภาพภายในวันที่ 15 ของเดือนถัดไป" padded={false} className="mb-5">
        <Table flush head={["พนักงาน", "วันสิ้นสุด", "เริ่มงาน", "กำหนดแจ้ง", ""]} empty={outs.length ? false : "ไม่มีพนักงานลาออกในเดือนนี้"}>
          {outs.map(({ e, branch }) => (
            <tr key={e.id}>
              <td>{who(e, branch)}</td>
              <td className="tabular-nums">{fmtDate(e.endDate)}</td>
              <td className="tabular-nums">{fmtDate(e.startDate)}</td>
              <td>
                <DueBadge due={ssoOutDue(e.endDate!)} filed={e.ssoOutFiledAt} today={today} />
              </td>
              <td className="text-right">
                <FiledButton e={e} kind="out" filed={e.ssoOutFiledAt} back={`/payroll/sso?m=${ym(y, m)}`} />
              </td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card title="ยื่นที่ไหน">
        <ul className="list-disc space-y-1 pl-5 text-sm text-stone-600">
          <li>ยื่นออนไลน์ที่ e-Service ของสำนักงานประกันสังคม (sso.go.th) เมนูแจ้งขึ้นทะเบียน / แจ้งออก หรือยื่นแบบกระดาษที่สำนักงานประกันสังคมพื้นที่</li>
          <li>ยื่นแล้วกด &ldquo;ทำเครื่องหมายว่าแจ้งแล้ว&rdquo; ระบบจะหยุดเตือน · ระบบแจ้งเตือนฝ่ายบุคคลเมื่อเหลือ 7 วัน 3 วัน และวันครบกำหนด</li>
          <li>พนักงานที่ปิด &ldquo;หักเงินประกันสังคม&rdquo; ในข้อมูลพนักงานจะไม่อยู่ในรายการแจ้งเข้า</li>
        </ul>
      </Card>
    </>
  );
}
