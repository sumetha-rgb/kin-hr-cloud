"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Icon } from "@/components/icons";
import { btn } from "@/components/ui";
import { cn } from "@/lib/util";
import { deletePunch } from "../actions";

/** ผลของการลบต่อวันนั้น (คำนวณจากรายการที่เหลือของพนักงานคนเดียวกันในวันเดียวกัน) */
export type DeleteImpact = "absent" | "incomplete" | "ok";

/**
 * ปุ่มลบเวลา: ถามยืนยัน + บอกผลที่จะเกิด + บังคับใส่เหตุผล (เก็บในประวัติการใช้งาน และแสดงในตารางรายวัน)
 */
export function DeletePunchButton({ id, back, summary, impact }: { id: number; back: string; summary: string; impact: DeleteImpact }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <form action={deletePunch}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="back" value={back} />
      <button type="button" className={btn.ghost} onClick={() => setOpen(true)}>
        ลบ
      </button>
      <dialog
        ref={ref}
        onCancel={(e) => {
          e.preventDefault();
          setOpen(false);
        }}
        onClick={(e) => e.target === ref.current && setOpen(false)}
        className="no-print m-auto w-[min(92vw,460px)] rounded-3xl border border-brand-200/80 bg-white p-0 text-left shadow-2xl backdrop:bg-brand-950/40 backdrop:backdrop-blur-[2px] open:animate-in"
      >
        <div className="flex items-start gap-4 p-5 sm:p-6">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <Icon name="alert" className="size-6" />
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 className="text-[17px] leading-snug font-semibold text-brand-900">ลบเวลา {summary}?</h2>
            <p
              className={cn(
                "mt-2 rounded-2xl px-3 py-2 text-sm leading-relaxed",
                impact === "absent" ? "bg-rose-50 text-rose-800" : impact === "incomplete" ? "bg-amber-50 text-amber-800" : "bg-stone-50 text-stone-600",
              )}
            >
              {impact === "absent" ? (
                <>
                  หลังลบ วันนั้นจะ<b>ไม่มีเวลาเหลือเลย</b> ถ้าเป็นวันทำงาน ระบบจะนับเป็น <b>ขาดงาน และหักเงินเดือน 1 วัน</b>
                </>
              ) : impact === "incomplete" ? (
                <>
                  หลังลบ วันนั้นจะเหลือเวลาเข้าหรือออกอย่างเดียว ระบบจะนับเป็น <b>ลงเวลาไม่ครบ</b>
                </>
              ) : (
                "วันนั้นยังมีเวลาเข้าและออกเหลืออยู่ครบ"
              )}
            </p>
            <label className="mt-3 block text-sm font-medium text-stone-700">
              เหตุผลที่ลบ <span className="text-rose-600">*</span>
              <input
                name="reason"
                required
                minLength={3}
                placeholder="เช่น สแกนทดลองตอนลงทะเบียนมือถือ"
                className="mt-1 block w-full rounded-2xl border border-brand-200 bg-white px-3.5 py-2.5 text-[15px] font-normal outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-200"
              />
            </label>
            <p className="mt-1.5 text-xs text-stone-500">เหตุผลจะแสดงในตารางเวลาทำงานรายวันของพนักงาน และในประวัติการใช้งาน</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-brand-100 bg-brand-50/40 px-5 py-4 sm:px-6">
          <button type="button" autoFocus onClick={() => setOpen(false)} className={btn.secondary}>
            กลับ
          </button>
          <ConfirmDelete />
        </div>
      </dialog>
    </form>
  );
}

function ConfirmDelete() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={btn.danger}>
      {pending ? "กำลังลบ…" : "ลบ"}
    </button>
  );
}
