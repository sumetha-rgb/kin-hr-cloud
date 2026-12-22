CREATE TABLE "sheet_codes" (
	"code" text PRIMARY KEY NOT NULL,
	"name_hashes" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "sheet_key_hash" text;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "sheet_synced_at" timestamp with time zone;