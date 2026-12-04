CREATE TYPE "public"."attendance_mode" AS ENUM('shift', 'roster', 'exempt');--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "attendance_mode" "attendance_mode" DEFAULT 'shift' NOT NULL;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "no_clock" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "code" text;