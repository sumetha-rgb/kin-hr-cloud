import { asc } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { branches } from "@/db/schema";
import { Icon } from "@/components/icons";
import { requireFinanceEdit } from "@/lib/finance";
import { pnd50Year } from "@/lib/pnd50";
import { Pnd50Batch } from "./batch";

export const metadata = { title: "พิมพ์ 50 ทวิ ทุกคน" };

export default async function Pnd50All({ params }: { params: Promise<{ year: string }> }) {
  const { scope } = await requireFinanceEdit();
  const year = Number((await params).year);
  if (!(year >= 2000 && year <= 2100)) notFound();
  const [{ staff, dataOf, isThisYear }, brs] = await Promise.all([pnd50Year(year), db.select().from(branches).orderBy(asc(branches.id))]);
  // ฝ่ายบุคคลสาขา: พิมพ์ได้เฉพาะคนในสาขา (ลำดับที่ยังเป็นเลขของทั้งบริษัท)
  const mine = staff.filter((e) => scope.all || e.branchId === scope.branchId);
  const people = mine.map((e) => ({ id: e.id, code: e.code, branchId: e.branchId, data: dataOf(e) }));
  const used = new Set(mine.map((e) => e.branchId));

  return (
    <div className="mx-auto max-w-[210mm]">
      <Link href={`/payroll/tax?year=${year}`} className="no-print mb-4 inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-900">
        <Icon name="chevronLeft" className="size-4" />
        ภาษีทั้งปี {year + 543}
      </Link>
      <h1 className="no-print mb-3 text-2xl font-semibold text-brand-900">พิมพ์ 50 ทวิ ทุกคน ปี {year + 543}</h1>
      {people.length === 0 ? (
        <p className="rounded-2xl bg-white px-5 py-8 text-center text-stone-600 ring-1 ring-brand-200">
          ปี {year + 543} ยังไม่มีใครมียอดเงินได้ในระบบ จึงยังไม่มีเอกสารให้พิมพ์
          <br />
          ยอดจะขึ้นเมื่อปิดงวดเงินเดือน หรือกรอกยอดยกมาในหน้าภาษีทั้งปี
        </p>
      ) : (
        <>
          {isThisYear && (
            <p className="no-print mb-3 rounded-2xl bg-amber-50 px-4 py-2.5 text-sm text-amber-800 ring-1 ring-amber-200">
              ปีภาษีนี้ยังไม่จบ ยอดในเอกสารเป็นยอดสะสมถึงงวดล่าสุดที่ปิดแล้ว — ฉบับจริงควรออกหลังปิดงวดธันวาคม
            </p>
          )}
          <Pnd50Batch people={people} branches={brs.filter((b) => used.has(b.id)).map((b) => ({ id: b.id, name: b.name }))} />
        </>
      )}
    </div>
  );
}
