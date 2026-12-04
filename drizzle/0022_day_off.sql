CREATE TYPE "public"."day_off_kind" AS ENUM('must', 'prefer');--> statement-breakpoint
CREATE TYPE "public"."day_off_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TABLE "day_off_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"employee_id" integer NOT NULL,
	"date" date NOT NULL,
	"kind" "day_off_kind" NOT NULL,
	"status" "day_off_status" DEFAULT 'pending' NOT NULL,
	"note" text,
	"decided_by" integer,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "departments" ADD COLUMN "min_on_duty" integer;--> statement-breakpoint
ALTER TABLE "day_off_requests" ADD CONSTRAINT "day_off_requests_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "day_off_requests" ADD CONSTRAINT "day_off_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "day_off_uq" ON "day_off_requests" USING btree ("employee_id","date");--> statement-breakpoint
CREATE INDEX "day_off_date_idx" ON "day_off_requests" USING btree ("date");