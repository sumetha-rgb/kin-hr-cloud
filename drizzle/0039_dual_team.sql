ALTER TABLE "employees" ADD COLUMN "dual_team" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- KIN Care อ่านค่านี้ (ตารางเวรแสดงทั้ง 2 ตาราง · เปิดสิทธิ์ลงข้อมูลทั้งสองฝ่าย) · kincare_reader ได้สิทธิ์อ่านรายคอลัมน์
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kincare_reader') THEN
    GRANT SELECT ("dual_team") ON "employees" TO kincare_reader;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kincare_reader_local') THEN
    GRANT SELECT ("dual_team") ON "employees" TO kincare_reader_local;
  END IF;
END $$;
