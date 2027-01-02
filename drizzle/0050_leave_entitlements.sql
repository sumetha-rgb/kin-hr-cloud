CREATE TABLE "leave_entitlements" (
	"employee_id" integer NOT NULL,
	"year" integer NOT NULL,
	"leave_type_id" integer NOT NULL,
	"days" numeric(5, 1),
	CONSTRAINT "leave_entitlements_employee_id_year_leave_type_id_pk" PRIMARY KEY("employee_id","year","leave_type_id"),
	CONSTRAINT "leave_entitlements_days_check" CHECK ("leave_entitlements"."days" between 0 and 366 and mod("leave_entitlements"."days", 0.5) = 0)
);
--> statement-breakpoint
ALTER TABLE "leave_entitlements" ADD CONSTRAINT "leave_entitlements_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_entitlements" ADD CONSTRAINT "leave_entitlements_leave_type_id_leave_types_id_fk" FOREIGN KEY ("leave_type_id") REFERENCES "public"."leave_types"("id") ON DELETE no action ON UPDATE no action;