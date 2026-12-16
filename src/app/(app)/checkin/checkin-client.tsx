"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FACE_SHOT_KEY, FaceScan, type ScanLocation } from "@/components/face-scan";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/util";

type Branch = { id: number; name: string; latitude: number | null; longitude: number | null; radiusM: number };
type Pos = { latitude: number; longitude: number; accuracy: number };
type Phase = "idle" | "saving";

function distance(a: Pos, b: Branch) {
  if (b.latitude == null || b.longitude == null) return Infinity;
  const R = 6371000,
    r = (d: number) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.latitude - a.latitude) / 2) ** 2 + Math.cos(r(a.latitude)) * Math.cos(r(b.latitude)) * Math.sin(r(b.longitude - a.longitude) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function getPosition(): Promise<Pos> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("มือถือเครื่องนี้หาตำแหน่งไม่ได้ — ลองเปิดด้วย Chrome หรือ Safari"));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) =>
        reject(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? "มือถือยังไม่อนุญาตให้ใช้ตำแหน่ง — ไปที่ ตั้งค่า > ตำแหน่ง แล้วอนุญาตให้ Safari หรือ Chrome จากนั้นกดลงเวลาอีกครั้ง"
              : e.code === e.TIMEOUT
                ? "หาตำแหน่งไม่ทัน — ออกไปที่โล่งหรือเปิด Wi-Fi แล้วกดลงเวลาอีกครั้ง"
                : "หาตำแหน่งไม่ได้ — เปิดตำแหน่ง (GPS) ในมือถือ แล้วกดลงเวลาอีกครั้ง",
          ),
        ),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

function explain(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  // ข้อความจากระบบเป็นภาษาไทยอยู่แล้ว · ข้อความดิบจากเบราว์เซอร์ (อังกฤษ) ไม่แสดงให้พนักงานเห็น
  if (/[฀-๿]/.test(msg)) return msg;
  console.error("[checkin]", e);
  return "เกิดข้อผิดพลาด — ตรวจอินเทอร์เน็ตแล้วลองใหม่ ถ้ายังไม่ได้ให้แจ้งฝ่ายบุคคล";
}

async function postJSON(url: string, body?: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? "เกิดข้อผิดพลาด — ตรวจอินเทอร์เน็ตแล้วลองใหม่ ถ้ายังไม่ได้ให้แจ้งฝ่ายบุคคล"), { data });
  return data;
}

/** ชื่อรุ่นมือถือ — Chrome รุ่นใหม่ซ่อนรุ่นใน user agent (เหลือแค่ "K") จึงขอจาก userAgentData แทน */
async function deviceName(): Promise<string> {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) {
    const uad = (navigator as Navigator & { userAgentData?: { getHighEntropyValues: (h: string[]) => Promise<{ model?: string }> } }).userAgentData;
    const model = await uad
      ?.getHighEntropyValues(["model"])
      .then((v) => v.model?.trim())
      .catch(() => undefined);
    const fromUa = ua.match(/Android[^;]*;\s*([^;)]+)/)?.[1]?.trim();
    return model || (fromUa && fromUa !== "K" ? fromUa : "Android");
  }
  return "อุปกรณ์";
}

/** "ทำงานมาแล้ว 3 ชม. 12 นาที" นับจากเวลาเข้างาน HH:MM (เวลาไทย) */
function elapsedSince(hhmm: string, now: Date) {
  const bkk = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Bangkok" }));
  const [h, m] = hhmm.split(":").map(Number);
  let mins = bkk.getHours() * 60 + bkk.getMinutes() - (h * 60 + m);
  if (mins < 0) mins += 24 * 60; // เข้างานตั้งแต่เมื่อวาน (กะข้ามวัน)
  return mins < 60 ? `${mins} นาที` : `${Math.floor(mins / 60)} ชม. ${mins % 60} นาที`;
}

export function CheckinClient({
  autoScan,
  firstName,
  branches,
  allowRemote,
  offsite,
  next,
  inAt,
  doneToday,
}: {
  /** มาจากปุ่มสแกนบนแถบล่าง → เปิดกล้องทันที */
  autoScan: boolean;
  firstName: string;
  branches: Branch[];
  allowRemote: boolean;
  /** แผนกเปิดกฎ "สแกนเข้านอกพื้นที่ได้หลังรอบแรกที่สาขา" · unlocked = วันนี้ลงรอบแรกที่สาขาครบแล้ว */
  offsite: "off" | "locked" | "unlocked";
  /** ขั้นถัดไปที่ทำได้ — ต้องสแกนเข้าก่อนจึงสแกนออกได้ */
  next: "in" | "out";
  /** เวลาเข้างานของกะที่ยังไม่ได้ออก */
  inAt: string | null;
  /** วันนี้เข้า-ออกครบแล้ว */
  /** วันนี้ครบแล้ว: in = เข้าครั้งแรก, out = ออกครั้งสุดท้าย, rounds = ทุกรอบ */
  doneToday: { in: string; out: string; rounds: { in: string | null; out: string | null; offsite: boolean }[] } | null;
}) {
  const router = useRouter();
  const [now, setNow] = useState<Date | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [pos, setPos] = useState<Pos | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [again, setAgain] = useState(false); // ลงเวลาครบแล้ว แต่ต้องการเข้างานอีกรอบ
  /** กล้องเปิดอยู่เพื่อสแกนเข้า/ออก */
  const [scanFor, setScanFor] = useState<"in" | "out" | null>(null);
  /** รูปจากการสแกนหน้าตอนเข้าสู่ระบบ — กดลงเวลาได้เลยไม่ต้องสแกนซ้ำ */
  const [handoff, setHandoff] = useState<string | null>(null);
  const posRef = useRef<Promise<Pos> | null>(null);
  /** เพิ่งลงเวลาสำเร็จ — แสดงการ์ดยืนยันใหญ่แทนปุ่ม จนกด "ตกลง" */
  const [just, setJust] = useState<{ type: "in" | "out"; time: string; branch: string; photo: string | null } | null>(null);

  function locate() {
    setGeoError(null);
    const p = getPosition();
    posRef.current = p;
    p.then(setPos).catch((e: Error) => setGeoError(e.message));
  }

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    locate();
    try {
      const raw = sessionStorage.getItem(FACE_SHOT_KEY);
      sessionStorage.removeItem(FACE_SHOT_KEY);
      const shot = raw ? (JSON.parse(raw) as { photo: string; at: number }) : null;
      if (shot && Date.now() - shot.at < 3 * 60_000) setHandoff(shot.photo);
      else if (autoScan && !doneToday) startScan(next);
    } catch {}
    if (autoScan) router.replace("/checkin", { scroll: false });
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nearest = pos
    ? branches
        .map((b) => ({ b, d: distance(pos, b) }))
        .filter((x) => isFinite(x.d))
        .sort((a, z) => a.d - z.d)[0]
    : undefined;
  const inside = nearest ? nearest.d <= nearest.b.radiusM : false;
  const scanLocation: ScanLocation = !pos
    ? { tone: "wait", text: geoError ? "หาตำแหน่งไม่ได้" : "กำลังหาตำแหน่ง…" }
    : nearest
      ? { tone: inside ? "ok" : "warn", text: `${inside ? "อยู่ในพื้นที่" : "อยู่นอกพื้นที่"} ${nearest.b.name} · ${Math.round(nearest.d)} ม.` }
      : { tone: "warn", text: "ยังไม่ได้ตั้งพิกัดสาขา" };

  function startScan(type: "in" | "out") {
    setMsg(null);
    if (!pos) locate();
    setScanFor(type);
  }

  async function submit(type: "in" | "out", photo: string) {
    setMsg(null);
    setPhase("saving");
    try {
      // สแกนเข้า: ต้องมีตำแหน่ง · สแกนออก: ได้ทุกที่ รอตำแหน่งสั้น ๆ ถ้าไม่ได้ก็ส่งไปโดยไม่มีตำแหน่ง
      const where = posRef.current ?? getPosition();
      const p =
        type === "in"
          ? await where
          : await Promise.race([where.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 6000))]);
      if (p) setPos(p);
      const r = await postJSON("/api/attendance/punch", { type, ...(p ?? {}), photo, deviceName: await deviceName() });
      const t = new Date(r.punchedAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" });
      setJust({ type, time: t, branch: r.branch ?? "นอกสถานที่", photo });
      setHandoff(null);
      navigator.vibrate?.(30); // Android สั่นสั้น ๆ ให้รู้ว่าติดแล้ว (iPhone ไม่รองรับ ไม่เป็นไร)
      setAgain(false);
      router.refresh();
    } catch (e) {
      // ตำแหน่งหาไม่ได้ → ครั้งหน้าหาใหม่
      if (e instanceof Error && !("data" in e)) posRef.current = null;
      setMsg({ tone: "err", text: explain(e) });
      router.refresh(); // สถานะอาจเปลี่ยนจากเครื่องอื่น/HR บันทึกแทน
    } finally {
      setPhase("idle");
    }
  }

  const busy = phase !== "idle";
  const phaseText = phase === "saving" ? "กำลังบันทึก…" : "";
  const isOut = next === "out";
  const showDone = !!doneToday && !isOut && !again;
  const scanLabel = isOut ? "สแกนออกงาน" : "สแกนเข้างาน";

  return (
    <div className="mx-auto max-w-md space-y-4">
      <FaceScan
        open={scanFor !== null}
        title={scanFor === "out" ? "สแกนออกงาน" : "สแกนเข้างาน"}
        tone={scanFor === "out" ? "out" : "in"}
        location={
          scanFor === "out"
            ? pos && nearest && inside
              ? scanLocation
              : { tone: "ok", text: pos ? "นอกพื้นที่ · สแกนออกงานได้ทุกที่" : "สแกนออกงานได้ทุกที่" }
            : !inside && pos && (allowRemote || offsite === "unlocked")
              ? { tone: "ok", text: offsite === "unlocked" ? "นอกพื้นที่ · ลงรอบแรกที่สาขาแล้ว" : "นอกพื้นที่ · ได้รับสิทธิ์ลงเวลานอกสถานที่" }
              : scanLocation
        }
        onClose={() => setScanFor(null)}
        onCapture={(photo) => {
          const type = scanFor ?? next;
          setScanFor(null);
          submit(type, photo);
        }}
        // กล้องใช้ไม่ได้ → ยื่นขอแก้เวลาแทน (ทุกการลงเวลาต้องมีรูป)
        fallback={{ label: "ยื่นขอแก้เวลาแทน", onClick: () => router.push("/requests/new?type=time_correction") }}
      />

      {/* นาฬิกา + ตำแหน่ง */}
      <section className="rounded-3xl border border-brand-200/80 bg-white p-6 text-center shadow-card">
        <p className="text-[15px] text-brand-700">
          {now?.toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" }) ?? " "}
        </p>
        <p className="mt-1 text-5xl font-semibold tracking-tight text-brand-900 tabular-nums">
          {now?.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Bangkok" }) ?? "--:--:--"}
        </p>
        {pos && nearest && <ZoneMap pos={pos} branch={nearest.b} inside={inside} />}
        <div className="mt-4 flex justify-center">
          {!pos && geoError ? (
            <span className="inline-flex flex-wrap items-center justify-center gap-2 rounded-2xl bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">
              <Icon name="pin" className="size-4" />
              {geoError}
              <button type="button" onClick={locate} className="rounded-full bg-white px-3 py-0.5 text-xs font-medium ring-1 ring-amber-300 hover:bg-amber-100">
                ลองใหม่
              </button>
            </span>
          ) : !pos ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1.5 text-sm text-stone-500">
              <span className="size-3 animate-spin rounded-full border-2 border-brand-200 border-t-brand-500" />
              กำลังหาตำแหน่ง…
            </span>
          ) : nearest ? (
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm", inside ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800")}>
              <Icon name="pin" className="size-4" />
              {inside ? "อยู่ในพื้นที่" : "อยู่นอกพื้นที่"} {nearest.b.name} · {Math.round(nearest.d)} ม.
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-sm text-amber-800">
              <Icon name="pin" className="size-4" />
              ยังไม่ได้ตั้งพิกัดสาขา
            </span>
          )}
        </div>
        {isOut && !inside ? (
          <p className="mt-2 text-xs text-brand-700">สแกนออกงานได้ทุกที่ ไม่ต้องอยู่ในพื้นที่</p>
        ) : allowRemote && !inside && pos ? (
          <p className="mt-2 text-xs text-brand-700">คุณได้รับสิทธิ์ลงเวลานอกสถานที่</p>
        ) : offsite === "unlocked" && !inside && pos ? (
          <p className="mt-2 text-xs text-brand-700">ลงเวลารอบแรกที่สาขาแล้ว รอบนี้สแกนเข้านอกพื้นที่ได้</p>
        ) : offsite === "locked" && !inside && pos ? (
          <p className="mt-2 text-xs text-amber-800">สแกนเข้านอกพื้นที่ได้หลังลงเวลารอบแรก (เข้าและออก) ที่สาขาแล้ว</p>
        ) : null}
      </section>

      {just ? (
        /* เพิ่งลงเวลาสำเร็จ: วงเขียวเด้ง เครื่องหมายถูกวาดตัวเอง วงกระจาย 1 รอบ */
        <section role="status" className="animate-in rounded-3xl border border-emerald-200 bg-gradient-to-b from-emerald-50 to-white p-6 text-center shadow-card">
          {just.photo ? (
            <span className="success-pop relative mx-auto block size-24">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={just.photo} alt="" className="size-24 rounded-full object-cover ring-4 ring-white shadow-lg" />
              <span className="absolute -right-1 -bottom-1 flex size-9 items-center justify-center rounded-full bg-emerald-500 text-white ring-4 ring-white">
                <svg viewBox="0 0 24 24" className="draw-check size-5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} />
                </svg>
              </span>
            </span>
          ) : (
            <span className="success-pop relative mx-auto flex size-20 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-600/30">
              <span aria-hidden className="success-ring absolute inset-0 rounded-full border-2 border-emerald-500 opacity-0" />
              <svg viewBox="0 0 24 24" className="draw-check size-10" fill="none" stroke="currentColor" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} />
              </svg>
            </span>
          )}
          <h2 className="success-text mt-4 text-lg font-semibold text-emerald-800">{just.type === "in" ? "ลงเวลาเข้างานแล้ว" : "ลงเวลาออกงานแล้ว"}</h2>
          <p className="success-text mt-1 text-4xl font-semibold tracking-tight text-brand-900 tabular-nums">{just.time} น.</p>
          <p className="success-text mt-1 text-sm text-stone-600">{just.branch}</p>
          <button
            type="button"
            onClick={() => setJust(null)}
            className="success-text mt-5 min-h-11 rounded-full bg-white px-8 text-[15px] font-medium text-emerald-800 ring-1 ring-emerald-300 transition active:scale-95"
          >
            ตกลง
          </button>
        </section>
      ) : handoff && !showDone ? (
        /* เพิ่งสแกนหน้าเข้าสู่ระบบ: ใช้รูปนั้นลงเวลาได้เลย */
        <section className="animate-in rounded-3xl border border-brand-200/80 bg-white p-6 text-center shadow-card">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={handoff} alt="รูปจากการสแกนหน้า" className="mx-auto size-24 rounded-full object-cover ring-4 ring-brand-50" />
          <h2 className="mt-3 text-xl font-semibold text-brand-900">สวัสดี คุณ{firstName}</h2>
          <p className="mt-0.5 text-sm text-stone-500">ยืนยันใบหน้าแล้ว ลงเวลาได้เลยโดยไม่ต้องสแกนซ้ำ</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => submit(next, handoff)}
            className={cn(
              "mt-5 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl text-lg font-semibold text-white shadow-lg transition active:scale-[.98] disabled:opacity-60",
              isOut ? "bg-gradient-to-b from-rose-500 to-rose-700 shadow-rose-700/25" : "bg-gradient-to-b from-emerald-500 to-emerald-700 shadow-emerald-700/25",
            )}
          >
            {busy ? <span className="size-5 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Icon name="clock" className="size-5" />}
            {busy ? phaseText : `${scanLabel} ${now?.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" }) ?? ""} น.`}
          </button>
          <button type="button" onClick={() => { setHandoff(null); router.push("/"); }} className="mt-3 text-sm font-medium text-brand-700 underline-offset-4 hover:underline">
            ยังไม่ลงเวลา ไปหน้าหลัก
          </button>
        </section>
      ) : showDone ? (
        /* วันนี้เข้า-ออกครบแล้ว */
        <section className="rounded-3xl border border-emerald-200 bg-gradient-to-b from-emerald-50 to-white p-6 text-center shadow-card">
          <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
            <Icon name="tick" className="size-7" strokeWidth={2.4} />
          </span>
          <h2 className="mt-3 text-lg font-semibold text-emerald-800">
            วันนี้ลงเวลาครบแล้ว{doneToday.rounds.length > 1 ? ` · ${doneToday.rounds.length} รอบ` : ""}
          </h2>
          <div className="mx-auto mt-4 grid max-w-xs grid-cols-2 divide-x divide-emerald-200 rounded-2xl bg-white py-3 ring-1 ring-emerald-100">
            <div>
              <p className="text-xs text-stone-500">{doneToday.rounds.length > 1 ? "เข้างานครั้งแรก" : "เข้างาน"}</p>
              <p className="text-xl font-semibold text-brand-900 tabular-nums">{doneToday.in}</p>
            </div>
            <div>
              <p className="text-xs text-stone-500">{doneToday.rounds.length > 1 ? "ออกงานครั้งสุดท้าย" : "ออกงาน"}</p>
              <p className="text-xl font-semibold text-brand-900 tabular-nums">{doneToday.out}</p>
            </div>
          </div>
          {doneToday.rounds.length > 1 && (
            <ol className="mx-auto mt-3 max-w-xs divide-y divide-emerald-50 overflow-hidden rounded-2xl bg-white text-left text-sm ring-1 ring-emerald-100">
              {doneToday.rounds.map((r, i) => (
                <li key={i} className="flex items-center gap-2.5 px-3 py-2">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700">{i + 1}</span>
                  <span className="font-semibold text-brand-900 tabular-nums">
                    {r.in ?? "–"} – {r.out ?? "–"}
                  </span>
                  <span
                    className={cn(
                      "ml-auto rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
                      r.offsite ? "bg-sky-50 text-sky-700" : "bg-emerald-50 text-emerald-700",
                    )}
                  >
                    {r.offsite ? "นอกสถานที่" : "สาขา"}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <button type="button" onClick={() => setAgain(true)} className="mt-4 text-sm font-medium text-brand-700 underline-offset-4 hover:underline">
            ต้องการเข้างานอีกรอบ
          </button>
        </section>
      ) : (
        /* ปุ่มหลัก: แสดงเฉพาะขั้นถัดไป */
        <section className="rounded-3xl border border-brand-200/80 bg-white p-6 shadow-card">
          {/* ลำดับขั้น: เข้างาน → ออกงาน */}
          <ol className="mx-auto mb-6 flex max-w-xs items-center text-xs font-medium">
            <li className={cn("flex items-center gap-1.5", isOut ? "text-emerald-700" : "text-brand-900")}>
              <span className={cn("flex size-6 items-center justify-center rounded-full", isOut ? "bg-emerald-500 text-white" : "bg-brand-900 text-white")}>
                {isOut ? <Icon name="tick" className="size-3.5" strokeWidth={3} /> : "1"}
              </span>
              เข้างาน{isOut && inAt ? ` ${inAt}` : ""}
            </li>
            <span className={cn("mx-2 h-px flex-1", isOut ? "bg-emerald-300" : "bg-brand-200")} />
            <li className={cn("flex items-center gap-1.5", isOut ? "text-brand-900" : "text-stone-400")}>
              <span className={cn("flex size-6 items-center justify-center rounded-full", isOut ? "bg-brand-900 text-white" : "bg-brand-100 text-stone-400")}>2</span>
              ออกงาน
            </li>
          </ol>

          <div className="flex flex-col items-center">
            <button
              disabled={busy}
              onClick={() => startScan(next)}
              aria-label={scanLabel}
              className={cn(
                "group relative flex size-44 flex-col items-center justify-center gap-2 rounded-full text-white shadow-xl transition active:scale-95 disabled:opacity-60",
                isOut ? "bg-gradient-to-br from-rose-500 to-rose-700 shadow-rose-700/30" : "bg-gradient-to-br from-emerald-500 to-emerald-700 shadow-emerald-700/30",
              )}
            >
              {!busy && !isOut && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/25 [animation-duration:2.6s]" />}
              <span className="absolute inset-2 rounded-full ring-1 ring-white/25" />
              {busy ? <span className="size-12 animate-spin rounded-full border-4 border-white/30 border-t-white" /> : <Icon name="faceScan" className="relative size-14" strokeWidth={1.5} />}
              <span className="relative text-lg font-semibold">{scanLabel}</span>
            </button>
            <p className="mt-5 min-h-6 text-center text-[15px] text-brand-700">
              {busy ? (
                <span className="font-medium">{phaseText}</span>
              ) : isOut && inAt && now ? (
                <>
                  เข้างานเมื่อ <b className="tabular-nums">{inAt} น.</b> · ทำงานมาแล้ว {elapsedSince(inAt, now)}
                </>
              ) : (
                "แตะปุ่ม แล้วมองกล้องหน้า"
              )}
            </p>
            {again && (
              <button type="button" onClick={() => setAgain(false)} className="mt-1 text-sm text-stone-500 hover:text-brand-800">
                ไม่เข้างานอีกรอบ
              </button>
            )}
          </div>
        </section>
      )}

      {msg && (
        <div
          role={msg.tone === "err" ? "alert" : "status"}
          className={cn(
            "animate-in flex items-start gap-3 rounded-2xl border p-4 text-[15px] font-medium",
            msg.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700",
          )}
        >
          <Icon name={msg.tone === "ok" ? "checkCircle" : "alert"} className="mt-0.5 size-5" />
          <span>{msg.text}</span>
        </div>
      )}
    </div>
  );
}

/** แผนที่ย่อ: วงรัศมีลงเวลาของสาขาที่ใกล้ที่สุด กับจุดที่เรายืนอยู่ (มาตราส่วนตามรัศมี ไม่ใช่แผนที่จริง) */
function ZoneMap({ pos, branch, inside }: { pos: Pos; branch: Branch; inside: boolean }) {
  if (branch.latitude == null || branch.longitude == null) return null;
  const R = 34; // รัศมีวงบนจอ (px)
  const k = R / Math.max(branch.radiusM, 1);
  const dx = (pos.longitude - branch.longitude) * 111_320 * Math.cos((branch.latitude * Math.PI) / 180) * k;
  const dy = -(pos.latitude - branch.latitude) * 110_540 * k;
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return (
    <div className="relative mt-4 h-24 overflow-hidden rounded-2xl bg-[linear-gradient(90deg,transparent_48%,#efe7dc_48%_52%,transparent_52%),linear-gradient(0deg,transparent_60%,#efe7dc_60%_64%,transparent_64%),#f8f4ee]">
      <span
        className={cn("absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed", inside ? "border-emerald-600 bg-emerald-500/15" : "border-amber-600 bg-amber-500/10")}
        style={{ width: R * 2, height: R * 2 }}
      />
      <span
        className="absolute top-1/2 left-1/2 size-3.5 rounded-full border-[3px] border-white bg-blue-600 shadow-[0_0_0_6px_rgba(37,99,235,.2)]"
        style={{ transform: `translate(calc(-50% + ${clamp(dx, 150)}px), calc(-50% + ${clamp(dy, 40)}px))` }}
      />
      <span className="absolute bottom-1.5 left-2 rounded-lg bg-white/85 px-2 py-0.5 text-[11px] text-brand-700">รัศมีลงเวลา {branch.radiusM} ม.</span>
    </div>
  );
}
