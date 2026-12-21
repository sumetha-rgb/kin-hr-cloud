ALTER TABLE "company_settings" ADD COLUMN "signup_code" text;--> statement-breakpoint
ALTER TABLE "departments" ADD COLUMN "self_signup" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "departments" ADD COLUMN "day_off_cutoff_day" integer;--> statement-breakpoint
UPDATE "departments" SET "self_signup" = true WHERE "name" IN ('การพยาบาล', 'วิชาชีพ');
