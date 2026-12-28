import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FilterBar, StepNav } from "@/components/filter-bar";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Field, Flash, Input, LinkButton, PageHeader, Select, Tabs } from "@/components/ui";
import { db } from "@/db";
import { rosterSheets } from "@/db/schema";
import { isHR, requireUser } from "@/lib/auth";
import { SheetError, sheetUrl } from "@/lib/nurse-sheet";
import { sheetAutoOf } from "@/lib/nurse-sheet-auto";
import { sheetPlan, type PersonPlan, type SheetPlan } from "@/lib/nurse-sheet-plan";
import { rosterCycle, shiftsById, shiftShort } from "@/lib/roster";
import { bkkDateStr, fmtDate, fmtDateTime, fmtMonth } from "@/lib/time";
import { loadWards, wardScopes } from "@/lib/ward";
import { parseWard } from "@/lib/ward-rules";
import { applyRosterSheet, clearSheetName, endSheetAuto, saveRosterSheet, saveSheetNames } from "../actions";
import { SheetAutoStart } from "./auto-start";

export const metadata = { title: "อัพเดทเวรตามชีต" };
export const maxDuration = 60;

const card = "rounded-3xl border border-brand-200/80 bg-white p-4 shadow-card sm:p-5";

export default async function RosterSheetPage({ searchParams }: { searchParams: Promise<{ dept?: string; branch?: string; ym?: string; all?: string; ok?: string; error?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  const scopes = await wardScopes(u);
  if (!scopes.length) redirect(u.role === "employee" ? "/roster/me" : "/roster");
  const inDept = scopes.filter((s) => s.deptId === Number(sp.dept));
  const scope = inDept.find((s) => s.branchId === Number(sp.branch)) ?? inDept[0] ?? scopes[0];
  const today = bkkDateStr();
  const cyc = rosterCycle(today, sp.ym);
  // รอบที่กำลังเดิน: เริ่มต้นแก้เฉพาะวันนี้เป็นต้นไป · รอบที่จบแล้ว = ทั้งรอบ
  const running = cyc.start < today && today <= cyc.end;
  const all = !running || sp.all === "1";
  const from = all ? cyc.start : today;
  const [[link], wards, byId, auto] = await Promise.all([
    db.select().from(rosterSheets).where(and(eq(rosterSheets.branchId, scope.branchId), eq(rosterSheets.departmentId, scope.deptId))),
    loadWards([scope.deptId], scope.branchId),
    shiftsById(),
    sheetAutoOf(scope.branchId, scope.deptId),
  ]);
  let plan: SheetPlan | null = null, problem = "";
  if (link)
    try {
      plan = await sheetPlan({ sheetId: link.sheetId, names: link.names, deptId: scope.deptId, branchId: scope.branchId, year: cyc.year, month: cyc.month, start: cyc.start, end: cyc.end, from });
    } catch (e) {
      if (!(e instanceof SheetError)) throw e;
      problem = e.message;
    }

  const at = (ym: string, extra = "") => `/roster/sheet?dept=${scope.deptId}&branch=${scope.branchId}&ym=${ym}${extra}`;
  const rosterHref = `/roster?dept=${scope.deptId}&ym=${cyc.ym}${isHR(u) ? `&branch=${scope.branchId}` : ""}`;
  const ids = (
    <>
      <input type="hidden" name="dept" value={scope.deptId} />
      <input type="hidden" name="branch" value={scope.branchId} />
      <input type="hidden" name="ym" value={cyc.ym} />
      {running && all && <input type="hidden" name="all" value="1" />}
    </>
  );
  const wardName = new Map(wards.map((w) => [w.id, w.name]));
  const text = (v: string, w: string) => {
    if (!v || v === "off") return "หยุด";
    const { d, n } = parseWard(w);
    const at = [d, n].map((x) => (x ? wardName.get(x) : undefined));
    return `${shiftShort(byId.get(Number(v)))}${at[1] ? ` (${at[0] ? `เช้า ${at[0]} ` : ""}ดึก ${at[1]})` : at[0] ? ` (${at[0]})` : ""}`;
  };
  const changed = plan?.people.filter((p) => p.changes.length) ?? [];
  const cells = changed.reduce((n, p) => n + p.changes.length, 0);
  const odd = plan?.people.filter((p) => p.unknown.length) ?? [];

  return (
    <>
      <PageHeader
        title="อัพเดทเวรตามชีต"
        subtitle={`${scope.deptName} · ${scope.branchName} · อ่านจากชีตอย่างเดียว ไม่แก้อะไรในชีต`}
        actions={
          <LinkButton href={rosterHref} variant="secondary">
            กลับไปจัดตารางเวร
          </LinkButton>
        }
      />
      <Flash ok={sp.ok} error={sp.error} />
      {!link ? (
        <section className={card}>
          <h2 className="font-semibold text-brand-900">ตั้งลิงก์ชีตครั้งแรก</h2>
          <p className="mt-1 mb-4 max-w-[65ch] text-sm text-stone-600">วางลิงก์ Google Sheet ตารางเวรของแผนกนี้ ชีตต้องแชร์เป็น “ทุกคนที่มีลิงก์” แบบดูได้ ทำครั้งเดียว ครั้งต่อไปกดปุ่มอัพเดทได้เลย</p>
          <LinkForm ids={ids} />
        </section>
      ) : (
        <>
          <FilterBar>
            <StepNav
              prev={at(cyc.prev)}
              next={at(cyc.next)}
              label={
                <span className="block leading-tight">
                  รอบเวร {fmtMonth(cyc.year, cyc.month)}
                  <span className="block text-xs font-normal text-stone-500">
                    {fmtDate(cyc.start)} – {fmtDate(cyc.end)}
                  </span>
                </span>
              }
            />
          </FilterBar>
          {running && (
            <div className="mb-4">
              <Tabs
                active={all ? "all" : "next"}
                items={[
                  { key: "next", label: "ตั้งแต่วันนี้", href: at(cyc.ym) },
                  { key: "all", label: "ทั้งรอบ รวมวันที่ผ่านมา", href: at(cyc.ym, "&all=1") },
                ]}
              />
            </div>
          )}

          {auto !== undefined && (
            <section className={`${card} mb-4`}>
              <h2 className="font-semibold text-brand-900">{auto ? "เวรเปลี่ยนตามชีตเองอยู่" : "ให้เวรเปลี่ยนตามชีตเอง"}</h2>
              {auto ? (
                <>
                  <p className="mt-1 max-w-[70ch] text-sm text-stone-600">หยุดแก้ชีต 10–15 นาที เวรจะเปลี่ยนตามตั้งแต่วันนี้เป็นต้นไป และแจ้งเฉพาะพนักงานที่เวรเปลี่ยน</p>
                  <p className={`mt-2 text-sm ${auto.lastResult && !auto.lastResult.ok ? "font-medium text-amber-800" : "text-brand-900"}`}>
                    {auto.lastAt && auto.lastResult ? `${fmtDateTime(auto.lastAt)} · ${auto.lastResult.text}` : "ยังไม่ได้รับแจ้งจากชีต ตรวจว่าวางโค้ดและกดเรียกใช้ kinSetup แล้ว"}
                  </p>
                  {!!auto.lastResult?.held?.length && (
                    <ul className="mt-2 space-y-1 text-sm text-amber-800">
                      {auto.lastResult.held.map((h) => (
                        <li key={`${h.name}${h.date}`}>
                          ไม่ได้เปลี่ยน: {h.name} {fmtDate(h.date)} อนุมัติลาแล้ว ({h.leave})
                        </li>
                      ))}
                    </ul>
                  )}
                  <form action={endSheetAuto} className="mt-3">
                    {ids}
                    <SubmitButton variant="secondary" confirm={"หยุดตามชีตเอง?\nเวรที่เปลี่ยนไปแล้วยังอยู่ ต่อไปต้องกดอัพเดทเอง"}>
                      หยุดตามชีตเอง
                    </SubmitButton>
                  </form>
                </>
              ) : (
                <SheetAutoStart ids={ids} left={cells} />
              )}
            </section>
          )}

          {problem && (
            <section className={`${card} mb-4 flex items-start gap-3`} role="alert">
              <Icon name="alert" className="mt-0.5 size-5 text-amber-700" />
              <div className="text-sm">
                <p className="font-semibold text-brand-900">ยังอัพเดทไม่ได้</p>
                <p className="mt-0.5 text-stone-700">{problem}</p>
              </div>
            </section>
          )}

          {plan && (
            <div className="space-y-4">
              {changed.length ? (
                <form action={applyRosterSheet} className={card}>
                  {ids}
                  <h2 className="font-semibold text-brand-900">
                    เวรที่ต่างจากชีต {changed.length} คน {cells} ช่อง
                  </h2>
                  <p className="mt-1 mb-3 max-w-[70ch] text-sm text-stone-600">
                    แท็บ {plan.tab} · ตรงกันแล้ว {plan.same} คน · กดอัพเดทแล้ว ช่องด้านล่างจะเปลี่ยนตามชีต ถ้ามีใครแก้เวรในเว็บไว้และไม่อยากให้ทับ เอาติ๊กออก
                  </p>
                  <ul className="divide-y divide-brand-100 border-y border-brand-100">
                    {changed.map((p) => (
                      <PersonRow key={p.id} p={p} text={text} />
                    ))}
                  </ul>
                  <div className="sticky bottom-24 z-10 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand-200/80 bg-white/95 p-2 pl-3 shadow-lift backdrop-blur lg:bottom-4">
                    <span className="text-sm text-stone-600">คนที่เวรเปลี่ยนตั้งแต่วันนี้จะได้รับแจ้งเตือน</span>
                    <SubmitButton confirm={`อัพเดทเวรของคนที่ติ๊กไว้ตามชีต?\nเวรเดิมในช่องที่ต่างจะถูกแทนที่${all && running ? " รวมวันที่ผ่านมาแล้ว" : ""}`} confirmLabel="อัพเดท">
                      <Icon name="refresh" className="size-4" /> อัพเดทตามชีต
                    </SubmitButton>
                  </div>
                </form>
              ) : (
                <section className={`${card} flex items-start gap-3`}>
                  <Icon name="tick" className="mt-0.5 size-5 text-emerald-700" />
                  <div className="text-sm">
                    <p className="font-semibold text-brand-900">เวรในระบบตรงกับชีตแล้ว</p>
                    <p className="mt-0.5 text-stone-600">
                      แท็บ {plan.tab} · ตรวจ {plan.same + odd.length} คน{all ? "" : " ตั้งแต่วันนี้ถึงสิ้นรอบ"}
                    </p>
                  </div>
                </section>
              )}

              {plan.open.length > 0 && (
                <section className={card}>
                  <h2 className="font-semibold text-brand-900">ชื่อในชีตที่ยังไม่รู้ว่าเป็นใคร {plan.open.length} แถว</h2>
                  <p className="mt-1 mb-3 max-w-[70ch] text-sm text-stone-600">เลือกพนักงานแล้วบันทึก ระบบจะจำไว้ใช้ทุกรอบ ถ้าไม่มีชื่อให้เลือก ต้องให้ HR เพิ่มพนักงานหรือย้ายแผนกก่อน</p>
                  <form action={saveSheetNames}>
                    {ids}
                    <ul className="divide-y divide-brand-100 border-y border-brand-100">
                      {plan.open.map((o, i) => (
                        <li key={o.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                          <input type="hidden" name={`n_${i}`} value={o.name} />
                          <div className="min-w-48 flex-1">
                            <p className="font-medium text-brand-900">{o.name}</p>
                            <p className="text-sm text-stone-600">
                              {o.count} เวรในชีต{o.other ? ` · มีชื่อคล้ายกันในแผนก ${o.other}` : ""}
                            </p>
                          </div>
                          <Select
                            name={`e_${i}`}
                            aria-label={`พนักงานของแถว ${o.name}`}
                            defaultValue={o.guess ?? ""}
                            placeholder="ยังไม่เลือก"
                            options={[...plan.staff.map((s) => ({ value: s.id, label: s.name })), { value: 0, label: "ข้ามแถวนี้เสมอ" }]}
                            className="w-full sm:w-72"
                          />
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 flex justify-end">
                      <SubmitButton variant="secondary">บันทึกชื่อที่เลือก</SubmitButton>
                    </div>
                  </form>
                </section>
              )}

              {odd.length > 0 && (
                <section className={card}>
                  <h2 className="font-semibold text-brand-900">รหัสที่ระบบไม่รู้จัก</h2>
                  <p className="mt-1 mb-2 text-sm text-stone-600">ช่องเหล่านี้ไม่ถูกแก้ ให้ดูในชีตแล้วใส่เวรเอง</p>
                  <ul className="space-y-1 text-sm text-brand-900">
                    {odd.map((p) => (
                      <li key={p.id}>
                        <b className="font-medium">{p.name}</b> วันที่ {p.unknown.join(" · ")}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}

          <details className="group mt-4 rounded-2xl border border-brand-200/80 bg-white shadow-card">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium text-brand-800">
              <span className="flex-1">
                ระบบอ่านชีตยังไง และเปลี่ยนลิงก์ชีต
                {link.syncedAt && <span className="block text-xs font-normal text-stone-500">อัพเดทจากชีตล่าสุด {fmtDateTime(link.syncedAt)}</span>}
              </span>
              <Icon name="chevronRight" className="size-5 text-brand-400 transition group-open:rotate-90" />
            </summary>
            <div className="space-y-4 border-t border-brand-100 px-4 py-4 text-sm text-stone-700">
              <ul className="max-w-[70ch] list-disc space-y-1 pl-5">
                <li>D = เช้า, N = ดึก, มีทั้งคู่ = 24 ชม. · Np (เฝ้าไข้) นับเป็นเวรดึก</li>
                <li>X, Off, Vac, กิจ, Sick และ C (ยกเลิกเวร) = ไม่มีเวร · ใบลายังต้องส่งในระบบตามปกติ</li>
                <li>Ds / Ns (Stand by) และ Dh (F/U นอกเวร) ยังไม่ลงในระบบ</li>
                <li>สีช่อง = ไปช่วยวอร์ดไหน ไม่มีสี = วอร์ดของกลุ่มนั้น</li>
                <li>{auto ? "เวรเปลี่ยนตามชีตเองหลังหยุดแก้ 10–15 นาที ตั้งแต่วันนี้เป็นต้นไป" : "ระบบไม่ดึงเอง ต้องกดปุ่มทุกครั้งที่ชีตเปลี่ยน"}{plan && plan.short > 0 ? ` · ชีตรอบนี้มีกะที่ยังหาคนไม่ได้ (แถว “ขาด”) ${plan.short} กะ` : ""}</li>
              </ul>
              {plan && plan.skipped.length > 0 && (
                <div>
                  <p className="mb-1 font-medium text-brand-900">แถวที่ข้ามไว้</p>
                  {plan.skipped.map((n) => (
                    <form key={n} action={clearSheetName} className="flex items-center gap-2">
                      {ids}
                      <input type="hidden" name="name" value={n} />
                      <span>{n}</span>
                      <SubmitButton variant="ghost">เลิกข้าม</SubmitButton>
                    </form>
                  ))}
                </div>
              )}
              <p>
                <a href={sheetUrl(link.sheetId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-brand-700 underline underline-offset-4">
                  เปิดชีต <Icon name="external" className="size-4" />
                </a>
              </p>
              <LinkForm ids={ids} label="เปลี่ยนเป็นชีตอื่น" />
            </div>
          </details>
          {scopes.length > 1 && (
            <p className="mt-4 text-sm text-stone-600">
              สาขาอื่น:{" "}
              {scopes
                .filter((s) => s !== scope)
                .map((s) => (
                  <Link key={`${s.deptId}-${s.branchId}`} href={`/roster/sheet?dept=${s.deptId}&branch=${s.branchId}&ym=${cyc.ym}`} className="mr-3 font-medium text-brand-700 underline underline-offset-4">
                    {s.branchName}
                  </Link>
                ))}
            </p>
          )}
        </>
      )}
    </>
  );
}

/** โชว์ไม่กี่วันแรก + วันที่ชนใบลาเสมอ ที่เหลือกดดู */
const SHOW = 6;

function PersonRow({ p, text }: { p: PersonPlan; text: (v: string, w: string) => string }) {
  const short = p.changes.length <= SHOW + 2;
  const first = p.changes.filter((c, i) => short || i < SHOW || c.leave);
  const rest = p.changes.filter((c) => !first.includes(c));
  const chips = (list: PersonPlan["changes"]) => (
    <div className="flex flex-wrap gap-1.5">
      {list.map((c) => (
        <span key={c.date} className="rounded-lg bg-brand-50 px-2 py-1 text-sm text-brand-900">
          <b className="font-semibold">{fmtDate(c.date).replace(/\s\d{4}$/, "")}</b> {text(c.was, c.wasW)} → {text(c.now, c.nowW)}
          {c.leave && (
            <span className="ml-1.5">
              <Badge tone="amber">อนุมัติลาแล้ว: {c.leave}</Badge>
            </span>
          )}
        </span>
      ))}
    </div>
  );
  return (
    <li className="py-3">
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" name="emp" value={p.id} defaultChecked className="mt-0.5 size-5 shrink-0 accent-brand-600" />
        <span className="min-w-0 flex-1">
          <span className="font-medium text-brand-900">{p.name}</span>{" "}
          <span className="text-sm text-stone-600">
            ในชีต: {p.sheetName} · {p.changes.length} วัน
          </span>
        </span>
      </label>
      <div className="mt-1.5 pl-8">
        {chips(first)}
        {rest.length > 0 && (
          <details className="group">
            <summary className="mt-1 inline-flex min-h-10 cursor-pointer list-none items-center gap-1 text-sm font-medium text-brand-700">
              ดูอีก {rest.length} วัน <Icon name="chevronRight" className="size-4 transition group-open:rotate-90" />
            </summary>
            {chips(rest)}
          </details>
        )}
      </div>
      <input type="hidden" name={`c_${p.id}`} value={p.changes.map((c) => `${c.date}=${c.now}@${c.nowW}`).join(",")} />
      {p.pair && <input type="hidden" name="pair" value={p.id} />}
    </li>
  );
}

function LinkForm({ ids, label = "ลิงก์ Google Sheet" }: { ids: React.ReactNode; label?: string }) {
  return (
    <form action={saveRosterSheet} className="flex flex-wrap items-end gap-3">
      {ids}
      <Field label={label} className="min-w-64 flex-1">
        <Input name="url" type="url" required placeholder="https://docs.google.com/spreadsheets/d/..." />
      </Field>
      <SubmitButton variant="secondary">บันทึกลิงก์</SubmitButton>
    </form>
  );
}
