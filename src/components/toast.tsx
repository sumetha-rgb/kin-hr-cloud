"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";

/**
 * แถบแจ้งผลลอย (หลังบันทึก/ส่งคำขอสำเร็จ) — มือถือลงจากบนจอเต็มความกว้าง · จอตั้งแต่แท็บเล็ตขึ้นไปมุมขวาบนชิดขอบ (ไม่บังปุ่มบันทึกของฟอร์ม)
 * เห็นได้ทันทีแม้เลื่อนหน้าลงมาแล้ว · หายเองตามความยาวข้อความ (3.5-9 วิ) หรือกดปิด
 * ลบ ?ok= ออกจาก URL ด้วย — กดรีเฟรชแล้วไม่เด้งซ้ำ · บันทึกซ้ำข้อความเดิม (?ok= กลับมา) = เด้งใหม่
 */
export function Toast({ text }: { text: string }) {
  const params = useSearchParams();
  const urlOk = params.get("ok");
  const [off, setOff] = useState(false); // tone=off → สีส้ม (ระงับ / ปิดใช้งาน)
  const [round, setRound] = useState(0);
  const [state, setState] = useState<"in" | "out" | "gone">("in");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const ms = Math.min(9000, Math.max(3500, 2000 + text.length * 60));

  // ?ok= มาใหม่ = ผลการบันทึกรอบใหม่ → แสดงใหม่ แล้วลบออกจาก URL
  useEffect(() => {
    if (urlOk === null) return;
    setRound((r) => r + 1);
    setOff(params.get("tone") === "off");
    const url = new URL(window.location.href);
    url.searchParams.delete("ok");
    url.searchParams.delete("tone");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [urlOk]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setState("in");
    const t = setTimeout(() => setState("out"), ms);
    return () => clearTimeout(t);
  }, [round, text, ms]);

  useEffect(() => {
    if (state !== "out") return;
    const t = setTimeout(() => setState("gone"), 220);
    return () => clearTimeout(t);
  }, [state]);

  if (state === "gone" || !mounted) return null;
  // portal ไปที่ body — ถ้าอยู่ใต้กล่องที่มี animation/transform (เนื้อหาหน้า), position:fixed จะยึดกล่องนั้นแทนขอบจอ
  return createPortal(
    <div className="no-print pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+0.75rem)] z-[60] flex justify-center sm:inset-x-auto sm:top-[calc(env(safe-area-inset-top)+0.75rem)] sm:right-3 lg:top-3 lg:right-4">
      <div
        key={round}
        role="status"
        className={`${state === "in" ? "toast-in" : "toast-out"} pointer-events-auto relative flex w-full max-w-md items-start gap-3 overflow-hidden rounded-2xl bg-brand-900 py-3 pr-2 pl-3.5 text-[15px] text-white shadow-lift sm:w-96 sm:text-sm`}
      >
        <span className={`mt-px flex size-6 shrink-0 items-center justify-center rounded-full ${off ? "bg-amber-500" : "bg-emerald-500"}`}>
          <Icon name={off ? "x" : "tick"} className="size-3.5" strokeWidth={3.2} />
        </span>
        <span className="min-w-0 flex-1 py-0.5 leading-snug">{text}</span>
        <button
          type="button"
          onClick={() => setState("out")}
          className="-my-1 shrink-0 rounded-xl p-1.5 text-white/60 transition hover:bg-white/10 hover:text-white"
          aria-label="ปิด"
        >
          <Icon name="x" className="size-4" />
        </button>
        <span aria-hidden className={`toast-timer absolute inset-x-0 bottom-0 h-[3px] origin-left ${off ? "bg-amber-400" : "bg-brand-400"}`} style={{ animationDuration: `${ms}ms` }} />
      </div>
    </div>,
    document.body,
  );
}
