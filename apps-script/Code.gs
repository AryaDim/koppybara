/**
 * Koppybara - backend Google Apps Script
 * Ditempel di: Google Sheet "Koppybara - Database Penjualan" > Extensions > Apps Script
 *
 * Endpoint:
 *   GET  ?action=load&token=XXX         -> semua data harian, jam penjualan, pengaturan
 *   POST {token, ops:[...]} (text/plain) -> simpan perubahan (day / tx / set)
 *
 * Token disimpan di Project Settings > Script Properties dengan nama TOKEN.
 */

const SHEET_HARIAN = 'Harian';
const SHEET_TX = 'Transaksi';
const SHEET_SET = 'Pengaturan';

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }
function tz_() { return ss_().getSpreadsheetTimeZone(); }

function doGet(e) {
  return handle_(function () {
    auth_(e.parameter.token);
    const action = e.parameter.action || 'load';
    if (action === 'load') return load_();
    if (action === 'ping') return { pong: true };
    throw new Error('Aksi tidak dikenal: ' + action);
  });
}

function doPost(e) {
  return handle_(function () {
    const body = JSON.parse((e.postData && e.postData.contents) || '{}');
    auth_(body.token);
    const ops = Array.isArray(body.ops) ? body.ops : [];
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      ops.forEach(apply_);
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
    return { saved: ops.length };
  });
}

function handle_(fn) {
  let out;
  try {
    out = Object.assign({ ok: true }, fn());
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function auth_(token) {
  const T = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!T) throw new Error('TOKEN belum di-set di Script Properties');
  if (String(token || '') !== T) throw new Error('Token salah');
}

/* ---------- helper ---------- */
function n_(x) { x = Number(x); return isFinite(x) && x > 0 ? Math.floor(x) : 0; }
function ymd_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  return String(v || '').trim();
}
function toDate_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) throw new Error('Tanggal tidak valid: ' + s);
  return new Date(+m[1], +m[2] - 1, +m[3]);
}
/** baris terakhir yang kolom A-nya terisi (kolom formula di kanan diabaikan) */
function lastRow_(sh) {
  const max = sh.getMaxRows();
  const vals = sh.getRange(1, 1, max, 1).getValues();
  for (let i = vals.length - 1; i >= 0; i--) if (vals[i][0] !== '' && vals[i][0] !== null) return i + 1;
  return 1;
}
function nextRow_(sh) {
  const r = lastRow_(sh) + 1;
  if (r > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 500);
  return r;
}

/* ---------- baca semua ---------- */
function load_() {
  const ss = ss_();
  const h = ss.getSheetByName(SHEET_HARIAN);
  const days = [];
  const lr = lastRow_(h);
  if (lr >= 2) {
    h.getRange(2, 1, lr - 1, 7).getValues().forEach(function (r) {
      const d = ymd_(r[0]);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      days.push({
        d: d,
        c: { bawa: n_(r[1]), laku: n_(r[2]), harga: n_(r[3]) },
        a: { bawa: n_(r[4]), laku: n_(r[5]), harga: n_(r[6]) },
        hr: {}
      });
    });
  }
  // jam penjualan dari tab Transaksi
  const byDay = {};
  days.forEach(function (d) { byDay[d.d] = d; });
  const t = ss.getSheetByName(SHEET_TX);
  const lt = lastRow_(t);
  if (lt >= 2) {
    t.getRange(2, 2, lt - 1, 4).getValues().forEach(function (r) {
      const d = byDay[ymd_(r[0])];
      const time = r[1] instanceof Date ? Utilities.formatDate(r[1], tz_(), 'HH:mm') : String(r[1] || '');
      const H = parseInt(time.slice(0, 2), 10);
      if (!d || isNaN(H)) return;
      d.hr[H] = (d.hr[H] || 0) + (Number(r[3]) || 0);
    });
  }
  days.forEach(function (d) { for (const k in d.hr) if (d.hr[k] <= 0) delete d.hr[k]; });

  const s = ss.getSheetByName(SHEET_SET).getRange('B2:B5').getValues();
  return {
    days: days,
    settings: { pc: n_(s[0][0]), pa: n_(s[1][0]), hc: n_(s[2][0]), ha: n_(s[3][0]) }
  };
}

/* ---------- simpan ---------- */
function apply_(op) {
  if (!op || typeof op !== 'object') return;
  if (op.t === 'day') return saveDay_(op.day);
  if (op.t === 'tx') return addTx_(op);
  if (op.t === 'set') return saveSet_(op.set);
}

function saveDay_(day) {
  const h = ss_().getSheetByName(SHEET_HARIAN);
  const id = String(day && day.d || '');
  const date = toDate_(id);
  const c = day.c || {}, a = day.a || {};
  const row = [date, n_(c.bawa), n_(c.laku), n_(c.harga), n_(a.bawa), n_(a.laku), n_(a.harga), new Date()];
  const lr = lastRow_(h);
  let target = 0;
  if (lr >= 2) {
    const ids = h.getRange(2, 1, lr - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) if (ymd_(ids[i][0]) === id) { target = i + 2; break; }
  }
  if (!target) target = nextRow_(h);
  h.getRange(target, 1, 1, 8).setValues([row]);
}

function addTx_(op) {
  // cegah transaksi dobel kalau HP mengirim ulang setelah sinyal putus
  const cache = CacheService.getScriptCache();
  if (op.id && cache.get('tx_' + op.id)) return;
  const t = ss_().getSheetByName(SHEET_TX);
  const r = nextRow_(t);
  t.getRange(r, 3).setNumberFormat('@');
  t.getRange(r, 1, 1, 5).setValues([[
    new Date(Number(op.ts) || Date.now()),
    toDate_(op.d),
    String(op.time || ''),
    op.v === 'a' ? 'Gula Aren' : 'Creamy',
    Number(op.q) < 0 ? -1 : 1
  ]]);
  if (op.id) cache.put('tx_' + op.id, '1', 21600);
}

function saveSet_(s) {
  s = s || {};
  ss_().getSheetByName(SHEET_SET).getRange('B2:B5')
    .setValues([[n_(s.pc)], [n_(s.pa)], [n_(s.hc)], [n_(s.ha)]]);
}

/** Jalankan sekali dari editor kalau mau bikin token acak otomatis. Lihat hasilnya di Execution log. */
function buatToken() {
  const token = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  PropertiesService.getScriptProperties().setProperty('TOKEN', token);
  Logger.log('TOKEN kamu: ' + token);
}
