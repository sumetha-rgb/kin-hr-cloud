"use client";

import { useEffect, useState } from "react";
import { Pnd50Form, type Pnd50Data } from "@/components/pnd50-form";
import { PrintButton } from "@/components/print-button";

type Person = { id: number; code: string; branchId: number | null; data: Pnd50Data };

const sel = "kin-select h-11 rounded-full border border-brand-200 bg-white px-4 text-sm text-brand-900 focus:border-brand-400 focus:outline-none";

/** เอกสารทุกคนต่อกัน คนละหน้า — วาดในเครื่องผู้ใช้ เพื่อไม่ต้องส่งแบบฟอร์มหลายร้อยหน้าจากเซิร์ฟเวอร์ */
export function Pnd50Batch({ people, branches }: { people: Person[]; branches: Array<{ id: number; name: string }> }) {
  const [branch, setBranch] = useState("");
  const [copies, setCopies] = useState("both");
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const list = branch ? people.filter((p) => String(p.branchId) === branch) : people;
  const set: Array<1 | 2> = copies === "both" ? [1, 2] : copies === "1" ? [1] : [2];
  const missing = list.filter((p) => !p.data.person.taxId || !p.data.person.address);

  return (
    <>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        {branches.length > 1 && (
          <select aria-label="สาขา" className={sel} value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="">ทุกสาขา</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        <select aria-label="ฉบับที่พิมพ์" className={sel} value={copies} onChange={(e) => setCopies(e.target.value)}>
          <option value="both">ทั้ง 2 ฉบับ</option>
          <option value="1">ฉบับที่ 1 (แนบยื่นภาษี)</option>
          <option value="2">ฉบับที่ 2 (เก็บเป็นหลักฐาน)</option>
        </select>
        {ready && <PrintButton label={`พิมพ์ ${list.length} คน (${list.length * set.length} หน้า)`} />}
      </div>
      {missing.length > 0 && (
        <details className="no-print mb-4 rounded-2xl bg-amber-50 px-4 py-2.5 text-sm text-amber-800 ring-1 ring-amber-200">
          <summary className="cursor-pointer font-medium">ข้อมูลไม่ครบ {missing.length} คน ควรเติมในข้อมูลพนักงานก่อนพิมพ์</summary>
          <ul className="mt-2 space-y-0.5">
            {missing.map((p) => (
              <li key={p.id}>
                {p.code} {p.data.person.name}: ขาด{[!p.data.person.taxId && "เลขบัตรประชาชน", !p.data.person.address && "ที่อยู่"].filter(Boolean).join(" และ ")}
              </li>
            ))}
          </ul>
        </details>
      )}
      {!ready ? (
        <p className="no-print py-10 text-center text-stone-500">กำลังเตรียมเอกสาร…</p>
      ) : (
        list.flatMap((p, i) =>
          set.map((c, k) => (
            <div key={`${p.id}-${c}`} data-sheet className={i + k > 0 ? "mt-6 print:mt-0" : ""}>
              <Pnd50Form v={p.data} copy={c} first={i + k === 0} />
            </div>
          )),
        )
      )}
    </>
  );
}
