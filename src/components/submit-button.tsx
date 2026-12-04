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
        className={`${btn[variant]} ${className ?? ""}`}
        onClick={(e) => {
          if (confirm) {
            e.preventDefault();
            setAsking(true);
          }
        }}
      >
        {pending ? "กำลังบันทึก…" : children}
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
