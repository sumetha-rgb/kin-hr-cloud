"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { ConfirmDialog, isDangerText, splitConfirm } from "./confirm-dialog";
import { btn } from "./ui";

/**
 * ปุ่มส่งฟอร์ม · confirm = ถามก่อนส่ง ด้วยหน้าต่างยืนยันของระบบ
 * ปุ่มยืนยันในหน้าต่างใช้ข้อความ confirmLabel (ไม่ระบุ = ข้อความบนปุ่ม) และเป็นสีแดงเมื่อเป็นการลบ/ไม่อนุมัติ/ยกเลิก
 */
export function SubmitButton({
  children,
  variant = "primary",
  confirm,
  confirmLabel,
  name,
  value,
  className,
  disabled,
}: {
  children: React.ReactNode;
  variant?: keyof typeof btn;
  confirm?: string;
  confirmLabel?: string;
  name?: string;
  value?: string;
  className?: string;
  /** ปิดปุ่มไว้ (เช่น ยังไม่มีอะไรให้บันทึก) */
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  const [asking, setAsking] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const label = confirmLabel ?? (typeof children === "string" ? children : "ยืนยัน");
  const { title, detail } = splitConfirm(confirm ?? "");

  return (
    <>
      <button
        ref={ref}
        type="submit"
        name={name}
        value={value}
        disabled={pending || disabled}
        aria-busy={pending}
        className={`${btn[variant]} relative ${pending ? "disabled:cursor-wait disabled:opacity-90" : ""} ${className ?? ""}`}
        onClick={(e) => {
          if (confirm) {
            e.preventDefault();
            setAsking(true);
          }
        }}
      >
        {/* กำลังบันทึก: ปุ่มคงขนาดเดิม (ไม่กระโดด) ข้อความจางหาย แล้ววงหมุนขึ้นแทนกลางปุ่ม */}
        <span className={`inline-flex items-center gap-1.5 transition duration-200 ${pending ? "-translate-y-1 opacity-0" : ""}`}>{children}</span>
        {pending && (
          <span className="animate-in absolute inset-0 flex items-center justify-center">
            <span className="size-[18px] animate-spin rounded-full border-[2.5px] border-current border-t-transparent opacity-80" />
            <span className="sr-only">กำลังบันทึก…</span>
          </span>
        )}
      </button>
      {confirm && (
        <ConfirmDialog
          open={asking}
          title={title}
          detail={detail}
          okLabel={label}
          danger={variant === "danger" || isDangerText(label) || isDangerText(title)}
          onCancel={() => setAsking(false)}
          onOk={() => {
            setAsking(false);
            // ส่งฟอร์มโดยให้ปุ่มนี้เป็นผู้กด (name/value ของปุ่มไปกับฟอร์ม เช่น decision=rejected)
            const b = ref.current;
            b?.form?.requestSubmit(b);
          }}
        />
      )}
    </>
  );
}
