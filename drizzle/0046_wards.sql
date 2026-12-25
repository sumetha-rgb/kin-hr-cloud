CREATE TABLE "wards" (
	"id" serial PRIMARY KEY NOT NULL,
	"branch_id" integer NOT NULL,
	"department_id" integer NOT NULL,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"patients" integer,
	"min_day" integer DEFAULT 0 NOT NULL,
	"min_night" integer DEFAULT 0 NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "ward_id" integer;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "ward_lead" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pair_shift_assignments" ADD COLUMN "ward_id" integer;--> statement-breakpoint
ALTER TABLE "pair_shift_assignments" ADD COLUMN "night_ward_id" integer;--> statement-breakpoint
ALTER TABLE "shift_assignments" ADD COLUMN "ward_id" integer;--> statement-breakpoint
ALTER TABLE "shift_assignments" ADD COLUMN "night_ward_id" integer;--> statement-breakpoint
ALTER TABLE "wards" ADD CONSTRAINT "wards_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wards" ADD CONSTRAINT "wards_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wards_scope_idx" ON "wards" USING btree ("branch_id","department_id");--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pair_shift_assignments" ADD CONSTRAINT "pair_shift_assignments_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pair_shift_assignments" ADD CONSTRAINT "pair_shift_assignments_night_ward_id_wards_id_fk" FOREIGN KEY ("night_ward_id") REFERENCES "public"."wards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_ward_id_wards_id_fk" FOREIGN KEY ("ward_id") REFERENCES "public"."wards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_night_ward_id_wards_id_fk" FOREIGN KEY ("night_ward_id") REFERENCES "public"."wards"("id") ON DELETE set null ON UPDATE no action;