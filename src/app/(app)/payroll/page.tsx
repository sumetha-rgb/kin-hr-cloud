import { count, desc, eq, sum } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { branches, employees, payrollItems, payrollRuns } from "@/db/schema";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Card, Field, Flash, PageHeader, Select, Table } from "@/components/ui";
import { financeWhere, requireFinance } from "@/lib/finance";
import { bkkDateStr, fmtDateTime, fmtMonth } from "@/lib/time";
import { fmtMoney } from "@/lib/util";
import { createRun } from "./actions";
import { PayrollTabs } from "./payroll-tabs";

export const metadata = { title: "Payroll" };

export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { scope } = await requireFinance();
  const sp = await searchParams;
  // ยอดรวมต่องวด เฉพาะพนักงานในสาขาที่ดูได้
  const [runRows, aggs, [branch]] = await Promise.all([
    db.select().from(payrollRuns).orderBy(desc(payrollRuns.year), desc(payrollRuns.month)),
    db
      .select({ runId: payrollItems.runId, n: count(payrollItems.id), net: sum(payrollItems.net), gross: sum(payrollItems.gross) })
      .from(payrollItems)
      .innerJoin(employees, eq(payrollItems.employeeId, employees.id))
      .where(financeWhere(scope))
      .groupBy(payrollItems.runId),
    scope.all ? Promise.resolve([]) : db.select({ name: branches.name }).from(branches).where(eq(branches.id, scope.branchId)),
  ]);
  const aggOf = new Map(aggs.map((a) => [a.runId, a]));
  const runs = runRows.map((run) => ({ run, n: aggOf.get(run.id)?.n ?? 0, net: aggOf.get(run.id)?.net ?? null, gross: aggOf.get(run.id)?.gross ?? null }));
  const [y, m] = bkkDateStr().split("-").map(Number);

  return (
    <>
      <PageHeader
        title="เงินเดือน"
        subtitle={scope.all ? "คำนวณเงินเดือนรายงวด ปิดงวด และออกสลิป" : `เฉพาะพนักงานสาขา ${branch?.name ?? ""}${scope.edit ? " · ใส่รายได้/รายหัก โบนัส และคำนวณได้ · ปิดงวดโดยผู้ดูแลการเงินทุกสาขา" : " · ดูอย่างเดียว"}`}
      />
      <PayrollTabs mode={scope.all ? "all" : scope.edit ? "branch" : "view"} />
      <Flash ok={sp.ok} error={sp.error} />
      <div className={scope.edit ? "grid gap-5 lg:grid-cols-[1fr_320px]" : ""}>
        <Table head={["งวด", "จำนวนคน", "รายได้รวม", "จ่ายสุทธิ", "สถานะ", "คำนวณล่าสุด"]} empty={!runs.length}>
          {runs.map(({ run, n, net, gross }) => (
            <tr key={run.id} data-href={`/payroll/${run.id}`}>
              <td>
                <Link href={`/payroll/${run.id}`} className="font-medium text-brand-600">
                  {fmtMonth(run.year, run.month)}
                </Link>
              </td>
              <td>{n}</td>
              <td className="tabular-nums">{fmtMoney(gross)}</td>
              <td className="font-medium tabular-nums">{fmtMoney(net)}</td>
              <td>{run.status === "finalized" ? <Badge tone="green">ปิดงวดแล้ว</Badge> : <Badge tone="amber">ฉบับร่าง</Badge>}</td>
              <td className="text-stone-500">{fmtDateTime(run.calculatedAt)}</td>
            </tr>
          ))}
        </Table>
        {scope.edit && (
        <Card title="สร้างงวดเงินเดือน">
          <form action={createRun} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="เดือน">
                <Select name="month" defaultValue={m} options={Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: fmtMonth(y, i + 1).split(" ")[0] }))} />
              </Field>
              <Field label="ปี">
                <Select name="year" defaultValue={y} options={[y - 1, y, y + 1].map((v) => ({ value: v, label: `พ.ศ. ${v + 543}` }))} />
              </Field>
            </div>
            <SubmitButton>คำนวณเงินเดือน</SubmitButton>
            <p className="text-xs text-stone-500">ระบบดึงเวลาทำงาน ขาด/สาย ใบลาที่อนุมัติ และ OT ที่อนุมัติ มาคำนวณ พร้อมหักประกันสังคมและภาษี ณ ที่จ่ายอัตโนมัติ คำนวณซ้ำได้จนกว่าจะปิดงวด</p>
          </form>
        </Card>
        )}
      </div>
    </>
  );
}
