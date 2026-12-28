CREATE TABLE "roster_sheet_auto" (
	"branch_id" integer NOT NULL,
	"department_id" integer NOT NULL,
	"is_on" boolean DEFAULT true NOT NULL,
	"key_hash" text NOT NULL,
	"seen" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"pending" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"running_at" timestamp with time zone,
	"last_at" timestamp with time zone,
	"last_result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roster_sheet_auto_branch_id_department_id_pk" PRIMARY KEY("branch_id","department_id"),
	CONSTRAINT "roster_sheet_auto_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
ALTER TABLE "roster_sheet_auto" ADD CONSTRAINT "roster_sheet_auto_branch_id_department_id_roster_sheets_branch_id_department_id_fk" FOREIGN KEY ("branch_id","department_id") REFERENCES "public"."roster_sheets"("branch_id","department_id") ON DELETE cascade ON UPDATE no action;