/** สคริปต์ที่ HR คัดลอกไปวางใน Google Sheet (ส่วนขยาย → Apps Script) · ไม่มีกุญแจอยู่ในสคริปต์ · ห้ามใช้หมายเหตุแบบ // เพราะบางเครื่องวางแล้วรวมเป็นบรรทัดเดียว โค้ดที่เหลือจะไม่ทำงาน */
export const sheetScript = (origin: string) => String.raw`/**
 * KIN HR: ส่งรหัสพนักงานที่มีในชีตนี้ไปให้ระบบ HR เพื่อไม่ให้ออกรหัสซ้ำ
 * ส่งเฉพาะรหัสพนักงาน กับรหัสย่อของชื่อไว้ตรวจว่าเป็นคนเดียวกัน ไม่ส่งชื่อ เลขบัตร เบอร์โทร หรือเลขบัญชี
 * @OnlyCurrentDoc
 */
var HR_URL = '${origin}/api/employee-codes';
var OUT = 'รหัสถัดไป (KIN HR)';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('KIN HR')
    .addItem('ส่งรหัสตอนนี้', 'syncNow')
    .addItem('เชื่อมต่อ / ใส่กุญแจใหม่', 'connect')
    .addToUi();
}

function connect() {
  var ui = SpreadsheetApp.getUi();
  var a = ui.prompt('เชื่อมต่อ KIN HR', 'วางกุญแจจากหน้า ดูแลระบบ > ตั้งค่าระบบ', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  var key = a.getResponseText().trim();
  if (!key) return;
  PropertiesService.getScriptProperties().setProperty('KIN_HR_KEY', key);
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['syncHourly', 'syncOnEdit'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncHourly').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('syncOnEdit').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  syncNow();
}

function syncNow() {
  var r = sync_();
  SpreadsheetApp.getUi().alert(r.ok ? 'ส่งเรียบร้อย ' + r.total + ' รหัส ดูรหัสถัดไปได้ที่แท็บ "' + OUT + '"' : 'ส่งไม่สำเร็จ: ' + r.error);
}

function syncHourly() { sync_(); }

/* แก้ช่องรหัสหรือชื่อ = ส่งทันที · แก้ช่องอื่นไม่ทำอะไร */
function syncOnEdit(e) {
  if (!e || !e.range) return;
  var sh = e.range.getSheet();
  if (sh.getName() === OUT) return;
  var h = header_(sh);
  if (!h) return;
  var a = e.range.getColumn() - 1, b = e.range.getLastColumn() - 1;
  if ((a <= h.code && h.code <= b) || (a <= h.name && h.name <= b)) sync_();
}

/* หาหัวคอลัมน์ "รหัสพนักงาน" ใน 30 แถวแรกของแท็บ */
function header_(sh) {
  var rows = Math.min(30, sh.getLastRow()), cols = Math.min(30, sh.getLastColumn());
  if (!rows || !cols) return null;
  var v = sh.getRange(1, 1, rows, cols).getDisplayValues();
  for (var i = 0; i < rows; i++) {
    var code = -1, name = -1;
    for (var j = 0; j < cols; j++) {
      var t = v[i][j].replace(/\s+/g, '');
      if (code < 0 && t.indexOf('รหัสพนักงาน') === 0) code = j;
      if (name < 0 && /^ชื่อ.*สกุล/.test(t)) name = j;
    }
    if (code >= 0 && name >= 0) return { row: i + 1, code: code, name: name };
  }
  return null;
}

function nameKey_(s) {
  return s.replace(/\(.*?\)/g, '').replace(/[\s.\u200b\u00a0]/g, '').toLowerCase()
    .replace(/^(นางสาว|นาย|นาง|นส|miss|mrs|mr|ms)/, '');
}

function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('').slice(0, 16);
}

function collect_() {
  var out = [];
  SpreadsheetApp.getActive().getSheets().forEach(function (sh) {
    if (sh.getName() === OUT) return;
    var h = header_(sh);
    var n = h ? sh.getLastRow() - h.row : 0;
    if (n < 1) return;
    var codes = sh.getRange(h.row + 1, h.code + 1, n, 1).getDisplayValues();
    var names = sh.getRange(h.row + 1, h.name + 1, n, 1).getDisplayValues();
    for (var i = 0; i < n; i++) {
      var c = codes[i][0].trim().toUpperCase();
      if (!/^([A-Z]+-)*[A-Z]*\d{7}$/.test(c)) continue;
      var k = nameKey_(names[i][0]);
      out.push([c, k ? hash_(c + '|' + k) : '']);
    }
  });
  return out;
}

function sync_() {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'กำลังส่งอยู่ ลองใหม่อีกครั้ง' };
  var r;
  try {
    var key = PropertiesService.getScriptProperties().getProperty('KIN_HR_KEY');
    if (!key) return { ok: false, error: 'ยังไม่ได้เชื่อมต่อ กดเมนู KIN HR > เชื่อมต่อ' };
    var res = UrlFetchApp.fetch(HR_URL, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: false,
      headers: { Authorization: 'Bearer ' + key }, payload: JSON.stringify({ rows: collect_() })
    });
    try { r = JSON.parse(res.getContentText()); } catch (x) { r = { ok: false, error: 'ระบบ HR ตอบกลับผิดปกติ (' + res.getResponseCode() + ')' }; }
    show_(r);
  } catch (x) {
    r = { ok: false, error: String(x && x.message || x) };
  } finally {
    lock.releaseLock();
  }
  return r;
}

/* เขียนแท็บ "รหัสถัดไป (KIN HR)" ใหม่ทั้งแท็บ ไม่แตะแท็บอื่น */
function show_(r) {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(OUT) || ss.insertSheet(OUT, ss.getSheets().length);
  var at = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'dd/MM/yyyy HH:mm');
  if (!r.ok) { sh.getRange('A1:C1').setValues([['ส่งไม่สำเร็จ ' + at, r.error, '']]); return; }
  var v = [['อัปเดตล่าสุด ' + at, '', ''], ['แบบรหัส', 'แผนก', 'รหัสถัดไปที่ใช้ได้']];
  r.next.forEach(function (x) { v.push([x.pattern, x.department, x.code]); });
  v.push(['', '', ''], ['มีใน HR แล้ว แต่ยังไม่ได้ลงชีต (ห้ามใช้เลขซ้ำ)', '', '']);
  if (!r.pending.length) v.push(['ไม่มี', '', '']);
  r.pending.forEach(function (c) { v.push([c, '', '']); });
  if (r.conflicts.length) {
    v.push(['', '', ''], ['เลขซ้ำ: ในชีตกับใน HR เป็นคนละชื่อ ให้เปลี่ยนเลขในชีต', '', '']);
    r.conflicts.forEach(function (c) { v.push([c, '', '']); });
  }
  sh.clearContents();
  sh.getRange(1, 1, v.length, 3).setNumberFormat('@').setValues(v);
}
`;
