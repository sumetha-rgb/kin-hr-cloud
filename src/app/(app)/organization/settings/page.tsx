import Link from "next/link";
import { Icon } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { Card, Field, Flash, Input, Textarea } from "@/components/ui";
import { getSettings } from "@/lib/payroll-run";
import { requireUser } from "@/lib/auth";
import { saveSettings } from "../actions";

export const metadata = { title: "ตั้งค่าบริษัท" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const [sp, s, u] = await Promise.all([searchParams, getSettings(), requireUser()]);
  // บอกว่าระบบต่อฐานข้อมูล Neon ตัวไหน (endpoint + region) — ไม่แสดงรหัสผ่าน
  const dbHost = (() => {
    try {
      return new URL(process.env.DATABASE_URL ?? "").hostname;
    } catch {
      return "";
    }
  })();
  const endpoint = dbHost.split(".")[0]?.replace("-pooler", "") ?? "-";
  const region = dbHost.match(/\.([a-z]{2}-[a-z]+-\d)\.aws/)?.[1] ?? "-";
  const regionName: Record<string, string> = { "ap-southeast-1": "สิงคโปร์", "us-east-2": "โอไฮโอ สหรัฐฯ", "us-east-1": "เวอร์จิเนีย สหรัฐฯ" };
  return (
    <div className="max-w-3xl">
      <Flash ok={sp.ok} error={sp.error} />
      {/* ข้อมูลทางเทคนิค: แสดงเฉพาะผู้ดูแลระบบ */}
      {u.role === "admin" && (
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm">
        <span className="font-medium text-brand-800">ฐานข้อมูลที่ใช้อยู่</span>
        <span className="font-mono text-brand-900">{endpoint}</span>
        <span className="text-stone-600">
          Region: {regionName[region] ?? region} ({region})
        </span>
        <span className="text-xs text-stone-500">เทียบกับชื่อ endpoint ในหน้า Neon → Connect ได้</span>
      </div>
      )}
      <form action={saveSettings} className="space-y-5">
        <Card title="ข้อมูลบริษัท">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="ชื่อบริษัท">
              <Input name="name" required defaultValue={s.name} />
            </Field>
            <Field label="เลขประจำตัวผู้เสียภาษี">
              <Input name="taxId" defaultValue={s.taxId ?? ""} />
            </Field>
            <Field label="ที่อยู่" className="sm:col-span-2">
              <Textarea name="address" defaultValue={s.address ?? ""} />
            </Field>
          </div>
        </Card>
        <Link
          href="/payroll/settings"
          className="flex items-center justify-between gap-3 rounded-2xl border border-brand-200 bg-brand-50/60 px-4 py-3 text-sm transition hover:bg-brand-50"
        >
          <span>
            <span className="block font-medium text-brand-900">ประกันสังคม วันจ่ายเงินเดือน และ OT</span>
            <span className="block text-xs text-stone-500">ย้ายไปอยู่ที่ เงินเดือน › ตั้งค่าเงินเดือน</span>
          </span>
          <Icon name="chevronRight" className="size-4 text-brand-400" />
        </Link>
        <Card title="การลงเวลา" subtitle="มาสายไม่หักเงิน — ระบบบันทึกนาทีที่สายไว้ดูประวัติและออกใบเตือนเท่านั้น">
          <div className="space-y-3">
            <Field label="ความแม่นยำ GPS ที่ยอมรับ (เมตร)" hint="ถ้า GPS มือถือคลาดเคลื่อนมากกว่านี้ จะไม่ให้ลงเวลา" className="max-w-xs">
              <Input name="maxGpsAccuracyM" type="number" min={10} defaultValue={s.maxGpsAccuracyM} />
            </Field>
          </div>
        </Card>
        <SubmitButton>บันทึกการตั้งค่า</SubmitButton>
      </form>
    </div>
  );
}
