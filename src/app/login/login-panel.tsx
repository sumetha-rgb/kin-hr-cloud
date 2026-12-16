"use client";
/* eslint-disable @next/next/no-img-element */

import { useRouter } from "next/navigation";
import { startTransition, useEffect, useState } from "react";
import { FACE_SHOT_KEY, FaceScan, type ScanLocation } from "@/components/face-scan";
import { Icon } from "@/components/icons";
import { distanceM } from "@/lib/geo";
import { faceLogin, forgetThisDevice } from "./actions";
import { LoginForm, type DemoAccount } from "./login-form";

export type LoginBranch = { name: string; latitude: number; longitude: number; radiusM: number };

const TIME = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" });
const DATE = new Intl.DateTimeFormat("th-TH", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Bangkok" });

/**
 * หน้าเข้าสู่ระบบ
 *  - มือถือที่ผูกกับบัญชีแล้ว: ปุ่มหลักคือสแกนหน้า · ฟอร์มรหัสผ่านพับไว้
 *  - เครื่องอื่น: ฟอร์มรหัสผ่านตามเดิม + บอกว่าสแกนหน้าได้หลังลงเวลาครั้งแรก
 *  - ด้านบนแสดงเวลาและพื้นที่ (หาตำแหน่งเฉพาะเครื่องที่เคยอนุญาตแล้ว ไม่ถามสิทธิ์ใหม่ที่หน้านี้)
 */
export function LoginPanel({
  next,
  demo,
  device,
  branches,
}: {
  next: string;
  demo: DemoAccount[];
  /** ชื่อเจ้าของมือถือเครื่องนี้ (ผูกแล้ว) · null = ยังไม่ผูก */
  device: { name: string } | null;
  branches: LoginBranch[];
}) {
  const router = useRouter();
  const [now, setNow] = useState<Date | null>(null);
  const [loc, setLoc] = useState<ScanLocation | null>(null);
  const [showForm, setShowForm] = useState(!device);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState<"login" | "forget" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    if (branches.length && typeof navigator !== "undefined" && navigator.geolocation) {
      const locate = () => {
        setLoc({ tone: "wait", text: "กำลังหาตำแหน่ง…" });
        navigator.geolocation.getCurrentPosition(
          (p) => {
            const near = branches
              .map((b) => ({ b, d: distanceM(p.coords.latitude, p.coords.longitude, b.latitude, b.longitude) }))
              .sort((a, z) => a.d - z.d)[0];
            const inside = near.d <= near.b.radiusM;
            setLoc({ tone: inside ? "ok" : "warn", text: `${inside ? "อยู่ในพื้นที่" : "อยู่นอกพื้นที่"} ${near.b.name} · ${fmtDist(near.d)}` });
          },
          () => setLoc(null),
          { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
        );
      };
      // ถามสิทธิ์ตำแหน่งที่หน้าลงเวลา ไม่ใช่ที่นี่ — ถ้าเคยอนุญาตแล้วค่อยแสดง
      navigator.permissions
        ?.query({ name: "geolocation" })
        .then((s) => s.state === "granted" && locate())
        .catch(() => {});
    }
    return () => clearInterval(t);
  }, [branches]);

  function onCapture(photo: string) {
    setScanning(false);
    setBusy("login");
    setError(null);
    try {
      sessionStorage.setItem(FACE_SHOT_KEY, JSON.stringify({ photo, at: Date.now() }));
    } catch {}
    startTransition(async () => {
      const r = await faceLogin(next);
      // สำเร็จ = redirect ไปหน้าถัดไป (ไม่กลับมาที่นี่)
      if (r?.error) {
        setError(r.error);
        setBusy(null);
        setShowForm(true);
        try {
          sessionStorage.removeItem(FACE_SHOT_KEY);
        } catch {}
      }
    });
  }

  function forget() {
    setBusy("forget");
    startTransition(async () => {
      await forgetThisDevice();
      setBusy(null);
      router.refresh();
    });
  }

  return (
    <>
      {/* เวลา + พื้นที่ */}
      <div className="mb-5 flex flex-col items-start gap-2">
        <p className="text-sm text-brand-700">
          <b className="mr-2 text-[22px] font-semibold tabular-nums text-brand-900">{now ? TIME.format(now) : "--:--"}</b>
          {now ? DATE.format(now) : ""}
        </p>
        {loc && <LocationChip loc={loc} />}
      </div>

      {/* โลโก้ */}
      <div className="mb-5 flex items-center gap-3">
        <img src="/kin-logo.png?v=3" alt="KIN Rehabilitation & Homecare" width={52} height={52} />
        <p className="leading-tight">
          <span className="block text-lg font-semibold tracking-wide text-brand-900">KIN HR</span>
          <span className="block text-xs text-brand-500">Rehabilitation &amp; Homecare</span>
        </p>
      </div>

      {device ? (
        <>
          <section className="animate-in rounded-[28px] bg-white px-5 pt-6 pb-5 text-center shadow-[0_24px_48px_-28px_rgba(94,72,48,0.4)] ring-1 ring-brand-100">
            <span className="mx-auto flex size-21 items-center justify-center rounded-[26px] bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-[0_12px_24px_-12px_rgba(94,72,48,0.7)]">
              <Icon name="faceScan" className="size-11" />
            </span>
            <h1 className="mt-3.5 text-xl font-semibold text-brand-900">สวัสดี คุณ{device.name}</h1>
            <p className="mt-1 text-sm leading-relaxed text-stone-600">มองกล้องหน้า 1–2 วินาที แล้วเข้าสู่ระบบ ไปหน้าสแกนเข้า-ออกงานได้ทันที</p>
            {error && (
              <p role="alert" className="mt-3 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-left text-sm text-rose-700">
                <Icon name="alert" className="mt-px size-[18px] shrink-0" />
                {error}
              </p>
            )}
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => {
                setError(null);
                setScanning(true);
              }}
              className="mt-4 flex min-h-13 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-brand-500 to-brand-700 text-base font-semibold text-white shadow-lg shadow-brand-600/25 transition hover:from-brand-600 hover:to-brand-800 active:scale-[.99] disabled:opacity-60"
            >
              {busy === "login" ? (
                <>
                  <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                  กำลังเข้าสู่ระบบ…
                </>
              ) : (
                <>
                  <Icon name="camera" className="size-5" />
                  เปิดกล้องสแกนใบหน้า
                </>
              )}
            </button>
            <button type="button" onClick={forget} disabled={busy !== null} className="mt-3 text-[13px] text-stone-500 underline-offset-4 hover:underline disabled:opacity-60">
              {busy === "forget" ? "กำลังเลิกจำ…" : `ไม่ใช่คุณ${device.name}? เลิกจำเครื่องนี้`}
            </button>
          </section>

          <div className="my-4 flex items-center gap-3 px-1 text-xs text-stone-400">
            <span className="h-px flex-1 bg-brand-200" />
            หรือ
            <span className="h-px flex-1 bg-brand-200" />
          </div>

          {showForm ? (
            <section className="animate-in rounded-[28px] bg-white p-6 shadow-[0_24px_48px_-28px_rgba(94,72,48,0.35)] ring-1 ring-brand-100">
              <LoginForm next={next} demo={demo} />
            </section>
          ) : (
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white text-[15px] font-medium text-brand-800 ring-1 ring-brand-200 transition hover:bg-brand-50"
            >
              <Icon name="key" className="size-5 text-brand-500" />
              ใช้รหัสพนักงานและรหัสผ่าน
            </button>
          )}

          <FaceScan
            open={scanning}
            title="สแกนหน้าเข้าสู่ระบบ"
            tone="login"
            location={loc}
            onCapture={onCapture}
            onClose={() => setScanning(false)}
            fallback={{
              label: "ใช้รหัสผ่านแทน",
              onClick: () => {
                setScanning(false);
                setShowForm(true);
              },
            }}
          />
        </>
      ) : (
        <>
          <section className="animate-in rounded-[28px] bg-white p-6 shadow-[0_24px_48px_-28px_rgba(94,72,48,0.35)] ring-1 ring-brand-100 sm:p-7">
            <h1 className="text-2xl font-semibold text-brand-900">เข้าสู่ระบบ</h1>
            <p className="mt-1 mb-6 text-sm text-stone-600">ใช้รหัสพนักงานและรหัสผ่านที่ได้รับจากฝ่ายบุคคล</p>
            <LoginForm next={next} demo={demo} />
          </section>
          <p className="mt-4 flex items-start gap-2.5 rounded-2xl bg-white/70 px-4 py-3 text-sm leading-relaxed text-brand-900 ring-1 ring-brand-100">
            <Icon name="faceScan" className="mt-0.5 size-5 shrink-0 text-brand-500" />
            <span>สแกนหน้าเข้าสู่ระบบได้ หลังเข้าด้วยรหัสพนักงานครั้งแรก และสแกนลงเวลาบนมือถือเครื่องนี้ 1 ครั้ง</span>
          </p>
        </>
      )}
    </>
  );
}

function fmtDist(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} กม.` : `${Math.round(m)} ม.`;
}

function LocationChip({ loc }: { loc: ScanLocation }) {
  const cls =
    loc.tone === "ok"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
      : loc.tone === "warn"
        ? "bg-amber-50 text-amber-800 ring-amber-200"
        : "bg-white text-stone-500 ring-brand-200";
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 ${cls}`}>
      <Icon name="pin" className="size-[15px] shrink-0" />
      <span className="truncate">{loc.text}</span>
    </span>
  );
}
