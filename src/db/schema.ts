import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  index,
  type AnyPgColumn,
  primaryKey,
} from "drizzle-orm/pg-core";
import type { OtDetail } from "../lib/ot";

const money = (name: string) => numeric(name, { precision: 12, scale: 2 }).notNull().default("0");
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/* ---------------------------------- Enums --------------------------------- */
export const roleEnum = pgEnum("role", ["admin", "hr", "manager", "employee"]);
export const employeeStatusEnum = pgEnum("employee_status", ["probation", "active", "resigned"]);
export const payTypeEnum = pgEnum("pay_type", ["monthly", "daily"]);
/** วิธีนับวันทำงาน: shift = ตามกะประจำ · roster = เฉพาะวันที่จัดเวรไว้ (วันอื่นถือว่าหยุด) · exempt = ไม่ต้องลงเวลา (ไม่นับขาด/สาย) */
export const attendanceModeEnum = pgEnum("attendance_mode", ["shift", "roster", "exempt"]);
export const punchTypeEnum = pgEnum("punch_type", ["in", "out"]);
export const punchMethodEnum = pgEnum("punch_method", ["biometric", "manual", "correction"]);
export const requestTypeEnum = pgEnum("request_type", ["leave", "ot", "time_correction"]);
export const requestStatusEnum = pgEnum("request_status", ["pending", "approved", "rejected", "cancelled"]);
export const payrollStatusEnum = pgEnum("payroll_status", ["draft", "finalized"]);

/* ------------------------------ Organization ------------------------------ */
export const companySettings = pgTable("company_settings", {
  id: integer("id").primaryKey().default(1),
  name: text("name").notNull().default("บริษัทของฉัน"),
  taxId: text("tax_id"),
  address: text("address"),
  ssoRate: numeric("sso_rate", { precision: 5, scale: 2 }).notNull().default("5.00"),
  ssoMinBase: money("sso_min_base"),
  ssoMaxBase: money("sso_max_base"),
  deductLate: boolean("deduct_late").notNull().default(true),
  maxGpsAccuracyM: integer("max_gps_accuracy_m").notNull().default(150),
  // ตั้งค่าระบบ (หน้า ดูแลระบบ)
  demoLogin: boolean("demo_login").notNull().default(true), // แสดงปุ่มบัญชีทดลองที่หน้า login
  loginLock: boolean("login_lock").notNull().default(false), // ล็อกบัญชีชั่วคราวเมื่อใส่รหัสผิดหลายครั้ง (ปิดไว้ช่วงเริ่มใช้งาน)
  // รหัสสมัครใช้งาน — พนักงานใหม่กรอกในหน้า /signup (HR แจกในกลุ่ม) · null = ปิดรับสมัคร
  signupCode: text("signup_code"),
  // ซิงก์รหัสพนักงานจาก Google Sheet ทะเบียนพนักงาน (lib/sheet-codes) · เก็บเฉพาะ SHA-256 ของกุญแจ · null = ยังไม่เชื่อมต่อ
  sheetKeyHash: text("sheet_key_hash"),
  sheetSyncedAt: timestamp("sheet_synced_at", { withTimezone: true }), // ชีตส่งรหัสมาล่าสุดเมื่อ
  sheetHookUrl: text("sheet_hook_url"), // ลิงก์เว็บแอปของสคริปต์ในชีต — ปลุกให้มาดึงคนสมัครใหม่ทันที · null = รอรอบทุกชั่วโมง
  // ลิงก์ YouTube ของคลิปสอนแต่ละตัว (checkin / roster-nurse / roster-pt / roster-head) — ฝังในหน้า /help/video
  tutorialVideos: jsonb("tutorial_videos").$type<Record<string, string>>(),
  tutorialVideoUrl: text("tutorial_video_url"), // ลิงก์วิดีโอสอนใช้งาน (เช่น YouTube ไม่เป็นสาธารณะ) — แสดงปุ่มที่หน้า login
  selfProfileEdit: boolean("self_profile_edit").notNull().default(true), // พนักงานแก้โปรไฟล์/รูปของตัวเองได้
  employeeView: jsonb("employee_view").$type<Record<string, boolean>>(), // ตัวเลขที่พนักงานเห็นของตัวเอง (lib/employee-view.ts) · null = ค่าเริ่มต้น
  announcement: text("announcement"), // ประกาศถึงพนักงาน แสดงที่หน้าหลัก
  // เริ่มนับ "ขาดงาน" ตั้งแต่วันนี้ (วันเปิดใช้ระบบจริง) — วันก่อนหน้าที่ไม่มีเวลาลงไว้แสดง "-" ไม่นับขาด ไม่หักเงิน · null = นับทุกวัน
  attendanceFrom: date("attendance_from"),
  // กุญแจ Web Push (VAPID) — ระบบสร้างให้เองครั้งแรกที่ใช้ ไม่ต้องตั้งใน Vercel
  vapidPublicKey: text("vapid_public_key"),
  vapidPrivateKey: text("vapid_private_key"),
  // งานประจำวัน (เตือนคำขอค้าง ใบอนุญาตใกล้หมดอายุ ลืมสแกนออก) — กันรันซ้ำในวันเดียวกัน
  dailyJobDate: date("daily_job_date"),
  // วันที่จ่ายเงินเดือน (ใช้ในไฟล์โอนเงิน/ภ.ง.ด.1)
  payDay: integer("pay_day").notNull().default(25),
  ssoEmployerNo: text("sso_employer_no"), // เลขที่บัญชีนายจ้าง ประกันสังคม
  ssoBranchNo: text("sso_branch_no").default("000000"),
  // ผู้ลงนามในสัญญาจ้าง
  employerRepName: text("employer_rep_name"), // ผู้มีอำนาจลงนามแทนนายจ้าง
  employerRepTitle: text("employer_rep_title"), // เช่น ประธานกรรมการบริหาร
  hrHeadName: text("hr_head_name"), // หัวหน้าฝ่ายบุคคล
  // ค่าล่วงเวลา (หน้า เงินเดือน > ตั้งค่า OT): ค่าจ้างต่อชั่วโมง = เงินเดือน ÷ otDivisorDays ÷ otHoursPerDay (รายวัน = ค่าแรง ÷ otHoursPerDay)
  otDivisorDays: integer("ot_divisor_days").notNull().default(30),
  otHoursPerDay: numeric("ot_hours_per_day", { precision: 4, scale: 2 }).notNull().default("8"),
  otOptions: jsonb("ot_options").$type<Array<{ rate: string; label: string; enabled: boolean }>>(), // null = ใช้ค่าเริ่มต้นตามกฎหมาย (lib/ot.ts)
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const branches = pgTable("branches", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  address: text("address"),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  radiusM: integer("radius_m").notNull().default(150),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const departments = pgTable("departments", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  parentId: integer("parent_id").references((): AnyPgColumn => departments.id, { onDelete: "set null" }),
  // หัวหน้าแผนก: อนุมัติคำขอของคนในแผนกเป็นขั้นแรก (ลา/แก้เวลา → แล้วส่ง HR · OT → จบที่หัวหน้า)
  headEmployeeId: integer("head_employee_id").references((): AnyPgColumn => employees.id, { onDelete: "set null" }),
  // ฝ่ายบุคคล (HR) เป็นหัวหน้าแผนก: ไม่มีหัวหน้าเป็นตัวบุคคล (headEmployeeId = null) · คำขอของคนในแผนกส่งตรงถึง HR ขั้นเดียว
  hrIsHead: boolean("hr_is_head").notNull().default(false),
  // จำนวนคนขั้นต่ำที่ต้องอยู่เวรต่อวัน (ใช้กันพนักงานขอวันหยุดตรงกันจนคนไม่พอ) · null = ไม่จำกัด
  minOnDuty: integer("min_on_duty"),
  // ให้พนักงานในแผนกเลือกวันหยุดล่วงหน้าแบบ ดำ/เทา (ใช้กับแผนกวิชาชีพ/กายภาพ · ฝ่ายการพยาบาลหัวหน้าจัดวันหยุดให้)
  dayOffPlanning: boolean("day_off_planning").notNull().default(false),
  // ขอวันหยุดแบบธรรมดา (ไม่แบ่งดำ/เทา — เช่น ฝ่ายการพยาบาล) · ใช้คู่กับ dayOffPlanning
  dayOffSimple: boolean("day_off_simple").notNull().default(false),
  // สแกนเข้านอกพื้นที่ได้ หลังสแกนเข้า-ออกรอบแรกของวันที่สาขาแล้ว (เช่น พยาบาลพาผู้ป่วย/ญาติไปโรงพยาบาล)
  offsiteAfterFirstRound: boolean("offsite_after_first_round").notNull().default(false),
  // สิทธิ์วันหยุดนักขัตฤกษ์: "cal" = หยุดตามปฏิทินบริษัท (วันในรายการวันหยุดเป็นวันหยุดอัตโนมัติ)
  // "quota" = ได้สิทธิ์ N ครั้ง/ปี เลือกวันเอง (ยื่นขอแบบการลา หัวหน้าอนุมัติ) — วันหยุดบริษัทไม่หยุดอัตโนมัติ
  holidayMode: text("holiday_mode").notNull().default("cal"),
  holidayQuota: integer("holiday_quota"),
  // พนักงานสมัครใช้งานเองได้ (หน้า /signup) — เลือกแผนกนี้ได้ (การพยาบาล / วิชาชีพ)
  selfSignup: boolean("self_signup").notNull().default(false),
  // ปิดรับขอวันหยุด (ดำ/เทา) ของรอบถัดไป: วันที่ของเดือนที่รอบเริ่ม (1–25) เช่น 15 = รอบ ม.ค. (26 ธ.ค.–25 ม.ค.) ปิดรับ 15 ธ.ค. · null = ไม่ปิดรับ
  dayOffCutoffDay: integer("day_off_cutoff_day"),
  createdAt: createdAt(),
});

export const positions = pgTable("positions", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  departmentId: integer("department_id").references(() => departments.id, { onDelete: "set null" }),
  // ตำแหน่งที่ไม่ต้องลงเวลา (เช่น ผู้จัดการ) — ใช้กับทุกคนในตำแหน่งนี้ ทุกสาขา
  noClock: boolean("no_clock").notNull().default(false),
  createdAt: createdAt(),
});

/**
 * วอร์ดของแผนกการพยาบาล (แยกตามสาขา) — ใช้จัดเวรแยกวอร์ด: คนประจำวอร์ด (employees.ward_id) + คนที่ไปลงเฉพาะวัน (shift_assignments.ward_id)
 * min_day/min_night = จำนวนคนขั้นต่ำต่อกะ (0 = ไม่เตือน) · active=false = เลิกใช้แล้ว แต่ยังเก็บชื่อไว้ให้เวรเก่า
 */
export const wards = pgTable(
  "wards",
  {
    id: serial("id").primaryKey(),
    branchId: integer("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    departmentId: integer("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull(), // "#e06666"
    patients: integer("patients"), // จำนวนคนไข้ (หัวหน้าใส่เอง · ว่าง = ไม่แสดง)
    minDay: integer("min_day").notNull().default(0),
    minNight: integer("min_night").notNull().default(0),
    sort: integer("sort").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("wards_scope_idx").on(t.branchId, t.departmentId)],
);

/**
 * ลิงก์ชีตตารางเวรของแผนก (แยกตามสาขา) — ปุ่ม "อัพเดทตามชีต" ในหน้าจัดเวรอ่านจากชีตนี้ (อ่านอย่างเดียว ดู lib/nurse-sheet)
 * names = คนที่เลือกจับคู่เอง: ชื่อในชีต → id พนักงาน (0 = ข้ามแถวนี้)
 */
export const rosterSheets = pgTable(
  "roster_sheets",
  {
    branchId: integer("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    departmentId: integer("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
    sheetId: text("sheet_id").notNull(),
    names: jsonb("names").$type<Record<string, number>>().notNull().default({}),
    syncedAt: timestamp("synced_at", { withTimezone: true }), // กดอัพเดทจากชีตล่าสุดเมื่อ
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.branchId, t.departmentId] })],
);

/** เวรก่อนแก้ของคนที่ยังไม่ได้แจ้ง: id พนักงาน → pair = เวรที่ทำให้อีกฝ่าย · d = วันที่ → [เวร, วอร์ด] ("" = ไม่มีแถว · "off" · id กะ) */
export type SheetPending = Record<string, { pair: boolean; d: Record<string, [string, string]> }>;
/** สรุปการตามชีตครั้งล่าสุด · held = ช่องที่ไม่เปลี่ยนให้เพราะชนใบลาที่อนุมัติแล้ว */
export type SheetAutoResult = { ok: boolean; text: string; held?: Array<{ name: string; date: string; leave: string }> };
/**
 * เวรเปลี่ยนตามชีตเอง: Apps Script เรียก /api/roster-sheet เมื่อชีตเปลี่ยน (ดู lib/nurse-sheet-auto)
 * key_hash = sha256 ของรหัสในสคริปต์ · seen = เวรในชีตที่ทำตามแล้ว (id พนักงาน → วันที่ → "เวร@วอร์ด") ใช้หาช่องที่ชีตเพิ่งเปลี่ยน
 * pending = รอแจ้งพนักงานครั้งเดียวหลังหยุดแก้ชีต
 */
export const rosterSheetAuto = pgTable(
  "roster_sheet_auto",
  {
    branchId: integer("branch_id").notNull(),
    departmentId: integer("department_id").notNull(),
    isOn: boolean("is_on").notNull().default(true),
    keyHash: text("key_hash").notNull().unique(),
    seen: jsonb("seen").$type<Record<string, Record<string, string>>>().notNull().default({}),
    pending: jsonb("pending").$type<SheetPending>().notNull().default({}),
    runningAt: timestamp("running_at", { withTimezone: true }), // กำลังทำอยู่ (กันทำซ้อนกัน)
    lastAt: timestamp("last_at", { withTimezone: true }),
    lastResult: jsonb("last_result").$type<SheetAutoResult>(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.branchId, t.departmentId] }),
    foreignKey({ columns: [t.branchId, t.departmentId], foreignColumns: [rosterSheets.branchId, rosterSheets.departmentId] }).onDelete("cascade"),
  ],
);

/** กะการทำงาน: workDays = "1,2,3,4,5" (1=จันทร์ ... 7=อาทิตย์) */
export const shifts = pgTable("shifts", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  // รหัสสั้นที่ใช้ในตารางเวร เช่น D, N, Kn3 (ว่าง = แสดงเป็นเวลา เช่น 08-17)
  code: text("code"),
  startTime: text("start_time").notNull(), // "08:00"
  endTime: text("end_time").notNull(), // "17:00" (น้อยกว่า start = ข้ามเที่ยงคืน)
  breakMinutes: integer("break_minutes").notNull().default(60),
  lateGraceMinutes: integer("late_grace_minutes").notNull().default(0),
  workDays: text("work_days").notNull().default("1,2,3,4,5"),
  createdAt: createdAt(),
});

export const holidays = pgTable("holidays", {
  id: serial("id").primaryKey(),
  date: date("date").notNull().unique(),
  name: text("name").notNull(),
});

export const leaveTypes = pgTable("leave_types", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  paid: boolean("paid").notNull().default(true),
  daysPerYear: integer("days_per_year").notNull().default(0),
});

/* -------------------------------- Personnel ------------------------------- */
export const employees = pgTable(
  "employees",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    prefix: text("prefix"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    nickname: text("nickname"),
    nationalId: text("national_id"), // เลขบัตรประชาชน 13 หลัก หรือเลขพาสปอร์ต (ดู lib/identity)
    nationality: text("nationality"), // ว่าง = ไทย
    phone: text("phone"),
    email: text("email"),
    birthDate: date("birth_date"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    status: employeeStatusEnum("status").notNull().default("probation"),
    branchId: integer("branch_id").references(() => branches.id, { onDelete: "set null" }),
    departmentId: integer("department_id").references(() => departments.id, { onDelete: "set null" }),
    positionId: integer("position_id").references(() => positions.id, { onDelete: "set null" }),
    shiftId: integer("shift_id").references(() => shifts.id, { onDelete: "set null" }),
    managerId: integer("manager_id").references((): AnyPgColumn => employees.id, { onDelete: "set null" }),
    // ไม่มีหัวหน้า (ไม่ใช้หัวหน้าแผนกด้วย) — คำขอส่งตรงถึง HR
    noHead: boolean("no_head").notNull().default(false),
    // หัวหน้าคนนี้ไม่ต้องอนุมัติคำขอ ลา/OT/แก้เวลา ของลูกทีม — ส่งตรงถึง HR (ยังจัดเวร/อนุมัติวันหยุดได้ตามเดิม)
    hrApprovesTeam: boolean("hr_approves_team").notNull().default(false),
    // หมายเหตุตอนปิดการใช้งาน เช่น ลาออก / เลิกจ้าง / หมดสัญญา (คู่กับ endDate)
    endNote: text("end_note"),
    payType: payTypeEnum("pay_type").notNull().default("monthly"),
    baseSalary: money("base_salary"), // รายเดือน = เงินเดือน, รายวัน = ค่าแรงต่อวัน
    monthlyAllowance: money("monthly_allowance"),
    extraTaxAllowance: money("extra_tax_allowance"), // ค่าลดหย่อนเพิ่มเติมต่อปี (นอกจากส่วนตัว/ประกันสังคม)
    ssoEnabled: boolean("sso_enabled").notNull().default(true),
    // ภาษีหัก ณ ที่จ่ายแบบอัตราคงที่ (%) เช่น 3 = หัก 3% ของเงินได้ทุกงวด · null = คำนวณแบบขั้นบันได 40(1)
    whtRate: numeric("wht_rate", { precision: 5, scale: 2 }),
    // ราคา OT เฉพาะคน (บาท/ชม.) แยกตามอัตรา เช่น { "1.5": "150.00" } · ไม่มี key = ใช้ค่าจ้างต่อชม. × อัตรา (คิดจากเงินเดือน)
    otPrices: jsonb("ot_prices").$type<Record<string, string>>(),
    // ชั่วโมงต่อ 1 วัน ตอนใส่ OT เป็นวัน · null = ใช้ "ชั่วโมงทำงานต่อวัน" ในตั้งค่า OT
    otDayHours: numeric("ot_day_hours", { precision: 4, scale: 2 }),
    // สิทธิ์วันหยุดนักขัตฤกษ์เฉพาะคน · null = ตามแผนก · "cal" | "quota" (holidayQuota = ครั้ง/ปี)
    holidayMode: text("holiday_mode"),
    holidayQuota: integer("holiday_quota"),
    holidayNote: text("holiday_note"),
    // วันทำงานต่อสัปดาห์เฉพาะคน "1,2,3,4,5,6" (1=จันทร์ ... 7=อาทิตย์) · null = ตามกะ
    workDays: text("work_days"),
    // บัญชีทดสอบ — คำนวณเงินเดือนได้ตามปกติ แต่ไม่ออกในไฟล์โอนธนาคาร/ภ.ง.ด./ประกันสังคม
    isTest: boolean("is_test").notNull().default(false),
    // ทำงานได้ทั้ง 2 ฝ่าย (การพยาบาล + ทีมฟื้นฟู/วิชาชีพ): อยู่ในตารางเวรของทั้งสองแผนก · KIN Care เปิดสิทธิ์ลงข้อมูลทั้งสองฝ่าย (21 ธ.ค. 2569)
    dualTeam: boolean("dual_team").notNull().default(false),
    // วอร์ดประจำ (แผนกการพยาบาล) · ว่าง = ไม่ประจำวอร์ด เช่น Part Time ที่เลือกวอร์ดเป็นรายวัน
    wardId: integer("ward_id").references((): AnyPgColumn => wards.id, { onDelete: "set null" }),
    // หัวหน้าวอร์ด (IC) — แสดงป้ายในตารางเวรเท่านั้น ไม่เกี่ยวกับสายการอนุมัติ
    wardLead: boolean("ward_lead").notNull().default(false),
    bankName: text("bank_name"),
    bankAccount: text("bank_account"),
    allowRemoteCheckin: boolean("allow_remote_checkin").notNull().default(false),
    attendanceMode: attendanceModeEnum("attendance_mode").notNull().default("shift"),
    // โปรไฟล์ — พนักงานแก้เองได้ที่ /account (HR แก้ได้ที่ /personnel/[id])
    lineId: text("line_id"),
    address: text("address"),
    emergencyName: text("emergency_name"),
    emergencyPhone: text("emergency_phone"),
    bio: text("bio"),
    // ที่อยู่แยกช่อง (ใช้ในสัญญาจ้าง/เอกสารราชการ) — ช่อง address เดิมยังใช้เป็นที่อยู่แบบบรรทัดเดียว
    addrNo: text("addr_no"),
    addrMoo: text("addr_moo"),
    addrVillage: text("addr_village"),
    addrSoi: text("addr_soi"),
    addrRoad: text("addr_road"),
    addrSubdistrict: text("addr_subdistrict"),
    addrDistrict: text("addr_district"),
    addrProvince: text("addr_province"),
    addrZip: text("addr_zip"),
    // ผู้อนุมัติแทน (หัวหน้าตั้งไว้ระหว่างลา) — มีผลถึงวันที่ actingUntil
    actingApproverId: integer("acting_approver_id").references((): AnyPgColumn => employees.id, { onDelete: "set null" }),
    actingUntil: date("acting_until"),
    // วันที่ HR แจ้งประกันสังคมแล้ว: ขึ้นทะเบียนผู้ประกันตน (สปส.1-03) / แจ้งออก (สปส.6-09)
    ssoInFiledAt: date("sso_in_filed_at"),
    ssoOutFiledAt: date("sso_out_filed_at"),
    createdAt: createdAt(),
  },
  (t) => [index("employees_branch_idx").on(t.branchId), index("employees_manager_idx").on(t.managerId)],
);

// ไม่มีแถว = ตามค่าเดิม · 0 = ไม่มีสิทธิ์ · null = ไม่จำกัด (PH = ตามปฏิทิน)
export const leaveEntitlements = pgTable("leave_entitlements", {
  employeeId: integer("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
  year: integer("year").notNull(),
  leaveTypeId: integer("leave_type_id").notNull().references(() => leaveTypes.id),
  days: numeric("days", { precision: 5, scale: 1 }),
}, (t) => [
  primaryKey({ columns: [t.employeeId, t.year, t.leaveTypeId] }),
  check("leave_entitlements_days_check", sql`${t.days} between 0 and 366 and mod(${t.days}, 0.5) = 0`),
]);

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull().default("employee"),
  employeeId: integer("employee_id")
    .unique()
    .references(() => employees.id, { onDelete: "set null" }),
  active: boolean("active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(false), // ต้องตั้งรหัสใหม่ก่อนใช้งาน (เข้าครั้งแรก / HR รีเซ็ต)
  // สิทธิ์ดูการเงิน (เมนูเงินเดือน): none = ไม่เห็น · branch = เฉพาะสาขาตัวเอง ดูอย่างเดียว · all = ทุกสาขา แก้ไขได้ (admin เห็นทั้งหมดเสมอ)
  financeAccess: text("finance_access").$type<"none" | "branch" | "all">().notNull().default("none"),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  // ติดตั้งแอป (PWA): ครั้งแรกที่เปิดจากแอปที่ติดตั้ง หรือกดติดตั้งสำเร็จ · เครื่องล่าสุด (ios / android / pc) · เปิดจากแอปล่าสุด
  appInstalledAt: timestamp("app_installed_at", { withTimezone: true }),
  appPlatform: text("app_platform").$type<"ios" | "android" | "pc">(),
  appOpenedAt: timestamp("app_opened_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** รูปโปรไฟล์ (JPEG ย่อแล้ว ~400px, base64) แยกตารางเพื่อไม่ให้ select พนักงานทั่วไปลากรูปมาด้วย */
export const employeePhotos = pgTable("employee_photos", {
  employeeId: integer("employee_id")
    .primaryKey()
    .references(() => employees.id, { onDelete: "cascade" }),
  mime: text("mime").notNull().default("image/jpeg"),
  data: text("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Passkey/ลายนิ้วมือบนมือถือ — เก็บแค่ public key, ไม่มีข้อมูลลายนิ้วมือขึ้นเซิร์ฟเวอร์ */
export const webauthnCredentials = pgTable(
  "webauthn_credentials",
  {
    id: text("id").primaryKey(), // credential ID (base64url)
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    publicKey: text("public_key").notNull(), // base64url
    counter: integer("counter").notNull().default(0),
    transports: text("transports").array(),
    deviceName: text("device_name"),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [index("webauthn_user_idx").on(t.userId)],
);

/**
 * มือถือที่ผูกกับบัญชีแล้ว — ยืนยันตัวตนกับเครื่อง (passkey) ครั้งแรกครั้งเดียว ครั้งต่อไปสแกนหน้าได้เลย
 * เก็บแค่ hash ของ token (ตัวจริงอยู่ใน cookie httpOnly บนมือถือ) · HR ลบ passkey = เลิกผูกเครื่องนั้นด้วย (cascade)
 */
export const trustedDevices = pgTable(
  "trusted_devices",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** เดิมผูกหลังยืนยัน passkey · ตอนนี้ผูกอัตโนมัติตอนสแกนหน้าลงเวลาครั้งแรก (ไม่มี passkey = null) */
    credentialId: text("credential_id").references(() => webauthnCredentials.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    deviceName: text("device_name"),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("trusted_devices_user_idx").on(t.userId)],
);

/* ----------------------------- Time Attendance ---------------------------- */
export const attendanceLogs = pgTable(
  "attendance_logs",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    type: punchTypeEnum("type").notNull(),
    punchedAt: timestamp("punched_at", { withTimezone: true }).notNull(),
    method: punchMethodEnum("method").notNull().default("biometric"),
    branchId: integer("branch_id").references(() => branches.id, { onDelete: "set null" }),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    accuracyM: doublePrecision("accuracy_m"),
    distanceM: doublePrecision("distance_m"),
    credentialId: text("credential_id"),
    userAgent: text("user_agent"),
    ip: text("ip"),
    note: text("note"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("attendance_emp_time_idx").on(t.employeeId, t.punchedAt),
    // ค้นตามช่วงเวลาทั้งสาขา (คำนวณเงินเดือน/รายงาน/บอร์ดเวลาทำงาน) — ไม่ระบุพนักงาน
    index("attendance_time_idx").on(t.punchedAt),
  ],
);

/** รูปตอนสแกนหน้าลงเวลา (JPEG ~200px, base64) แยกตารางไม่ให้ select เวลาทำงานลากรูปมาด้วย · ลบอัตโนมัติเมื่อเก่ากว่า PUNCH_PHOTO_DAYS */
export const attendancePhotos = pgTable(
  "attendance_photos",
  {
    logId: integer("log_id")
      .primaryKey()
      .references(() => attendanceLogs.id, { onDelete: "cascade" }),
    mime: text("mime").notNull().default("image/jpeg"),
    data: text("data").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("attendance_photos_created_idx").on(t.createdAt)],
);

/** ช่วงวันที่พนักงานไม่ต้องลงเวลา เช่น ปฏิบัติงานนอกสถานที่ อบรม เฝ้าผู้ป่วยที่โรงพยาบาล — HR ตั้งรายคน
 *  วันในช่วงนี้นับเป็นมาทำงาน ไม่คิดขาด/สาย · endDate ว่าง = จนกว่า HR จะยกเลิก */
export const attendanceExemptions = pgTable(
  "attendance_exemptions",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    reason: text("reason").notNull(),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("attendance_exemptions_emp_idx").on(t.employeeId, t.startDate)],
);

/* ------------------------------ Approve Center ---------------------------- */
export const requests = pgTable(
  "requests",
  {
    id: serial("id").primaryKey(),
    type: requestTypeEnum("type").notNull(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    status: requestStatusEnum("status").notNull().default("pending"),
    // leave
    leaveTypeId: integer("leave_type_id").references(() => leaveTypes.id),
    startDate: date("start_date"),
    endDate: date("end_date"),
    days: numeric("days", { precision: 5, scale: 1 }),
    // ot
    otDate: date("ot_date"),
    otHours: numeric("ot_hours", { precision: 5, scale: 2 }),
    otRate: numeric("ot_rate", { precision: 3, scale: 1 }),
    // ราคา OT เฉพาะวันนี้ (บาท/ชม.) ที่ HR แก้ในงวดเงินเดือน · null = ราคาปกติของพนักงาน
    otPrice: numeric("ot_price", { precision: 10, scale: 2 }),
    otPriceNote: text("ot_price_note"),
    // time correction
    correctionAt: timestamp("correction_at", { withTimezone: true }),
    correctionType: punchTypeEnum("correction_type"),
    reason: text("reason"),
    // ขั้นที่ 1: หัวหน้าแผนกอนุมัติ (ลา/แก้เวลา ยัง pending รอ HR ต่อ)
    headApprovedBy: integer("head_approved_by").references(() => users.id, { onDelete: "set null" }),
    headApprovedAt: timestamp("head_approved_at", { withTimezone: true }),
    headNote: text("head_note"),
    // ผลสุดท้าย
    decidedBy: integer("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    createdAt: createdAt(),
  },
  (t) => [
    index("requests_emp_idx").on(t.employeeId),
    index("requests_status_idx").on(t.status),
    // OT ที่อนุมัติในเดือน (คำนวณเงินเดือน) และใบลาที่คาบเกี่ยวช่วงวันที่
    index("requests_ot_date_idx").on(t.type, t.otDate),
    index("requests_leave_range_idx").on(t.type, t.startDate),
  ],
);

/* --------------------------------- Payroll -------------------------------- */
export const payrollRuns = pgTable(
  "payroll_runs",
  {
    id: serial("id").primaryKey(),
    year: integer("year").notNull(),
    month: integer("month").notNull(),
    status: payrollStatusEnum("status").notNull().default("draft"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    calculatedAt: timestamp("calculated_at", { withTimezone: true }),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("payroll_period_uq").on(t.year, t.month)],
);

export const payrollItems = pgTable(
  "payroll_items",
  {
    id: serial("id").primaryKey(),
    runId: integer("run_id")
      .notNull()
      .references(() => payrollRuns.id, { onDelete: "cascade" }),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    payType: payTypeEnum("pay_type").notNull(),
    baseSalary: money("base_salary"),
    scheduledDays: integer("scheduled_days").notNull().default(0),
    workedDays: integer("worked_days").notNull().default(0),
    paidLeaveDays: numeric("paid_leave_days", { precision: 5, scale: 1 }).notNull().default("0"),
    unpaidLeaveDays: numeric("unpaid_leave_days", { precision: 5, scale: 1 }).notNull().default("0"),
    absentDays: integer("absent_days").notNull().default(0),
    lateMinutes: integer("late_minutes").notNull().default(0),
    otHours: numeric("ot_hours", { precision: 6, scale: 2 }).notNull().default("0"),
    earnedSalary: money("earned_salary"),
    otAmount: money("ot_amount"),
    allowance: money("allowance"),
    otherIncome: money("other_income"),
    otherIncomeNote: text("other_income_note"),
    bonus: money("bonus"),
    bonusNote: text("bonus_note"),
    bonusTax: money("bonus_tax"), // ภาษีส่วนที่เกิดจากโบนัส + รายได้อื่น (รายได้ครั้งเดียว) — รวมอยู่ใน tax แล้ว
    otDetail: jsonb("ot_detail").$type<OtDetail[]>(),
    // ฐานคิดภาษีทั้งปี (ไม่รวมรายได้ครั้งเดียว) — ใช้ประมาณภาษีโบนัสก่อนบันทึก
    taxBasis: jsonb("tax_basis").$type<{ annual: string; sso: string; extra: string; flat?: string }>(),
    lateDeduction: money("late_deduction"),
    sso: money("sso"),
    tax: money("tax"),
    otherDeduction: money("other_deduction"),
    otherDeductionNote: text("other_deduction_note"),
    gross: money("gross"),
    net: money("net"),
  },
  (t) => [uniqueIndex("payroll_item_uq").on(t.runId, t.employeeId)],
);

/* ------------------------- รายได้เพิ่ม (หมวดหมู่/รายการย่อย) ------------------------- */
/** หน่วยของรายการรายได้เพิ่ม: hour = ต่อชั่วโมง (ใส่เป็นวันได้) · time = ต่อครั้ง · day = ต่อวัน · amount = พิมพ์ยอดเงินเอง */
export const incomeUnitEnum = pgEnum("income_unit", ["hour", "time", "day", "amount"]);

export const incomeCategories = pgTable("income_categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const incomeItems = pgTable("income_items", {
  id: serial("id").primaryKey(),
  categoryId: integer("category_id")
    .notNull()
    .references(() => incomeCategories.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  unit: incomeUnitEnum("unit").notNull().default("hour"),
  price: money("price"), // ราคาเริ่มต้นต่อหน่วย (แก้ได้ตอนใส่ในงวด)
  sort: integer("sort").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

/**
 * รายการ OT / รายได้เพิ่ม ที่ HR ใส่ในงวดเงินเดือน (ทีละบรรทัด แสดงในสลิป)
 *  kind = ot → รวมเป็นค่า OT (คิดภาษี ไม่คิดประกันสังคม) · income → รวมเป็นรายได้อื่น
 *  amount = unitPrice × qty (× hoursPerDay ถ้า unit = d) · unit = amount → amount = unitPrice
 */
export const payrollLines = pgTable(
  "payroll_lines",
  {
    id: serial("id").primaryKey(),
    runId: integer("run_id")
      .notNull()
      .references(() => payrollRuns.id, { onDelete: "cascade" }),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"ot" | "income">().notNull(),
    label: text("label").notNull(),
    otRate: numeric("ot_rate", { precision: 4, scale: 1 }), // เฉพาะ OT เช่น 1.5
    itemId: integer("item_id").references(() => incomeItems.id, { onDelete: "set null" }),
    unitPrice: money("unit_price"),
    qty: numeric("qty", { precision: 8, scale: 2 }).notNull().default("0"),
    unit: text("unit").$type<"h" | "d" | "time" | "amount">().notNull().default("h"),
    hoursPerDay: numeric("hours_per_day", { precision: 4, scale: 2 }),
    amount: money("amount"),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("payroll_lines_run_emp_idx").on(t.runId, t.employeeId)],
);

/* ---------------------------------- Audit --------------------------------- */
/**
 * สิทธิ์จัดตารางเวรเพิ่ม (นอกจากหัวหน้าแผนก/หัวหน้าโดยตรง): คนนี้ดูและจัดเวรของพนักงานแผนก department_id ที่สาขา branch_id ได้
 * เช่น ผู้จัดการสาขาลาดพร้าว 71 จัดเวรการพยาบาลและวิชาชีพของสาขาตัวเอง (21 ธ.ค. 2569)
 */
export const rosterEditors = pgTable(
  "roster_editors",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    branchId: integer("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    departmentId: integer("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("roster_editor_uq").on(t.employeeId, t.branchId, t.departmentId)],
);

/** รหัสพนักงานที่มีอยู่ใน Google Sheet ทะเบียนพนักงาน (ชีตส่งมาเอง) — ใช้ข้ามเลขตอนออกรหัสให้คนสมัครใหม่ · ไม่เก็บชื่อหรือข้อมูลส่วนตัว */
export const sheetCodes = pgTable("sheet_codes", {
  code: text("code").primaryKey(),
  // ลายนิ้วมือของชื่อเจ้าของรหัสในชีต (หลายค่าได้ถ้าหลายแท็บสะกดต่างกัน) ใช้ตรวจว่ารหัสเดียวกันเป็นคนละคนหรือไม่
  nameHashes: text("name_hashes").array().notNull().default([]),
  // แถวหายไปจากชีตเมื่อ (เช่น ลบคนลาออก) — ยังกันเลขไว้ ไม่นำกลับมาแจกใหม่ · null = ยังอยู่ในชีต
  goneAt: timestamp("gone_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const auditLogs = pgTable("audit_logs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id"),
  detail: jsonb("detail"),
  createdAt: createdAt(),
});

/* ------------------------------ แจ้งเตือน -------------------------------- */
export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // payslip | request_new | request_decided | warning | system
    title: text("title").notNull(),
    body: text("body"),
    href: text("href"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.readAt)],
);

/** การสมัครรับแจ้งเตือนเด้ง (Web Push) — 1 แถวต่อ 1 เบราว์เซอร์/มือถือ */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
});

/* ------------------------------- ใบเตือน -------------------------------- */
export const warningLevelEnum = pgEnum("warning_level", ["verbal", "written", "final"]);

export const warnings = pgTable(
  "warnings",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    level: warningLevelEnum("level").notNull(),
    category: text("category").notNull(), // มาสาย / ขาดงาน / ระเบียบ / พฤติกรรม / การปฏิบัติงาน / อื่น ๆ
    subject: text("subject"), // หัวข้อ "เรื่อง" ในหนังสือเตือน (ว่าง = "ตักเตือนกรณี" + ประเภท)
    incidentDate: date("incident_date").notNull(),
    reason: text("reason").notNull(), // เหตุผล/รายละเอียดที่ HR กรอก
    action: text("action"), // สิ่งที่ต้องปรับปรุง / มาตรการ
    issuedBy: integer("issued_by").references(() => users.id, { onDelete: "set null" }),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }), // พนักงานกดรับทราบ
    employeeNote: text("employee_note"), // คำชี้แจงของพนักงาน
    voidedAt: timestamp("voided_at", { withTimezone: true }), // ยกเลิกใบเตือน
    voidReason: text("void_reason"),
    validUntil: date("valid_until"), // วันหมดผล (คำนวณตอนออกตามการตั้งค่าขณะนั้น) — null = 1 ปีนับจากวันเกิดเหตุ
  },
  (t) => [index("warnings_employee_idx").on(t.employeeId)],
);

/** ตั้งค่าแต่ละระดับการเตือน (HR แก้ได้ที่ ตั้งค่าองค์กร → ใบเตือน) */
export const warningLevelSettings = pgTable("warning_level_settings", {
  level: warningLevelEnum("level").primaryKey(),
  name: text("name").notNull(), // ชื่อที่แสดงในระบบ เช่น "หนังสือเตือน"
  docTitle: text("doc_title").notNull(), // หัวเรื่องในเอกสาร
  description: text("description"), // คำอธิบายในฟอร์มออกใบเตือน
  validityMonths: integer("validity_months").notNull().default(12), // มีผลกี่เดือน
  closingText: text("closing_text"), // ข้อความท้ายหนังสือ (ผลถ้าทำผิดซ้ำ)
  enabled: boolean("enabled").notNull().default(true),
});

/** ประเภทความผิด (HR เพิ่ม/แก้/ปิดได้) — ใบเตือนเก็บชื่อไว้เป็นข้อความ จึงไม่กระทบใบเก่า */
export const warningCategories = pgTable("warning_categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
});

/** ยอดยกมาภาษีของปี (เงินได้/ภาษี/ประกันสังคม ก่อนเริ่มใช้ระบบ หรือจากนายจ้างเดิม) — ใช้หักภาษีแบบสะสม */
export const taxOpeningBalances = pgTable(
  "tax_opening_balances",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    year: integer("year").notNull(),
    income: money("income"),
    sso: money("sso"),
    tax: money("tax"),
    note: text("note"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("tax_opening_uq").on(t.employeeId, t.year)],
);

/** ล.ย.01 — พนักงานแจ้งค่าลดหย่อนภาษีของปี · HR ตรวจหลักฐานแล้วอนุมัติ → ตั้งเป็นค่าลดหย่อนเพิ่มเติมของพนักงาน */
export const taxAllowanceClaims = pgTable(
  "tax_allowance_claims",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    year: integer("year").notNull(),
    items: jsonb("items").$type<Record<string, number>>().notNull().default({}),
    otherNote: text("other_note"),
    total: money("total"),
    status: text("status").notNull().default("pending"), // pending | approved | rejected
    hrNote: text("hr_note"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    decidedBy: integer("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("tax_allowance_claim_uq").on(t.employeeId, t.year)],
);

/**
 * แม่แบบสัญญาจ้าง (ตามตำแหน่ง) — ข้อความหลักของสัญญาตายตัวในระบบ
 * HR แก้ได้เฉพาะส่วนที่ต่างกัน: เวลาทำงาน (ข้อ 9) วันหยุด (ข้อ 10) รายการค่าจ้าง (ข้อ 12) เงื่อนไขอื่น และข้อผูกพันเพิ่มเติม
 * ข้อความหลายบรรทัดเก็บแบบขึ้นบรรทัดใหม่ 1 บรรทัด = 1 ข้อย่อย
 */
export const contractTemplates = pgTable("contract_templates", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(), // เช่น พยาบาล 12 ชม.
  docCode: text("doc_code"), // รหัสแบบฟอร์ม เช่น HR-2024-CT-033
  probationDays: integer("probation_days").notNull().default(119),
  workTerms: text("work_terms").notNull().default(""), // ข้อ 9 วันและเวลาทำงาน
  holidayTerms: text("holiday_terms").notNull().default(""), // ข้อ 10 วันหยุด
  payLabels: text("pay_labels").notNull().default("ค่าฐานเงินเดือน"), // ข้อ 12 ชื่อรายการค่าจ้าง
  payUnit: text("pay_unit").notNull().default("ต่อเดือน"), // ต่อเดือน / ต่อเวร / ต่อวัน
  conditions: text("conditions").notNull().default(""), // เงื่อนไขข้อตกลงอื่น ๆ (ค่าเริ่มต้น)
  extraClauseTitle: text("extra_clause_title"), // ข้อเพิ่มเติมท้ายสัญญา (ถ้ามี)
  extraClause: text("extra_clause"),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** สัญญาจ้างที่ออกให้พนักงาน — เก็บข้อมูล ณ วันที่ทำสัญญาไว้ตายตัว (แก้ข้อมูลพนักงานภายหลังไม่กระทบสัญญาเดิม) */
export const employmentContracts = pgTable(
  "employment_contracts",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    templateId: integer("template_id").references(() => contractTemplates.id, { onDelete: "set null" }),
    contractDate: date("contract_date").notNull(),
    kind: text("kind").notNull().default("permanent"), // permanent = พนักงานประจำ (มีทดลองงาน) · temporary = พนักงานชั่วคราว
    probationDays: integer("probation_days").notNull().default(119),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"), // พนักงานชั่วคราว: วันสิ้นสุดการจ้าง
    position: text("position"),
    department: text("department"),
    probationPay: jsonb("probation_pay").$type<Array<{ label: string; amount: number }>>().notNull().default([]),
    regularPay: jsonb("regular_pay").$type<Array<{ label: string; amount: number }>>().notNull().default([]),
    probationConditions: text("probation_conditions"),
    regularConditions: text("regular_conditions"),
    terms: jsonb("terms").$type<{ name: string; docCode: string | null; workTerms: string; holidayTerms: string; payUnit: string; extraClauseTitle: string | null; extraClause: string | null }>().notNull(),
    party: jsonb("party").$type<Record<string, string | null>>().notNull(), // ข้อมูลลูกจ้าง ณ วันทำสัญญา
    signers: jsonb("signers").$type<{ employerRep: string | null; employerRepTitle: string | null; hrHead: string | null; witness: string | null }>().notNull(),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("contracts_employee_idx").on(t.employeeId)],
);

/** ใบประกอบวิชาชีพ / ใบรับรอง / การอบรม — เตือนก่อนหมดอายุ */
export const employeeLicenses = pgTable(
  "employee_licenses",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // เช่น ใบอนุญาตประกอบวิชาชีพการพยาบาล, CPR / BLS
    licenseNo: text("license_no"),
    issuedAt: date("issued_at"),
    expiresAt: date("expires_at"), // null = ไม่มีวันหมดอายุ
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("licenses_employee_idx").on(t.employeeId), index("licenses_expires_idx").on(t.expiresAt)],
);

/** หนังสือรับรองการทำงาน / รับรองเงินเดือน — พนักงานขอ HR อนุมัติแล้วพิมพ์ได้ */
export const certificateKindEnum = pgEnum("certificate_kind", ["employment", "salary"]);
export const certificateRequests = pgTable(
  "certificate_requests",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    kind: certificateKindEnum("kind").notNull(),
    purpose: text("purpose").notNull(), // เช่น ยื่นขอสินเชื่อ ยื่นวีซ่า
    copies: integer("copies").notNull().default(1),
    status: requestStatusEnum("status").notNull().default("pending"),
    decidedBy: integer("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    docNo: text("doc_no"), // เลขที่หนังสือ (ออกตอนอนุมัติ)
    // ข้อมูล ณ วันออกหนังสือ — ฉบับที่ออกแล้วไม่เปลี่ยนตามข้อมูลพนักงานภายหลัง
    snapshot: jsonb("snapshot").$type<{
      e: {
        prefix: string | null;
        firstName: string;
        lastName: string;
        nationalId: string | null;
        nationality?: string | null; // หนังสือเก่าไม่มีค่านี้
        status: string;
        startDate: string;
        endDate: string | null;
        payType: string;
        baseSalary: string;
        monthlyAllowance: string;
      };
      pos: string | null;
      dept: string | null;
      company: { name: string; address: string | null; taxId: string | null };
      signerName: string | null;
    }>(),
    createdAt: createdAt(),
  },
  (t) => [index("cert_employee_idx").on(t.employeeId)],
);

/** ตารางเวรรายวัน: มีแถว = ใช้กะนี้วันนั้น (shiftId null = วันหยุด) · ไม่มีแถว = ใช้กะประจำของพนักงาน */
export const shiftAssignments = pgTable(
  "shift_assignments",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    shiftId: integer("shift_id").references(() => shifts.id, { onDelete: "set null" }),
    // วอร์ดที่ไปลงเฉพาะวันนี้ · ว่าง = วอร์ดประจำของพนักงาน
    wardId: integer("ward_id").references(() => wards.id, { onDelete: "set null" }),
    // เฉพาะเวร 24 ชม. (D+N) ที่ช่วงดึกอยู่คนละวอร์ดกับช่วงเช้า · ว่าง = วอร์ดเดียวกับช่วงเช้า
    nightWardId: integer("night_ward_id").references(() => wards.id, { onDelete: "set null" }),
    updatedBy: integer("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("shift_assign_uq").on(t.employeeId, t.date), index("shift_assign_date_idx").on(t.date)],
);

/**
 * เวรที่ทำให้ "อีกฝ่าย" ของคนที่ติ๊ก "ทำงานได้ทั้ง 2 ฝ่าย" — วันเดียวกันมีได้ 2 เวร เช่น Kn3 ของวิชาชีพ แล้วต่อ N ของการพยาบาล
 * เวรของแผนกตัวเองอยู่ใน shift_assignments ตามเดิม · ไม่มีแถว = ไม่มีเวรของอีกฝ่ายวันนั้น
 */
export const pairShiftAssignments = pgTable(
  "pair_shift_assignments",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    shiftId: integer("shift_id")
      .notNull()
      .references(() => shifts.id, { onDelete: "cascade" }),
    // วอร์ดที่ไปลง (ความหมายเดียวกับ shift_assignments)
    wardId: integer("ward_id").references(() => wards.id, { onDelete: "set null" }),
    nightWardId: integer("night_ward_id").references(() => wards.id, { onDelete: "set null" }),
    updatedBy: integer("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("pair_shift_assign_uq").on(t.employeeId, t.date), index("pair_shift_assign_date_idx").on(t.date)],
);

/**
 * ขอวันหยุดล่วงหน้าต่อรอบเวร (พนักงานเลือก → หัวหน้าอนุมัติ)
 * must = "ดำ" ต้องการหยุดจริง (ได้หยุดแน่นอน) · prefer = "เทา" อยากหยุด แต่หัวหน้าสลับได้
 */
export const dayOffKindEnum = pgEnum("day_off_kind", ["must", "prefer"]);
export const dayOffStatusEnum = pgEnum("day_off_status", ["pending", "approved", "rejected"]);
export const dayOffRequests = pgTable(
  "day_off_requests",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    kind: dayOffKindEnum("kind").notNull(),
    status: dayOffStatusEnum("status").notNull().default("pending"),
    note: text("note"), // หมายเหตุจากหัวหน้า (เช่น เหตุผลที่ส่งกลับให้แก้)
    decidedBy: integer("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("day_off_uq").on(t.employeeId, t.date), index("day_off_date_idx").on(t.date)],
);

/** ขอแลกเวร: ผู้ขอ → เพื่อนตอบรับ → หัวหน้าอนุมัติ (จบที่หัวหน้า แล้วแจ้ง HR) */
export const swapStatusEnum = pgEnum("swap_status", ["pending_partner", "pending_head", "approved", "rejected", "cancelled"]);
export const shiftSwaps = pgTable(
  "shift_swaps",
  {
    id: serial("id").primaryKey(),
    requesterId: integer("requester_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    partnerId: integer("partner_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    requesterDate: date("requester_date").notNull(), // เวรของผู้ขอที่จะให้เพื่อนทำแทน
    partnerDate: date("partner_date").notNull(), // เวรของเพื่อนที่ผู้ขอจะทำแทน (วันเดียวกันได้ = สลับกะ)
    reason: text("reason"),
    status: swapStatusEnum("status").notNull().default("pending_partner"),
    partnerAt: timestamp("partner_at", { withTimezone: true }),
    decidedBy: integer("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    createdAt: createdAt(),
  },
  (t) => [index("swap_requester_idx").on(t.requesterId), index("swap_partner_idx").on(t.partnerId)],
);

/* -------------------------------- Relations ------------------------------- */
export const employeesRelations = relations(employees, ({ one }) => ({
  branch: one(branches, { fields: [employees.branchId], references: [branches.id] }),
  department: one(departments, { fields: [employees.departmentId], references: [departments.id] }),
  position: one(positions, { fields: [employees.positionId], references: [positions.id] }),
  shift: one(shifts, { fields: [employees.shiftId], references: [shifts.id] }),
  manager: one(employees, { fields: [employees.managerId], references: [employees.id] }),
}));

export type Employee = typeof employees.$inferSelect;
export type Shift = typeof shifts.$inferSelect;
export type Branch = typeof branches.$inferSelect;
export type IncomeCategory = typeof incomeCategories.$inferSelect;
export type IncomeItem = typeof incomeItems.$inferSelect;
export type Role = (typeof roleEnum.enumValues)[number];
