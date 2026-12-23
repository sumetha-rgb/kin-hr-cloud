/** ชื่อแผนก ตำแหน่ง สาขา ภาษาอังกฤษ ใช้แสดงในหน้าสมัครเท่านั้น (ข้อมูลที่บันทึกยังเป็นชื่อไทย) · ชื่อที่ยังไม่มีในรายการแสดงภาษาไทย */
const EN: Record<string, string> = {
  การพยาบาล: "Nursing",
  วิชาชีพ: "Rehabilitation & Therapy",
  "นักบริบาล (NA)": "Nurse Aide (NA)",
  "ผู้ช่วยพยาบาล (PN)": "Practical Nurse (PN)",
  "ผู้ช่วยเหลือคนไข้ (NA)": "Patient Care Assistant (NA)",
  "ผู้ดูแลคนไข้ (CG)": "Caregiver (CG)",
  พนักงานดูแลผู้สูงอายุ: "Elderly Care Worker",
  พยาบาลวิชาชีพ: "Registered Nurse (RN)",
  เจ้าหน้าที่คลังยา: "Pharmacy Stock Officer",
  แพทย์: "Doctor",
  นักกายภาพบำบัด: "Physical Therapist",
  นักกิจกรรมดนตรีบำบัด: "Music Therapist",
  นักกิจกรรมบำบัด: "Occupational Therapist",
  นักกิจกรรมบำบัดวิชาชีพ: "Licensed Occupational Therapist",
  นักจิตวิทยา: "Psychologist",
  นักวิทยาศาสตร์การกีฬา: "Sports Scientist",
  นักแก้ไขการพูด: "Speech Therapist",
  ผู้ช่วยทีมฟื้นฟู: "Rehabilitation Assistant",
  ผู้ช่วยนักกายภาพบำบัด: "Physical Therapist Assistant",
  แพทย์แผนจีน: "Traditional Chinese Medicine Doctor",
  "KIN บางบัวทอง": "KIN Bang Bua Thong",
  "KIN พระราม 3": "KIN Rama 3",
  "KIN ลาดพร้าว 71 (สำนักงานใหญ่)": "KIN Lat Phrao 71 (Head Office)",
};

export function enName(name: string) {
  const part = /\s*\(Part Time\)$/i;
  const en = EN[name.replace(part, "").trim()];
  return en ? en + (part.test(name) ? " (Part Time)" : "") : name;
}
