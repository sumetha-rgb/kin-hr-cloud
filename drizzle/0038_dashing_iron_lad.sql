CREATE TABLE "roster_editors" (
	"id" serial PRIMARY KEY NOT NULL,
	"employee_id" integer NOT NULL,
	"branch_id" integer NOT NULL,
	"department_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "roster_editors" ADD CONSTRAINT "roster_editors_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roster_editors" ADD CONSTRAINT "roster_editors_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roster_editors" ADD CONSTRAINT "roster_editors_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "roster_editor_uq" ON "roster_editors" USING btree ("employee_id","branch_id","department_id");--> statement-breakpoint
-- ผู้จัดการสาขาลาดพร้าว 71 (รหัส 6203001) จัดเวรการพยาบาลและวิชาชีพของสาขาลาดพร้าว 71
INSERT INTO "roster_editors" ("employee_id", "branch_id", "department_id")
SELECT e.id, b.id, d.id
  FROM employees e
  JOIN branches b ON b.name LIKE '%ลาดพร้าว 71%'
  JOIN departments d ON d.name IN ('การพยาบาล', 'วิชาชีพ')
 WHERE e.code = '6203001'
ON CONFLICT DO NOTHING;
