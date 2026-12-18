ALTER TABLE "departments" ADD COLUMN "holiday_mode" text DEFAULT 'cal' NOT NULL;--> statement-breakpoint
ALTER TABLE "departments" ADD COLUMN "holiday_quota" integer;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "holiday_mode" text;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "holiday_quota" integer;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "holiday_note" text;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "work_days" text;--> statement-breakpoint
INSERT INTO "leave_types" ("code", "name", "paid", "days_per_year") VALUES ('PH', 'วันหยุดนักขัตฤกษ์ (ใช้สิทธิ์)', true, 0) ON CONFLICT ("code") DO NOTHING;
