import { asc, eq, ne } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { branches, departments, employees, positions, users } from "@/db/schema";
import { EmployeePicker } from "@/components/employee-picker";
import { SelectAll } from "@/components/select-all";
import { SubmitButton } from "@/components/submit-button";
import { FilterSheet, SearchBox, SheetField } from "@/components/filter-sheet";
import { Badge, Card, Flash, Input, Select, Stat, Table, btn } from "@/components/ui";
import { deptOptions } from "@/lib/dept-options";
import { actingMap, headSource, hrApprovedHeads, type HeadSource } from "@/lib/approval";
import { bkkDateStr, fmtDate } from "@/lib/time";
import { cn, fullName } from "@/lib/util";
import { assignHeads, saveHrApprovesTeam } from "../actions";
import { activeStaff, branchDeptHead } from "@/lib/scope";

export const metadata = { title: "สายการอนุมัติ" };

/** กติกาที่ระบบใช้จริง (lib/approval.ts, roster, certificates) — แก้กติกาเมื่อไหร่ต้องแก้ตารางนี้ด้วย */
const RULES: Array<{ topic: string; s1: string; s2: string; last: string }> = [
  { topic: "ลา", s1: "หัวหน้า (หรือผู้อนุมัติแทน)", s2: "", last: "HR" },
  { topic: "ขอแก้เวลา (ลืมสแกน / เวลาผิด)", s1: "หัวหน้า (หรือผู้อนุมัติแทน)", s2: "", last: "HR" },
  { topic: "OT", s1: "หัวหน้า (หรือผู้อนุมัติแทน)", s2: "", last: "จบที่หัวหน้า · แจ้ง HR ให้ทราบ" },
  { topic: "แลกเวร", s1: "เพื่อนที่แลกด้วยยืนยัน", s2: "หัวหน้า (หรือผู้อนุมัติแทน)", last: "จบที่หัวหน้า" },
  { topic: "หนังสือรับรอง", s1: "", s2: "", last: "HR" },
];

const SOURCE_LABEL: Record<HeadSource, string> = { person: "ตั้งรายคน", dept: "หัวหน้าแผนก", hr: "HR อนุมัติแทน", none: "ไม่มีหัวหน้า" };
const FILTERS = [
  { value: "person", label: "หัวหน้าตั้งรายคน" },
  { value: "dept", label: "ใช้หัวหน้าแผนก" },
  { value: "hr", label: "หัวหน้าให้ HR อนุมัติแทน" },
  { value: "none", label: "ไม่มีหัวหน้า (ส่งตรง HR)" },
  { value: "warn", label: "ต้องแก้ไข" },
];
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");

export default async function ApprovalChainPage({ searchParams }: { searchParams: Promise<{ q?: string; dept?: string; f?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const [rows, allEmps, accounts, depts, acting, skip] = await Promise.all([
    db
      .select({ e: employees, dept: departments.name, deptHead: branchDeptHead, anyHead: departments.headEmployeeId, branch: branches.name, deptHr: departments.hrIsHead, pos: positions.name })
      .from(employees)
      .leftJoin(departments, eq(employees.departmentId, departments.id))
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .leftJoin(branches, eq(employees.branchId, branches.id))
      .where(activeStaff)
      .orderBy(asc(departments.name), asc(employees.code)),
    db.select().from(employees),
    db.select({ employeeId: users.employeeId, role: users.role, active: users.active }).from(users),
    db.select().from(departments).orderBy(asc(departments.name)),
    actingMap(),
    hrApprovedHeads(),
  ]);
  const empById = new Map(allEmps.map((e) => [e.id, e]));
  const accountOf = new Map(accounts.filter((a) => a.employeeId).map((a) => [a.employeeId!, a]));
  const deptHeadIds = new Set(depts.map((d) => d.headEmployeeId).filter((v): v is number => !!v));
  const today = bkkDateStr();

  const people = rows.map(({ e, dept, deptHead, anyHead, branch, deptHr, pos }) => {
    const { headId, source, skippedHeadId } = headSource(e, deptHead, skip);
    const skipped = skippedHeadId ? empById.get(skippedHeadId) : undefined;
    const head = headId ? empById.get(headId) : undefined;
    const acc = headId ? accountOf.get(headId) : undefined;
    const issues: string[] = [];
    if (head && head.status === "resigned") issues.push("หัวหน้าพ้นสภาพแล้ว คำขอจะค้าง");
    else if (head && !acc) issues.push("หัวหน้ายังไม่มีบัญชีเข้าระบบ");
    else if (acc && !acc.active) issues.push("บัญชีหัวหน้าถูกระงับ");
    else if (acc && acc.role === "employee") issues.push("หัวหน้ายังไม่เห็นเมนูอนุมัติ");
    const actingId = headId ? acting.get(headId) : undefined;
    const actingEmp = actingId && actingId !== e.id ? empById.get(actingId) : undefined;
    const noneReason = source === "none" ? (e.noHead ? "ตั้งไว้ว่าไม่มีหัวหน้า" : deptHr ? "หัวหน้าแผนกคือฝ่ายบุคคล (HR)" : deptHeadIds.has(e.id) ? "เป็นหัวหน้าแผนกเอง" : anyHead ? `หัวหน้าแผนกอยู่คนละสาขา (คนนี้อยู่ ${branch ?? "ยังไม่ระบุสาขา"}) ตั้งหัวหน้ารายคนได้` : e.departmentId ? "แผนกยังไม่ได้ตั้งหัวหน้า" : "ยังไม่ได้ระบุแผนก") : null;
    return { e, dept, pos, source, head, skipped, issues, actingEmp, actingUntil: head?.actingUntil ?? null, noneReason, hrHead: source === "none" && (!!e.noHead || !!deptHr) };
  });

  // หัวหน้าที่ยังมีสิทธิ์ "หัวหน้างาน" แต่ไม่มีลูกทีมแล้ว
  const effectiveHeads = new Set(people.map((p) => p.head?.id ?? p.skipped?.id).filter(Boolean));
  // หัวหน้าทุกคน (หัวหน้าแผนก + หัวหน้าตั้งรายคน) ไว้ตั้งว่า "ให้ HR อนุมัติแทน"
  const headIds = new Set([...deptHeadIds, ...rows.map((r) => r.e.managerId).filter((v): v is number => !!v)]);
  const allHeads = [...headIds]
    .map((id) => empById.get(id))
    .filter((e): e is NonNullable<typeof e> => !!e && e.status !== "resigned")
    .map((h) => ({ h, team: people.filter((p) => (p.head ?? p.skipped)?.id === h.id).length }))
    .sort((a, b) => b.team - a.team);
  const exHeads = accounts
    .filter((a) => a.role === "manager" && a.active && a.employeeId && !effectiveHeads.has(a.employeeId) && !deptHeadIds.has(a.employeeId))
    .map((a) => empById.get(a.employeeId!))
    .filter((e): e is NonNullable<typeof e> => !!e && e.status !== "resigned");

  const q = sp.q?.trim() ? norm(sp.q) : "";
  const shown = people.filter((p) => {
    if (sp.dept && String(p.e.departmentId ?? "") !== sp.dept) return false;
    if (sp.f === "warn" ? !p.issues.length : sp.f && p.source !== sp.f) return false;
    if (q && ![p.e.code, p.e.firstName, p.e.lastName, p.e.nickname ?? "", fullName(p.e)].some((s) => norm(s).includes(q))) return false;
    return true;
  });
  const count = (s: HeadSource) => people.filter((p) => p.source === s).length;
  const direct = count("none") + count("hr");
  const unplanned = people.filter((p) => p.source === "none" && !p.hrHead && !deptHeadIds.has(p.e.id)).length;
  const warnCount = people.filter((p) => p.issues.length).length;
  const back = `/organization/approvals?${new URLSearchParams(Object.entries({ q: sp.q ?? "", dept: sp.dept ?? "", f: sp.f ?? "" }).filter(([, v]) => v)).toString()}`;

  return (
    <>
      <Flash ok={sp.ok} error={sp.error} />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="หัวหน้าตั้งรายคน" value={count("person")} hint={`จากพนักงาน ${people.length} คน`} />
        <Stat label="ใช้หัวหน้าแผนก" value={count("dept")} />
        <Stat label="ส่งตรง HR" value={direct} tone={unplanned ? "warn" : "good"} hint={unplanned ? `ยังไม่ได้ตั้งหัวหน้า ${unplanned} คน` : "ไม่มีหัวหน้า / HR อนุมัติแทน"} />
        <Stat label="ต้องแก้ไข" value={warnCount} tone={warnCount ? "bad" : "good"} hint={warnCount ? "หัวหน้าลาออก / ไม่มีบัญชี" : "ไม่มีปัญหา"} />
      </div>

      <Card title="กติกาการอนุมัติ" subtitle="หัวหน้า = หัวหน้าที่ตั้งรายคน ถ้าไม่ได้ตั้งใช้หัวหน้าแผนกที่อยู่สาขาเดียวกัน ถ้าไม่มีทั้งคู่ ตั้งว่าไม่มีหัวหน้า หรือหัวหน้าให้ HR อนุมัติแทน → ลา/OT/แก้เวลา ส่งตรงถึง HR ขั้นเดียว · หัวหน้ายื่นเองข้ามขั้นหัวหน้า" className="mb-5">
        <Table head={["เรื่อง", "ขั้นที่ 1", "ขั้นที่ 2", "ขั้นสุดท้าย"]}>
          {RULES.map((r) => (
            <tr key={r.topic}>
              <td className="font-medium text-brand-900">{r.topic}</td>
              <td>{r.s1 || <span className="text-stone-400">-</span>}</td>
              <td>{r.s2 || <span className="text-stone-400">-</span>}</td>
              <td>{r.last}</td>
            </tr>
          ))}
        </Table>
      </Card>

      {allHeads.length > 0 && (
        <Card title="หัวหน้าที่ให้ HR อนุมัติแทน" subtitle="ติ๊กไว้ = คำขอ ลา / OT / แก้เวลา ของลูกทีมคนนั้นส่งตรงถึง HR ขั้นเดียว หัวหน้าไม่ต้องอนุมัติ · เรื่องตารางเวร แลกเวร และวันหยุด หัวหน้ายังดูแลเหมือนเดิม" className="mb-5">
          <form action={saveHrApprovesTeam}>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {allHeads.map(({ h, team }) => (
                <li key={h.id}>
                  <input type="hidden" name="heads" value={h.id} />
                  <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-brand-100 px-3 py-2.5 hover:bg-brand-50/60 has-checked:border-brand-300 has-checked:bg-brand-50">
                    <input type="checkbox" name="hr" value={h.id} defaultChecked={h.hrApprovesTeam} className="size-5 rounded border-brand-300 accent-brand-600 sm:size-4" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-brand-900">{fullName(h)}</span>
                      <span className="block text-xs text-stone-500">ลูกทีม {team} คน</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <SubmitButton>บันทึก</SubmitButton>
            </div>
          </form>
        </Card>
      )}

      <form className="mb-4 flex gap-2 sm:grid sm:grid-cols-[1fr_200px_220px_auto]">
        <SearchBox>
          <Input name="q" enterKeyHint="search" placeholder="ค้นหาชื่อ ชื่อเล่น รหัส" defaultValue={sp.q} className="pl-11 sm:pl-3.5" />
        </SearchBox>
        <FilterSheet submit done="ดูรายชื่อ" count={[sp.dept, sp.f].filter(Boolean).length} clearHref={sp.q ? `/organization/approvals?q=${encodeURIComponent(sp.q)}` : "/organization/approvals"}>
          <SheetField label="แผนก">
            <Select name="dept" placeholder="ทุกแผนก" defaultValue={sp.dept ?? ""} options={deptOptions(depts)} />
          </SheetField>
          <SheetField label="สถานะ">
            <Select name="f" placeholder="ทุกสถานะ" defaultValue={sp.f ?? ""} options={FILTERS} />
          </SheetField>
        </FilterSheet>
        <button className={cn(btn.secondary, "max-sm:hidden")}>กรอง</button>
      </form>

      <form action={assignHeads}>
        <input type="hidden" name="back" value={back} />
        <div className="mb-3 flex flex-wrap items-end gap-2 rounded-3xl border border-brand-200/80 bg-white p-3 shadow-card">
          <div className="min-w-64 flex-1">
            <span className="mb-1 block text-sm font-medium text-brand-800">มอบหัวหน้าให้คนที่ติ๊กไว้</span>
            <EmployeePicker
              name="managerId"
              allowClear="ไม่ระบุ — กลับไปใช้หัวหน้าแผนก"
              options={rows.map(({ e, dept }) => ({ id: e.id, code: e.code, name: fullName(e), nickname: e.nickname, sub: dept }))}
            />
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl px-2 text-sm text-brand-900">
            <input type="checkbox" name="noHead" className="size-5 rounded border-brand-300 accent-brand-600 sm:size-4" />
            ไม่มีหัวหน้า (ส่งตรง HR)
          </label>
          <SubmitButton confirm="เปลี่ยนหัวหน้าของพนักงานที่ติ๊กไว้?">บันทึก</SubmitButton>
          <p className="w-full text-xs text-stone-500">คนที่ถูกเลือกเป็นหัวหน้าจะได้สิทธิ์ "หัวหน้างาน" (เห็นเมนูอนุมัติ) ให้อัตโนมัติ · คำขอที่รออยู่จะย้ายไปหาหัวหน้าคนใหม่ทันที</p>
        </div>

        <Table head={[<SelectAll key="all" />, "พนักงาน", "ขั้นที่ 1: หัวหน้า", "ผู้อนุมัติแทน", "ขั้นสุดท้าย"]} empty={!shown.length}>
          {shown.map((p) => (
            <tr key={p.e.id} className={cn(p.issues.length > 0 && "bg-rose-50/40")}>
              <td className="w-10">
                <input type="checkbox" name="ids" value={p.e.id} aria-label={`เลือก ${fullName(p.e)}`} className="size-5 rounded border-brand-300 accent-brand-600 sm:size-4" />
              </td>
              <td>
                <Link href={`/personnel/${p.e.id}`} className="block font-medium text-brand-900 hover:underline">
                  {fullName(p.e)}
                </Link>
                <span className="block text-xs text-stone-500">
                  {p.e.code}
                  {p.dept ? ` · ${p.dept}` : ""}
                  {p.pos ? ` · ${p.pos}` : ""}
                </span>
              </td>
              <td>
                {p.head ? (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-brand-900">{fullName(p.head)}</span>
                    <Badge tone={p.source === "person" ? "gold" : "blue"}>{SOURCE_LABEL[p.source]}</Badge>
                  </span>
                ) : p.skipped ? (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="green">ส่งตรง HR</Badge>
                    <span className="text-xs text-stone-500">หัวหน้า {fullName(p.skipped)} ให้ HR อนุมัติแทน</span>
                  </span>
                ) : (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={p.hrHead ? "green" : "amber"}>{p.hrHead ? "ส่งตรง HR" : "ไม่มีหัวหน้า"}</Badge>
                    <span className="text-xs text-stone-500">{p.noneReason}</span>
                  </span>
                )}
                {p.issues.map((m) => (
                  <span key={m} className="mt-1 block text-xs font-medium text-rose-700">
                    {m}
                  </span>
                ))}
              </td>
              <td>{p.actingEmp ? <span className="text-sm">{fullName(p.actingEmp)} <span className="text-xs text-stone-500">ถึง {fmtDate(p.actingUntil!)}</span></span> : <span className="text-stone-400">-</span>}</td>
              <td className="text-stone-600">{p.head ? "HR" : "HR (ขั้นเดียว)"}</td>
            </tr>
          ))}
        </Table>
      </form>

      {exHeads.length > 0 && (
        <Card title="ยังมีสิทธิ์หัวหน้างาน แต่ไม่มีลูกทีมแล้ว" subtitle="ไม่เสียหายอะไร แต่ถ้าไม่ได้เป็นหัวหน้าแล้ว ปรับสิทธิ์กลับเป็นพนักงานได้ที่ ดูแลระบบ > บัญชีผู้ใช้" className="mt-5">
          <div className="flex flex-wrap gap-2">
            {exHeads.map((e) => (
              <Link key={e.id} href={`/personnel/${e.id}`} className="rounded-full border border-brand-200 px-3 py-1 text-sm text-brand-900 hover:bg-brand-50">
                {fullName(e)} <span className="text-xs text-stone-500">{e.code}</span>
              </Link>
            ))}
          </div>
        </Card>
      )}
      <p className="mt-3 text-xs text-stone-400">ข้อมูล ณ {fmtDate(today)}</p>
    </>
  );
}
