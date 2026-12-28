/** ตัวเลือกแผนกสำหรับช่องเลือก: แผนกจริงก่อน · แผนก "ตัวอย่าง: … (สอนใช้งาน)" แยกไว้ท้ายสุด */
export function deptOptions<T extends { id: number; name: string }>(depts: T[]) {
  const sample = (d: T) => /^ตัวอย่าง\s*:/.test(d.name);
  return [
    ...depts.filter((d) => !sample(d)).map((d) => ({ value: d.id, label: d.name, group: undefined as string | undefined })),
    ...depts.filter(sample).map((d) => ({ value: d.id, label: d.name.replace(/\s*\(สอนใช้งาน\)$/, ""), group: "สำหรับสอนใช้งาน" })),
  ];
}
