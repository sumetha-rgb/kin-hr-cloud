import { PageSkeleton } from "@/components/page-skeleton";

/** สลับแท็บในหมวดนี้: หัวข้อและแท็บ (อยู่ใน layout) ค้างไว้ แสดงโครงเนื้อหาระหว่างรอข้อมูล */
export default function Loading() {
  return <PageSkeleton header={false} />;
}
