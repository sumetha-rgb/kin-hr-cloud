"use client";

import { useState } from "react";
import { cn } from "@/lib/util";

/** ช่องรหัสผ่านที่มีปุ่มรูปตา กดเพื่อดู/ซ่อนรหัสที่พิมพ์ */
export function PasswordInput({ className, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={show ? "text" : "password"} className={cn(className, "pr-14")} />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
        aria-pressed={show}
        className="absolute inset-y-0 right-1.5 my-auto flex size-11 items-center justify-center rounded-xl text-brand-500 transition hover:bg-brand-50 hover:text-brand-800"
      >
        <svg viewBox="0 0 24 24" className="size-[22px]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          {show ? (
            // ตาขีดฆ่า = กดเพื่อซ่อน
            <path d="M3 3l18 18M10.6 5.1A9.8 9.8 0 0 1 12 5c5 0 8.6 4.3 9.6 6.2a1.7 1.7 0 0 1 0 1.6 15 15 0 0 1-2.8 3.6M6.6 6.6A15.5 15.5 0 0 0 2.4 11.2a1.7 1.7 0 0 0 0 1.6C3.4 14.7 7 19 12 19a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" />
          ) : (
            // ตาเปิด = กดเพื่อดูรหัส
            <path d="M2.4 12.8a1.7 1.7 0 0 1 0-1.6C3.4 9.3 7 5 12 5s8.6 4.3 9.6 6.2a1.7 1.7 0 0 1 0 1.6C20.6 14.7 17 19 12 19s-8.6-4.3-9.6-6.2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
          )}
        </svg>
      </button>
    </div>
  );
}
