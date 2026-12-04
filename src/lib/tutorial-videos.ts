/** คลิปสอนใช้งาน: รายการคลิป + แปลงลิงก์ YouTube เป็นรหัสคลิปสำหรับฝัง */
export const TUTORIAL_KEYS = ["checkin", "roster-nurse", "roster-pt", "roster-head"] as const;
export type TutorialKey = (typeof TUTORIAL_KEYS)[number];

export const TUTORIAL_LABEL: Record<TutorialKey, string> = {
  checkin: "ลงเวลา (เข้าสู่ระบบ ลงทะเบียนมือถือ สแกนเข้า-ออก)",
  "roster-nurse": "ตารางเวร พยาบาล",
  "roster-pt": "ตารางเวร นักกายภาพ",
  "roster-head": "ตารางเวร หัวหน้า",
};

/** รหัสคลิปจากลิงก์ YouTube (youtu.be/…, watch?v=…, shorts/…, embed/…) — ไม่ใช่ YouTube = null */
export function youtubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    let id: string | null = null;
    if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      id = u.searchParams.get("v") ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/?]+)/)?.[1] ?? null;
    }
    return id && /^[\w-]{6,20}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
