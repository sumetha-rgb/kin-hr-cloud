"use client";

/** ช่องติ๊ก "เลือกทั้งหมด" — ติ๊ก/เอาออกทุกช่อง name={name} ในฟอร์มเดียวกัน */
export function SelectAll({ name = "ids", label = "เลือกทั้งหมด" }: { name?: string; label?: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      title={label}
      className="size-5 rounded border-brand-300 accent-brand-600 sm:size-4"
      onChange={(ev) => {
        const on = ev.currentTarget.checked;
        ev.currentTarget.form?.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"]`).forEach((c) => (c.checked = on));
      }}
    />
  );
}
