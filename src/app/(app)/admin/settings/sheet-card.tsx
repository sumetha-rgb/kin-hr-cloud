import { count, isNull } from "drizzle-orm";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { Card } from "@/components/ui";
import { db } from "@/db";
import { sheetCodes } from "@/db/schema";
import { SHEET_STALE_DAYS, heldCodes, sheetConflicts } from "@/lib/sheet-codes";
import { sheetScript } from "@/lib/sheet-script";
import { fmtDateTime } from "@/lib/time";
import { disconnectSheet, releaseSheetCode } from "../actions";
import { SheetSync } from "./sheet-sync";

/** การ์ดเชื่อมต่อ Google Sheet ทะเบียนพนักงาน — แสดงให้ผู้ดูแลระบบเท่านั้น */
export async function SheetCard({ keySet, syncedAt, hookUrl }: { keySet: boolean; syncedAt: Date | null; hookUrl: string | null }) {
  const [[sheet], conflicts, held] = await Promise.all([db.select({ n: count() }).from(sheetCodes).where(isNull(sheetCodes.goneAt)), sheetConflicts(), heldCodes()]);
  const stale = !!syncedAt && Date.now() - syncedAt.getTime() > SHEET_STALE_DAYS * 86_400_000;
  return (
    <Card title="รหัสพนักงานจาก Google Sheet" subtitle="ชีตทะเบียนพนักงานส่งรหัสที่ใช้ไปแล้วมาให้ระบบเอง ทุกชั่วโมงและทันทีที่แก้ช่องรหัส คนสมัครใหม่จึงได้เลขที่ไม่ซ้ำทั้งใน HR และในชีต · คนที่สมัครผ่านเว็บถูกเพิ่มลงแท็บที่ถูกแผนกในชีตให้เอง">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand-100 bg-brand-50/60 p-3.5 text-sm text-brand-800">
        <span className="min-w-0 flex-1">
          {!keySet ? (
            <>
              <b>ยังไม่เชื่อมต่อ</b>
              {sheet.n > 0 && <> · ใช้รหัสจากชีตที่บันทึกไว้ {sheet.n} รหัส</>}
            </>
          ) : !syncedAt ? (
            <>
              <b>สร้างกุญแจแล้ว</b> · รอชีตส่งรหัสครั้งแรก
            </>
          ) : (
            <>
              <b className={stale ? "text-red-600" : undefined}>{stale ? `ชีตไม่ได้ส่งมาเกิน ${SHEET_STALE_DAYS} วัน` : "เชื่อมต่ออยู่"}</b> · {sheet.n} รหัส · ล่าสุด {fmtDateTime(syncedAt)} · คนสมัครใหม่ลงชีต{hookUrl ? "ทันที" : "ภายใน 1 ชั่วโมง"}
            </>
          )}
        </span>
        {keySet && (
          <form action={disconnectSheet}>
            <SubmitButton variant="secondary" confirm="เลิกเชื่อมต่อ Google Sheet? ชีตจะส่งรหัสเข้ามาไม่ได้จนกว่าจะสร้างกุญแจใหม่">
              เลิกเชื่อมต่อ
            </SubmitButton>
          </form>
        )}
      </div>
      {conflicts.length > 0 && (
        <div className="mt-3 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
          <b>เลขซ้ำกับในชีต {conflicts.length} รหัส</b> ในชีตเป็นชื่ออื่น ให้แก้เลขในชีต หรือแก้ชื่อให้ตรงกัน
          <ul className="mt-1">
            {conflicts.map((c) => (
              <li key={c.id}>
                <Link href={`/personnel/${c.id}`} className="underline underline-offset-4">
                  <span className="font-mono">{c.code}</span> · {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {held.length > 0 && (
        <details className="group mt-3 rounded-2xl border border-brand-200">
          <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-sm font-medium text-brand-800">
            เลขที่ลบออกจากชีตแล้วแต่ยังกันไว้ {held.length} เลข
            <Icon name="chevronRight" className="size-4 text-brand-400 transition group-open:rotate-90" />
          </summary>
          <div className="border-t border-brand-100 px-4 py-3 text-sm text-brand-800">
            <p className="text-stone-600">เลขของคนลาออกจะไม่นำกลับมาแจกใหม่ ถ้าเป็นเลขที่พิมพ์ผิด กดปล่อยเลขได้</p>
            <ul className="mt-2 divide-y divide-brand-100">
              {held.map((h) => (
                <li key={h.code} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <span className="font-mono">{h.code}</span> <span className="text-stone-500">· หายจากชีต {fmtDateTime(h.goneAt!)}</span>
                  </span>
                  <form action={releaseSheetCode} className="shrink-0 whitespace-nowrap">
                    <input type="hidden" name="code" value={h.code} />
                    <SubmitButton variant="secondary" confirm={`ปล่อยเลข ${h.code}? ระบบอาจแจกเลขนี้ให้คนใหม่`} confirmLabel="ปล่อยเลข">
                      ปล่อยเลข
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}
      <SheetSync script={sheetScript(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "kin-hr-cloud.vercel.app"}`)} connected={keySet} hookUrl={hookUrl} />
    </Card>
  );
}
