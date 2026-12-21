-- KIN Care (IPD) เข้าสู่ระบบด้วยบัญชีที่สมัครใช้งานเองที่ KIN HR (21 ธ.ค. 2569)
-- kincare_reader อ่านตาราง users ไม่ได้ (ตั้งใจไว้) จึงให้เรียกฟังก์ชันนี้แทน: คืนข้อมูลเฉพาะคนที่
--   สมัครเอง (มีประวัติ signup) · บัญชียังใช้งาน · ยังไม่ลาออก · แผนกเปิดให้สมัครเอง (การพยาบาล วิชาชีพ)
-- KIN Care ตรวจรหัสผ่าน (bcrypt) ฝั่งตัวเอง แล้วสร้างบัญชี KIN Care ของตัวเอง
CREATE OR REPLACE FUNCTION kincare_signup_account(p_email text)
RETURNS TABLE (password_hash text, employee_id integer, first_name text, last_name text, position_name text, dept_name text, branch_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.password_hash, e.id, e.first_name, e.last_name, p.name, d.name, b.name
    FROM employees e
    JOIN users u ON u.employee_id = e.id AND u.active
    JOIN departments d ON d.id = e.department_id AND d.self_signup
    LEFT JOIN positions p ON p.id = e.position_id
    LEFT JOIN branches b ON b.id = e.branch_id
   WHERE lower(trim(e.email)) = lower(trim(p_email)) AND e.status <> 'resigned'
     AND EXISTS (SELECT 1 FROM audit_logs a WHERE a.action = 'signup' AND a.entity = 'employee' AND a.entity_id = e.id::text)
   ORDER BY e.id DESC
   LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION kincare_signup_account(text) FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kincare_reader') THEN
    GRANT EXECUTE ON FUNCTION kincare_signup_account(text) TO kincare_reader;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kincare_reader_local') THEN
    GRANT EXECUTE ON FUNCTION kincare_signup_account(text) TO kincare_reader_local;
  END IF;
END $$;
