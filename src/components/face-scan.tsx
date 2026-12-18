"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/util";

/**
 * สแกนหน้าเต็มจอ: เปิดกล้องหน้า → เจอใบหน้าในกรอบ → นับถอยหลัง 5 วินาทีแล้วถ่าย (หรือกด “ถ่ายเลย” เองได้ตลอด)
 *  → แสดงรูปให้ตรวจ กด “ถ่ายใหม่” ได้ไม่จำกัด · ส่งรูปเมื่อกดยืนยันเท่านั้น
 *  - ตัวตรวจใบหน้า (face-api, tiny face detector ~200 KB + ไลบรารี ~340 KB gzip) โหลดตอนเปิดกล้องครั้งแรกเท่านั้น
 *  - ตรวจในมือถือ ไม่ส่งวิดีโอไปที่ไหน · ส่งขึ้นระบบแค่รูปเดียวขนาด 200×220
 *  - โหลดตัวตรวจไม่ได้ → นับถอยหลังเลยหลังเปิดกล้อง (ไม่ต้องรอเจอหน้า)
 */
const COUNTDOWN_MS = 5000;
/** หน้าหลุดกรอบนานเกินนี้ → เริ่มนับใหม่ */
const LOST_MS = 900;

type FaceApi = typeof import("@vladmandic/face-api/dist/face-api.esm.js");
let detector: Promise<FaceApi | null> | null = null;
function loadDetector() {
  return (detector ??= (async () => {
    const faceapi = await import("@vladmandic/face-api/dist/face-api.esm.js");
    // ชนิดข้อมูลของ tf ใน face-api ไม่ครบ แต่ตัวจริงมี ready() (รอเลือก backend WebGL/CPU)
    await (faceapi.tf as unknown as { ready?: () => Promise<void> }).ready?.();
    await faceapi.nets.tinyFaceDetector.loadFromUri("/face-models");
    return faceapi;
  })().catch((e) => {
    console.error("[face-scan] detector", e);
    detector = null;
    return null;
  }));
}

/** รูปจากการสแกนหน้าตอนเข้าสู่ระบบ (หน้า login) — หน้าลงเวลาใช้ต่อได้ทันทีภายใน 3 นาที */

const PHOTO_W = 200;
const PHOTO_H = 220;

export type ScanLocation = { tone: "ok" | "warn" | "wait"; text: string };

export function FaceScan({
  open,
  title,
  tone = "in",
  location,
  onCapture,
  onClose,
  fallback,
  confirmLabel = "ใช้รูปนี้",
}: {
  open: boolean;
  /** เช่น "สแกนเข้างาน" */
  title: string;
  tone?: "in" | "out" | "login";
  location?: ScanLocation | null;
  onCapture: (photo: string) => void;
  onClose: () => void;
  /** กล้องใช้ไม่ได้: ปุ่มทางเลือก เช่น ยืนยันด้วยเครื่องแทน */
  fallback?: { label: string; onClick: () => void };
  /** ปุ่มยืนยันหลังถ่าย เช่น "ยืนยันเข้างาน" */
  confirmLabel?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const doneRef = useRef(false);
  const loopRef = useRef<(() => void) | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [status, setStatus] = useState<"starting" | "looking" | "closer" | "counting" | "review" | "camera-error">("starting");
  const [camError, setCamError] = useState("");
  const [progress, setProgress] = useState(0);
  const [left, setLeft] = useState(5);
  const [photo, setPhoto] = useState<string | null>(null);

  function stop() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }

  function capture() {
    const v = videoRef.current;
    if (!v || !v.videoWidth || doneRef.current) return;
    doneRef.current = true;
    const c = document.createElement("canvas");
    c.width = PHOTO_W;
    c.height = PHOTO_H;
    const g = c.getContext("2d")!;
    // ตัดตรงกลางตามสัดส่วนรูป แล้วกลับซ้าย-ขวาให้เหมือนที่เห็นบนจอ
    const ratio = PHOTO_W / PHOTO_H;
    const sh = Math.min(v.videoHeight, v.videoWidth / ratio) * 0.92;
    const sw = sh * ratio;
    g.translate(PHOTO_W, 0);
    g.scale(-1, 1);
    g.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, PHOTO_W, PHOTO_H);
    setPhoto(c.toDataURL("image/jpeg", 0.72));
    v.pause(); // ค้างภาพไว้ให้ตรวจ (กล้องยังเปิดอยู่ ถ่ายใหม่ได้ทันที)
    setStatus("review");
    navigator.vibrate?.(20);
  }

  function retake() {
    setPhoto(null);
    setProgress(0);
    setLeft(5);
    setStatus("looking");
    doneRef.current = false;
    videoRef.current?.play().catch(() => {});
    loopRef.current?.();
  }

  function confirm() {
    if (!photo) return;
    stop();
    onCapture(photo);
  }

  useEffect(() => {
    if (!open) return;
    doneRef.current = false;
    setStatus("starting");
    setPhoto(null);
    setProgress(0);
    setLeft(5);
    setNow(new Date());
    const clock = setInterval(() => setNow(new Date()), 1000);
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const det = loadDetector(); // เริ่มโหลดพร้อมกับเปิดกล้อง

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error("no-camera"), { name: "NotFoundError" });
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 640 } }, audio: false });
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        const v = videoRef.current!;
        v.srcObject = stream;
        await v.play().catch(() => {});
        setStatus("looking");
      } catch (e) {
        const name = e instanceof Error ? e.name : "";
        setCamError(
          name === "NotAllowedError"
            ? "ยังไม่ได้อนุญาตให้ใช้กล้อง — กดอนุญาตกล้องในเบราว์เซอร์ (iPhone: ตั้งค่า › Safari › กล้อง) แล้วลองใหม่"
            : name === "NotFoundError" || name === "OverconstrainedError"
              ? "ไม่พบกล้องหน้าในเครื่องนี้"
              : "เปิดกล้องไม่ได้ — ปิดแอปอื่นที่ใช้กล้องอยู่ แล้วลองใหม่",
        );
        setStatus("camera-error");
        return;
      }
      const faceapi = await det;
      if (cancelled) return;
      const opts = faceapi ? new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }) : null;
      // นับถอยหลัง: เริ่มเมื่อเจอหน้าในกรอบ · หน้าหลุดกรอบนานเกิน LOST_MS → เริ่มนับใหม่
      let start: number | null = null;
      let lastGood = 0;
      let gen = 0; // กด “ถ่ายใหม่” ระหว่างรอผลตรวจ → รอบเก่าหยุด ไม่วิ่งซ้อน
      const tick = async (g = gen) => {
        clearTimeout(timer);
        if (cancelled || doneRef.current || g !== gen) return;
        const v = videoRef.current;
        if (v && v.readyState >= 2 && v.videoWidth) {
          const t = performance.now();
          let good = !faceapi; // ไม่มีตัวตรวจ → นับถอยหลังเลย
          if (faceapi && opts) {
            let r: Awaited<ReturnType<typeof faceapi.detectSingleFace>> | undefined;
            try {
              r = await faceapi.detectSingleFace(v, opts);
            } catch {
              r = undefined;
            }
            if (cancelled || doneRef.current || g !== gen) return;
            if (r) {
              const { x, y, width, height } = r.box;
              const cx = (x + width / 2) / v.videoWidth;
              const cy = (y + height / 2) / v.videoHeight;
              const bigEnough = width / v.videoWidth > 0.2;
              const centered = cx > 0.2 && cx < 0.8 && cy > 0.15 && cy < 0.85;
              good = bigEnough && centered;
              if (!good && start === null) setStatus(bigEnough ? "looking" : "closer");
            } else if (start === null) setStatus("looking");
          }
          if (good) {
            lastGood = t;
            start ??= t;
          } else if (start !== null && t - lastGood > LOST_MS) {
            start = null;
            setStatus("looking");
          }
          if (start !== null) {
            const el = t - start;
            setStatus("counting");
            setProgress(Math.min(el / COUNTDOWN_MS, 1));
            setLeft(Math.max(1, Math.ceil((COUNTDOWN_MS - el) / 1000)));
            if (el >= COUNTDOWN_MS) return capture();
          } else setProgress(0);
        }
        timer = setTimeout(() => tick(g), 120);
      };
      loopRef.current = () => {
        start = null;
        lastGood = 0;
        tick(++gen);
      };
      tick();
    })();

    return () => {
      cancelled = true;
      clearInterval(clock);
      clearTimeout(timer);
      loopRef.current = null;
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  const msg =
    status === "starting"
      ? "กำลังเปิดกล้อง…"
      : status === "closer"
        ? "ขยับหน้าเข้าใกล้กล้องอีกนิด"
        : status === "counting"
          ? `อยู่นิ่ง ๆ ถ่ายใน ${left} วินาที`
          : status === "review"
            ? "ตรวจรูปก่อนยืนยัน ไม่ชัดกด “ถ่ายใหม่”"
            : status === "camera-error"
            ? camError
            : "มองกล้อง ให้หน้าอยู่ในกรอบ";
  const ring = tone === "out" ? "#fb7185" : "#34d399";
  const time = now?.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Bangkok" }) ?? "--:--:--";
  const date = now?.toLocaleDateString("th-TH", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" }) ?? "";

  return createPortal(
    <div role="dialog" aria-modal aria-label={title} className="fixed inset-0 z-[80] overflow-hidden bg-stone-950 text-white">
      <video ref={videoRef} playsInline muted className="absolute inset-0 size-full -scale-x-100 object-cover" />
      {/* มืดรอบกรอบวงรี */}
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse min(34vw,150px) min(44vw,195px) at 50% 46%, transparent 98%, rgba(12,10,9,.62) 100%)" }} />
      <svg aria-hidden viewBox="0 0 300 390" className="pointer-events-none absolute top-[46%] left-1/2 h-[min(88vw,390px)] -translate-x-1/2 -translate-y-1/2">
        <ellipse cx="150" cy="195" rx="146" ry="191" fill="none" stroke={status === "review" ? ring : "rgba(255,255,255,.85)"} strokeWidth="3" />
        <ellipse
          cx="150"
          cy="195"
          rx="146"
          ry="191"
          fill="none"
          stroke={ring}
          strokeWidth="5"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray="100"
          strokeDashoffset={100 - (status === "review" ? 100 : progress * 100)}
          transform="rotate(-90 150 195)"
          style={{ transition: "stroke-dashoffset .2s linear" }}
        />
      </svg>
      {status === "counting" && (
        <span aria-hidden className="pointer-events-none absolute top-[46%] left-1/2 -translate-x-1/2 -translate-y-1/2 text-8xl font-semibold tabular-nums text-white/90 drop-shadow-[0_2px_12px_rgba(0,0,0,.5)]">
          {left}
        </span>
      )}

      {/* บน: เวลา + พื้นที่ */}
      <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-stone-950/80 to-transparent px-5 pt-[max(env(safe-area-inset-top),1.25rem)] pb-8">
        <p className="text-sm font-medium text-white/80">{title}</p>
        <p className="text-4xl leading-tight font-semibold tabular-nums">{time}</p>
        <p className="text-sm text-white/75">{date}</p>
        {location && (
          <span
            className={cn(
              "mt-2.5 inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium",
              location.tone === "ok" ? "bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-300/40" : location.tone === "warn" ? "bg-amber-500/20 text-amber-100 ring-1 ring-amber-300/40" : "bg-white/10 text-white/85",
            )}
          >
            <Icon name="pin" className="size-4" />
            <span className="truncate">{location.text}</span>
          </span>
        )}
      </div>

      {/* ล่าง: ข้อความ + ปุ่ม */}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-stone-950/90 via-stone-950/70 to-transparent px-5 pt-10 pb-[max(env(safe-area-inset-bottom),1.25rem)]">
        <p role="status" className={cn("mx-auto max-w-sm text-center font-medium", status === "camera-error" ? "text-[15px] text-amber-100" : "text-lg")}>
          {msg}
        </p>
        {status === "review" ? (
          <>
            <div className="mx-auto mt-4 flex max-w-sm gap-2.5">
              <button type="button" onClick={retake} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-white/12 text-[15px] font-medium text-white ring-1 ring-white/15 active:scale-[.98]">
                <Icon name="camera" className="size-5" />
                ถ่ายใหม่
              </button>
              <button type="button" onClick={confirm} className="flex min-h-12 flex-[1.6] items-center justify-center gap-2 rounded-2xl bg-white text-[15px] font-semibold text-stone-900 active:scale-[.98]">
                <Icon name="checkCircle" className="size-5" />
                {confirmLabel}
              </button>
            </div>
            <button type="button" onClick={onClose} className="mx-auto mt-2 block px-4 py-1.5 text-sm text-white/70">
              ยกเลิก
            </button>
          </>
        ) : (
          <div className="mx-auto mt-4 flex max-w-sm gap-2.5">
            <button type="button" onClick={onClose} className="min-h-12 flex-1 rounded-2xl bg-white/12 text-[15px] font-medium text-white ring-1 ring-white/15 active:scale-[.98]">
              ยกเลิก
            </button>
            {status === "camera-error" ? (
              fallback && (
                <button type="button" onClick={fallback.onClick} className="min-h-12 flex-[1.6] rounded-2xl bg-white text-[15px] font-semibold text-stone-900 active:scale-[.98]">
                  {fallback.label}
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={capture}
                disabled={status === "starting"}
                className="flex min-h-12 flex-[1.6] items-center justify-center gap-2 rounded-2xl bg-white text-[15px] font-semibold text-stone-900 active:scale-[.98] disabled:opacity-50"
              >
                <Icon name="camera" className="size-5" />
                ถ่ายเลย
              </button>
            )}
          </div>
        )}
        <p className="mt-3 text-center text-xs text-white/55">
          {tone === "login" ? "รูปนี้ใช้ต่อตอนกดลงเวลาเท่านั้น ถ้าไม่ลงเวลาจะไม่ถูกเก็บ" : "ระบบเก็บรูปนี้ไว้เป็นหลักฐานการลงเวลาเท่านั้น"}
        </p>
      </div>
    </div>,
    document.body,
  );
}
