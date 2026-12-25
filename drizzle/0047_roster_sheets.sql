CREATE TABLE "roster_sheets" (
	"branch_id" integer NOT NULL,
	"department_id" integer NOT NULL,
	"sheet_id" text NOT NULL,
	"names" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roster_sheets_branch_id_department_id_pk" PRIMARY KEY("branch_id","department_id")
);
--> statement-breakpoint
ALTER TABLE "roster_sheets" ADD CONSTRAINT "roster_sheets_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roster_sheets" ADD CONSTRAINT "roster_sheets_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;