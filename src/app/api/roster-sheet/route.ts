import { syncByKey } from "@/lib/nurse-sheet-auto";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Apps Script แจ้งว่าชีตตารางเวรเปลี่ยน: { key, quiet } — ตอบแค่ผล ไม่ส่งข้อมูลพนักงาน (ดู lib/nurse-sheet-auto) */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { key?: unknown; quiet?: unknown } | null;
  if (typeof body?.key !== "string" || !/^[\w-]{32}$/.test(body.key)) return Response.json({ ok: false }, { status: 401 });
  const status = await syncByKey(body.key, body.quiet === true);
  return Response.json({ ok: status === 200 }, { status });
}
