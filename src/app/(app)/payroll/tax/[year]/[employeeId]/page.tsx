import { eq } from "drizzle-orm";
import { Sarabun } from "next/font/google";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { employees } from "@/db/schema";
import { Icon } from "@/components/icons";
import { PrintButton } from "@/components/print-button";
import { requireUser } from "@/lib/auth";
import { canEditFinance, financeScope, inFinanceScope } from "@/lib/finance";
import { bahtText } from "@/lib/bahttext";
import { annualTaxSummary, getSettings } from "@/lib/payroll-run";
import { addressLine } from "@/lib/tax-docs";
import { bkkDateStr } from "@/lib/time";
import { cn, fmtMoney, fullName } from "@/lib/util";

export const metadata = { title: "หนังสือรับรองการหักภาษี ณ ที่จ่าย (50 ทวิ)" };

const sarabun = Sarabun({ subsets: ["thai", "latin"], weight: ["400", "600", "700"], display: "swap" });

/** ช่องเลข 13 หลัก แบ่งกลุ่ม 1-4-5-2-1 ตามแบบฟอร์มกรมสรรพากร */
function IdBoxes({ value }: { value: string | null }) {
  const raw = (value ?? "").replace(/[^0-9A-Za-z]/g, "");
  const d = raw.padEnd(13, " ").slice(0, 13).split("");
  const groups = [1, 4, 5, 2, 1];
  let i = 0;
  return (
    <span className="inline-flex items-center gap-[3px] align-middle">
      {groups.map((g, gi) => (
        <span key={gi} className="inline-flex">
          {Array.from({ length: g }, () => d[i++]).map((c, k) => (
            <span key={k} className="-ml-px inline-flex h-[18px] w-[14px] items-center justify-center border border-black text-[11px] first:ml-0">
              {c.trim()}
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

const Box = ({ on }: { on?: boolean }) => (
  <span className="mx-0.5 inline-flex size-[13px] items-center justify-center border border-black align-[-2px] text-[10px] leading-none">{on ? "✓" : ""}</span>
);
const Dots = ({ w = "w-24" }: { w?: string }) => <span className={cn("inline-block border-b border-dotted border-black align-bottom", w)} />;

const ADDR_HINT = "(ให้ระบุ ชื่ออาคาร/หมู่บ้าน ห้องเลขที่ ชั้นที่ เลขที่ ตรอก/ซอย หมู่ที่ ถนน ตำบล/แขวง อำเภอ/เขต จังหวัด)";

/** รายการเงินได้ตามแบบฟอร์ม (ข้อ 1 คือเงินเดือน — ข้ออื่นเว้นว่าง) */
const INCOME_ROWS: Array<{ text: string; indent?: number; main?: boolean }> = [
  { text: "1. เงินเดือน ค่าจ้าง เบี้ยเลี้ยง โบนัส ฯลฯ ตามมาตรา 40 (1)", main: true },
  { text: "2. ค่าธรรมเนียม ค่านายหน้า ฯลฯ ตามมาตรา 40 (2)" },
  { text: "3. ค่าแห่งลิขสิทธิ์ ฯลฯ ตามมาตรา 40 (3)" },
  { text: "4. (ก) ดอกเบี้ย ฯลฯ ตามมาตรา 40 (4) (ก)" },
  { text: "(ข) เงินปันผล เงินส่วนแบ่งกำไร ฯลฯ ตามมาตรา 40 (4) (ข)", indent: 1 },
  { text: "(1) กรณีผู้ได้รับเงินปันผลได้รับเครดิตภาษี โดยจ่ายจากกำไรสุทธิของกิจการที่ต้องเสียภาษีเงินได้นิติบุคคลในอัตราดังนี้", indent: 2 },
  { text: "(1.1) อัตราร้อยละ 30 ของกำไรสุทธิ", indent: 3 },
  { text: "(1.2) อัตราร้อยละ 25 ของกำไรสุทธิ", indent: 3 },
  { text: "(1.3) อัตราร้อยละ 20 ของกำไรสุทธิ", indent: 3 },
  { text: "(1.4) อัตราอื่น ๆ (ระบุ) .................. ของกำไรสุทธิ", indent: 3 },
  { text: "(2) กรณีผู้ได้รับเงินปันผลไม่ได้รับเครดิตภาษี เนื่องจากจ่ายจาก", indent: 2 },
  { text: "(2.1) กำไรสุทธิของกิจการที่ได้รับยกเว้นภาษีเงินได้นิติบุคคล", indent: 3 },
  { text: "(2.2) เงินปันผลหรือเงินส่วนแบ่งของกำไรที่ได้รับยกเว้นไม่ต้องนำมารวมคำนวณเป็นรายได้เพื่อเสียภาษีเงินได้นิติบุคคล", indent: 3 },
  { text: "(2.3) กำไรสุทธิส่วนที่ได้หักผลขาดทุนสุทธิยกมาไม่เกิน 5 ปี ก่อนรอบระยะเวลาบัญชีปีปัจจุบัน", indent: 3 },
  { text: "(2.4) กำไรที่รับรู้ทางบัญชีโดยวิธีส่วนได้เสีย (equity method)", indent: 3 },
  { text: "(2.5) อื่น ๆ (ระบุ) ..................", indent: 3 },
  {
    text: "5. การจ่ายเงินได้ที่ต้องหักภาษี ณ ที่จ่าย ตามคำสั่งกรมสรรพากรที่ออกตามมาตรา 3 เตรส เช่น รางวัล ส่วนลดหรือประโยชน์ใด ๆ เนื่องจากการส่งเสริมการขาย รางวัลในการประกวด การแข่งขัน การชิงโชค ค่าแสดงของนักแสดงสาธารณะ ค่าจ้างทำของ ค่าโฆษณา ค่าเช่า ค่าขนส่ง ค่าบริการ ค่าเบี้ยประกันวินาศภัย ฯลฯ",
  },
  { text: "6. อื่น ๆ (ระบุ) ......................................" },
];

type Data = {
  copy: 1 | 2;
  bookNo: string;
  docNo: string;
  seq: string;
  company: { name: string; taxId: string | null; address: string | null };
  person: { name: string; taxId: string | null; address: string };
  yearBE: number;
  income: number;
  tax: number;
  sso: number;
  issued: { d: string; m: string; y: string };
};

function Form({ v }: { v: Data }) {
  return (
    <section className={cn(sarabun.className, "mx-auto w-full max-w-[210mm] bg-white px-5 py-6 text-[12px] leading-[1.45] text-black shadow-lift ring-1 ring-stone-200 sm:px-[12mm] sm:py-[10mm] print:max-w-none print:p-0 print:shadow-none print:ring-0")}>
      <div className="flex items-start justify-between gap-3 text-[11px]">
        <div>
          <p>{v.copy === 1 ? "ฉบับที่ 1 (สำหรับผู้ถูกหักภาษี ณ ที่จ่าย ใช้แนบพร้อมกับแบบแสดงรายการภาษี)" : "ฉบับที่ 2 (สำหรับผู้ถูกหักภาษี ณ ที่จ่าย เก็บไว้เป็นหลักฐาน)"}</p>
        </div>
        <p className="shrink-0">
          เล่มที่ <span className="inline-block min-w-12 border-b border-dotted border-black text-center">{v.bookNo}</span> เลขที่{" "}
          <span className="inline-block min-w-14 border-b border-dotted border-black text-center">{v.docNo}</span>
        </p>
      </div>
      <h1 className="mt-1 text-center text-[17px] font-bold">หนังสือรับรองการหักภาษี ณ ที่จ่าย</h1>
      <p className="text-center text-[12px]">ตามมาตรา 50 ทวิ แห่งประมวลรัษฎากร</p>

      <div className="mt-2 border border-black">
        {/* ผู้มีหน้าที่หักภาษี */}
        <div className="border-b border-black px-2 py-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <p className="font-semibold">ผู้มีหน้าที่หักภาษี ณ ที่จ่าย :</p>
            <p>
              เลขประจำตัวผู้เสียภาษีอากร (13 หลัก)* <IdBoxes value={v.company.taxId} />
            </p>
          </div>
          <p>
            ชื่อ <span className="font-semibold">{v.company.name}</span>
          </p>
          <p className="text-[10.5px] text-stone-700">(ให้ระบุว่าเป็น บุคคล นิติบุคคล บริษัท สมาคม หรือคณะบุคคล)</p>
          <p>ที่อยู่ {v.company.address ?? "-"}</p>
          <p className="text-[10.5px] text-stone-700">{ADDR_HINT}</p>
        </div>
        {/* ผู้ถูกหักภาษี */}
        <div className="border-b border-black px-2 py-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <p className="font-semibold">ผู้ถูกหักภาษี ณ ที่จ่าย :</p>
            <p>
              เลขประจำตัวผู้เสียภาษีอากร (13 หลัก)* <IdBoxes value={v.person.taxId} />
            </p>
          </div>
          <p>
            ชื่อ <span className="font-semibold">{v.person.name}</span>
          </p>
          <p className="text-[10.5px] text-stone-700">(ให้ระบุว่าเป็น บุคคล นิติบุคคล บริษัท สมาคม หรือคณะบุคคล)</p>
          <p>ที่อยู่ {v.person.address || "-"}</p>
          <p className="text-[10.5px] text-stone-700">{ADDR_HINT}</p>
        </div>
        {/* ลำดับที่ในแบบ */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-black px-2 py-1.5">
          <span>
            ลำดับที่ <span className="inline-block min-w-12 border border-black px-1 text-center">{v.seq}</span> ในแบบ
          </span>
          <span>
            <Box on />
            (1) ภ.ง.ด.1ก
          </span>
          <span>
            <Box />
            (2) ภ.ง.ด.1ก พิเศษ
          </span>
          <span>
            <Box />
            (3) ภ.ง.ด.2
          </span>
          <span>
            <Box />
            (4) ภ.ง.ด.3
          </span>
          <span>
            <Box />
            (5) ภ.ง.ด.2ก
          </span>
          <span>
            <Box />
            (6) ภ.ง.ด.3ก
          </span>
          <span>
            <Box />
            (7) ภ.ง.ด.53
          </span>
          <p className="w-full text-[10.5px] text-stone-700">(ให้สามารถอ้างอิงหรือสอบยันกันได้ระหว่างลำดับที่ตามหนังสือรับรองฯ กับแบบยื่นรายการภาษีหักที่จ่าย)</p>
        </div>

        {/* ตารางเงินได้ */}
        <table className="w-full border-collapse text-[11.5px] [&_td]:border-black [&_th]:border-black">
          <thead>
            <tr className="[&>th]:border-b [&>th]:px-1.5 [&>th]:py-1 [&>th]:font-semibold">
              <th className="border-r text-center">ประเภทเงินได้พึงประเมินที่จ่าย</th>
              <th className="w-[72px] border-r text-center leading-tight">
                วัน เดือน
                <br />
                หรือปีภาษี ที่จ่าย
              </th>
              <th className="w-[92px] border-r text-center">จำนวนเงินที่จ่าย</th>
              <th className="w-[86px] text-center leading-tight">
                ภาษีที่หัก
                <br />
                และนำส่งไว้
              </th>
            </tr>
          </thead>
          <tbody>
            {INCOME_ROWS.map((r) => (
              <tr key={r.text} className="[&>td]:px-1.5 [&>td]:py-[1px] [&>td]:align-top">
                <td className="border-r" style={{ paddingLeft: `${6 + (r.indent ?? 0) * 14}px` }}>
                  {r.text}
                </td>
                <td className="border-r text-center">{r.main ? v.yearBE : ""}</td>
                <td className="border-r text-right tabular-nums">{r.main ? fmtMoney(v.income) : ""}</td>
                <td className="text-right tabular-nums">{r.main ? fmtMoney(v.tax) : ""}</td>
              </tr>
            ))}
            <tr className="border-t border-black font-semibold [&>td]:px-1.5 [&>td]:py-1">
              <td colSpan={2} className="border-r text-right">
                รวมเงินที่จ่ายและภาษีที่หักนำส่ง
              </td>
              <td className="border-r text-right tabular-nums">{fmtMoney(v.income)}</td>
              <td className="text-right tabular-nums">{fmtMoney(v.tax)}</td>
            </tr>
            <tr className="border-t border-black [&>td]:px-1.5 [&>td]:py-1">
              <td colSpan={4}>
                <span className="font-semibold">รวมเงินภาษีที่หักนำส่ง</span> (ตัวอักษร){" "}
                <span className="inline-block min-w-[60%] border-b border-dotted border-black px-2 text-center">{bahtText(v.tax)}</span>
              </td>
            </tr>
          </tbody>
        </table>

        {/* กองทุน */}
        <div className="border-t border-black px-2 py-1.5">
          <span className="font-semibold">เงินที่จ่ายเข้า</span> กบข./กสจ./กองทุนสงเคราะห์ครูโรงเรียนเอกชน <Dots w="w-16" /> บาท &nbsp; กองทุนประกันสังคม{" "}
          <span className="inline-block min-w-20 border-b border-dotted border-black text-center tabular-nums">{fmtMoney(v.sso)}</span> บาท &nbsp; กองทุนสำรองเลี้ยงชีพ <Dots w="w-16" /> บาท
        </div>
        <div className="flex flex-wrap items-center gap-x-4 border-t border-black px-2 py-1.5">
          <span className="font-semibold">ผู้จ่ายเงิน</span>
          <span>
            <Box on />
            (1) หัก ณ ที่จ่าย
          </span>
          <span>
            <Box />
            (2) ออกให้ตลอดไป
          </span>
          <span>
            <Box />
            (3) ออกให้ครั้งเดียว
          </span>
          <span>
            <Box />
            (4) อื่น ๆ (ระบุ) <Dots w="w-24" />
          </span>
        </div>

        {/* คำเตือน + ลงชื่อ */}
        <div className="grid border-t border-black sm:grid-cols-[1fr_1.6fr] print:grid-cols-[1fr_1.6fr]">
          <div className="border-b border-black px-2 py-2 text-[11px] sm:border-r sm:border-b-0 print:border-r print:border-b-0">
            <p className="font-semibold">คำเตือน</p>
            <p>
              ผู้มีหน้าที่ออกหนังสือรับรองการหักภาษี ณ ที่จ่าย ฝ่าฝืนไม่ปฏิบัติตามมาตรา 50 ทวิ แห่งประมวลรัษฎากร ต้องรับโทษทางอาญาตามมาตรา 35 แห่งประมวลรัษฎากร
            </p>
          </div>
          <div className="flex items-end justify-between gap-3 px-3 py-2">
            <div className="text-center">
              <p className="text-[11px]">ขอรับรองว่าข้อความและตัวเลขดังกล่าวข้างต้นถูกต้องตรงกับความจริงทุกประการ</p>
              <p className="mt-6">
                ลงชื่อ <Dots w="w-40" /> ผู้จ่ายเงิน
              </p>
              <p className="mt-2">
                <span className="inline-block w-8 border-b border-dotted border-black text-center">{v.issued.d}</span> /{" "}
                <span className="inline-block w-16 border-b border-dotted border-black text-center">{v.issued.m}</span> /{" "}
                <span className="inline-block w-12 border-b border-dotted border-black text-center">{v.issued.y}</span>
              </p>
              <p className="text-[10.5px]">(วัน เดือน ปี ที่ออกหนังสือรับรองฯ)</p>
            </div>
            <div className="flex size-[78px] shrink-0 items-center justify-center rounded-full border border-dashed border-black text-center text-[10px] leading-tight">
              ประทับตรา
              <br />
              นิติบุคคล
              <br />
              (ถ้ามี)
            </div>
          </div>
        </div>
      </div>

      <p className="mt-1.5 text-[10px] leading-snug text-stone-800">
        <span className="font-semibold">หมายเหตุ</span> เลขประจำตัวผู้เสียภาษีอากร (13 หลัก)* หมายถึง 1. กรณีบุคคลธรรมดาไทย ให้ใช้เลขประจำตัวประชาชนของกรมการปกครอง 2.
        กรณีนิติบุคคล ให้ใช้เลขทะเบียนนิติบุคคลของกรมพัฒนาธุรกิจการค้า 3. กรณีอื่น ๆ นอกเหนือจาก 1. และ 2. ให้ใช้เลขประจำตัวผู้เสียภาษีอากร (13 หลัก) ของกรมสรรพากร
      </p>
    </section>
  );
}

const MONTH_TH = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

export default async function Pnd50Tawi({ params }: { params: Promise<{ year: string; employeeId: string }> }) {
  const u = await requireUser();
  const p = await params;
  const year = Number(p.year);
  const empId = Number(p.employeeId);
  // ฝ่ายการเงิน/บุคคล: ดู 50 ทวิ ของพนักงานในสาขาที่ตัวเองมีสิทธิ์ · คนอื่น: ของตัวเองเท่านั้น
  const scope = financeScope(u);
  const hr = canEditFinance(u) && !!scope && (await inFinanceScope(scope, empId));
  if (!hr && u.employeeId !== empId) notFound();
  const [[e], company, sum, all] = await Promise.all([
    db.select().from(employees).where(eq(employees.id, empId)),
    getSettings(),
    annualTaxSummary(year),
    db.select({ id: employees.id, code: employees.code }).from(employees),
  ]);
  if (!e) notFound();
  const t = sum.get(empId)?.total ?? { income: 0, sso: 0, tax: 0 };
  // ลำดับที่ในแบบ ภ.ง.ด.1ก = ลำดับเดียวกับไฟล์ ภ.ง.ด.1ก (คนที่มีเงินได้ เรียงตามรหัสพนักงาน)
  const order = all
    .filter((x) => Number(sum.get(x.id)?.total.income ?? 0) > 0)
    .sort((a, b) => a.code.localeCompare(b.code))
    .findIndex((x) => x.id === empId);
  const thisYear = Number(bkkDateStr().slice(0, 4));
  const issuedOn = year < thisYear ? `${year + 1}-01-31` : bkkDateStr();
  const [iy, im, id] = issuedOn.split("-").map(Number);
  const seq = order >= 0 ? String(order + 1) : "-";
  const data: Omit<Data, "copy"> = {
    bookNo: String(year + 543),
    docNo: String(order >= 0 ? order + 1 : empId).padStart(5, "0"),
    seq,
    company: { name: company.name, taxId: company.taxId, address: company.address },
    person: { name: fullName(e), taxId: e.nationalId, address: addressLine(e) },
    yearBE: year + 543,
    income: Number(t.income),
    tax: Number(t.tax),
    sso: Number(t.sso),
    issued: { d: String(id), m: MONTH_TH[im - 1], y: String(iy + 543) },
  };

  return (
    <div className="mx-auto max-w-[210mm]">
      <div className="no-print mb-4 flex items-center justify-between gap-3">
        <Link href={hr ? `/payroll/tax?year=${year}` : "/payroll/my"} className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:text-brand-900">
          <Icon name="chevronLeft" className="size-4" />
          {hr ? `ภาษีทั้งปี ${year + 543}` : "สลิปเงินเดือนของฉัน"}
        </Link>
        <PrintButton />
      </div>
      {year === thisYear && (
        <p className="no-print mb-3 rounded-2xl bg-amber-50 px-4 py-2.5 text-sm text-amber-800 ring-1 ring-amber-200">
          ปีภาษีนี้ยังไม่จบ ยอดในเอกสารเป็นยอดสะสมถึงงวดล่าสุดที่ปิดแล้ว — ฉบับจริงควรออกหลังปิดงวดธันวาคม
        </p>
      )}
      <p className="no-print mb-3 text-sm text-stone-500">แบบฟอร์มตามกรมสรรพากร · พิมพ์แล้วได้ 2 หน้า: ฉบับที่ 1 (แนบยื่นภาษี) และฉบับที่ 2 (เก็บเป็นหลักฐาน)</p>

      <Form v={{ ...data, copy: 1 }} />
      <div className="my-6 print:my-0 print:break-before-page" />
      <Form v={{ ...data, copy: 2 }} />
    </div>
  );
}
