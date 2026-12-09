"use client";

import { useEffect, useState } from "react";
import { enablePush, pushState, type PushState } from "@/lib/push-client";
import { Icon } from "./icons";

const LATER_KEY = "kinhr.pushPrompt.later";
const LATER_DAYS = 7;

/**
 * การ์ดชวนเปิดแจ้งเตือนที่หน้าหลัก (เครื่องที่ยังไม่ได้เปิด) — ตารางเวรเปลี่ยน ขอแลกเวร สลิป ใบลา จะเด้งบนเครื่องนี้
 *  กด "เปิดการแจ้งเตือน" → เบราว์เซอร์ถามสิทธิ์ (กดอนุญาต) → เปิดแล้ว ส่งข้อความทดสอบได้
 *  "ไว้ทีหลัง" = ซ่อน 7 วันบนเครื่องนี้ · เปิดแล้ว/เบราว์เซอร์ไม่รองรับ = ไม่แสดง · ปิด/เปิดภายหลังได้ที่หน้าแจ้งเตือน
 */
export function PushPrompt() {
  const [state, setState] = useState<PushState | "loading" | "done" | "hidden">("loading");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tested, setTested] = useState(false);

  useEffect(() => {
    const later = Number(localStorage.getItem(LATER_KEY) || 0);
    if (later && Date.now() - later < LATER_DAYS * 864e5) return setState("hidden");
    pushState().then(
      (s) => setState(s === "on" || s === "unsupported" ? "hidden" : s),
      () => setState("hidden"),
    );
  }, []);

  if (state === "loading" || state === "hidden") return null;

  async function enable() {
    setBusy(true);
    setErr(null);
    try {
      const s = await enablePush();
      setState(s === "on" ? "done" : s);
    } catch (e) {
      setErr("เปิดไม่สำเร็จ: " + (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function test() {
    setBusy(true);
    await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ test: true }) }).catch(() => {});
    setBusy(false);
    setTested(true);
  }
  const later = () => {
    localStorage.setItem(LATER_KEY, String(Date.now()));
    setState("hidden");
  };

  if (state === "done")
    return (
      <div role="status" className="mb-5 flex flex-wrap items-center gap-3 rounded-3xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-white p-4 shadow-card">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
          <Icon name="checkCircle" className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-brand-900">เปิดแจ้งเตือนบนเครื่องนี้แล้ว</span>
          <span className="block text-sm text-stone-600">
            {tested ? "ส่งข้อความทดสอบแล้ว — ควรเด้งขึ้นภายในไม่กี่วินาที" : "ตารางเวรเปลี่ยนหรือมีคนขอแลกเวร จะเด้งที่มุมจอทันที"}
          </span>
        </span>
        <span className="flex gap-2">
          {!tested && (
            <button type="button" disabled={busy} onClick={test} className="rounded-full bg-white px-4 py-2 text-sm font-medium text-emerald-800 ring-1 ring-emerald-300 hover:bg-emerald-100 disabled:opacity-50">
              ส่งข้อความทดสอบ
            </button>
          )}
          <button type="button" onClick={() => setState("hidden")} className="rounded-full px-3 py-2 text-sm text-stone-500 hover:text-brand-800">
            ปิด
          </button>
        </span>
      </div>
    );

  const denied = state === "denied";
  const install = state === "needs-install";
  return (
    <div role="region" aria-label="เปิดแจ้งเตือน" className="mb-5 flex flex-wrap items-center gap-3 rounded-3xl border border-brand-200 bg-gradient-to-r from-brand-50 to-white p-4 shadow-card">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-brand-100 text-brand-700">
        <Icon name="bell" className="size-5" />
      </span>
      <span className="min-w-0 flex-1 basis-64">
        <span className="block font-medium text-brand-900">{denied ? "เครื่องนี้บล็อกการแจ้งเตือนของ KIN HR ไว้" : "เปิดแจ้งเตือนบนเครื่องนี้ — รู้ทันทีเมื่อเวรเปลี่ยน"}</span>
        <span className="block text-sm text-stone-600">
          {denied
            ? "กดรูปแม่กุญแจหน้าช่องที่อยู่เว็บ → การแจ้งเตือน → อนุญาต แล้วโหลดหน้านี้ใหม่"
            : install
              ? "บน iPhone ติดตั้งแอปก่อน: Safari → ปุ่มแชร์ → เพิ่มไปยังหน้าจอโฮม แล้วเปิดจากไอคอนแอป"
              : "ตารางเวรเปลี่ยน มีคนขอแลกเวร สลิปออก ใบลาอนุมัติ จะเด้งที่มุมจอ · กดแล้วเบราว์เซอร์จะถาม ให้กด “อนุญาต”"}
        </span>
        {!denied && !install && <span className="mt-0.5 block text-xs text-stone-500">เครื่องที่ใช้ร่วมกัน: ออกจากระบบแล้ว ระบบหยุดแจ้งเตือนของคุณบนเครื่องนั้นให้</span>}
        {err && <span className="mt-1 block text-xs font-medium text-rose-700">{err}</span>}
      </span>
      <span className="flex gap-2">
        {!denied && !install && (
          <button type="button" disabled={busy} onClick={enable} className="rounded-full bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-700 disabled:opacity-50">
            {busy ? "รอกดอนุญาต…" : "เปิดการแจ้งเตือน"}
          </button>
        )}
        <button type="button" onClick={later} className="rounded-full px-3 py-2 text-sm text-stone-500 hover:text-brand-800">
          ไว้ทีหลัง
        </button>
      </span>
    </div>
  );
}
