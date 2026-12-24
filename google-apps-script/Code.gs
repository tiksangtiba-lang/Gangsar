/**
 * ============================================================
 * GANGSAR NET — Google Apps Script Bridge (Tanpa Firebase)
 * ============================================================
 * Cara pakai:
 * 1. Buka Google Spreadsheet Anda -> Ekstensi -> Apps Script
 * 2. Hapus kode lama, tempel seluruh kode ini, lalu klik Simpan (Ctrl+S)
 * 3. Klik Deploy -> New deployment -> pilih jenis "Web app"
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. Klik Deploy -> Authorize access -> Salin URL Web App (.../exec)
 * 5. Simpan URL tersebut ke variabel APPS_SCRIPT_URL di Secrets / .env / Vercel
 */

// Opsional: isi jika Anda juga mengatur APPS_SCRIPT_SECRET di server.
// Kosongkan jika tidak memakai secret tambahan.
var API_SECRET = '';

var SCHEMAS = {
  PELANGGAN: [
    'id_pelanggan', 'nama_pelanggan', 'nomor_port', 'alamat', 'nomor_whatsapp',
    'paket_wifi', 'biaya_bulanan', 'tanggal_pemasangan', 'status_pelanggan',
    'catatan', 'created_at', 'updated_at', 'created_by'
  ],
  PEMBAYARAN: [
    'id_transaksi', 'id_pelanggan', 'nama_pelanggan', 'nomor_port',
    'periode_bulan', 'periode_tahun', 'nominal_tagihan', 'nominal_pembayaran',
    'tanggal_pembayaran', 'waktu_pembayaran', 'metode_pembayaran',
    'nama_penerima', 'email_penerima', 'catatan', 'created_at'
  ],
  ADMIN: [
    'id_admin', 'nama_admin', 'email_admin', 'status_admin',
    'tanggal_terdaftar', 'ditambahkan_oleh'
  ],
  PAKET_WIFI: [
    'id_paket', 'nama_paket', 'kecepatan', 'harga_bulanan', 'status_paket'
  ],
  LOG_AKTIVITAS: [
    'id_log', 'email_admin', 'nama_admin', 'aktivitas',
    'data_terkait', 'waktu_aktivitas'
  ],
  PENGATURAN: ['key', 'value']
};

var SHEET_NAMES = ['PELANGGAN', 'PEMBAYARAN', 'ADMIN', 'PAKET_WIFI', 'LOG_AKTIVITAS', 'PENGATURAN'];

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function safeCell(val) {
  if (typeof val === 'number') return val;
  var s = String(val === null || val === undefined ? '' : val);
  // Cegah injeksi rumus spreadsheet dan jaga angka nol di depan (port / WhatsApp)
  if (s.length > 0 && (s[0] === '=' || s[0] === '+' || s[0] === '-' || s[0] === '@' || s[0] === '\t' || s[0] === '\r')) {
    return "'" + s;
  }
  return s;
}

function textCell(val) {
  var s = String(val === null || val === undefined ? '' : val);
  if (!s) return '';
  return "'" + s.replace(/^'+/, '');
}

function wibNow() {
  var now = new Date();
  var tanggal = Utilities.formatDate(now, 'Asia/Jakarta', 'dd-MM-yyyy');
  var jam = Utilities.formatDate(now, 'Asia/Jakarta', 'HH:mm');
  var detik = Utilities.formatDate(now, 'Asia/Jakarta', 'HH:mm:ss');
  var bulan = Number(Utilities.formatDate(now, 'Asia/Jakarta', 'MM'));
  var tahun = Number(Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy'));
  return {
    tanggal: tanggal,
    waktu: jam + ' WIB',
    iso: tanggal + ' ' + detik + ' WIB',
    bulan: bulan,
    tahun: tahun
  };
}

function normalizePort(port) {
  var t = String(port || '').trim();
  if (/^\d$/.test(t)) return '0' + t;
  return t;
}

function extractMaxId(ids, prefix) {
  var max = 0;
  for (var i = 0; i < ids.length; i++) {
    var id = String(ids[i] || '');
    if (id.indexOf(prefix) !== 0) continue;
    var num = Number(id.slice(prefix.length).replace(/\D/g, ''));
    if (!isNaN(num) && num > max) max = num;
  }
  return max;
}

function padNum(num, size) {
  var s = String(num);
  while (s.length < size) s = '0' + s;
  return s;
}

function ensureDatabase() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  for (var i = 0; i < SHEET_NAMES.length; i++) {
    var name = SHEET_NAMES[i];
    var headers = SCHEMAS[name];
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    var firstRow = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    var needHeader = false;
    for (var c = 0; c < headers.length; c++) {
      if (String(firstRow[c] || '') !== headers[c]) {
        needHeader = true;
        break;
      }
    }
    if (needHeader) {
      var hr = sheet.getRange(1, 1, 1, headers.length);
      hr.setValues([headers]);
      hr.setBackground('#0B1F44');
      hr.setFontColor('#FFFFFF');
      hr.setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  }

  // Isi paket WiFi default jika tab masih kosong
  var pktSheet = ss.getSheetByName('PAKET_WIFI');
  if (pktSheet.getLastRow() < 2) {
    pktSheet.getRange(2, 1, 4, 5).setValues([
      ['PKT-001', 'Home Lite', '10 Mbps', 150000, 'Aktif'],
      ['PKT-002', 'Home Plus', '20 Mbps', 200000, 'Aktif'],
      ['PKT-003', 'Family Fast', '30 Mbps', 250000, 'Aktif'],
      ['PKT-004', 'Bisnis Pro', '50 Mbps', 350000, 'Aktif']
    ]);
  }

  // Isi pengaturan default jika tab masih kosong
  var setSheet = ss.getSheetByName('PENGATURAN');
  if (setSheet.getLastRow() < 2) {
    setSheet.getRange(2, 1, 6, 2).setValues([
      ['nama_usaha', 'Gangsar NET'],
      ['subjudul_aplikasi', 'Sistem Manajemen Pelanggan WiFi'],
      ['nomor_whatsapp', '6281234567890'],
      ['alamat_usaha', ''],
      ['catatan_kuitansi', 'Terima kasih telah menggunakan layanan Gangsar NET.'],
      ['logo_url', '']
    ]);
  }

  // Isi admin pertama default jika tab ADMIN masih kosong
  var admSheet = ss.getSheetByName('ADMIN');
  if (admSheet.getLastRow() < 2) {
    admSheet.appendRow([
      'ADM-001',
      'Admin Gangsar NET',
      'admin@gangsar.net',
      'Aktif',
      wibNow().iso,
      'Sistem (Konfigurasi Awal)'
    ]);
  }

  return ss;
}

function readRows(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var cols = SCHEMAS[sheetName].length;
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, cols).getValues();
  return values.map(function (row) {
    return row.map(function (cell) {
      if (cell instanceof Date) {
        return Utilities.formatDate(cell, 'Asia/Jakarta', 'dd-MM-yyyy');
      }
      return cell === null || cell === undefined ? '' : String(cell);
    });
  });
}

function appendActivityLog(ss, adminEmail, adminName, aktivitas, dataTerkait) {
  var rows = readRows(ss, 'LOG_AKTIVITAS');
  var ids = rows.map(function (r) { return r[0]; });
  var nextNum = extractMaxId(ids, 'LOG-') + 1;
  var idLog = 'LOG-' + padNum(nextNum, 5);
  var sheet = ss.getSheetByName('LOG_AKTIVITAS');
  sheet.appendRow([
    idLog,
    safeCell(adminEmail || 'admin@gangsar.net'),
    safeCell(adminName || 'Admin Gangsar NET'),
    safeCell(aktivitas),
    safeCell(dataTerkait),
    wibNow().iso
  ]);
}

function upsertSettingRows(ss, updates) {
  var sheet = ss.getSheetByName('PENGATURAN');
  var rows = readRows(ss, 'PENGATURAN');
  var keys = Object.keys(updates);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var v = String(updates[k] === null || updates[k] === undefined ? '' : updates[k]);
    var foundIdx = -1;
    for (var r = 0; r < rows.length; r++) {
      if (String(rows[r][0]).trim() === k) {
        foundIdx = r;
        break;
      }
    }
    if (foundIdx >= 0) {
      sheet.getRange(foundIdx + 2, 1, 1, 2).setValues([[k, safeCell(v)]]);
    } else {
      sheet.appendRow([k, safeCell(v)]);
      rows.push([k, v]);
    }
  }
}

function readAllData(ss) {
  var pelanggan = readRows(ss, 'PELANGGAN').filter(function (r) { return r[0]; }).map(function (r) {
    return {
      id_pelanggan: r[0],
      nama_pelanggan: r[1],
      nomor_port: r[2],
      alamat: r[3],
      nomor_whatsapp: r[4],
      paket_wifi: r[5],
      biaya_bulanan: Number(String(r[6]).replace(/[^\d.-]/g, '')) || 0,
      tanggal_pemasangan: r[7],
      status_pelanggan: r[8] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
      catatan: r[9],
      created_at: r[10],
      updated_at: r[11],
      created_by: r[12]
    };
  });

  var pembayaran = readRows(ss, 'PEMBAYARAN').filter(function (r) { return r[0]; }).map(function (r) {
    var m = r[10];
    var validM = (m === 'Transfer Bank' || m === 'E-Wallet' || m === 'Lainnya') ? m : 'Tunai';
    return {
      id_transaksi: r[0],
      id_pelanggan: r[1],
      nama_pelanggan: r[2],
      nomor_port: r[3],
      periode_bulan: Number(r[4]) || 1,
      periode_tahun: Number(r[5]) || wibNow().tahun,
      nominal_tagihan: Number(String(r[6]).replace(/[^\d.-]/g, '')) || 0,
      nominal_pembayaran: Number(String(r[7]).replace(/[^\d.-]/g, '')) || 0,
      tanggal_pembayaran: r[8],
      waktu_pembayaran: r[9],
      metode_pembayaran: validM,
      nama_penerima: r[11],
      email_penerima: r[12],
      catatan: r[13],
      created_at: r[14]
    };
  });

  var admin = readRows(ss, 'ADMIN').filter(function (r) { return r[0] || r[2]; }).map(function (r) {
    return {
      id_admin: r[0],
      nama_admin: r[1],
      email_admin: String(r[2] || '').toLowerCase().trim(),
      status_admin: r[3] === 'Nonaktif' ? 'Nonaktif' : 'Aktif',
      tanggal_terdaftar: r[4],
      ditambahkan_oleh: r[5]
    };
  });

  var paket = readRows(ss, 'PAKET_WIFI').filter(function (r) { return r[0]; }).map(function (r) {
    return {
      id_paket: r[0],
      nama_paket: r[1],
      kecepatan: r[2],
      harga_bulanan: Number(String(r[3]).replace(/[^\d.-]/g, '')) || 0,
      status_paket: r[4] === 'Nonaktif' ? 'Nonaktif' : 'Aktif'
    };
  });

  var logs = readRows(ss, 'LOG_AKTIVITAS').filter(function (r) { return r[0]; }).map(function (r) {
    return {
      id_log: r[0],
      email_admin: r[1],
      nama_admin: r[2],
      aktivitas: r[3],
      data_terkait: r[4],
      waktu_aktivitas: r[5]
    };
  });

  var pengaturan = {
    nama_usaha: 'Gangsar NET',
    subjudul_aplikasi: 'Sistem Manajemen Pelanggan WiFi',
    nomor_whatsapp: '',
    alamat_usaha: '',
    catatan_kuitansi: 'Terima kasih telah menggunakan layanan Gangsar NET.',
    logo_url: '',
    spreadsheet_id: ss.getId()
  };
  var setRows = readRows(ss, 'PENGATURAN');
  for (var i = 0; i < setRows.length; i++) {
    var k = String(setRows[i][0] || '').trim();
    if (k === 'nama_usaha' || k === 'subjudul_aplikasi' || k === 'nomor_whatsapp' || k === 'alamat_usaha' || k === 'catatan_kuitansi' || k === 'logo_url') {
      pengaturan[k] = setRows[i][1];
    }
  }

  return {
    pelanggan: pelanggan,
    pembayaran: pembayaran,
    admin: admin,
    paket: paket,
    logs: logs,
    pengaturan: pengaturan,
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    title: ss.getName()
  };
}

function doGet() {
  return jsonOut({
    ok: true,
    service: 'GANGSAR NET Apps Script Bridge',
    timeWib: wibNow().iso
  });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var acquired = false;
  try {
    var body = JSON.parse(e.postData && e.postData.contents ? e.postData.contents : '{}');
    if (API_SECRET && String(body.secret || '') !== API_SECRET) {
      return jsonOut({ ok: false, status: 403, error: 'Secret Apps Script tidak sesuai.' });
    }

    var action = String(body.action || '');
    var payload = body.payload || {};
    var actor = body.actor || { email_admin: 'admin@gangsar.net', nama_admin: 'Admin Gangsar NET' };

    var isReadOnly = action === 'readAll' || action === 'ping' || action === 'getSetting';
    if (!isReadOnly) {
      acquired = lock.tryLock(15000);
      if (!acquired) {
        return jsonOut({ ok: false, status: 429, error: 'Database sedang memproses perubahan lain. Coba lagi sebentar.' });
      }
    }

    var ss = ensureDatabase();
    var now = wibNow();

    if (action === 'ping') {
      return jsonOut({ ok: true, data: { spreadsheetId: ss.getId(), spreadsheetUrl: ss.getUrl(), title: ss.getName() } });
    }

    if (action === 'readAll') {
      return jsonOut({ ok: true, data: readAllData(ss) });
    }

    if (action === 'getSetting') {
      var sRows = readRows(ss, 'PENGATURAN');
      var targetKey = String(payload.key || '').trim();
      var foundVal = '';
      for (var s = 0; s < sRows.length; s++) {
        if (String(sRows[s][0]).trim() === targetKey) {
          foundVal = sRows[s][1];
          break;
        }
      }
      return jsonOut({ ok: true, data: { key: targetKey, value: foundVal } });
    }

    if (action === 'upsertSettings') {
      upsertSettingRows(ss, payload.updates || {});
      if (payload.log) {
        appendActivityLog(ss, actor.email_admin, actor.nama_admin, payload.log.aktivitas, payload.log.data_terkait);
      }
      return jsonOut({ ok: true, data: { message: 'Pengaturan berhasil disimpan.' } });
    }

    if (action === 'seedDemoData') {
      var existingC = readRows(ss, 'PELANGGAN');
      if (existingC.length > 0) {
        return jsonOut({ ok: false, status: 409, error: 'Data contoh hanya dapat dimuat ketika daftar pelanggan masih kosong.' });
      }
      var pSheet = ss.getSheetByName('PELANGGAN');
      pSheet.getRange(2, 1, 4, 13).setValues([
        ['PLG-0001', 'Budi Santoso', textCell('01'), 'Jl. Melati No. 12', textCell('081234567801'), 'Home Lite', 150000, now.tanggal, 'Aktif', 'Pelanggan simulasi awal', now.iso, now.iso, actor.nama_admin],
        ['PLG-0002', 'Siti Rahma', textCell('02'), 'Jl. Kenanga No. 05', textCell('081234567802'), 'Home Lite', 150000, now.tanggal, 'Aktif', 'Pelanggan simulasi awal', now.iso, now.iso, actor.nama_admin],
        ['PLG-0003', 'Andi Pratama', textCell('03'), 'Jl. Mawar No. 08', textCell('081234567803'), 'Home Plus', 200000, now.tanggal, 'Aktif', 'Pelanggan simulasi awal', now.iso, now.iso, actor.nama_admin],
        ['PLG-0004', 'Rina Wijaya', textCell('04'), 'Jl. Anggrek No. 21', textCell('081234567804'), 'Home Lite', 150000, now.tanggal, 'Aktif', 'Pelanggan simulasi awal', now.iso, now.iso, actor.nama_admin]
      ]);
      var paySheet = ss.getSheetByName('PEMBAYARAN');
      paySheet.getRange(2, 1, 3, 15).setValues([
        ['TRX-000001', 'PLG-0001', 'Budi Santoso', textCell('01'), now.bulan, now.tahun, 150000, 150000, now.tanggal, now.waktu, 'Tunai', actor.nama_admin, actor.email_admin, 'Simulasi lunas', now.iso],
        ['TRX-000002', 'PLG-0003', 'Andi Pratama', textCell('03'), now.bulan, now.tahun, 200000, 200000, now.tanggal, now.waktu, 'Transfer Bank', actor.nama_admin, actor.email_admin, 'Simulasi lunas', now.iso],
        ['TRX-000003', 'PLG-0004', 'Rina Wijaya', textCell('04'), now.bulan, now.tahun, 150000, 100000, now.tanggal, now.waktu, 'E-Wallet', actor.nama_admin, actor.email_admin, 'Simulasi pembayaran sebagian', now.iso]
      ]);
      appendActivityLog(ss, actor.email_admin, actor.nama_admin, 'Memuat 4 data simulasi awal pelanggan dan pembayaran', 'PLG-0001 s.d. PLG-0004');
      return jsonOut({ ok: true, data: { message: '4 data simulasi awal berhasil ditambahkan ke Google Spreadsheet.' } });
    }

    if (action === 'createCustomer') {
      var cRows = readRows(ss, 'PELANGGAN');
      var normPort = normalizePort(payload.nomor_port);
      if (payload.status_pelanggan === 'Aktif') {
        for (var ci = 0; ci < cRows.length; ci++) {
          if (cRows[ci][0] && (cRows[ci][8] || 'Aktif') === 'Aktif' && normalizePort(cRows[ci][2]).toLowerCase() === normPort.toLowerCase()) {
            return jsonOut({ ok: false, status: 409, error: 'Nomor Port ' + normPort + ' sudah digunakan oleh pelanggan aktif "' + cRows[ci][1] + '".' });
          }
        }
      }
      var nextCustNum = extractMaxId(cRows.map(function (r) { return r[0]; }), 'PLG-') + 1;
      var idCust = 'PLG-' + padNum(nextCustNum, 4);
      var tglPasang = payload.tanggal_pemasangan || now.tanggal;
      ss.getSheetByName('PELANGGAN').appendRow([
        idCust, safeCell(payload.nama_pelanggan), textCell(normPort), safeCell(payload.alamat),
        textCell(payload.nomor_whatsapp), safeCell(payload.paket_wifi), Math.round(Number(payload.biaya_bulanan) || 0),
        tglPasang, payload.status_pelanggan, safeCell(payload.catatan), now.iso, now.iso, safeCell(actor.nama_admin)
      ]);
      appendActivityLog(ss, actor.email_admin, actor.nama_admin, 'Menambahkan pelanggan baru', idCust + ' · ' + payload.nama_pelanggan + ' (Port ' + normPort + ')');
      return jsonOut({
        ok: true,
        data: {
          id_pelanggan: idCust,
          nama_pelanggan: payload.nama_pelanggan,
          nomor_port: normPort,
          message: 'Pelanggan ' + payload.nama_pelanggan + ' berhasil ditambahkan.'
        }
      });
    }

    if (action === 'updateCustomer') {
      var uRows = readRows(ss, 'PELANGGAN');
      var uIdx = -1;
      for (var ui = 0; ui < uRows.length; ui++) {
        if (uRows[ui][0] === payload.id_pelanggan) { uIdx = ui; break; }
      }
      if (uIdx < 0) return jsonOut({ ok: false, status: 404, error: 'Data pelanggan tidak ditemukan.' });
      var uPort = normalizePort(payload.nomor_port);
      if (payload.status_pelanggan === 'Aktif') {
        for (var uk = 0; uk < uRows.length; uk++) {
          if (uRows[uk][0] && uRows[uk][0] !== payload.id_pelanggan && (uRows[uk][8] || 'Aktif') === 'Aktif' && normalizePort(uRows[uk][2]).toLowerCase() === uPort.toLowerCase()) {
            return jsonOut({ ok: false, status: 409, error: 'Nomor Port ' + uPort + ' sudah digunakan oleh pelanggan aktif "' + uRows[uk][1] + '".' });
          }
        }
      }
      var oldC = uRows[uIdx];
      ss.getSheetByName('PELANGGAN').getRange(uIdx + 2, 1, 1, 13).setValues([[
        payload.id_pelanggan, safeCell(payload.nama_pelanggan), textCell(uPort), safeCell(payload.alamat),
        textCell(payload.nomor_whatsapp), safeCell(payload.paket_wifi), Math.round(Number(payload.biaya_bulanan) || 0),
        payload.tanggal_pemasangan || oldC[7] || now.tanggal, payload.status_pelanggan, safeCell(payload.catatan),
        oldC[10] || now.iso, now.iso, oldC[12] || actor.nama_admin
      ]]);
      appendActivityLog(ss, actor.email_admin, actor.nama_admin, 'Memperbarui data pelanggan', payload.id_pelanggan + ' · ' + payload.nama_pelanggan + ' (Port ' + uPort + ')');
      return jsonOut({ ok: true, data: { message: 'Data pelanggan berhasil diperbarui.' } });
    }

    if (action === 'toggleCustomerStatus') {
      var stRows = readRows(ss, 'PELANGGAN');
      var stIdx = -1;
      for (var si = 0; si < stRows.length; si++) {
        if (stRows[si][0] === payload.id_pelanggan) { stIdx = si; break; }
      }
      if (stIdx < 0) return jsonOut({ ok: false, status: 404, error: 'Data pelanggan tidak ditemukan.' });
      var targetC = stRows[stIdx];
      var tPort = normalizePort(targetC[2]);
      if (payload.status_pelanggan === 'Aktif') {
        for (var sk = 0; sk < stRows.length; sk++) {
          if (stRows[sk][0] && stRows[sk][0] !== payload.id_pelanggan && (stRows[sk][8] || 'Aktif') === 'Aktif' && normalizePort(stRows[sk][2]).toLowerCase() === tPort.toLowerCase()) {
            return jsonOut({ ok: false, status: 409, error: 'Tidak dapat mengaktifkan kembali: Nomor Port ' + tPort + ' sedang dipakai pelanggan aktif "' + stRows[sk][1] + '".' });
          }
        }
      }
      var sSheet = ss.getSheetByName('PELANGGAN');
      sSheet.getRange(stIdx + 2, 9).setValue(payload.status_pelanggan);
      sSheet.getRange(stIdx + 2, 12).setValue(now.iso);
      appendActivityLog(ss, actor.email_admin, actor.nama_admin, payload.status_pelanggan === 'Aktif' ? 'Mengaktifkan pelanggan' : 'Menonaktifkan pelanggan', payload.id_pelanggan + ' · ' + targetC[1]);
      return jsonOut({ ok: true, data: { message: payload.status_pelanggan === 'Aktif' ? 'Pelanggan berhasil diaktifkan kembali.' : 'Pelanggan berhasil dinonaktifkan.' } });
    }

    if (action === 'deleteCustomer') {
      var dRows = readRows(ss, 'PELANGGAN');
      var dPay = readRows(ss, 'PEMBAYARAN');
      var dIdx = -1;
      for (var di = 0; di < dRows.length; di++) {
        if (dRows[di][0] === payload.id_pelanggan) { dIdx = di; break; }
      }
      if (dIdx < 0) return jsonOut({ ok: false, status: 404, error: 'Data pelanggan tidak ditemukan.' });
      for (var dp = 0; dp < dPay.length; dp++) {
        if (dPay[dp][1] === payload.id_pelanggan) {
          return jsonOut({ ok: false, status: 409, error: 'Pelanggan memiliki riwayat pembayaran. Gunakan fitur Nonaktifkan Pelanggan.' });
        }
      }
      var dName = dRows[dIdx][1];
      ss.getSheetByName('PELANGGAN').deleteRow(dIdx + 2);
      appendActivityLog(ss, actor.email_admin, actor.nama_admin, 'Menghapus pelanggan (tanpa riwayat bayar)', payload.id_pelanggan + ' · ' + dName);
      return jsonOut({ ok: true, data: { message: 'Pelanggan berhasil dihapus dari database.' } });
    }

    if (action === 'createPayment') {
      var pcRows = readRows(ss, 'PELANGGAN');
      var ppRows = readRows(ss, 'PEMBAYARAN');
      var cust = null;
      for (var pi = 0; pi < pcRows.length; pi++) {
        if (pcRows[pi][0] === payload.id_pelanggan) { cust = pcRows[pi]; break; }
      }
      if (!cust) return jsonOut({ ok: false, status: 404, error: 'Data pelanggan tidak ditemukan.' });
      var existingPaid = 0;
      for (var pj = 0; pj < ppRows.length; pj++) {
        if (ppRows[pj][1] === payload.id_pelanggan && Number(ppRows[pj][4]) === Number(payload.periode_bulan) && Number(ppRows[pj][5]) === Number(payload.periode_tahun)) {
          existingPaid += Number(String(ppRows[pj][7]).replace(/[^\d.-]/g, '')) || 0;
        }
      }
      if (existingPaid >= Number(payload.nominal_tagihan) && !payload.confirmExtra) {
        return jsonOut({ ok: false, status: 409, error: 'Pelanggan "' + cust[1] + '" sudah LUNAS untuk periode tersebut. Konfirmasi diperlukan untuk pembayaran tambahan.' });
      }
      var nextTrx = extractMaxId(ppRows.map(function (r) { return r[0]; }), 'TRX-') + 1;
      var idTrx = 'TRX-' + padNum(nextTrx, 6);
      var custPort = normalizePort(cust[2]);
      var nomTag = Math.round(Number(payload.nominal_tagihan) || 0);
      var nomPay = Math.round(Number(payload.nominal_pembayaran) || 0);
      ss.getSheetByName('PEMBAYARAN').appendRow([
        idTrx, payload.id_pelanggan, safeCell(cust[1]), textCell(custPort),
        Number(payload.periode_bulan), Number(payload.periode_tahun),
        nomTag, nomPay, now.tanggal, now.waktu, payload.metode_pembayaran,
        safeCell(actor.nama_admin), safeCell(actor.email_admin), safeCell(payload.catatan), now.iso
      ]);
      appendActivityLog(ss, actor.email_admin, actor.nama_admin, 'Mencatat pembayaran tagihan', idTrx + ' · ' + cust[1] + ' · Rp' + nomPay.toLocaleString('id-ID'));
      return jsonOut({
        ok: true,
        data: {
          data: {
            id_transaksi: idTrx,
            id_pelanggan: payload.id_pelanggan,
            nama_pelanggan: cust[1],
            nomor_port: custPort,
            periode_bulan: Number(payload.periode_bulan),
            periode_tahun: Number(payload.periode_tahun),
            nominal_tagihan: nomTag,
            nominal_pembayaran: nomPay,
            tanggal_pembayaran: now.tanggal,
            waktu_pembayaran: now.waktu,
            metode_pembayaran: payload.metode_pembayaran,
            nama_penerima: actor.nama_admin,
            email_penerima: actor.email_admin,
            catatan: payload.catatan || '',
            created_at: now.iso
          },
          totalPaidPeriod: existingPaid + nomPay,
          message: 'Pembayaran berhasil disimpan.'
        }
      });
    }

    if (action === 'correctPayment') {
      var krRows = readRows(ss, 'PEMBAYARAN');
      var krIdx = -1;
      for (var ki = 0; ki < krRows.length; ki++) {
        if (krRows[ki][0] === payload.id_transaksi) { krIdx = ki; break; }
      }
      if (krIdx < 0) return jsonOut({ ok: false, status: 404, error: 'Transaksi tidak ditemukan.' });
      var oldK = krRows[krIdx];
      var oldNom = Number(String(oldK[7]).replace(/[^\d.-]/g, '')) || 0;
      var newNom = Math.round(Number(payload.nominal_pembayaran) || 0);
      var noteK = '[Koreksi ' + now.tanggal + ' oleh ' + actor.nama_admin + ': ' + payload.alasan_koreksi + ']';
      var finalNote = payload.catatan ? payload.catatan + ' ' + noteK : noteK;
      var paySh = ss.getSheetByName('PEMBAYARAN');
      paySh.getRange(krIdx + 2, 8).setValue(newNom);
      paySh.getRange(krIdx + 2, 11).setValue(payload.metode_pembayaran);
      paySh.getRange(krIdx + 2, 14).setValue(safeCell(finalNote));
      appendActivityLog(ss, actor.email_admin, actor.nama_admin, 'Koreksi transaksi pembayaran', payload.id_transaksi + ' | Rp' + oldNom + ' -> Rp' + newNom + ' | Alasan: ' + payload.alasan_koreksi);
      return jsonOut({ ok: true, data: { message: 'Koreksi transaksi berhasil disimpan dan tercatat dalam log aktivitas.' } });
    }

    if (action === 'createAdmin') {
      var aRows = readRows(ss, 'ADMIN');
      var newEmail = String(payload.email_admin || '').toLowerCase().trim();
      for (var ai = 0; ai < aRows.length; ai++) {
        if (String(aRows[ai][2] || '').toLowerCase().trim() === newEmail) {
          return jsonOut({ ok: false, status: 409, error: 'Email ' + newEmail + ' sudah terdaftar sebagai admin.' });
        }
      }
      var nextAdm = extractMaxId(aRows.map(function (r) { return r[0]; }), 'ADM-') + 1;
      var idAdm = 'ADM-' + padNum(nextAdm, 3);
      ss.getSheetByName('ADMIN').appendRow([
        idAdm, safeCell(payload.nama_admin), safeCell(newEmail), payload.status_admin || 'Aktif', now.iso, safeCell(actor.nama_admin)
      ]);
      appendActivityLog(ss, actor.email_admin, actor.nama_admin, 'Menambahkan admin baru', idAdm + ' · ' + payload.nama_admin + ' (' + newEmail + ')');
      return jsonOut({ ok: true, data: { message: 'Admin ' + payload.nama_admin + ' berhasil ditambahkan.' } });
    }

    if (action === 'toggleAdminStatus') {
      var taRows = readRows(ss, 'ADMIN');
      var taIdx = -1;
      var activeCount = 0;
      for (var ti = 0; ti < taRows.length; ti++) {
        if ((taRows[ti][3] || 'Aktif') === 'Aktif') activeCount++;
        if (taRows[ti][0] === payload.id_admin) taIdx = ti;
      }
      if (taIdx < 0) return jsonOut({ ok: false, status: 404, error: 'Data admin tidak ditemukan.' });
      if (payload.status_admin === 'Nonaktif' && (taRows[taIdx][3] || 'Aktif') === 'Aktif' && activeCount <= 1) {
        return jsonOut({ ok: false, status: 409, error: 'Admin terakhir yang aktif tidak dapat dinonaktifkan.' });
      }
      ss.getSheetByName('ADMIN').getRange(taIdx + 2, 4).setValue(payload.status_admin);
      appendActivityLog(ss, actor.email_admin, actor.nama_admin, payload.status_admin === 'Aktif' ? 'Mengaktifkan admin' : 'Menonaktifkan admin', payload.id_admin + ' · ' + taRows[taIdx][1]);
      return jsonOut({ ok: true, data: { message: payload.status_admin === 'Aktif' ? 'Status admin diaktifkan kembali.' : 'Admin berhasil dinonaktifkan.' } });
    }

    if (action === 'createPaket') {
      var pkRows = readRows(ss, 'PAKET_WIFI');
      var nextPk = extractMaxId(pkRows.map(function (r) { return r[0]; }), 'PKT-') + 1;
      var idPk = 'PKT-' + padNum(nextPk, 3);
      ss.getSheetByName('PAKET_WIFI').appendRow([
        idPk, safeCell(payload.nama_paket), safeCell(payload.kecepatan), Math.round(Number(payload.harga_bulanan) || 0), payload.status_paket || 'Aktif'
      ]);
      appendActivityLog(ss, actor.email_admin, actor.nama_admin, 'Menambahkan paket WiFi', idPk + ' · ' + payload.nama_paket);
      return jsonOut({ ok: true, data: { message: 'Paket WiFi berhasil ditambahkan.' } });
    }

    if (action === 'updatePaket') {
      var upkRows = readRows(ss, 'PAKET_WIFI');
      var upkIdx = -1;
      for (var upi = 0; upi < upkRows.length; upi++) {
        if (upkRows[upi][0] === payload.id_paket) { upkIdx = upi; break; }
      }
      if (upkIdx < 0) return jsonOut({ ok: false, status: 404, error: 'Paket WiFi tidak ditemukan.' });
      ss.getSheetByName('PAKET_WIFI').getRange(upkIdx + 2, 1, 1, 5).setValues([[
        payload.id_paket, safeCell(payload.nama_paket), safeCell(payload.kecepatan), Math.round(Number(payload.harga_bulanan) || 0), payload.status_paket || 'Aktif'
      ]]);
      appendActivityLog(ss, actor.email_admin, actor.nama_admin, 'Memperbarui paket WiFi', payload.id_paket + ' · ' + payload.nama_paket);
      return jsonOut({ ok: true, data: { message: 'Paket WiFi berhasil diperbarui.' } });
    }

    return jsonOut({ ok: false, status: 400, error: 'Aksi tidak dikenal: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, status: 500, error: err && err.message ? err.message : 'Kesalahan di Apps Script.' });
  } finally {
    if (acquired) lock.releaseLock();
  }
}
