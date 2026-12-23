"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { DateInput } from "@/components/date-time-input";
import { Icon } from "@/components/icons";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { NATIONALITIES, cleanPassport } from "@/lib/identity";
import { holdPassword } from "@/lib/save-password";
import { checkSignup, nationalIdProblem, type Lang, type SignupProblem } from "@/lib/signup-check";
import { enName } from "@/lib/signup-names";
import { cn } from "@/lib/util";
import { signup, type SignupState } from "./actions";

/** code = รหัสพนักงานที่ตำแหน่งนี้จะได้ (รันต่อตามระบบ · ยืนยันอีกครั้งตอนบันทึก) */
export type Dept = { id: number; name: string; positions: Array<{ id: number; name: string; code: string }> };

/** ฟอร์มสมัครใช้งาน: เรียงเป็นขั้น ① งาน + รหัสพนักงาน (ระบบออกให้ ล็อกไว้) ② ข้อมูลส่วนตัว ③ ติดต่อ ④ ที่อยู่ ⑤ แนะนำตัว ⑥ รหัสผ่าน — มือถือกรอกง่าย ช่องเรียงลงมา */
export function SignupForm({ lang, depts, branches }: { lang: Lang; depts: Dept[]; branches: Array<{ id: number; name: string }> }) {
  const t = (th: string, en: string) => (lang === "en" ? en : th);
  const nameOf = (name: string) => (lang === "en" ? enName(name) : name);
  const [state, action] = useActionState<SignupState, FormData>(send, { n: 0 });
  const v = state.values ?? {};
  const [deptId, setDeptId] = useState(v.departmentId ?? (depts.length === 1 ? String(depts[0].id) : ""));
  const [posId, setPosId] = useState(v.positionId ?? "");
  const dept = depts.find((d) => String(d.id) === deptId);
  const code = dept?.positions.find((p) => String(p.id) === posId)?.code;

  // รหัสผ่านเก็บไว้บนหน้าจอ: ถ้าเซิร์ฟเวอร์แจ้งปัญหากลับมา ไม่ต้องพิมพ์ใหม่
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  // เลขบัตร: รับเฉพาะตัวเลข ล็อกไว้ 13 ตัว และนับให้เห็นว่ากรอกไปกี่ตัว · ครบ 13 แล้วบอกทันทีว่าถูกหรือผิด
  const [nid, setNid] = useState("");
  // ชาวต่างชาติ: ใช้เลขพาสปอร์ต + สัญชาติแทน (เลขของแต่ละแบบเก็บแยกกัน สลับไปมาไม่หาย)
  const [passport, setPassport] = useState(false);
  const [passNo, setPassNo] = useState("");
  const [nation, setNation] = useState("");
  const nidWrong = nid.length === 13 ? nationalIdProblem(nid)?.[lang] : undefined;
  const nidOk = nid.length === 13 && !nidWrong;

  // ปัญหาที่ต้องแก้: ตรวจบนหน้าจอก่อนส่ง (local) ถ้าไม่มีใช้ที่เซิร์ฟเวอร์ตอบกลับ · ขึ้นข้างปุ่มสมัครและใต้ช่องที่ผิด แล้วเลื่อนไปที่ช่องนั้น
  const formRef = useRef<HTMLFormElement>(null);
  const [local, setLocal] = useState<{ n: number; problem?: SignupProblem } | null>(null);
  const problem = local?.n === state.n ? local.problem : state.problem;
  useEffect(() => {
    if (!problem?.field) return;
    const item = formRef.current?.elements.namedItem(problem.field);
    const el = item instanceof RadioNodeList ? item[0] : item;
    if (!(el instanceof HTMLElement)) return;
    const box = el.closest("[data-field]") ?? el;
    box.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus({ preventScroll: true });
  }, [problem]);
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    const values = Object.fromEntries([...new FormData(e.currentTarget)].map(([k, x]) => [k, String(x)]));
    const found = checkSignup(values, pw, pw2);
    if (found) e.preventDefault();
    setLocal(found ? { n: state.n, problem: found } : null);
  };
  // แก้ช่องที่ผิดแล้ว → เอาข้อความออก
  const onChange = (e: React.FormEvent<HTMLFormElement>) => {
    const name = (e.target as HTMLInputElement).name;
    if (problem && (!problem.field || name === problem.field || (name === "docType" && ["nationalId", "nationality", "nationalityOther"].includes(problem.field)))) setLocal({ n: state.n });
  };
  const err = (name: string) => (problem?.field === name ? problem.msg[lang] : undefined);

  // HR เพิ่มคนในชีตหรือมีคนอื่นสมัครไปก่อนระหว่างกรอก → เลขบนหน้าจอเลื่อนเป็นเลขถัดไปเอง (ข้อมูลที่กรอกไว้ไม่หาย) · ปิดหน้าจอไว้ไม่ดึง
  const router = useRouter();
  useEffect(() => {
    const refresh = () => document.visibilityState === "visible" && router.refresh();
    const t = setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);

  return (
    // key ใหม่ทุกครั้งที่ส่ง: ช่องที่กรอกไว้กลับมาครบ (ค่าจากเซิร์ฟเวอร์) เมื่อมีข้อผิดพลาด
    <form ref={formRef} action={action} key={state.n} onSubmit={onSubmit} onChange={onChange} noValidate className="space-y-4 pb-36">
      {/* กับดักบอท: คนมองไม่เห็น */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] size-px opacity-0" />

      <Step n={1} title={t("งานของคุณ", "Your job")} hint={t("เลือกแผนกและตำแหน่ง ระบบจะออกรหัสพนักงานให้เอง", "Choose your department and position. Your employee ID is created for you")}>
        <p className="mb-2 text-sm font-medium text-brand-800">{t("แผนก", "Department")}</p>
        <div data-field className="grid grid-cols-2 gap-2">
          {depts.map((d) => (
            <label
              key={d.id}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-2xl border px-4 py-3 text-[15px] transition",
                deptId === String(d.id) ? "border-brand-500 bg-brand-50 font-semibold text-brand-900 ring-2 ring-brand-200" : "border-brand-200 hover:bg-brand-50/60",
              )}
            >
              <input
                type="radio"
                name="departmentId"
                value={d.id}
                checked={deptId === String(d.id)}
                onChange={() => {
                  setDeptId(String(d.id));
                  setPosId("");
                }}
                className="accent-brand-700"
              />
              <JobName name={d.name} lang={lang} />
            </label>
          ))}
        </div>
        <Problem text={err("departmentId")} />

        {dept && (
          <>
            <p className="mt-4 mb-2 text-sm font-medium text-brand-800">{t("ตำแหน่งของคุณ", "Your position")}</p>
            <div data-field className="grid gap-2 sm:grid-cols-2">
              {dept.positions.map((p) => (
                <label
                  key={p.id}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition",
                    posId === String(p.id) ? "border-brand-500 bg-brand-50 font-semibold text-brand-900" : "border-brand-200 hover:bg-brand-50/60",
                  )}
                >
                  <input type="radio" name="positionId" value={p.id} checked={posId === String(p.id)} onChange={() => setPosId(String(p.id))} className="accent-brand-700" />
                  <JobName name={p.name} lang={lang} />
                </label>
              ))}
            </div>
            <Problem text={err("positionId")} />
          </>
        )}

        <div className="mt-4">
          <p className="mb-1.5 text-sm font-medium text-brand-800">{t("รหัสพนักงาน", "Employee ID")}</p>
          <div className="flex min-h-12 items-center gap-2.5 rounded-2xl border border-brand-200 bg-stone-50 px-4 text-stone-600" aria-live="polite">
            <Icon name="key" className="size-[18px] shrink-0 text-brand-400" />
            {code ? <span className="font-mono text-[17px] font-semibold tracking-wide text-brand-900">{code}</span> : <span className="text-sm text-stone-400">{t("เลือกแผนกและตำแหน่งก่อน", "Choose a department and position first")}</span>}
            <span className="ml-auto shrink-0 rounded-full bg-white px-2 py-0.5 text-xs text-stone-500 ring-1 ring-brand-100">{t("ระบบออกให้", "Automatic")}</span>
          </div>
          <p className="mt-1 text-xs text-stone-500">{t("รันต่อจากรหัสล่าสุดในทะเบียนพนักงาน · ถ้ามีคนได้เลขนี้ไปก่อน ระบบจะเลื่อนเป็นเลขถัดไปให้ · แก้เองไม่ได้", "The next number in the staff register. If someone else gets it first, you get the one after it. You cannot change it")}</p>
        </div>

        <Field label={t("สาขาที่ทำงาน", "Branch")} className="mt-4">
          <Select name="branchId" required placeholder={t("เลือกสาขา", "Choose a branch")} defaultValue={v.branchId ?? (branches.length === 1 ? String(branches[0].id) : "")} options={branches.map((b) => ({ value: b.id, label: nameOf(b.name) }))} {...mark(err("branchId"))} />
          <Problem text={err("branchId")} />
        </Field>
      </Step>

      <Step n={2} title={t("ข้อมูลส่วนตัว", "Personal details")}>
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr_1fr]">
          <Field label={t("คำนำหน้า", "Title")}>
            <Select name="prefix" placeholder="-" defaultValue={v.prefix ?? ""} options={[["นาย", "Mr."], ["นาง", "Mrs."], ["นางสาว", "Miss / Ms."]].map(([th, en]) => ({ value: th, label: t(th, en) }))} />
          </Field>
          <Field label={t("ชื่อ *", "First name *")}>
            <Input name="firstName" required defaultValue={v.firstName} autoComplete="given-name" {...mark(err("firstName"))} />
            <Problem text={err("firstName")} />
          </Field>
          <Field label={t("นามสกุล *", "Last name *")}>
            <Input name="lastName" required defaultValue={v.lastName} autoComplete="family-name" {...mark(err("lastName"))} />
            <Problem text={err("lastName")} />
          </Field>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label={t("ชื่อเล่น *", "Nickname *")}>
            <Input name="nickname" required defaultValue={v.nickname} {...mark(err("nickname"))} />
            <Problem text={err("nickname")} />
          </Field>
          <Field label={t("วันเกิด", "Date of birth")}>
            <DateInput name="birthDate" lang={lang} defaultValue={v.birthDate || undefined} />
          </Field>
        </div>

        <p className="mt-4 mb-2 text-sm font-medium text-brand-800">{t("เอกสารยืนยันตัวตน", "Identity document")}</p>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              [false, "id", t("บัตรประชาชน", "Thai ID card")],
              [true, "passport", t("พาสปอร์ต", "Passport")],
            ] as const
          ).map(([isPass, value, label]) => (
            <label
              key={value}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition",
                passport === isPass ? "border-brand-500 bg-brand-50 font-semibold text-brand-900" : "border-brand-200 hover:bg-brand-50/60",
              )}
            >
              <input type="radio" name="docType" value={value} checked={passport === isPass} onChange={() => setPassport(isPass)} className="accent-brand-700" />
              {label}
            </label>
          ))}
        </div>
        {passport ? (
          <div className="mt-3 grid items-start gap-3 sm:grid-cols-2">
            <Field label={t("เลขพาสปอร์ต *", "Passport number *")}>
              <Input
                key="passport"
                name="nationalId"
                required
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={passNo}
                onChange={(e) => setPassNo(cleanPassport(e.target.value).slice(0, 15))}
                {...mark(err("nationalId"))}
              />
              <span className="mt-1 block text-xs text-stone-500">{t("ตัวอักษรและตัวเลข ตามหน้าพาสปอร์ต", "Letters and numbers, as shown on your passport")}</span>
              <Problem text={err("nationalId")} />
            </Field>
            <div className="space-y-2">
              <Field label={t("สัญชาติ *", "Nationality *")}>
                <Select
                  name="nationality"
                  required
                  placeholder={t("เลือกสัญชาติ", "Choose your nationality")}
                  value={nation}
                  onChange={(e) => setNation(e.target.value)}
                  options={[...NATIONALITIES.map(([th, en]) => ({ value: th, label: t(th, en) })), { value: "other", label: t("อื่น ๆ (พิมพ์เอง)", "Other (type it)") }]}
                  {...mark(err("nationality"))}
                />
                <Problem text={err("nationality")} />
              </Field>
              {nation === "other" && (
                <>
                  <Input name="nationalityOther" maxLength={40} aria-label={t("พิมพ์สัญชาติ", "Type your nationality")} placeholder={t("พิมพ์สัญชาติ", "Type your nationality")} defaultValue={v.nationalityOther} {...mark(err("nationalityOther"))} />
                  <Problem text={err("nationalityOther")} />
                </>
              )}
            </div>
          </div>
        ) : (
          <Field label={t("เลขบัตรประชาชน *", "Thai ID number *")} className="mt-3 sm:max-w-[calc(50%-0.375rem)]">
            <span className="relative block">
              <Input
                key="id"
                name="nationalId"
                required
                inputMode="numeric"
                autoComplete="off"
                value={nid}
                onChange={(e) => setNid(onlyDigits(e.target.value).slice(0, 13))}
                placeholder={t("13 หลัก", "13 digits")}
                {...mark(err("nationalId") ?? nidWrong)}
                style={{ paddingRight: "4.25rem" }}
              />
              <span aria-live="polite" className={cn("pointer-events-none absolute inset-y-0 right-3 flex items-center gap-1 text-xs font-medium tabular-nums", nidOk ? "text-emerald-700" : nidWrong ? "text-rose-700" : "text-stone-500")}>
                {nidOk && <Icon name="checkCircle" className="size-4" />}
                {nid.length}/13
              </span>
            </span>
            <Problem text={err("nationalId") ?? nidWrong} />
          </Field>
        )}
      </Step>

      <Step n={3} title={t("ช่องทางติดต่อ", "Contact")}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("เบอร์โทร *", "Phone number *")}>
            <Input name="phone" required type="tel" inputMode="tel" defaultValue={v.phone} autoComplete="tel" {...mark(err("phone"))} />
            <Problem text={err("phone")} />
          </Field>
          <Field label={t("อีเมล *", "Email *")} hint={t("ใช้เข้า KIN Care", "Used to log in to KIN Care")}>
            <Input name="email" type="email" required inputMode="email" defaultValue={v.email} autoComplete="email" {...mark(err("email"))} />
            <Problem text={err("email")} />
          </Field>
          <Field label="LINE ID">
            <Input name="lineId" defaultValue={v.lineId} />
          </Field>
        </div>
        <div className="mt-3 grid gap-3 rounded-2xl bg-brand-50/60 p-3 sm:grid-cols-2">
          <Field label={t("ผู้ติดต่อฉุกเฉิน *", "Emergency contact *")}>
            <Input name="emergencyName" required defaultValue={v.emergencyName} placeholder={t("ชื่อ (ความสัมพันธ์)", "Name (relationship)")} {...mark(err("emergencyName"))} />
            <Problem text={err("emergencyName")} />
          </Field>
          <Field label={t("เบอร์ผู้ติดต่อฉุกเฉิน *", "Emergency contact's phone *")}>
            <Input name="emergencyPhone" required type="tel" inputMode="tel" defaultValue={v.emergencyPhone} {...mark(err("emergencyPhone"))} />
            <Problem text={err("emergencyPhone")} />
          </Field>
        </div>
      </Step>

      <Step n={4} title={t("ที่อยู่", "Address")}>
        <Field label={t("ที่อยู่ปัจจุบัน (บรรทัดเดียว)", "Current address (one line)")}>
          <Textarea name="address" rows={2} defaultValue={v.address} />
        </Field>
        <p className="mt-4 mb-2 text-sm font-medium text-brand-800">
          {passport ? t("ที่อยู่ในประเทศไทย", "Address in Thailand") : t("ที่อยู่ตามบัตรประชาชน", "Address on your Thai ID card")} <span className="font-normal text-stone-500">{t("(ใช้ในสัญญาจ้าง)", "(used in your contract)")}</span>
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {(
            [
              ["addrNo", t("เลขที่", "House no.")],
              ["addrMoo", t("หมู่ที่", "Village no. (Moo)")],
              ["addrVillage", t("หมู่บ้าน / คอนโด", "Village / condo")],
              ["addrSoi", t("ตรอก / ซอย", "Soi")],
              ["addrRoad", t("ถนน", "Road")],
              ["addrSubdistrict", t("ตำบล / แขวง", "Subdistrict")],
              ["addrDistrict", t("อำเภอ / เขต", "District")],
              ["addrProvince", t("จังหวัด", "Province")],
              ["addrZip", t("รหัสไปรษณีย์", "Postal code")],
            ] as const
          ).map(([k, label]) => (
            <Field key={k} label={label}>
              <Input name={k} defaultValue={v[k]} {...(k === "addrZip" ? { inputMode: "numeric" as const, maxLength: 5 } : {})} />
            </Field>
          ))}
        </div>
      </Step>

      <Step n={5} title={t("แนะนำตัว", "About you")} hint={t("ไม่บังคับ · แสดงบนโปรไฟล์ของคุณ", "Optional. Shown on your profile")}>
        <Textarea name="bio" rows={2} defaultValue={v.bio} placeholder={t("เช่น ความถนัด ประสบการณ์", "For example, your skills and experience")} />
      </Step>

      <Step n={6} title={t("ตั้งรหัสผ่าน", "Set a password")} hint={t("อย่างน้อย 8 ตัวอักษร · KIN HR เข้าด้วยรหัสพนักงาน + รหัสผ่านนี้ · KIN Care เข้าด้วยอีเมล + รหัสผ่านนี้", "At least 8 characters. For KIN HR, log in with your employee ID. For KIN Care, log in with your email")}>
        {/* บอกตัวจัดการรหัสผ่านของมือถือว่าชื่อผู้ใช้คือรหัสพนักงาน (คนมองไม่เห็น ไม่ใช้ตอนบันทึก) */}
        <input type="text" name="username" autoComplete="username" value={code?.toLowerCase() ?? ""} readOnly tabIndex={-1} aria-hidden className="sr-only" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("รหัสผ่าน *", "Password *")}>
            <Input name="password" type="password" required minLength={8} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} {...mark(err("password"))} />
            <Problem text={err("password")} />
          </Field>
          <Field label={t("ยืนยันรหัสผ่าน *", "Confirm password *")}>
            <Input name="password2" type="password" required minLength={8} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} {...mark(err("password2"))} />
            <Problem text={err("password2")} />
          </Field>
        </div>
      </Step>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-brand-200/70 bg-white/90 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
        {problem && (
          <div role="alert" className="mx-auto mb-2.5 flex max-w-2xl items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
            <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
            <span>
              <b className="font-semibold">{t("ยังสมัครไม่สำเร็จ", "Not signed up yet")}</b> · {problem.msg[lang]}
            </span>
          </div>
        )}
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <p className="min-w-0 flex-1 text-xs text-stone-500">{t("สมัครแล้วใช้งานได้ทันที ระบบจะแจ้งรหัสพนักงานของคุณหลังสมัคร", "You can start right after signing up. We will show your employee ID")}</p>
          <Submit lang={lang} />
        </div>
      </div>
    </form>
  );
}

/** ส่งใบสมัคร · เน็ตหลุดหรือระบบขัดข้องก็ขึ้นข้อความบนหน้าเดิม ข้อมูลที่กรอกไม่หาย */
async function send(prev: SignupState, fd: FormData): Promise<SignupState> {
  try {
    return await signup(prev, fd);
  } catch (e) {
    // สมัครสำเร็จ = เซิร์ฟเวอร์สั่งเปลี่ยนหน้า → หน้าถัดไปชวนบันทึกรหัสผ่านคู่กับรหัสพนักงาน
    holdPassword(String(fd.get("password") ?? ""));
    unstable_rethrow(e);
    holdPassword("");
    const values = Object.fromEntries([...fd].filter(([k]) => !k.startsWith("password")).map(([k, x]) => [k, String(x)]));
    return { problem: { msg: { th: "ส่งข้อมูลไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วกดสมัครอีกครั้ง ถ้ายังไม่ได้ให้รีเฟรชหน้านี้", en: "Could not send. Check your internet and press Sign up again. If it still fails, refresh this page" } }, values, n: prev.n + 1 };
  }
}

/** เก็บเฉพาะตัวเลข (เลขไทยแปลงเป็นอารบิก · ขีดและเว้นวรรคตัดออก) */
const onlyDigits = (s: string) => s.replace(/[๐-๙]/g, (c) => String(c.charCodeAt(0) - 0x0e50)).replace(/\D/g, "");

/** กรอบแดงของช่องที่ต้องแก้ */
const mark = (text?: string) => (text ? { "aria-invalid": true, className: "border-rose-400! bg-rose-50! ring-2 ring-rose-200" } : {});

/** ข้อความใต้ช่องที่ต้องแก้ */
function Problem({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <span className="mt-1.5 flex items-start gap-1.5 text-sm font-medium text-rose-700">
      <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
      {text}
    </span>
  );
}

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl bg-white p-4 shadow-card ring-1 ring-brand-100 sm:p-5">
      <div className="mb-3 flex items-start gap-3">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-700 text-sm font-semibold text-white">{n}</span>
        <span className="min-w-0 leading-tight">
          <span className="block text-[17px] font-semibold text-brand-900">{title}</span>
          {hint && <span className="block text-xs text-stone-500">{hint}</span>}
        </span>
      </div>
      {children}
    </section>
  );
}

/** ชื่อแผนก/ตำแหน่ง · หน้าภาษาอังกฤษมีชื่อไทยกำกับ ให้เทียบกับที่ HR บอกได้ */
function JobName({ name, lang }: { name: string; lang: Lang }) {
  const en = enName(name);
  if (lang === "th" || en === name) return <span className="min-w-0">{name}</span>;
  return (
    <span className="min-w-0">
      {en}
      <span lang="th" className="block text-xs font-normal text-stone-500">
        {name}
      </span>
    </span>
  );
}

function Submit({ lang }: { lang: Lang }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="shrink-0 rounded-2xl bg-brand-700 px-6 py-3 text-[15px] font-semibold text-white shadow-sm transition hover:bg-brand-800 disabled:opacity-60">
      {lang === "en" ? (pending ? "Signing up…" : "Sign up") : pending ? "กำลังสมัคร…" : "สมัครใช้งาน"}
    </button>
  );
}
