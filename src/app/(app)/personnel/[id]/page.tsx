import { and, asc, desc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { employeeLicenses, employeePhotos, employees, employmentContracts, trustedDevices, users, warnings } from "@/db/schema";
import { Icon } from "@/components/icons";
import { PhotoUploader } from "@/components/photo-uploader";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Card, Checkbox, Field, Flash, Input, LinkButton, MoreLink, PageHeader, Select } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { bkkDateStr, fmtDate, fmtDateTime } from "@/lib/time";
import { fullName, ROLE_LABEL } from "@/lib/util";
import { isActiveWarning, WARNING_STATUS, WARNING_TONE, warningStatus } from "@/lib/warning";
import { getWarningConfig } from "@/lib/warning-config";
import { DateInput } from "@/components/date-time-input";
import { isFinanceAll } from "@/lib/finance";
import { isPassport } from "@/lib/identity";
import { deactivateEmployee, reactivateEmployee, removeDevice, resetPasswordToId, saveAccount } from "../actions";
import { EmployeeForm } from "../employee-form";
import { LicenseForm, LicenseList } from "../licenses/license-ui";

export default async function EmployeePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireRole("admin", "hr");
  const { id } = await params;
  const sp = await searchParams;
  const [e] = await db
    .select()
    .from(employees)
    .where(eq(employees.id, Number(id)));
  if (!e) notFound();
  const [[account], [photo], warns, licenses, contracts] = await Promise.all([
    db.select().from(users).where(eq(users.employeeId, e.id)),
    db.select({ at: employeePhotos.updatedAt }).from(employeePhotos).where(eq(employeePhotos.employeeId, e.id)),
    db.select().from(warnings).where(eq(warnings.employeeId, e.id)).orderBy(desc(warnings.incidentDate)),
    db.select().from(employeeLicenses).where(eq(employeeLicenses.employeeId, e.id)).orderBy(asc(employeeLicenses.expiresAt)),
    db.select().from(employmentContracts).where(eq(employmentContracts.employeeId, e.id)).orderBy(desc(employmentContracts.contractDate)),
  ]);
  const activeWarns = warns.filter((w) => isActiveWarning(w));
  const wcfg = await getWarningConfig();
  const creds = account
    ? await db.select().from(trustedDevices).where(and(eq(trustedDevices.userId, account.id), isNull(trustedDevices.revokedAt))).orderBy(desc(trustedDevices.createdAt))
    : [];
  const roleOptions = Object.entries(ROLE_LABEL)
    .filter(([r]) => r !== "admin" || me.role === "admin")
    .map(([value, label]) => ({ value, label }));

  return (
    <>
      <PageHeader
        title={fullName(e)}
        subtitle={`รหัส ${e.code}`}
        actions={
          <>
          {e.status !== "resigned" && <LinkButton href={`/organization/leave-entitlements?employee=${e.id}`} variant="secondary">
            สิทธิ์การลา
          </LinkButton>}
          <LinkButton href={`/attendance/me?employee=${e.id}`} variant="secondary">
            ดูเวลาทำงาน
          </LinkButton>
          </>
        }
      />
      <Flash ok={sp.ok} error={sp.error} />
      {e.status === "resigned" && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-3xl border border-stone-200 bg-stone-50 px-4 py-3 text-stone-700 shadow-card">
          <Icon name="alert" className="size-5 shrink-0" />
          <span className="min-w-0 flex-1 text-[15px] sm:text-sm">
            <b className="font-semibold">ปิดการใช้งานแล้ว · {e.endNote || "พ้นสภาพ"}</b>
            <span className="block">วันที่ {e.endDate ? fmtDate(e.endDate) : "-"} · เข้าระบบไม่ได้ ไม่อยู่ในตารางเวรและรายชื่อลงเวลา</span>
          </span>
          {me.employeeId !== e.id && (
            <form action={reactivateEmployee}>
              <input type="hidden" name="employeeId" value={e.id} />
              <SubmitButton variant="secondary" confirm={`เปิดใช้งาน ${e.firstName} อีกครั้ง? บัญชีจะเข้าระบบได้ทันที และสถานะกลับเป็นพนักงานประจำ`} confirmLabel="เปิดใช้งาน">
                เปิดใช้งานอีกครั้ง
              </SubmitButton>
            </form>
          )}
        </div>
      )}
      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <EmployeeForm employee={e} />
        <div className="space-y-5">
          <Card title="รูปโปรไฟล์" subtitle="พนักงานเปลี่ยนเองได้ที่หน้าโปรไฟล์">
            <PhotoUploader employeeId={e.id} name={fullName(e)} version={photo?.at.getTime() ?? null} back={`/personnel/${e.id}`} />
          </Card>
          <Card
            title="ประวัติใบเตือน"
            subtitle={warns.length ? `มีผลอยู่ ${activeWarns.length} ใบ · ทั้งหมด ${warns.length} ใบ` : "ยังไม่เคยได้รับใบเตือน"}
            actions={
              <Link
                href={`/warnings/new?employee=${e.id}`}
                className="inline-flex items-center gap-1 rounded-full border border-brand-200 px-3 py-1 text-xs font-medium text-brand-800 hover:bg-brand-50"
              >
                <Icon name="plus" className="size-3.5" />
                ออกใบเตือน
              </Link>
            }
          >
            {warns.length > 0 && (
              <ul className="space-y-2">
                {warns.slice(0, 4).map((w) => {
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
                            {fmtDate(w.incidentDate)} · {WARNING_STATUS[st].label}
                          </span>
                        </span>
                        <Badge tone={st === "voided" || st === "expired" ? "gray" : WARNING_TONE[w.level]}>{wcfg.level[w.level].name}</Badge>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {warns.length > 4 && (
              <MoreLink href={`/warnings?employee=${e.id}`} className="mt-3">
                ดูทั้งหมด {warns.length} ใบ
              </MoreLink>
            )}
          </Card>

          <Card title="บัญชีเข้าใช้งาน">
            <form action={saveAccount} className="space-y-3">
              <input type="hidden" name="employeeId" value={e.id} />
              <Field label="ชื่อผู้ใช้">
                <Input name="username" required autoCapitalize="none" defaultValue={account?.username ?? e.code.toLowerCase()} />
              </Field>
              <Field label="สิทธิ์">
                <Select name="role" defaultValue={account?.role ?? "employee"} options={roleOptions} />
              </Field>
              <Field label={account ? "ตั้งรหัสผ่านใหม่" : "รหัสผ่านเริ่มต้น"} hint={account ? "เว้นว่างถ้าไม่ต้องการเปลี่ยน" : "อย่างน้อย 8 ตัวอักษร"}>
                <Input name="password" type="password" autoComplete="new-password" minLength={8} required={!account} />
              </Field>
              {isFinanceAll(me) ? (
                <Field
                  label="สิทธิ์ดูการเงิน"
                  hint="เมนูเงินเดือน สลิปทุกคน โบนัส ภาษี รายงานที่มีตัวเงิน · สลิปของตัวเองทุกคนเห็นเสมอ · ฝ่ายบุคคล (HR) ใส่ข้อมูลเงินเดือนของสาขาตัวเองได้อยู่แล้ว ถึงจะตั้ง “ไม่เห็น”"
                >
                  <Select
                    name="financeAccess"
                    defaultValue={account?.financeAccess ?? "none"}
                    options={[
                      { value: "none", label: "ไม่เห็น" },
                      { value: "branch", label: "เฉพาะสาขาตัวเอง (ดูอย่างเดียว)" },
                      { value: "all", label: "ทุกสาขา (แก้ไข คำนวณ ปิดงวดได้)" },
                    ]}
                  />
                </Field>
              ) : null}
              <Checkbox name="active" label="เปิดใช้งานบัญชี" defaultChecked={account?.active ?? true} />
              {account?.lastLoginAt && <p className="text-xs text-stone-400">เข้าระบบล่าสุด {fmtDateTime(account.lastLoginAt)}</p>}
              {account && (
                <p className="text-xs text-stone-400">
                  แอป:{" "}
                  {account.appInstalledAt
                    ? `ติดตั้งแล้ว${account.appPlatform ? ` (${{ ios: "iPhone", android: "Android", pc: "คอม" }[account.appPlatform]})` : ""} ${fmtDateTime(account.appInstalledAt)}`
                    : "ยังไม่ติดตั้ง"}
                </p>
              )}
              <div>
                <SubmitButton>{account ? "บันทึกบัญชี" : "สร้างบัญชี"}</SubmitButton>
              </div>
            </form>
            {account && (
              <form action={resetPasswordToId} className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-brand-50/70 px-4 py-3">
                <input type="hidden" name="employeeId" value={e.id} />
                <span className="text-sm leading-snug text-brand-900">
                  <b className="block">ลืมรหัสผ่าน?</b>
                  <span className="text-xs text-stone-600">รีเซ็ตเป็น 5 ตัวท้าย{isPassport(e.nationalId, e.nationality) ? "พาสปอร์ต" : "บัตรประชาชน"}{e.nationalId ? ` (…${String(e.nationalId).replace(/[^0-9A-Za-z]/g, "").slice(-5).replace(/./g, "•")})` : ""} · ปลดล็อกให้ด้วย · เข้าแล้วต้องตั้งรหัสใหม่</span>
                </span>
                <SubmitButton variant="secondary" confirm={`รีเซ็ตรหัสผ่านของ ${e.firstName} เป็น 5 ตัวท้าย${isPassport(e.nationalId, e.nationality) ? "พาสปอร์ต" : "บัตรประชาชน"}? รหัสเดิมจะใช้ไม่ได้ทันที`} confirmLabel="รีเซ็ต">
                  รีเซ็ตรหัสผ่าน
                </SubmitButton>
              </form>
            )}
          </Card>

          {e.status !== "resigned" && me.employeeId !== e.id && (
            <Card title="ปิดการใช้งานระบบ" subtitle="ลาออก / เลิกจ้าง / หมดสัญญา — บัญชีจะเข้าระบบไม่ได้ทันที">
              <form action={deactivateEmployee} className="space-y-3">
                <input type="hidden" name="employeeId" value={e.id} />
                <Field label="วันที่พ้นสภาพ (วันทำงานวันสุดท้าย)">
                  <DateInput name="endDate" required defaultValue={e.endDate ?? bkkDateStr()} />
                </Field>
                <Field label="หมายเหตุ">
                  <Input name="endNote" maxLength={200} defaultValue="ลาออก" placeholder="เช่น ลาออก / เลิกจ้าง / หมดสัญญา" />
                </Field>
                <SubmitButton variant="danger" confirm={`ปิดการใช้งาน ${fullName(e)}?\nบัญชีจะเข้าระบบไม่ได้ทันที เปิดกลับได้ภายหลัง`} confirmLabel="ปิดการใช้งาน">
                  ปิดการใช้งาน
                </SubmitButton>
              </form>
            </Card>
          )}

          <Card title="สัญญาจ้าง" actions={<MoreLink href={`/contracts/new?employee=${e.id}`}>+ ออกสัญญา</MoreLink>}>
            {contracts.length === 0 ? (
              <p className="text-sm text-stone-500">ยังไม่มีสัญญาจ้างในระบบ</p>
            ) : (
              <ul className="divide-y divide-brand-100">
                {contracts.map((c) => (
                  <li key={c.id}>
                    <Link href={`/contracts/${c.id}`} className="flex items-center justify-between gap-2 py-2 text-sm hover:text-brand-900">
                      <span className="min-w-0">
                        <span className="block font-medium text-brand-900">{c.terms.name}</span>
                        <span className="text-xs text-stone-500">
                          ทำสัญญา {fmtDate(c.contractDate)} · {c.kind === "permanent" ? "ประจำ" : "ชั่วคราว"}
                        </span>
                      </span>
                      <Icon name="chevronRight" className="size-4 shrink-0 text-brand-400" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div id="licenses" className="scroll-mt-24">
            <Card title="ใบอนุญาต / ใบรับรอง" subtitle="เตือนพนักงานและ HR ก่อนหมดอายุ 60 / 30 / 7 วัน">
              <LicenseList items={licenses} back={`/personnel/${e.id}#licenses`} />
              <details className="mt-3 rounded-2xl bg-brand-50/60 p-3">
                <summary className="cursor-pointer text-sm font-medium text-brand-800">+ เพิ่มใบอนุญาต</summary>
                <div className="mt-3">
                  <LicenseForm employeeId={e.id} back={`/personnel/${e.id}#licenses`} />
                </div>
              </details>
            </Card>
          </div>

          <Card title="มือถือที่ใช้ลงเวลา">
            {!account ? (
              <p className="text-sm text-stone-500">สร้างบัญชีก่อน แล้วให้พนักงานเข้าสู่ระบบบนมือถือและสแกนหน้าลงเวลา</p>
            ) : creds.length === 0 ? (
              <p className="text-sm text-stone-500">ยังไม่เคยสแกนหน้าลงเวลาบนมือถือ</p>
            ) : (
              <ul className="space-y-3">
                {creds.map((c) => (
                  <li key={c.id} className="rounded-lg border border-stone-200 p-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{c.deviceName || "อุปกรณ์"}</span>
                      <Badge tone="green">ใช้งานได้</Badge>
                    </div>
                    <div className="mt-1 text-xs text-stone-500">
                      สแกนครั้งแรก {fmtDateTime(c.createdAt)}
                      <br />
                      ใช้ล่าสุด {fmtDateTime(c.lastUsedAt)}
                    </div>
                    <form action={removeDevice} className="mt-2">
                      <input type="hidden" name="employeeId" value={e.id} />
                      <input type="hidden" name="deviceId" value={c.id} />
                      <SubmitButton variant="secondary" confirm="เลิกจำมือถือเครื่องนี้? เครื่องนี้จะไม่อยู่ในรายการมือถือที่ใช้ลงเวลาของพนักงานคนนี้" confirmLabel="เลิกจำเครื่องนี้">
                        เลิกจำมือถือเครื่องนี้
                      </SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-stone-400">
              มือถือที่พนักงานใช้สแกนหน้าลงเวลา (ระบบจำให้เองตอนสแกนครั้งแรก) · ถ้ามือถือหายหรือส่งต่อให้คนอื่น ให้กดเลิกจำที่นี่
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}
