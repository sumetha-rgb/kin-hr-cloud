CREATE TABLE "tax_allowance_claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"employee_id" integer NOT NULL,
	"year" integer NOT NULL,
	"items" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"other_note" text,
	"total" numeric(12, 2) DEFAULT '0' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"hr_note" text,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" integer,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "sso_in_filed_at" date;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "sso_out_filed_at" date;--> statement-breakpoint
ALTER TABLE "tax_allowance_claims" ADD CONSTRAINT "tax_allowance_claims_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_allowance_claims" ADD CONSTRAINT "tax_allowance_claims_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tax_allowance_claim_uq" ON "tax_allowance_claims" USING btree ("employee_id","year");