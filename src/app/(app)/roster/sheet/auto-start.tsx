"use client";

import { useActionState, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Textarea } from "@/components/ui";
import { startSheetAuto } from "../actions";

/** เปิดให้เวรเปลี่ยนตามชีตเอง — โค้ดมีรหัส แสดงครั้งเดียวหลังกดเปิด */
export function SheetAutoStart({ ids, left }: { ids: React.ReactNode; left: number }) {
  const [st, go] = useActionState(startSheetAuto, {});
  const [copied, setCopied] = useState(false);
  if (st.script)
    return (
      <div className="mt-2 text-sm text-stone-700">
        <p className="font-medium text-amber-800">โค้ดนี้แสดงครั้งเดียว คัดลอกก่อนออกจากหน้านี้ และอย่าส่งต่อให้คนอื่น</p>
        <ol className="my-3 max-w-[70ch] list-decimal space-y-1 pl-5">
          <li>
            เปิด{" "}
            <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer" className="font-medium text-brand-700 underline underline-offset-4">
              script.google.com
            </a>{" "}
            ด้วยบัญชีที่เปิดชีตเวรได้
          </li>
          <li>ลบโค้ดเดิม วางโค้ดนี้ แล้วบันทึก</li>
          <li>เลือก kinSetup กดเรียกใช้ แล้วกดอนุญาต</li>
        </ol>
        <Textarea readOnly rows={6} value={st.script} aria-label="โค้ดสำหรับ Apps Script" onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
        <button type="button" className="mt-2 min-h-11 rounded-xl bg-brand-700 px-4 font-medium text-white" onClick={() => navigator.clipboard.writeText(st.script!).then(() => setCopied(true), () => setCopied(false))}>
          {copied ? "คัดลอกแล้ว" : "คัดลอกโค้ด"}
        </button>
      </div>
    );
  return (
    <form action={go}>
      {ids}
      <p className="mt-1 mb-3 max-w-[70ch] text-sm text-stone-600">
        แก้ชีตแล้วเวรในระบบเปลี่ยนเอง และแจ้งเฉพาะพนักงานที่เวรเปลี่ยน ไม่ต้องกดอัพเดทหรือยืนยัน
        {left > 0 ? ` · ตอนนี้ยังต่างจากชีต ${left} ช่อง ให้กดอัพเดทด้านล่างก่อนเปิด ระบบจะตามเฉพาะที่แก้หลังจากเปิดแล้ว` : ""}
      </p>
      {st.error && (
        <p role="alert" className="mb-3 text-sm font-medium text-red-700">
          {st.error}
        </p>
      )}
      <SubmitButton variant="secondary">เปิดใช้</SubmitButton>
    </form>
  );
}
