import { and, asc, eq, isNull, or } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FilterBar, FilterSelect } from "@/components/filter-bar";
import { SubmitButton } from "@/components/submit-button";
import { Flash, Input, PageHeader, Tabs } from "@/components/ui";
import { db } from "@/db";
import { employees, positions } from "@/db/schema";
import { inRosterDept } from "@/lib/approval";
import { requireUser } from "@/lib/auth";
import { activeStaff } from "@/lib/scope";
import { rosterName } from "@/lib/util";
import { loadWards, wardScopes } from "@/lib/ward";
import { WardChip } from "../ward-chip";
import { addStarterWards, removeWard, saveWard } from "./actions";
import { PeopleForm } from "./people-form";

export const metadata = { title: "ตั้งวอร์ด" };

export default async function WardsPage({ searchParams }: { searchParams: Promise<{ dept?: string; branch?: string; tab?: string; ok?: string; error?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const scopes = await wardScopes(u);
  if (!scopes.length) redirect(u.role === "employee" ? "/roster/me" : "/roster");
  const inDept = scopes.filter((s) => s.deptId === Number(sp.dept));
  const scope = inDept.find((s) => s.branchId === Number(sp.branch)) ?? inDept[0] ?? scopes[0];
  const tab = sp.tab === "people" ? "people" : "wards";
  const [all, staff] = await Promise.all([
    loadWards([scope.deptId], scope.branchId),
    db
      .select({ e: employees, pos: positions.name })
      .from(employees)
      .leftJoin(positions, eq(employees.positionId, positions.id))
      .where(and(activeStaff, eq(employees.branchId, scope.branchId), await inRosterDept(scope.deptId), or(isNull(positions.noClock), eq(positions.noClock, false))))
      .orderBy(asc(employees.positionId), asc(employees.code)),
  ]);
  const wards = all.filter((w) => w.active);
  const live = new Set(wards.map((w) => w.id));
  const homeOf = (e: { wardId: number | null }) => (e.wardId && live.has(e.wardId) ? e.wardId : null);
  const base = `/roster/wards?dept=${scope.deptId}&branch=${scope.branchId}`;
  const ids = (
    <>
      <input type="hidden" name="dept" value={scope.deptId} />
      <input type="hidden" name="branch" value={scope.branchId} />
    </>
  );
  const branchesOf = scopes.filter((s) => s.deptId === scope.deptId);
  const depts = [...new Map(scopes.map((s) => [s.deptId, s.deptName])).entries()];

  return (
    <>
      <PageHeader title="ตั้งวอร์ด" subtitle={`${scope.deptName} · ${scope.branchName} · ตั้งครั้งเดียวใช้กับทุกรอบเวร`} />
      <p className="-mt-3 mb-4 text-sm">
        <Link href={`/roster?dept=${scope.deptId}&branch=${scope.branchId}`} className="font-medium text-brand-700 underline-offset-4 hover:underline">
          กลับไปจัดตารางเวร
        </Link>
      </p>
      <Flash ok={sp.ok} error={sp.error} />
      {(branchesOf.length > 1 || depts.length > 1) && (
        <FilterBar>
          {depts.length > 1 && <FilterSelect param="dept" value={String(scope.deptId)} label="แผนก" placeholder={scope.deptName} options={depts.filter(([id]) => id !== scope.deptId).map(([value, label]) => ({ value, label }))} className="min-w-44" />}
          {branchesOf.length > 1 && <FilterSelect param="branch" value={String(scope.branchId)} label="สาขา" placeholder="เลือกสาขา" options={branchesOf.map((s) => ({ value: s.branchId, label: s.branchName }))} className="min-w-44" />}
        </FilterBar>
      )}
      <div className="mb-4">
        <Tabs
          active={tab}
          items={[
            { key: "wards", label: `วอร์ดและสี (${wards.length})`, href: base },
            { key: "people", label: "ใครอยู่วอร์ดไหน", href: `${base}&tab=people` },
          ]}
        />
      </div>

      {tab === "people" ? (
        wards.length ? (
          <>
            <p className="mb-3 max-w-[70ch] text-sm text-stone-600">
              คนประจำอยู่วอร์ดเดิมทุกวัน ส่วน Part Time ให้เป็น “ไม่ประจำวอร์ด” แล้วเลือกวอร์ดเป็นรายวันในหน้าจัดเวร · ย้ายวอร์ดประจำแล้ว เวรที่ไม่ได้เลือกวอร์ดเฉพาะวันจะย้ายตาม
            </p>
            <PeopleForm
              key={staff.map((x) => `${x.e.id}:${x.e.wardId}:${x.e.wardLead}`).join()}
              dept={scope.deptId}
              branch={scope.branchId}
              wards={wards.map((w) => ({ id: w.id, name: w.name, color: w.color }))}
              people={staff.map(({ e, pos }) => ({
                id: e.id,
                name: rosterName(e),
                code: e.code,
                sub: [pos ?? "-", e.departmentId !== scope.deptId ? "ทีมฟื้นฟูที่มาช่วย" : null].filter(Boolean).join(" · "),
                search: `${rosterName(e)}${e.code}${pos ?? ""}`.toLowerCase().replace(/\s+/g, "").replace(/[่้๊๋์]/g, ""),
                ward: homeOf(e),
                lead: !!homeOf(e) && e.wardLead,
              }))}
            />
          </>
        ) : (
          <p className="rounded-3xl border border-brand-200/80 bg-white p-6 text-center text-sm text-stone-600">เพิ่มวอร์ดก่อน แล้วค่อยเลือกว่าใครอยู่วอร์ดไหน</p>
        )
      ) : (
        <div className="space-y-3">
          {!wards.length && (
            <form action={addStarterWards} className="rounded-3xl border border-brand-200/80 bg-white p-5 shadow-card">
              {ids}
              <p className="font-semibold text-brand-900">ยังไม่มีวอร์ดของสาขานี้</p>
              <p className="mt-1 mb-3 text-sm text-stone-600">ใส่ชุดเริ่มต้นตามชีตเดิมได้: RN, Ward 3, Ward 4, Ward 5, Ward 6, NH 2 แล้วแก้ชื่อและสีทีหลัง หรือเพิ่มเองทีละวอร์ดด้านล่าง</p>
              <SubmitButton>ใส่ชุดเริ่มต้นตามชีตเดิม</SubmitButton>
            </form>
          )}
          {wards.map((w) => (
            <WardForm key={`${w.id}-${w.name}-${w.color}-${w.patients}-${w.minDay}-${w.minNight}`} w={w} ids={ids} staff={staff.filter((x) => x.e.wardId === w.id).length} />
          ))}
          <WardForm key={`new-${wards.length}`} ids={ids} staff={0} />
          <p className="max-w-[70ch] text-sm text-stone-600">
            จำนวนคนขั้นต่ำใช้เตือนกะที่คนไม่พอในหน้าจัดเวร ใส่ 0 = ไม่เตือน · พยาบาลวิชาชีพที่ดูแลทุกวอร์ดให้อยู่ใน RN
          </p>
        </div>
      )}
    </>
  );
}

function WardForm({ w, ids, staff }: { w?: Awaited<ReturnType<typeof loadWards>>[number]; ids: React.ReactNode; staff: number }) {
  const label = "block text-sm text-brand-800";
  return (
    <section className={w ? "rounded-3xl border border-brand-200/80 bg-white p-4 shadow-card" : "rounded-3xl border border-dashed border-brand-400 p-4"} aria-label={w?.name ?? "เพิ่มวอร์ด"}>
      <div className="mb-3 flex items-center gap-3">
        {w ? <WardChip ward={w} className="px-3 py-1 text-[15px]" /> : <b className="font-semibold text-brand-900">เพิ่มวอร์ด</b>}
        {w && <span className="text-sm text-stone-600">คนประจำ {staff} คน</span>}
      </div>
      <form action={saveWard} className="flex flex-wrap items-end gap-3">
        {ids}
        {w && <input type="hidden" name="id" value={w.id} />}
        <label className={label}>
          สี
          <input type="color" name="color" defaultValue={w?.color ?? "#c19b6c"} className="mt-1 block h-11 w-14 cursor-pointer rounded-xl border border-brand-200 bg-white p-1" />
        </label>
        <label className={`${label} min-w-44 flex-1 sm:max-w-64`}>
          ชื่อวอร์ด
          <Input name="name" required maxLength={24} defaultValue={w?.name} placeholder="เช่น Ward 7" className="mt-1" />
        </label>
        <label className={label}>
          คนไข้
          <Input name="patients" type="number" min={0} max={999} defaultValue={w?.patients ?? ""} placeholder="-" className="mt-1 block w-20" />
        </label>
        <label className={label}>
          เช้าอย่างน้อย
          <Input name="minDay" type="number" min={0} max={50} defaultValue={w?.minDay ?? 0} className="mt-1 block w-24" />
        </label>
        <label className={label}>
          ดึกอย่างน้อย
          <Input name="minNight" type="number" min={0} max={50} defaultValue={w?.minNight ?? 0} className="mt-1 block w-24" />
        </label>
        <SubmitButton variant={w ? "secondary" : "primary"}>{w ? "บันทึก" : "เพิ่มวอร์ด"}</SubmitButton>
      </form>
      {w && !staff && (
        <form action={removeWard} className="mt-2">
          {ids}
          <input type="hidden" name="id" value={w.id} />
          <SubmitButton variant="ghost" confirm={`ลบวอร์ด ${w.name}?`} confirmLabel="ลบวอร์ด">
            ลบวอร์ดนี้
          </SubmitButton>
        </form>
      )}
    </section>
  );
}
