ALTER TABLE "company_settings" ADD COLUMN "ot_divisor_days" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "ot_hours_per_day" numeric(4, 2) DEFAULT '8' NOT NULL;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "ot_options" jsonb;--> statement-breakpoint
ALTER TABLE "payroll_items" ADD COLUMN "other_income_note" text;--> statement-breakpoint
ALTER TABLE "payroll_items" ADD COLUMN "bonus" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_items" ADD COLUMN "bonus_note" text;--> statement-breakpoint
ALTER TABLE "payroll_items" ADD COLUMN "bonus_tax" numeric(12, 2) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_items" ADD COLUMN "ot_detail" jsonb;--> statement-breakpoint
ALTER TABLE "payroll_items" ADD COLUMN "other_deduction_note" text;