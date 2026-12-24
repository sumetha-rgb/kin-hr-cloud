import { sql } from "drizzle-orm";
import { departments, employees } from "@/db/schema";

/**
 * พนักงานที่แสดงในระบบ = ยังไม่ลาออก และอยู่สาขาที่เปิดใช้งาน (หรือไม่ได้ระบุสาขา)
 * ปิดสาขาที่ ตั้งค่าองค์กร > สาขา → พนักงานสาขานั้นถูกซ่อนจากรายชื่อ ลงเวลา เงินเดือน รายงาน
 * (ข้อมูลยังอยู่ เปิดสาขาอีกครั้งแล้วกลับมาแสดง)
 * แยกไฟล์ไว้ไม่ให้ import วนกับ approval.ts / scope.ts
 */
export const branchVisible = sql`(${employees.branchId} is null or exists (select 1 from branches vb where vb.id = ${employees.branchId} and vb.active))`;
/**
 * หัวหน้าแผนกของพนักงานแถวนี้ (ใช้ใน select ที่ join departments แล้ว) — นับเฉพาะหัวหน้าที่อยู่สาขาเดียวกับพนักงาน
 * แผนกเดียวกันมีคนหลายสาขา: หัวหน้าสาขาไหนดูแลและเห็นข้อมูลเฉพาะสาขานั้น · คนละสาขา = null (คำขอส่งตรงถึง HR จนกว่าจะตั้งหัวหน้ารายคน)
 */
export const branchDeptHead = sql<number | null>`(select dh.id from employees dh where dh.id = ${departments.headEmployeeId} and dh.branch_id = ${employees.branchId})`;
export const activeStaff = sql`(${employees.status} <> 'resigned' and ${branchVisible})`;
