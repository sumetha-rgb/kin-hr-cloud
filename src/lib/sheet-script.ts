/** สคริปต์ที่ HR คัดลอกไปวางใน Google Sheet (ส่วนขยาย → Apps Script) · ไม่มีกุญแจอยู่ในสคริปต์ · ห้ามใช้หมายเหตุแบบ // เพราะบางเครื่องวางแล้วรวมเป็นบรรทัดเดียว โค้ดที่เหลือจะไม่ทำงาน */
export const sheetScript = (origin: string) => String.raw`/**
 * KIN HR: ส่งรหัสพนักงานที่มีในชีตนี้ไปให้ระบบ HR เพื่อไม่ให้ออกรหัสซ้ำ และเพิ่มคนที่สมัครผ่านเว็บลงแท็บให้เอง
 * ส่งเฉพาะรหัสพนักงาน กับรหัสย่อของชื่อไว้ตรวจว่าเป็นคนเดียวกัน ไม่ส่งชื่อ เลขบัตร เบอร์โทร หรือเลขบัญชี
 * เพิ่มแถวใหม่อย่างเดียว ไม่แก้หรือลบแถวที่มีรหัสหรือข้อมูลอยู่แล้ว
 * @OnlyCurrentDoc
 */
var HR_URL = '${origin}/api/employee-codes';
var OUT = 'รหัสถัดไป (KIN HR)';
var MASTER = 'ฐานข้อมูลพนักงาน';
var CODE = /^([A-Z]+-)*[A-Z]*\d{7}$/;

function onOpen() {
  SpreadsheetApp.getUi().createMenu('KIN HR')
    .addItem('ส่งรหัสและดึงคนสมัครใหม่ตอนนี้', 'syncNow')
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
  SpreadsheetApp.getUi().alert(r.ok ? 'ส่งเรียบร้อย ' + r.total + ' รหัส เพิ่มคนสมัครใหม่ ' + r.put.length + ' คน' + r.put.map(function (p) { return '\n' + p; }).join('') + (r.miss.length ? '\nเพิ่มไม่ได้ ' + r.miss.length + ' คน' : '') + '\nดูรหัสถัดไปได้ที่แท็บ "' + OUT + '"' : 'ส่งไม่สำเร็จ: ' + r.error);
}

function syncHourly() { sync_(); }

/* KIN HR เรียกทันทีที่มีคนสมัคร (ต้องทำให้ใช้งานได้เป็นเว็บแอปก่อน) · รับเฉพาะคำขอที่มีรหัสยืนยันตรงกับกุญแจ */
function doPost(e) {
  var out = { ok: false, error: 'ไม่ได้รับอนุญาต' };
  try {
    var key = PropertiesService.getScriptProperties().getProperty('KIN_HR_KEY');
    var t = JSON.parse(e.postData.contents).t;
    if (key && t && t === hex_(key)) {
      var r = sync_();
      out = r.ok ? { ok: true, put: r.put.length, miss: r.miss.length } : { ok: false, error: r.error };
    }
  } catch (x) { out = { ok: false, error: 'คำขอไม่ถูกต้อง' }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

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

function hash_(s) { return hex_(s).slice(0, 16); }

function hex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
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
      if (!CODE.test(c)) continue;
      var k = nameKey_(names[i][0]);
      out.push([c, k ? hash_(c + '|' + k) : '']);
    }
  });
  return out;
}

function sync_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'กำลังส่งอยู่ ลองใหม่อีกครั้ง' };
  var r;
  try {
    var key = PropertiesService.getScriptProperties().getProperty('KIN_HR_KEY');
    if (!key) return { ok: false, error: 'ยังไม่ได้เชื่อมต่อ กดเมนู KIN HR > เชื่อมต่อ' };
    r = post_(key);
    var put = [], miss = [];
    if (r.ok && r.newcomers && r.newcomers.length) {
      r.newcomers.forEach(function (p) {
        try { put.push(p.code + ' ' + p.name + ' (แท็บ ' + add_(p) + ')'); } catch (x) { miss.push([p.code, String(x && x.message || x)]); }
      });
      SpreadsheetApp.flush();
      if (put.length) r = post_(key);
    }
    r.put = put;
    r.miss = miss;
    show_(r);
  } catch (x) {
    r = { ok: false, error: String(x && x.message || x) };
  } finally {
    lock.releaseLock();
  }
  return r;
}

function post_(key) {
  var res = UrlFetchApp.fetch(HR_URL, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: false,
    headers: { Authorization: 'Bearer ' + key }, payload: JSON.stringify({ add: true, rows: collect_() })
  });
  try { return JSON.parse(res.getContentText()); } catch (x) { return { ok: false, error: 'ระบบ HR ตอบกลับผิดปกติ (' + res.getResponseCode() + ')' }; }
}

/* กลุ่มของรหัส: ตัวอักษรนำหน้า + เลขแผนก 2 ตัว เช่น PT-6901054 = PT-01 */
function group_(c) { return c.replace(/\d{7}$/, '') + c.slice(-5, -3); }

/* เพิ่มคนสมัครใหม่ 1 คน ลงแท็บและหมวดที่มีรหัสกลุ่มเดียวกัน · พนักงานประจำลงแท็บฐานข้อมูลพนักงานด้วย · คืนชื่อแท็บ · หาที่ลงไม่ได้ = แจ้งในแท็บรหัสถัดไป ไม่เดา */
function add_(p) {
  var g = group_(p.code), dept = g.slice(-2), best = null;
  SpreadsheetApp.getActive().getSheets().forEach(function (sh) {
    if (sh.isSheetHidden() || !/^(Full Time|Part Time|DC)/i.test(sh.getName().trim())) return;
    var h = header_(sh), n = h ? sh.getLastRow() - h.row : 0;
    if (n < 1) return;
    var v = sh.getRange(h.row + 1, 1, n, sh.getLastColumn()).getDisplayValues(), hit = 0;
    v.forEach(function (r) {
      var c = r[h.code].trim().toUpperCase();
      if (c === p.code) throw new Error('มีรหัสนี้ในชีตแล้ว');
      if (CODE.test(c) && group_(c) === g) hit++;
    });
    if (hit && (!best || hit > best.hit)) best = { sh: sh, h: h, v: v, hit: hit };
  });
  if (!best) throw new Error('ไม่พบแท็บที่มีรหัสกลุ่มนี้');
  var sh = best.sh, h = best.h, v = best.v, from = 0, to = v.length, heads = [];
  v.forEach(function (r, i) {
    var m = /รหัส\s*(\d{2})(?!\d)/.exec(r[0]);
    if (m && !CODE.test(r[h.code].trim().toUpperCase())) heads.push([i, m[1]]);
  });
  if (heads.length) {
    var k = -1;
    heads.forEach(function (x, i) { if (x[1] === dept) k = i; });
    if (k >= 0) from = heads[k][0] + 1;
    if (k + 1 < heads.length) to = heads[k + 1][0];
  }
  var last = -1, same = false;
  for (var i = from; i < to; i++) {
    var c = v[i][h.code].trim().toUpperCase();
    if (!CODE.test(c)) continue;
    last = i;
    if (group_(c) === g) same = true;
  }
  if (last < 0 || !same) throw new Error('ไม่พบหมวดของรหัสกลุ่มนี้ในแท็บ ' + sh.getName());
  write_(sh, h, v, last, to, p);
  var names = sh.getName().trim();
  if (/^\d{7}$/.test(p.code)) {
    var m2 = SpreadsheetApp.getActive().getSheets().filter(function (x) { return x.getName().trim() === MASTER; })[0];
    var mh = m2 ? header_(m2) : null, mn = mh ? m2.getLastRow() - mh.row : 0;
    if (mn > 0) {
      var mv = m2.getRange(mh.row + 1, 1, mn, m2.getLastColumn()).getDisplayValues(), ml = -1, dup = false;
      mv.forEach(function (r, i) {
        var c = r[mh.code].trim().toUpperCase();
        if (CODE.test(c)) ml = i;
        if (c === p.code) dup = true;
      });
      if (ml >= 0 && !dup) {
        try { write_(m2, mh, mv, ml, mv.length, p); names += ' และ ' + MASTER; } catch (x) { names += ' แต่ลง ' + MASTER + ' ไม่ได้'; }
      }
    }
  }
  return names;
}

/* เขียน 1 คนต่อจากแถว last · แถวถัดไปว่าง = ใช้แถวนั้น · ไม่ว่าง = แทรกแถวใหม่ */
function write_(sh, h, v, last, to, p) {
  var row = h.row + 1 + last + 1;
  var next = last + 1 < to ? v[last + 1] : null;
  var beyond = last + 1 >= v.length && row <= sh.getMaxRows();
  var empty = beyond || (next && next.every(function (t, j) { return j === 0 ? !t.trim() || /^\d+$/.test(t.trim()) : !t.trim() || t.trim() === 'FALSE'; }));
  if (!empty) sh.insertRowAfter(row - 1);
  var at = {};
  sh.getRange(h.row, 1, 1, sh.getLastColumn()).getDisplayValues()[0].forEach(function (t, j) {
    t = t.replace(/\s+/g, '');
    if (!(t in at)) at[t] = j;
  });
  sh.getRange(row, h.code + 1).setValue(p.code).setNote('เพิ่มอัตโนมัติจากการสมัครผ่านเว็บ KIN HR ' + Utilities.formatDate(new Date(), 'Asia/Bangkok', 'dd/MM/yyyy') + ' เติมข้อมูลที่เหลือได้เลย');
  var no = Number(v[last][0]);
  if (h.code > 0 && no > 0 && !(empty && next && next[0].trim())) put_(sh, row, 0, no + 1);
  put_(sh, row, h.name, p.name);
  put_(sh, row, at['ชื่อเล่น'], p.nickname);
  put_(sh, row, at['ตำแหน่ง'], p.position);
  put_(sh, row, at['วันที่เริ่มงาน'], p.start);
  put_(sh, row, at['สาขา'], like_(v, at['สาขา'], p.branch === 'สำนักงานใหญ่' ? [p.branch, 'ลาดพร้าว 71'] : [p.branch]));
  put_(sh, row, at['ฝ่าย'], like_(v, at['ฝ่าย'], [p.department]));
  put_(sh, row, at['หน่วยงาน'], like_(v, at['หน่วยงาน'], [p.department]));
}

/* ใช้คำแบบเดียวกับที่แท็บนั้นเขียนอยู่ เช่น "สาขาบางบัวทอง" แทน "บางบัวทอง" · ไม่เคยมี = ใช้คำแรก */
function like_(v, col, words) {
  if (col === undefined) return '';
  for (var w = 0; w < words.length; w++) {
    if (!words[w]) continue;
    for (var q = v.length - 1; q >= 0; q--) if (v[q][col].indexOf(words[w]) >= 0) return v[q][col].trim();
  }
  return words[0];
}

/* ลงทีละช่อง: ช่องที่ชีตบังคับตัวเลือกแล้วไม่ตรง ให้เว้นว่างไว้ ช่องอื่นยังลงได้ */
function put_(sh, row, col, val) {
  if (col === undefined || col < 0 || val === '' || val === null || val === undefined) return;
  if (typeof val === 'string') val = val.replace(/^[\s=+\-@']+/, '');
  try { sh.getRange(row, col + 1).setValue(val); } catch (x) { console.log(String(x)); }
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
  if (r.miss.length) {
    v.push(['', '', ''], ['สมัครผ่านเว็บแล้ว แต่ระบบเพิ่มลงแท็บให้ไม่ได้ ให้ HR เพิ่มเอง', '', '']);
    r.miss.forEach(function (m) { v.push([m[0], m[1], '']); });
  }
  if (r.conflicts.length) {
    v.push(['', '', ''], ['เลขซ้ำ: ในชีตกับใน HR เป็นคนละชื่อ ให้เปลี่ยนเลขในชีต', '', '']);
    r.conflicts.forEach(function (c) { v.push([c, '', '']); });
  }
  sh.clearContents();
  sh.getRange(1, 1, v.length, 3).setNumberFormat('@').setValues(v);
}
`;
