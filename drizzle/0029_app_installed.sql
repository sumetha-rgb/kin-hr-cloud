ALTER TABLE "users" ADD COLUMN "app_installed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "app_platform" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "app_opened_at" timestamp with time zone;