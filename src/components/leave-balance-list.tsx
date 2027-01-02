import { balanceFor, type LeaveBalance } from "@/lib/leave-rules";

export function LeaveBalanceList({ rows, maternity }: { rows: LeaveBalance[]; maternity: boolean }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(155px,100%),1fr))] gap-3">
      {rows.map((b) => {
        const { quota, remaining, reserved, calendar } = balanceFor(b);
        if (calendar || (!maternity && b.code === "ML" && !reserved)) return null;
        return (
          <div key={b.id} className="rounded-xl bg-stone-50 p-3">
            <div className="text-sm text-stone-600">{b.name}</div>
            <div className="text-lg font-semibold">
              {quota === null ? "ไม่จำกัด" : quota === 0 ? "ไม่มีสิทธิ์" : `เหลือ ${remaining} จาก ${quota} วัน`}
            </div>
            <div className="text-xs text-stone-600">
              ใช้ไป {b.used} วัน{b.pending > 0 && <span className="text-amber-700"> · รออนุมัติ {b.pending} วัน</span>}
            </div>
            {quota !== null && reserved > quota && <div className="text-xs text-rose-700">เกินสิทธิ์ {reserved - quota} วัน</div>}
          </div>
        );
      })}
    </div>
  );
}
