/**
 * renyah.id — backend Google Apps Script untuk Produk_HPP
 * ---------------------------------------------------------------------------
 * Cara deploy:
 * 1. Buat spreadsheet, lalu buka Extensions → Apps Script.
 * 2. Tempel file ini sebagai Code.gs dan simpan.
 * 3. Deploy → New deployment → Web app.
 * 4. Execute as: Me · Who has access: Anyone.
 * 5. Salin URL Web App (berakhiran /exec) ke API_URL di admin/admin.js.
 *
 * Sheet bernama Produk_HPP akan dibuat otomatis jika belum ada.
 * GET  : mengembalikan array JSON seluruh produk.
 * POST : menyimpan/memperbarui produk, atau menghapus dengan action "delete".
 */

var SHEET_NAME = 'Produk_HPP';
var SPREADSHEET_ID = ''; // Opsional: isi ID jika script berdiri sendiri (bukan container-bound).

var HEADERS = [
  'Timestamp',
  'Nama Produk',
  'Berat Stok (g)',
  'Harga Stok',
  'Modal/kg',
  'Plastik',
  'Stiker',
  'Gramasi Jual',
  'HPP/pcs',
  'Harga Jual',
  'Laba/pcs',
  'Margin (%)',
  'Est. Hasil (pcs)',
  'Est. Laba Stok'
];

function doGet(e) {
  try {
    var sheet = getSheet();
    return jsonOutput(readProducts(sheet));
  } catch (error) {
    return jsonOutput({ ok: false, message: error.message });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;

  try {
    lock.waitLock(15000);
    locked = true;

    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('Body permintaan kosong.');
    }

    var payload = JSON.parse(e.postData.contents);
    var action = String(payload.action || 'save').toLowerCase();
    var sheet = getSheet();

    if (action === 'delete') {
      return deleteProduct(sheet, payload);
    }

    if (action !== 'save') {
      throw new Error('Action tidak dikenali.');
    }

    return saveProduct(sheet, payload);
  } catch (error) {
    return jsonOutput({ ok: false, message: error.message });
  } finally {
    if (locked) lock.releaseLock();
  }
}

function saveProduct(sheet, payload) {
  var namaProduk = String(payload.namaProduk || '').trim();
  var originalName = String(payload.originalName || '').trim();
  var beratStok = toNumber(payload.beratStok);
  var hargaStok = toNumber(payload.hargaStok);
  var plastik = toNumber(payload.plastik);
  var stiker = toNumber(payload.stiker);
  var gramasi = toNumber(payload.gramasi);
  var hargaJual = toNumber(payload.hargaJual);

  if (!namaProduk) throw new Error('Nama produk wajib diisi.');
  if (beratStok <= 0) throw new Error('Berat stok harus lebih dari 0 gram.');
  if (hargaStok <= 0) throw new Error('Harga stok harus lebih dari 0.');
  if (gramasi <= 0) throw new Error('Gramasi jual harus lebih dari 0 gram.');
  if (hargaJual <= 0) throw new Error('Harga jual harus lebih dari 0.');
  if (plastik < 0 || stiker < 0) throw new Error('Harga kemasan tidak boleh negatif.');
  if (gramasi > beratStok) throw new Error('Gramasi jual tidak boleh melebihi berat stok.');

  var targetRow = originalName
    ? findRowByName(sheet, originalName)
    : findRowByName(sheet, namaProduk);
  var sameNameRow = findRowByName(sheet, namaProduk);

  if (originalName && targetRow > 0 && sameNameRow > 0 && targetRow !== sameNameRow) {
    throw new Error('Nama produk sudah dipakai baris lain.');
  }

  var modalPerKg = (hargaStok * 1000) / beratStok;
  var modalPerGram = hargaStok / beratStok;
  var hpp = (modalPerGram * gramasi) + plastik + stiker;
  var laba = hargaJual - hpp;
  var margin = hargaJual > 0 ? (laba / hargaJual) * 100 : 0;
  var estPcs = Math.floor((beratStok / gramasi) + 0.000000001);
  var estLabaStok = estPcs * laba;
  var timestamp = formatTimestamp(new Date());

  var values = [
    timestamp,
    namaProduk,
    roundNumber(beratStok),
    roundNumber(hargaStok),
    roundNumber(modalPerKg),
    roundNumber(plastik),
    roundNumber(stiker),
    roundNumber(gramasi),
    roundNumber(hpp),
    roundNumber(hargaJual),
    roundNumber(laba),
    roundNumber(margin),
    estPcs,
    roundNumber(estLabaStok)
  ];

  if (targetRow === 0) {
    targetRow = findRowByName(sheet, namaProduk);
  }

  if (targetRow > 0) {
    sheet.getRange(targetRow, 1, 1, HEADERS.length).setValues([values]);
  } else {
    sheet.appendRow(values);
    targetRow = sheet.getLastRow();
  }

  return jsonOutput({
    ok: true,
    action: 'saved',
    data: rowToObject(values),
    row: targetRow
  });
}

function deleteProduct(sheet, payload) {
  var namaProduk = String(payload.namaProduk || '').trim();
  if (!namaProduk) throw new Error('Nama produk wajib diisi.');

  var row = findRowByName(sheet, namaProduk);
  if (row === 0) throw new Error('Produk tidak ditemukan.');

  sheet.deleteRow(row);
  return jsonOutput({ ok: true, action: 'deleted', namaProduk: namaProduk });
}

function getSheet() {
  var spreadsheet = SPREADSHEET_ID
    ? SpreadsheetApp.openById(SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();

  if (!spreadsheet) {
    throw new Error('Spreadsheet tidak ditemukan. Isi SPREADSHEET_ID jika perlu.');
  }

  var sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = spreadsheet.insertSheet(SHEET_NAME);

  ensureHeaders(sheet);
  return sheet;
}

function ensureHeaders(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.getRange(1, 1, 1, HEADERS.length)
      .setFontWeight('bold')
      .setFontColor('#FFFFFF')
      .setBackground('#4A0E1B');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(2, 240);
    return;
  }

  // Baris pertama kosong tetapi ada data di bawahnya: lengkapi header saja.
  var firstRow = sheet.getRange(1, 1, 1, HEADERS.length).getValues()[0];
  var allBlank = firstRow.every(function (value) {
    return String(value).trim() === '';
  });
  if (allBlank) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  }
}

function readProducts(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  var values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  return values
    .filter(function (row) {
      return String(row[1] || '').trim() !== '';
    })
    .map(rowToObject);
}

function findRowByName(sheet, namaProduk) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;

  var target = String(namaProduk || '').trim().toLowerCase();
  if (!target) return 0;

  var names = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
  for (var index = 0; index < names.length; index += 1) {
    if (String(names[index][0] || '').trim().toLowerCase() === target) {
      return index + 2;
    }
  }
  return 0;
}

function rowToObject(row) {
  return {
    timestamp: row[0] instanceof Date ? formatTimestamp(row[0]) : String(row[0] || ''),
    namaProduk: String(row[1] || '').trim(),
    beratStok: toNumber(row[2]),
    hargaStok: toNumber(row[3]),
    modalPerKg: toNumber(row[4]),
    plastik: toNumber(row[5]),
    stiker: toNumber(row[6]),
    gramasi: toNumber(row[7]),
    hpp: toNumber(row[8]),
    hargaJual: toNumber(row[9]),
    laba: toNumber(row[10]),
    margin: toNumber(row[11]),
    estPcs: toNumber(row[12]),
    estLabaStok: toNumber(row[13])
  };
}

function jsonOutput(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function toNumber(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return isFinite(value) ? value : 0;
  var cleaned = String(value).trim();
  if (cleaned.indexOf(',') !== -1) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  }
  var parsed = Number(cleaned);
  return isFinite(parsed) ? parsed : 0;
}

function roundNumber(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function formatTimestamp(date) {
  return Utilities.formatDate(
    date,
    Session.getScriptTimeZone(),
    'yyyy-MM-dd HH:mm:ss'
  );
}
