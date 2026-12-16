import { eq } from "drizzle-orm";
import { db } from "@/db";
import { attendanceLogs, attendancePhotos } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { canSeeEmployee } from "@/lib/scope";

/** รูปตอนสแกนหน้าลงเวลา (id = รายการลงเวลา) — HR ทุกคน · หัวหน้าเฉพาะลูกทีม · พนักงานเฉพาะของตัวเอง */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await getCurrentUser();
  if (!u) return new Response("Unauthorized", { status: 401 });
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return new Response("Not found", { status: 404 });
  const [p] = await db
    .select({ data: attendancePhotos.data, mime: attendancePhotos.mime, employeeId: attendanceLogs.employeeId })
    .from(attendancePhotos)
    .innerJoin(attendanceLogs, eq(attendanceLogs.id, attendancePhotos.logId))
    .where(eq(attendancePhotos.logId, id));
  if (!p || !(await canSeeEmployee(u, p.employeeId))) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(p.data, "base64"), { headers: { "content-type": p.mime, "cache-control": "private, max-age=86400" } });
}
