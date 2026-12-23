"use client";

import { useActionState, useState } from "react";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { btn, Input } from "@/components/ui";
import { createSheetKey, saveSheetHook } from "../actions";

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={btn.secondary}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 2000);
      }}
    >
      {done && <Icon name="checkCircle" className="size-4" />}
      {done ? "คัดลอกแล้ว" : label}
    </button>
  );
}

/** ขั้นตอนเชื่อมต่อ Google Sheet: คัดลอกสคริปต์ → สร้างกุญแจ (แสดงครั้งเดียว) → ใส่ในชีต */
export function SheetSync({ script, connected, hookUrl }: { script: string; connected: boolean; hookUrl: string | null }) {
  const [state, action] = useActionState(createSheetKey, {});
  const [hook, saveHook] = useActionState(saveSheetHook, {});
  const [url, setUrl] = useState(hookUrl ?? "");
  return (
    <details className="group mt-3 rounded-2xl border border-brand-200" open={!connected || undefined}>
      <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-sm font-medium text-brand-800">
        {connected ? "อัปเดตสคริปต์ / เปลี่ยนกุญแจ" : "วิธีเชื่อมต่อ (ทำครั้งเดียว ประมาณ 5 นาที)"}
        <Icon name="chevronRight" className="size-4 text-brand-400 transition group-open:rotate-90" />
      </summary>
      {connected && (
        <p className="border-t border-brand-100 bg-brand-50/60 px-4 py-3 text-sm text-brand-800">
          <b>อัปเดตสคริปต์อย่างเดียว:</b> ทำแค่ข้อ 1 โดยวางทับสคริปต์ KIN HR เดิมทั้งหมด แล้วกดบันทึก ไม่ต้องสร้างกุญแจใหม่ จากนั้นทำข้อ 4 ถ้าต้องการให้ลงชีตทันที
        </p>
      )}
      <ol className="space-y-4 border-t border-brand-100 px-4 py-4 text-sm text-brand-800">
        <li>
          <b>1.</b> เปิดชีตทะเบียนพนักงาน กดเมนู ส่วนขยาย → Apps Script วางสคริปต์นี้แทน function myFunction ที่ว่างอยู่ แล้วกดบันทึก (ถ้ามีสคริปต์อื่นอยู่ก่อน อย่าลบ ให้แจ้งผู้ดูแลระบบ)
          <div className="mt-2">
            <CopyButton text={script} label="คัดลอกสคริปต์" />
          </div>
        </li>
        <li>
          <b>2.</b> สร้างกุญแจเชื่อมต่อ {connected && <span className="text-stone-500">(กุญแจเดิมจะใช้ไม่ได้ทันที)</span>}
          <form action={action} className="mt-2">
            <SubmitButton variant="secondary" confirm={connected ? "สร้างกุญแจใหม่? กุญแจเดิมจะใช้ไม่ได้ทันที ต้องนำกุญแจใหม่ไปใส่ในชีต" : undefined}>
              สร้างกุญแจ
            </SubmitButton>
          </form>
          {state.error && <p className="mt-2 text-red-600">{state.error}</p>}
          {state.key && (
            <div className="mt-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-3">
              <p className="text-xs font-medium text-amber-700">กุญแจนี้แสดงครั้งเดียว คัดลอกไปใช้ในขั้นที่ 3 เลย ห้ามส่งต่อให้คนอื่น</p>
              <p className="my-2 font-mono text-xs break-all text-brand-900">{state.key}</p>
              <CopyButton text={state.key} label="คัดลอกกุญแจ" />
            </div>
          )}
        </li>
        <li>
          <b>3.</b> กลับไปที่ชีตแล้วรีเฟรชหน้า จะมีเมนู KIN HR ขึ้นมา กด เชื่อมต่อ (Google จะขออนุญาตครั้งแรก) วางกุญแจ แล้วกดตกลง
        </li>
        <li>
          <b>4.</b> ให้คนสมัครใหม่ลงชีตทันที (ไม่ทำก็ได้ จะลงเองภายใน 1 ชั่วโมง)
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-stone-600">
            <li>ในหน้า Apps Script กด การทำให้ใช้งานได้ (Deploy) → การทำให้ใช้งานได้รายการใหม่ → เลือกประเภท เว็บแอป</li>
            <li>ดำเนินการในฐานะ: ฉัน · ผู้ที่มีสิทธิ์เข้าถึง: ทุกคน แล้วกด ทำให้ใช้งานได้</li>
            <li>คัดลอก URL ของเว็บแอป (ลงท้ายด้วย /exec) มาวางช่องนี้</li>
          </ul>
          <form action={saveHook} className="mt-2 flex flex-wrap gap-2">
            <Input name="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec" className="min-w-0 flex-1 basis-64" />
            <SubmitButton variant="secondary">ทดสอบและบันทึก</SubmitButton>
          </form>
          {hook.error && <p className="mt-2 text-red-600">{hook.error}</p>}
          {hook.ok && <p className="mt-2 text-emerald-700">{hook.ok}</p>}
          <p className="mt-2 text-xs text-stone-500">ลิงก์นี้สั่งได้แค่ให้ชีตมาดึงข้อมูล และรับเฉพาะคำสั่งจาก KIN HR · เปลี่ยนสคริปต์ครั้งหน้า ให้กด จัดการการทำให้ใช้งานได้ → แก้ไข → เวอร์ชันใหม่ ลิงก์เดิมใช้ต่อได้</p>
        </li>
      </ol>
    </details>
  );
}
