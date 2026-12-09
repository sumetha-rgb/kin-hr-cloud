"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/util";
import { Icon } from "./icons";
import { btn } from "./ui";

/** คำที่บอกว่าการกระทำนี้ลบ/ปฏิเสธ/ยกเลิก → ปุ่มยืนยันสีแดง */
const DANGER = /ลบ|ไม่อนุมัติ|ยกเลิก|ระงับ|ออกใบเตือน|รีเซ็ต/;
export const isDangerText = (s: string) => DANGER.test(s);

/** แยก "หัวข้อ? รายละเอียด" → หัวข้อ + รายละเอียด (ข้อความ confirm เดิมเขียนแบบนี้ทั้งระบบ) */
export function splitConfirm(text: string): { title: string; detail?: string } {
  const m = text.match(/^(.+?\?)\s+(.+)$/s);
  return m ? { title: m[1], detail: m[2] } : { title: text };
}

/** หน้าตาหน้าต่าง: คอม = กล่องกลางจอ · มือถือ = แผ่นชิดล่างเต็มความกว้าง (นิ้วโป้งกดถึง) */
export const dialogClass =
  "kin-dialog no-print m-auto w-[min(92vw,420px)] rounded-3xl border border-brand-200/80 bg-white p-0 text-left shadow-2xl backdrop:bg-brand-950/40 backdrop:backdrop-blur-[2px] max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:pb-[env(safe-area-inset-bottom)]";

/**
 * เปิด/ปิด <dialog> ตาม open — ตอนปิดเล่นภาพปิดก่อน (เลื่อนลง/หดลง) แล้วค่อยปิดจริง
 * เครื่องที่ตั้งลดภาพเคลื่อนไหว (ไม่มี animation) = ปิดทันที
 */
export function useAnimatedDialog(ref: React.RefObject<HTMLDialogElement | null>, open: boolean) {
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      delete d.dataset.closing;
      if (!d.open) d.showModal();
      return;
    }
    if (!d.open) return;
    const done = () => {
      clearTimeout(t);
      d.removeEventListener("animationend", done);
      delete d.dataset.closing;
      d.close();
    };
    d.dataset.closing = "";
    const t = setTimeout(done, getComputedStyle(d).animationName === "none" ? 0 : 300);
    d.addEventListener("animationend", done);
    return done;
  }, [ref, open]);
}

/**
 * หน้าต่างยืนยันของระบบ (แทน window.confirm ที่หน้าตาเป็นของเบราว์เซอร์ "localhost says… OK/Cancel")
 * ปุ่มซ้าย "กลับ" (ไม่ทำอะไร) · ปุ่มขวาบอกชัดว่าจะทำอะไร เช่น "ไม่อนุมัติ", "ลบ"
 * กด Esc / แตะพื้นหลัง = กลับ
 */
export function ConfirmDialog({
  open,
  title,
  detail,
  okLabel = "ยืนยัน",
  danger = false,
  onOk,
  onCancel,
}: {
  open: boolean;
  title: string;
  detail?: React.ReactNode;
  okLabel?: string;
  danger?: boolean;
  onOk: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useAnimatedDialog(ref, open);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClick={(e) => e.target === ref.current && onCancel()}
      className={dialogClass}
      aria-labelledby="confirm-title"
    >
      <span aria-hidden className="mx-auto mt-2.5 -mb-1 block h-1.5 w-10 rounded-full bg-brand-200 sm:hidden" />
      <div className="flex items-start gap-4 p-5 sm:p-6">
        <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-2xl", danger ? "bg-rose-50 text-rose-600" : "bg-brand-100 text-brand-700")}>
          <Icon name={danger ? "alert" : "checkCircle"} className="size-6" />
        </span>
        <div className="min-w-0 pt-0.5">
          <h2 id="confirm-title" className="text-[17px] leading-snug font-semibold text-brand-900">
            {title}
          </h2>
          {detail && <p className="mt-1.5 text-sm leading-relaxed text-stone-600">{detail}</p>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-brand-100 bg-brand-50/40 px-5 py-4 sm:px-6">
        <button type="button" autoFocus onClick={onCancel} className={btn.secondary}>
          กลับ
        </button>
        <button type="button" onClick={onOk} className={danger ? btn.danger : btn.primary}>
          {okLabel}
        </button>
      </div>
    </dialog>
  );
}
