"use client";

/**
 * แจ้งเตือนเด้ง (Web Push) ฝั่งเบราว์เซอร์ — ใช้ร่วมกัน: ปุ่มเปิด/ปิดในหน้าแจ้งเตือน · การ์ดชวนเปิดที่หน้าหลัก · ออกจากระบบ
 * เครื่องที่ใช้ร่วมกัน: ออกจากระบบ = ยกเลิกการรับแจ้งเตือนของบัญชีนี้บนเครื่องนี้ (releasePush) กันแจ้งเตือนของคนก่อนเด้งให้คนถัดไปเห็น
 */
export type PushState = "unsupported" | "needs-install" | "denied" | "off" | "on";

function b64ToUint8(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** สถานะการรับแจ้งเตือนของเครื่องนี้ — iPhone ต้องติดตั้งแอปบนหน้าจอโฮมก่อน */
export async function pushState(): Promise<PushState> {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (!supported()) return ios && !standalone ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.register("/sw.js");
  return (await reg.pushManager.getSubscription()) ? "on" : "off";
}

/** ขออนุญาตจากเบราว์เซอร์ แล้วสมัครรับแจ้งเตือนของบัญชีนี้บนเครื่องนี้ */
export async function enablePush(): Promise<PushState> {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "off";
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const { publicKey } = await fetch("/api/push").then((r) => r.json());
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(publicKey) });
  const res = await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON() }) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "บันทึกไม่สำเร็จ");
  return "on";
}

/** หยุดรับแจ้งเตือนบนเครื่องนี้ (ลบที่ server ก่อน แล้วยกเลิกในเบราว์เซอร์) */
export async function releasePush(): Promise<void> {
  if (!supported()) return;
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await fetch("/api/push", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

/** ออกจากระบบ: หยุดแจ้งเตือนบนเครื่องนี้ก่อน (รอไม่เกิน 3 วินาที · เน็ตช้า/ผิดพลาดก็ออกจากระบบต่อได้) */
export async function releasePushBeforeLogout() {
  await Promise.race([releasePush().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
}
