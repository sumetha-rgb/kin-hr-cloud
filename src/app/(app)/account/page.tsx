import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db";
import { branches, departments, employeeLicenses, employees, employmentContracts, positions, shifts, trustedDevices, users, warnings } from "@/db/schema";
import { DateInput } from "@/components/date-time-input";
import { EmployeePicker } from "@/components/employee-picker";
import { headOf, teamOf } from "@/lib/approval";
import { licenseStatus } from "@/lib/license";
import { Avatar } from "@/components/avatar";
import { PhotoUploader } from "@/components/photo-uploader";
import { PushToggle } from "@/components/push-toggle";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Card, Field, Flash, Input, InfoRow, MoreLink, Textarea } from "@/components/ui";
import { isHR, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/payroll-run";
import { bkkDateStr, fmtDate, fmtDateTime } from "@/lib/time";
import { fullName, ROLE_LABEL, STATUS_LABEL } from "@/lib/util";
import { WARNING_STATUS, warningStatus } from "@/lib/warning";
import { getWarningConfig } from "@/lib/warning-config";
import { changePassword, saveMyProfile, setActingApprover } from "./actions";
import { activeStaff } from "@/lib/scope";

export const metadata = { title: "โปรไฟล์ของฉัน" };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const [settings, creds, [row], myWarnings] = await Promise.all([
    getSettings(),
    db.select().from(trustedDevices).where(and(eq(trustedDevices.userId, u.id), isNull(trustedDevices.revokedAt))),
    u.employeeId
      ? db
          .select({ e: employees, branch: branches.name, dept: departments.name, pos: positions.name, shift: shifts.name })
          .from(employees)
          .leftJoin(branches, eq(employees.branchId, branches.id))
          .leftJoin(departments, eq(employees.departmentId, departments.id))
          .leftJoin(positions, eq(employees.positionId, positions.id))
          .leftJoin(shifts, eq(employees.shiftId, shifts.id))
          .where(eq(employees.id, u.employeeId))
      : Promise.resolve([]),
    u.employeeId
      ? db
          .select()
          .from(warnings)
          .where(and(eq(warnings.employeeId, u.employeeId), isNull(warnings.voidedAt)))
          .orderBy(desc(warnings.incidentDate))
      : Promise.resolve([]),
  ]);
  const e = row?.e;
  const [wcfg, team, licenses, myContracts, head] = await Promise.all([
    getWarningConfig(),
    u.employeeId ? teamOf(u.employeeId) : Promise.resolve([]),
    u.employeeId ? db.select().from(employeeLicenses).where(eq(employeeLicenses.employeeId, u.employeeId)).orderBy(asc(employeeLicenses.expiresAt)) : Promise.resolve([]),
    u.employeeId ? db.select().from(employmentContracts).where(eq(employmentContracts.employeeId, u.employeeId)).orderBy(desc(employmentContracts.contractDate)) : Promise.resolve([]),
    // หัวหน้าที่อนุมัติคำขอจริง (รายคน หรือหัวหน้าแผนก) — ใช้หลักเดียวกับตอนส่งคำขอ
    u.employeeId
      ? headOf(u.employeeId, true).then((id) => (id ? db.select().from(employees).where(eq(employees.id, id)).then((r) => r[0]) : undefined))
      : Promise.resolve(undefined),
  ]);
  // คนที่เลือกเป็นผู้อนุมัติแทนได้: หัวหน้างาน / HR / ผู้ดูแลระบบ (ต้องเห็นเมนูอนุมัติ)
  const actingOptions = team.length
    ? await db
        .select({ e: employees })
        .from(users)
        .innerJoin(employees, eq(users.employeeId, employees.id))
        .where(and(ne(users.role, "employee"), ne(employees.id, u.employeeId!), activeStaff))
        .orderBy(asc(employees.code))
    : [];
  const today = bkkDateStr();
  const actingActive = !!e?.actingApproverId && !!e.actingUntil && e.actingUntil >= today;
  const canEdit = true; // พนักงานแก้โปรไฟล์/รูปของตัวเองได้เสมอ

  return (
    <>
      <Flash ok={sp.ok} error={sp.error} />

      {/* ส่วนหัวโปรไฟล์ */}
      <section className="relative mb-6 overflow-hidden rounded-3xl border border-brand-200 bg-white shadow-card">
        <div className="h-28 bg-[radial-gradient(circle_at_20%_20%,#dcc4a0,transparent_55%),linear-gradient(120deg,#78593a,#2c1e0f)] sm:h-32" />
        <div className="flex flex-col items-center gap-4 px-5 pb-6 sm:flex-row sm:items-end sm:gap-6 sm:px-8">
          <div className="-mt-16 sm:-mt-14">
            {e && canEdit ? (
              <PhotoUploader employeeId={e.id} name={u.displayName} version={u.photoVersion} back="/account" size={120} />
            ) : (
              <Avatar name={u.displayName} employeeId={e?.id} version={u.photoVersion} size={120} className="shadow-md ring-4 ring-white" />
            )}
          </div>
          <div className="min-w-0 flex-1 text-center sm:pb-1 sm:text-left">
            <h1 className="text-2xl font-semibold text-brand-900">
              {e ? fullName(e) : u.displayName}
              {e?.nickname && <span className="ml-2 text-lg font-normal text-brand-600">({e.nickname})</span>}
            </h1>
            <p className="mt-0.5 text-[15px] text-brand-700">{[row?.pos, row?.dept, row?.branch].filter(Boolean).join(" · ") || ROLE_LABEL[u.role]}</p>
            <div className="mt-2 flex flex-wrap justify-center gap-1.5 sm:justify-start">
              {e && <Badge tone="gold">รหัส {e.code}</Badge>}
              <Badge tone="blue">{ROLE_LABEL[u.role]}</Badge>
              {e && <Badge tone={e.status === "active" ? "green" : "amber"}>{STATUS_LABEL[e.status]}</Badge>}
            </div>
            {e?.bio && <p className="mt-3 max-w-2xl text-sm whitespace-pre-line text-stone-600">{e.bio}</p>}
          </div>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          {e ? (
            <Card title="ข้อมูลส่วนตัว" subtitle={canEdit ? "ข้อมูลส่วนนี้คุณแก้ไขได้เอง" : "ฝ่ายบุคคลปิดการแก้ไขด้วยตนเอง — หากต้องการเปลี่ยน ให้ติดต่อฝ่ายบุคคล"}>
              <form action={saveMyProfile}>
                <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
                  <Field label="ชื่อเล่น">
                    <Input name="nickname" defaultValue={e.nickname ?? ""} maxLength={40} />
                  </Field>
                  <Field label="เบอร์โทร">
                    <Input name="phone" type="tel" inputMode="tel" defaultValue={e.phone ?? ""} />
                  </Field>
                  <Field label="อีเมล">
                    <Input name="email" type="email" defaultValue={e.email ?? ""} />
                  </Field>
                  <Field label="LINE ID">
                    <Input name="lineId" defaultValue={e.lineId ?? ""} autoCapitalize="none" />
                  </Field>
                  <Field label="ที่อยู่ปัจจุบัน" className="sm:col-span-2">
                    <Textarea name="address" rows={2} defaultValue={e.address ?? ""} />
                  </Field>
                  <Field label="ผู้ติดต่อกรณีฉุกเฉิน">
                    <Input name="emergencyName" placeholder="ชื่อ (ความสัมพันธ์)" defaultValue={e.emergencyName ?? ""} />
                  </Field>
                  <Field label="เบอร์ผู้ติดต่อฉุกเฉิน">
                    <Input name="emergencyPhone" type="tel" inputMode="tel" defaultValue={e.emergencyPhone ?? ""} />
                  </Field>
                  <Field label="แนะนำตัวสั้นๆ" hint="ไม่เกิน 300 ตัวอักษร · แสดงบนโปรไฟล์ของคุณ" className="sm:col-span-2">
                    <Textarea name="bio" rows={2} maxLength={300} defaultValue={e.bio ?? ""} />
                  </Field>
                  {canEdit && (
                    <div className="sm:col-span-2">
                      <SubmitButton>บันทึกโปรไฟล์</SubmitButton>
                    </div>
                  )}
                </fieldset>
              </form>
            </Card>
          ) : (
            <Card title="บัญชีผู้ดูแลระบบ">
              <p className="text-sm text-stone-600">บัญชีนี้ไม่ได้ผูกกับข้อมูลพนักงาน จึงไม่มีโปรไฟล์ส่วนตัว</p>
            </Card>
          )}

          {e && (
            <Card title="ข้อมูลการทำงาน" subtitle="หากข้อมูลไม่ถูกต้อง กรุณาแจ้งฝ่ายบุคคล">
              <dl className="grid gap-x-6 sm:grid-cols-2">
                <InfoRow label="ตำแหน่ง" value={row?.pos} />
                <InfoRow label="แผนก" value={row?.dept} />
                <InfoRow label="สาขา" value={row?.branch} />
                <InfoRow label="กะการทำงาน" value={row?.shift ?? "08:00-17:00"} />
                <InfoRow label="หัวหน้างาน (อนุมัติคำขอขั้นแรก)" value={head ? fullName(head) : "ไม่มี — คำขอส่งตรงถึงฝ่ายบุคคล"} />
                <InfoRow label="วันเริ่มงาน" value={fmtDate(e.startDate)} />
              </dl>
            </Card>
          )}

          {team.length > 0 && (
            <Card title="ผู้อนุมัติแทนระหว่างลา" subtitle={`คุณเป็นหัวหน้าของ ${team.length} คน — ตั้งคนอนุมัติแทนตอนลา คำขอจะได้ไม่ค้าง (คุณยังอนุมัติเองได้ตามปกติ)`}>
              <form action={setActingApprover} key={`${e?.actingApproverId}-${e?.actingUntil}`} className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
                <div>
                  <span className="mb-1 block text-sm font-medium text-brand-800">ผู้อนุมัติแทน</span>
                  <EmployeePicker
                    name="actingApproverId"
                    allowClear="ไม่มี"
                    defaultValue={actingActive ? (e?.actingApproverId ?? undefined) : undefined}
                    options={actingOptions.map(({ e: x }) => ({ id: x.id, code: x.code, name: fullName(x), nickname: x.nickname }))}
                  />
                </div>
                <Field label="ถึงวันที่">
                  <DateInput name="actingUntil" min={today} defaultValue={actingActive ? (e?.actingUntil ?? "") : ""} />
                </Field>
                <SubmitButton>บันทึกผู้อนุมัติแทน</SubmitButton>
              </form>
              {actingActive && <p className="mt-2 text-sm text-emerald-700">กำลังมีผล ถึง {fmtDate(e!.actingUntil)}</p>}
            </Card>
          )}

          {myContracts.length > 0 && (
            <Card title="สัญญาจ้างของฉัน">
              <ul className="divide-y divide-brand-100">
                {myContracts.map((c) => (
                  <li key={c.id}>
                    <Link href={`/contracts/${c.id}`} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                      <span>
                        <span className="block font-medium text-brand-900">สัญญาจ้าง {c.terms.name}</span>
                        <span className="text-xs text-stone-500">ทำสัญญาเมื่อ {fmtDate(c.contractDate)}</span>
                      </span>
                      <span className="text-brand-700">เปิดดู</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {licenses.length > 0 && (
            <Card title="ใบอนุญาต / ใบรับรองของฉัน" subtitle="ระบบเตือนล่วงหน้าก่อนหมดอายุ 60 / 30 / 7 วัน">
              <ul className="divide-y divide-brand-100">
                {licenses.map((l) => {
                  const st = licenseStatus(l.expiresAt);
                  return (
                    <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block font-medium text-brand-900">{l.name}</span>
                        <span className="text-xs text-stone-500">
                          {l.licenseNo ? `เลขที่ ${l.licenseNo} · ` : ""}
                          {l.expiresAt ? `หมดอายุ ${fmtDate(l.expiresAt)}` : "ไม่มีวันหมดอายุ"}
                        </span>
                      </span>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-5">
          <Card title="การแจ้งเตือนบนเครื่องนี้">
            <PushToggle compact />
          </Card>

          {myWarnings.length > 0 && (
            <div id="warnings" className="scroll-mt-24">
              <Card title="ใบเตือนของฉัน" subtitle="แต่ละใบมีผลตามวันที่ระบุในใบเตือน" actions={<MoreLink href="/warnings">ดูทั้งหมด</MoreLink>}>
                <ul className="space-y-2">
                  {myWarnings.slice(0, 2).map((w) => {
                    const st = warningStatus(w);
                    return (
                      <li key={w.id}>
                        <Link
                          href={`/warnings/${w.id}`}
                          className="flex items-center justify-between gap-2 rounded-2xl border border-brand-100 p-3 text-sm hover:bg-brand-50/60"
                        >
                          <span className="min-w-0">
                            <span className="block font-medium text-brand-900">{w.category}</span>
                            <span className="block text-xs text-stone-500">
                              {fmtDate(w.incidentDate)} · {wcfg.level[w.level].name}
                            </span>
                          </span>
                          <Badge tone={WARNING_STATUS[st].tone}>{st === "pending" ? "กรุณากดรับทราบ" : WARNING_STATUS[st].label}</Badge>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </div>
          )}

          <Card title="ความปลอดภัย" subtitle={`ชื่อผู้ใช้ ${u.username}`}>
            <form action={changePassword} className="space-y-3">
              <Field label="รหัสผ่านปัจจุบัน">
                <Input name="current" type="password" autoComplete="current-password" required />
              </Field>
              <Field label="รหัสผ่านใหม่" hint="อย่างน้อย 8 ตัวอักษร">
                <Input name="next" type="password" autoComplete="new-password" minLength={8} required />
              </Field>
              <Field label="ยืนยันรหัสผ่านใหม่">
                <Input name="confirm" type="password" autoComplete="new-password" minLength={8} required />
              </Field>
              <SubmitButton variant="secondary">เปลี่ยนรหัสผ่าน</SubmitButton>
            </form>
          </Card>

          {u.employeeId && (
            <Card title="มือถือที่ใช้ลงเวลา">
              {creds.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-brand-300 bg-brand-50/60 p-4 text-center text-sm text-brand-800">
                  ยังไม่เคยสแกนหน้าลงเวลาบนมือถือ
                  <MoreLink href="/checkin" className="mt-2">
                    ไปหน้าสแกนเข้า-ออกงาน
                  </MoreLink>
                </div>
              ) : (
                <ul className="space-y-2 text-sm">
                  {creds.map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-3 rounded-2xl border border-brand-100 bg-brand-50/50 p-3">
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-brand-900">{c.deviceName || "มือถือ"}</span>
                        <span className="block text-xs text-stone-500">ใช้ล่าสุด {fmtDateTime(c.lastUsedAt)}</span>
                      </span>
                      <Badge tone="green">ใช้งานได้</Badge>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-xs text-stone-500">มือถือที่คุณใช้สแกนหน้าลงเวลา ถ้ามือถือหายหรือเปลี่ยนเครื่อง ให้แจ้งฝ่ายบุคคล</p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
