/* ==========================================================================
   Admin renyah.id — kalkulator HPP & rekap produksi
   --------------------------------------------------------------------------
   Cara deploy Web App Google Apps Script:
   1. Buka spreadsheet → Extensions → Apps Script.
   2. Tempel isi Code.gs, simpan, lalu Deploy → New deployment → Web app.
   3. Execute as: Me · Who has access: Anyone.
   4. Salin URL Web App dan tempel ke konstanta API_URL di bawah.
   ========================================================================== */

// TODO: ganti URL Web App Apps Script
const API_URL = 'https://script.google.com/macros/s/AKfycbwSHHvq9pcpO3wPhvxmUehNMY4r-h1JFsMr8QUEEPxA26ZPWaRsp8Blo6aY_JeXHAxmag/exec';

const ADMIN_PIN = 'renyah'; // PIN ringan sisi browser — ubah sesuai kebutuhan.
const SESSION_KEY = 'renyahAdminAuth';
const CACHE_KEY = 'renyahHppCache_v1';
const SAVE_LABEL = 'Simpan ke Google Sheets';
const UPDATE_LABEL = 'Perbarui di Google Sheets';

const $ = (selector) => document.querySelector(selector);
const el = (id) => document.getElementById(id);

const state = {
  products: [],
  editingOriginal: null,
  dashboardReady: false,
  toastTimer: null,
  pinAttempts: 0,
  recapMode: 'single',
  recapStatusTimer: null,
};

/* ----------------------------- Angka & format ---------------------------- */

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

function formatNumber(value, maxDigits = 2) {
  const safe = Number.isFinite(Number(value)) ? Number(value) : 0;
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: maxDigits,
  }).format(safe);
}

function rupiah(value) {
  const safe = Number.isFinite(Number(value)) ? Number(value) : 0;
  const text = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Math.abs(safe));
  return `${safe < 0 ? '−' : ''}Rp ${text}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

/* ------------------------------- Perhitungan ----------------------------- */

function calculate(data) {
  const beratStok = Math.max(0, Number(data.beratStok) || 0);
  const hargaStok = Math.max(0, Number(data.hargaStok) || 0);
  const plastik = Math.max(0, Number(data.hargaPlastik) || 0);
  const stiker = Math.max(0, Number(data.hargaStiker) || 0);
  const gramasi = Math.max(0, Number(data.gramasi) || 0);
  const hargaJual = Math.max(0, Number(data.hargaJual) || 0);
  const modalAlat = Math.max(0, Number(data.modalAlat) || 0);

  const modalPerKg = beratStok > 0 ? (hargaStok * 1000) / beratStok : 0;
  const modalPerGram = beratStok > 0 ? hargaStok / beratStok : 0;
  const bahanPcs = modalPerGram * gramasi;
  const kemasan = plastik + stiker;
  const hpp = bahanPcs + kemasan;
  const laba = hargaJual - hpp;
  const margin = hargaJual > 0 ? (laba / hargaJual) * 100 : 0;
  const estPcs = gramasi > 0 ? Math.floor((beratStok / gramasi) + 1e-9) : 0;
  const estLabaStok = estPcs * laba;
  const bep = modalAlat > 0 && laba > 0
    ? Math.ceil((modalAlat / laba) - 1e-9)
    : null;

  return {
    modalPerKg,
    modalPerGram,
    bahanPcs,
    kemasan,
    hpp,
    laba,
    margin,
    estPcs,
    estLabaStok,
    bep,
    modalAlat,
  };
}

/* -------------------------------- Layar PIN ------------------------------ */

function sessionGet() {
  try { return sessionStorage.getItem(SESSION_KEY) === '1'; }
  catch { return false; }
}

function sessionSet() {
  try { sessionStorage.setItem(SESSION_KEY, '1'); }
  catch { /* mode privat: sesi tetap berjalan di halaman ini */ }
}

function sessionClear() {
  try { sessionStorage.removeItem(SESSION_KEY); }
  catch { /* abaikan */ }
}

function showLockScreen() {
  document.body.classList.add('locked');
  el('pin-input').value = '';
  el('pin-error').textContent = '';
  el('pin-input').removeAttribute('aria-invalid');
  window.setTimeout(() => el('pin-input').focus(), 30);
}

function unlockScreen() {
  document.body.classList.remove('locked');
  el('pin-input').value = '';
  el('pin-error').textContent = '';
  initDashboard();
}

function handlePinSubmit(event) {
  event.preventDefault();
  const input = el('pin-input');
  const error = el('pin-error');
  const value = input.value.trim();

  if (!value) {
    error.textContent = 'Masukkan PIN terlebih dahulu.';
    input.focus();
    return;
  }

  if (value.toLowerCase() !== ADMIN_PIN.toLowerCase()) {
    state.pinAttempts += 1;
    error.textContent = state.pinAttempts >= 3
      ? 'PIN belum tepat. Muat ulang halaman jika lupa PIN.'
      : 'PIN belum tepat. Coba lagi.';
    input.setAttribute('aria-invalid', 'true');
    input.select();
    return;
  }

  sessionSet();
  unlockScreen();
}

function lockPanel() {
  sessionClear();
  showLockScreen();
}

/* ----------------------------- Cache lokal ------------------------------- */

function cacheRead() {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]');
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw.products) ? raw.products : []);
    return list.map(normalizeRow).filter(Boolean);
  } catch {
    return [];
  }
}

function cacheWrite() {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(state.products));
  } catch {
    /* localStorage penuh atau diblokir — data tetap ada selama sesi */
  }
}

function normalizeRow(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const pick = (...keys) => {
    for (const key of keys) {
      const value = raw[key];
      if (value !== undefined && value !== null && value !== '') return value;
    }
    return '';
  };

  const numeric = (...keys) => {
    const value = pick(...keys);
    const parsed = Number(typeof value === 'string' ? value.replace(',', '.') : value);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const namaProduk = String(pick('namaProduk', 'Nama Produk', 'nama', 'name')).trim();
  if (!namaProduk) return null;

  const data = {
    namaProduk,
    beratStok: numeric('beratStok', 'Berat Stok (g)'),
    hargaStok: numeric('hargaStok', 'Harga Stok'),
    hargaPlastik: numeric('hargaPlastik', 'plastik', 'Plastik'),
    hargaStiker: numeric('hargaStiker', 'stiker', 'Stiker'),
    gramasi: numeric('gramasi', 'Gramasi Jual'),
    hargaJual: numeric('hargaJual', 'Harga Jual'),
    modalAlat: numeric('modalAlat', 'Modal Alat'),
  };

  const result = calculate(data);
  return {
    timestamp: String(pick('timestamp', 'Timestamp') || new Date().toISOString()),
    ...data,
    modalPerKg: round(result.modalPerKg),
    hpp: round(result.hpp),
    laba: round(result.laba),
    margin: round(result.margin),
    estPcs: result.estPcs,
    estLabaStok: round(result.estLabaStok),
  };
}

function applyLocalSave(payload) {
  const saved = normalizeRow(payload);
  if (!saved) return;

  const keys = new Set([saved.namaProduk.toLowerCase()]);
  if (payload.originalName) keys.add(String(payload.originalName).trim().toLowerCase());

  state.products = state.products.filter(
    (product) => !keys.has(product.namaProduk.toLowerCase()),
  );
  state.products.unshift(saved);
  cacheWrite();
  renderTable();
}

/* ------------------------------- Antarmuka ------------------------------- */

function setConnection(stateName, text) {
  const node = el('conn-status');
  node.dataset.state = stateName;
  node.querySelector('.conn-text').textContent = text;
}

function showToast(message) {
  const toast = el('toast');
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => toast.classList.remove('show'), 3400);
}

function showFormMessage(message, tone = 'error') {
  const node = el('form-message');
  node.textContent = message;
  node.classList.toggle('is-success', tone === 'success');
  node.classList.toggle('is-warning', tone === 'warning');
}

function clearInvalidFields() {
  document.querySelectorAll('[aria-invalid="true"]').forEach((field) => {
    field.removeAttribute('aria-invalid');
  });
}

function readForm() {
  const numeric = (id) => {
    const raw = el(id).value.trim().replace(',', '.');
    if (!raw) return 0;
    const value = Number(raw);
    return Number.isFinite(value) ? value : 0;
  };

  return {
    namaProduk: el('nama-produk').value.trim(),
    beratStok: numeric('berat-stok'),
    hargaStok: numeric('harga-stok'),
    hargaPlastik: numeric('harga-plastik'),
    hargaStiker: numeric('harga-stiker'),
    gramasi: numeric('gramasi'),
    hargaJual: numeric('harga-jual'),
    modalAlat: numeric('modal-alat'),
  };
}

function updateSummary() {
  const data = readForm();
  const result = calculate(data);
  const hasCore = Boolean(
    data.namaProduk && data.beratStok > 0 && data.hargaStok > 0
      && data.gramasi > 0 && data.hargaJual > 0,
  );
  const hasProductInput = Boolean(
    data.beratStok > 0 || data.hargaStok > 0
      || data.gramasi > 0 || data.hargaJual > 0,
  );
  const shown = hasProductInput ? result : {
    modalPerKg: 0,
    modalPerGram: 0,
    bahanPcs: 0,
    kemasan: 0,
    hpp: 0,
    laba: 0,
    margin: 0,
    estPcs: 0,
    estLabaStok: 0,
    bep: null,
    modalAlat: result.modalAlat,
  };

  el('summary-product').textContent = data.namaProduk
    ? (data.gramasi > 0 ? `${data.namaProduk} · ${formatNumber(data.gramasi)} g` : data.namaProduk)
    : 'Belum ada produk dipilih';

  el('out-hpp').textContent = rupiah(shown.hpp);
  el('out-hpp-note').textContent = `Bahan ${rupiah(shown.bahanPcs)} + kemasan ${rupiah(shown.kemasan)}`;
  el('out-modal-kg').textContent = rupiah(shown.modalPerKg);
  el('out-modal-gram').textContent = rupiah(shown.modalPerGram);
  el('out-bahan-pcs').textContent = rupiah(shown.bahanPcs);
  el('out-kemasan').textContent = rupiah(shown.kemasan);
  el('out-laba').textContent = rupiah(shown.laba);
  el('out-margin').textContent = `${formatNumber(shown.margin, 1)}%`;
  el('out-pcs').textContent = `${formatNumber(shown.estPcs, 0)} bungkus`;
  el('out-total-laba').textContent = rupiah(shown.estLabaStok);
  el('out-bep').textContent = shown.bep
    ? `${formatNumber(shown.bep, 0)} bungkus`
    : '—';

  el('out-laba').classList.toggle('negative', shown.laba < 0);
  el('out-laba').classList.toggle('neutral', shown.laba === 0);
  el('out-margin').classList.toggle('negative', shown.margin < 0);
  el('out-margin').classList.toggle('neutral', shown.margin === 0);
  el('out-total-laba').classList.toggle('negative', shown.estLabaStok < 0);

  let foot = 'Isi berat stok, harga beli, dan gramasi untuk melihat perhitungan.';
  if (data.gramasi > 0 && data.beratStok > 0 && data.gramasi > data.beratStok) {
    foot = 'Gramasi per bungkus melebihi berat stok. Periksa kembali jumlahnya.';
  } else if (hasCore && result.laba <= 0) {
    foot = 'Harga jual belum menutup HPP. Periksa harga beli atau biaya kemasan.';
  } else if (hasCore && result.modalAlat <= 0) {
    foot = 'Isi modal alat untuk menghitung BEP sealer.';
  } else if (hasCore && result.bep) {
    foot = `BEP alat tercapai setelah ${formatNumber(result.bep, 0)} bungkus. Perhitungan belum termasuk ongkir dan biaya operasional lain.`;
  } else if (hasCore) {
    foot = 'Perhitungan belum termasuk ongkir dan biaya operasional lain.';
  }
  el('summary-foot').textContent = foot;
  updateRecapPreview();
}

function handleFormInput(event) {
  updateSummary();
  showFormMessage('');
  if (event.target.matches('[aria-invalid="true"]')) {
    event.target.removeAttribute('aria-invalid');
  }
}

function fillForm(row) {
  state.editingOriginal = row.namaProduk;
  el('nama-produk').value = row.namaProduk;
  el('berat-stok').value = row.beratStok;
  el('harga-stok').value = row.hargaStok;
  el('harga-plastik').value = row.hargaPlastik;
  el('harga-stiker').value = row.hargaStiker;
  el('gramasi').value = row.gramasi;
  el('harga-jual').value = row.hargaJual;
  el('modal-alat').value = row.modalAlat > 0
    ? row.modalAlat
    : (el('modal-alat').value || '132000');

  el('save-btn').textContent = UPDATE_LABEL;
  el('cancel-edit-btn').hidden = false;
  clearInvalidFields();
  showFormMessage('');
  updateSummary();

  $('.form-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  window.setTimeout(() => el('nama-produk').focus({ preventScroll: true }), 280);
}

function resetForm(options = {}) {
  el('hpp-form').reset();
  state.editingOriginal = null;
  el('save-btn').textContent = SAVE_LABEL;
  el('cancel-edit-btn').hidden = true;
  clearInvalidFields();
  if (!options.keepMessage) showFormMessage('');
  updateSummary();
}

function validateForm(data) {
  const errors = [];
  const add = (id, message) => errors.push({ id, message });

  if (!data.namaProduk) add('nama-produk', 'Nama produk wajib diisi.');
  if (!el('berat-stok').value.trim() || data.beratStok <= 0) {
    add('berat-stok', 'Berat stok harus lebih dari 0 gram.');
  }
  if (!el('harga-stok').value.trim() || data.hargaStok <= 0) {
    add('harga-stok', 'Harga beli stok harus lebih dari 0.');
  }
  if (!el('gramasi').value.trim() || data.gramasi <= 0) {
    add('gramasi', 'Gramasi per bungkus harus lebih dari 0 gram.');
  }
  if (!el('harga-jual').value.trim() || data.hargaJual <= 0) {
    add('harga-jual', 'Harga jual per bungkus harus lebih dari 0.');
  }
  if (data.hargaPlastik < 0) add('harga-plastik', 'Harga plastik tidak boleh negatif.');
  if (data.hargaStiker < 0) add('harga-stiker', 'Harga stiker tidak boleh negatif.');
  if (data.modalAlat < 0) add('modal-alat', 'Modal alat tidak boleh negatif.');
  if (data.gramasi > 0 && data.beratStok > 0 && data.gramasi > data.beratStok) {
    add('gramasi', 'Gramasi per bungkus tidak boleh melebihi berat stok.');
  }

  clearInvalidFields();
  errors.forEach(({ id }) => el(id).setAttribute('aria-invalid', 'true'));
  if (errors.length) el(errors[0].id).focus();
  return errors;
}

/* -------------------------------- Tabel ---------------------------------- */

function renderTable() {
  const body = el('product-body');
  el('product-count').textContent = state.products.length;

  if (!state.products.length) {
    body.innerHTML = `
      <tr class="empty-row">
        <td colspan="9" class="empty-cell">
          <div class="empty-state">
            <strong>Belum ada data produk.</strong>
            <span>Isi form di atas untuk mulai menghitung &amp; menyimpan ke Google Sheets.</span>
          </div>
        </td>
      </tr>`;
    updateRecapPreview();
    return;
  }

  body.innerHTML = state.products.map((row, index) => {
    const marginClass = row.margin >= 20 ? 'margin-safe' : (row.margin < 0 ? 'margin-thin' : '');
    const profitClass = row.laba > 0 ? 'profit-safe' : (row.laba < 0 ? 'profit-thin' : '');
    return `
      <tr>
        <td class="product-cell">
          <strong>${escapeHtml(row.namaProduk)}</strong>
          <small>Stok ${formatNumber(row.beratStok)} g · ${rupiah(row.hargaStok)}</small>
        </td>
        <td class="num" data-label="Gramasi">${formatNumber(row.gramasi)} g</td>
        <td class="num" data-label="Modal/kg">${rupiah(row.modalPerKg)}</td>
        <td class="num" data-label="HPP/pcs">${rupiah(row.hpp)}</td>
        <td class="num" data-label="Harga jual">${rupiah(row.hargaJual)}</td>
        <td class="num ${profitClass}" data-label="Laba/pcs">${rupiah(row.laba)}</td>
        <td class="num ${marginClass}" data-label="Margin">${formatNumber(row.margin, 1)}%</td>
        <td class="num" data-label="Bungkus/stok">${formatNumber(row.estPcs, 0)}</td>
        <td class="actions-col">
          <div class="row-actions">
            <button type="button" class="row-btn" data-action="edit" data-index="${index}">Edit</button>
            <button type="button" class="row-btn danger" data-action="delete" data-index="${index}">Hapus</button>
          </div>
        </td>
      </tr>`;
  }).join('');
  updateRecapPreview();
}

/* --------------------------------- API ----------------------------------- */

function apiReady() {
  return Boolean(API_URL && /^https?:\/\//.test(API_URL.trim()));
}

async function apiGet() {
  const separator = API_URL.includes('?') ? '&' : '?';
  const response = await fetch(`${API_URL}${separator}t=${Date.now()}`, {
    method: 'GET',
    cache: 'no-store',
    redirect: 'follow',
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('Respons Google Sheets tidak valid.');
  }

  if (payload && payload.ok === false) {
    throw new Error(payload.message || 'Google Sheets menolak permintaan.');
  }

  const list = Array.isArray(payload)
    ? payload
    : (Array.isArray(payload?.data) ? payload.data : []);
  if (!Array.isArray(list)) throw new Error('Format data tidak dikenali.');

  return list.map(normalizeRow).filter(Boolean);
}

async function apiPost(payload) {
  const response = await fetch(API_URL, {
    method: 'POST',
    // text/plain menghindari preflight CORS pada Web App Apps Script.
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  let result;
  try {
    result = JSON.parse(text);
  } catch {
    throw new Error('Respons Google Sheets tidak valid.');
  }
  if (result && result.ok === false) {
    throw new Error(result.message || 'Google Sheets menolak permintaan.');
  }
  return result || { ok: true };
}

async function loadFromSheets(options = {}) {
  if (!apiReady()) {
    setConnection('local', 'Mode lokal');
    if (options.manual) showToast('API_URL belum diisi. Data hanya tersimpan di perangkat.');
    return;
  }

  const refreshBtn = el('refresh-btn');
  setConnection('loading', 'Memuat data');
  refreshBtn.disabled = true;
  refreshBtn.textContent = 'Memuat…';

  try {
    const list = await apiGet();
    state.products = list;
    cacheWrite();
    renderTable();
    setConnection('online', 'Sheets terhubung');
    if (options.manual) showToast(`${list.length} produk dimuat dari Google Sheets.`);
  } catch {
    setConnection('offline', 'Offline · cache lokal');
    if (options.manual || !state.products.length) {
      showToast('Gagal memuat Google Sheets. Menampilkan cache terakhir.');
    }
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = 'Muat ulang';
  }
}

/* ------------------------------ Simpan data ------------------------------- */

function buildPayload() {
  const data = readForm();
  const result = calculate(data);
  return {
    action: 'save',
    originalName: state.editingOriginal || '',
    timestamp: new Date().toISOString(),
    namaProduk: data.namaProduk,
    beratStok: data.beratStok,
    hargaStok: data.hargaStok,
    plastik: data.hargaPlastik,
    stiker: data.hargaStiker,
    gramasi: data.gramasi,
    hargaJual: data.hargaJual,
    modalAlat: data.modalAlat,
    modalPerKg: round(result.modalPerKg),
    hpp: round(result.hpp),
    laba: round(result.laba),
    margin: round(result.margin),
    estPcs: result.estPcs,
    estLabaStok: round(result.estLabaStok),
  };
}

async function handleSave(event) {
  event.preventDefault();
  const data = readForm();
  const errors = validateForm(data);

  if (errors.length) {
    showFormMessage(errors[0].message);
    return;
  }

  const payload = buildPayload();
  const duplicate = state.products.find((product) => {
    const sameName = product.namaProduk.toLowerCase() === data.namaProduk.toLowerCase();
    const isEditingThisRow = state.editingOriginal
      && product.namaProduk.toLowerCase() === state.editingOriginal.toLowerCase();
    return sameName && !isEditingThisRow;
  });

  if (duplicate) {
    el('nama-produk').setAttribute('aria-invalid', 'true');
    el('nama-produk').focus();
    showFormMessage('Nama produk sudah ada. Gunakan tombol Edit untuk memperbaruinya.');
    return;
  }

  const saveBtn = el('save-btn');
  saveBtn.disabled = true;
  saveBtn.textContent = 'Menyimpan…';
  showFormMessage('');

  if (!apiReady()) {
    applyLocalSave(payload);
    setConnection('local', 'Mode lokal');
    resetForm({ keepMessage: true });
    showFormMessage('Data tersimpan di perangkat. Isi API_URL agar masuk ke Google Sheets.', 'warning');
    showToast('Tersimpan di cache lokal.');
    saveBtn.disabled = false;
    saveBtn.textContent = SAVE_LABEL;
    return;
  }

  try {
    const result = await apiPost(payload);
    const savedRow = result && result.data
      ? { ...result.data, originalName: payload.originalName, modalAlat: payload.modalAlat }
      : payload;
    applyLocalSave(savedRow);
    setConnection('online', 'Sheets terhubung');
    resetForm({ keepMessage: true });
    showFormMessage('Data berhasil disimpan ke Google Sheets.', 'success');
    showToast('Data tersimpan ke Google Sheets.');
  } catch (error) {
    setConnection('offline', 'Offline · cache lokal');
    showFormMessage(`Gagal menyimpan ke Google Sheets: ${error.message}`, 'error');
    showToast('Gagal menyimpan. Periksa API_URL dan koneksi internet.');
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = state.editingOriginal ? UPDATE_LABEL : SAVE_LABEL;
  }
}

async function handleDelete(row, button) {
  const message = `Hapus "${row.namaProduk}"? Data akan dihapus dari daftar${apiReady() ? ' dan Google Sheets' : ''}.`;
  if (!window.confirm(message)) return;

  if (!apiReady()) {
    state.products = state.products.filter(
      (product) => product.namaProduk.toLowerCase() !== row.namaProduk.toLowerCase(),
    );
    cacheWrite();
    renderTable();
    if (state.editingOriginal === row.namaProduk) resetForm();
    showToast(`${row.namaProduk} dihapus dari cache lokal.`);
    return;
  }

  button.disabled = true;
  try {
    await apiPost({ action: 'delete', namaProduk: row.namaProduk });
    state.products = state.products.filter(
      (product) => product.namaProduk.toLowerCase() !== row.namaProduk.toLowerCase(),
    );
    cacheWrite();
    renderTable();
    if (state.editingOriginal === row.namaProduk) resetForm();
    setConnection('online', 'Sheets terhubung');
    showToast(`${row.namaProduk} dihapus.`);
  } catch (error) {
    setConnection('offline', 'Offline · cache lokal');
    showToast(`Gagal menghapus: ${error.message}`);
    button.disabled = false;
  }
}

/* ------------------------------ Salin katalog ----------------------------- */

function copyToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  return new Promise((resolve, reject) => {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      const ok = document.execCommand('copy');
      textarea.remove();
      if (ok) resolve();
      else reject(new Error('clipboard tidak tersedia'));
    } catch (error) {
      textarea.remove();
      reject(error);
    }
  });
}

async function copyCatalog() {
  if (!state.products.length) {
    showToast('Belum ada produk untuk disalin.');
    return;
  }

  const catalog = state.products.map((row) => ({
    nama: row.namaProduk,
    gramasi: round(row.gramasi),
    hargaJual: round(row.hargaJual),
    modalPerKg: round(row.modalPerKg),
    hpp: round(row.hpp),
    laba: round(row.laba),
    margin: round(row.margin, 1),
  }));

  const button = el('copy-json-btn');
  const label = button.textContent;
  try {
    await copyToClipboard(JSON.stringify(catalog, null, 2));
    button.textContent = 'JSON tersalin';
    showToast(`${catalog.length} produk disalin sebagai JSON katalog.`);
    window.setTimeout(() => { button.textContent = label; }, 1800);
  } catch {
    showToast('Gagal menyalin. Browser menolak akses clipboard.');
  }
}

/* ------------------------------ Rekap teks ------------------------------- */

function getCurrentItem() {
  const data = readForm();
  if (
    !data.namaProduk
    || data.beratStok <= 0
    || data.hargaStok <= 0
    || data.gramasi <= 0
    || data.hargaJual <= 0
    || data.gramasi > data.beratStok
    || data.hargaPlastik < 0
    || data.hargaStiker < 0
  ) return null;

  const result = calculate(data);
  return {
    ...data,
    modalPerKg: round(result.modalPerKg),
    hpp: round(result.hpp),
    laba: round(result.laba),
    margin: round(result.margin),
    estPcs: result.estPcs,
    estLabaStok: round(result.estLabaStok),
  };
}

function formatRekapTeks(items, { mode = 'single', selectedItem = null, sealerCost = 0 } = {}) {
  const cost = Math.max(0, Number(sealerCost) || 0);
  const list = Array.isArray(items) ? items : [];

  if (mode === 'all') {
    if (!list.length) return '';

    const totalModalStok = list.reduce((sum, item) => sum + (Number(item.hargaStok) || 0), 0);
    const totalLabaStok = list.reduce((sum, item) => sum + (Number(item.estLabaStok) || 0), 0);
    const totalPacks = list.reduce((sum, item) => sum + (Number(item.estPcs) || 0), 0);
    const avgLaba = totalPacks > 0 ? totalLabaStok / totalPacks : 0;
    const bep = cost > 0 && avgLaba > 0
      ? Math.ceil((cost / avgLaba) - 1e-9)
      : null;

    const lines = [
      'REKAP HPP - renyah.id',
      '',
      'Ringkasan',
      `- Jumlah SKU: ${list.length}`,
      `- Total modal stok: ${rupiah(totalModalStok)}`,
      `- Estimasi total laba stok: ${rupiah(totalLabaStok)}`,
    ];

    if (cost > 0) {
      lines.push(bep
        ? `- BEP sealer: ${formatNumber(bep, 0)} bungkus (modal ${rupiah(cost)}, rata-rata laba seluruh SKU)`
        : `- BEP sealer: belum dapat dihitung (modal ${rupiah(cost)})`);
    }

    lines.push('', 'Rincian produk:');
    list.forEach((item, index) => {
      lines.push(`${index + 1}. ${item.namaProduk}`);
      lines.push(`   Stok ${formatNumber(item.beratStok)} g · beli ${rupiah(item.hargaStok)}`);
      lines.push(`   ${formatNumber(item.gramasi)} g · HPP ${rupiah(item.hpp)} · jual ${rupiah(item.hargaJual)}`);
      lines.push(`   Laba ${rupiah(item.laba)} (${formatNumber(item.margin, 1)}%) · ${formatNumber(item.estPcs, 0)} bungkus · laba stok ${rupiah(item.estLabaStok)}`);
      if (index < list.length - 1) lines.push('');
    });

    return lines.join('\n');
  }

  if (!selectedItem) return '';

  const item = selectedItem;
  const lines = [
    'REKAP HPP - renyah.id',
    '',
    `Produk: ${item.namaProduk}`,
    `Stok: ${formatNumber(item.beratStok)} g · beli ${rupiah(item.hargaStok)}`,
    `Gramasi: ${formatNumber(item.gramasi)} g / bungkus`,
    `HPP/pcs: ${rupiah(item.hpp)}`,
    `Harga jual: ${rupiah(item.hargaJual)}`,
    `Laba/pcs: ${rupiah(item.laba)} (${formatNumber(item.margin, 1)}%)`,
    `Estimasi hasil: ${formatNumber(item.estPcs, 0)} bungkus`,
    `Laba stok: ${rupiah(item.estLabaStok)}`,
  ];

  if (cost > 0) {
    const laba = Number(item.laba) || 0;
    lines.push(laba > 0
      ? `BEP sealer: ${formatNumber(Math.ceil((cost / laba) - 1e-9), 0)} bungkus (modal ${rupiah(cost)})`
      : `BEP sealer: belum dapat dihitung (laba/pcs ≤ 0)`);
  }

  return lines.join('\n');
}

function showRecapStatus(message, tone = '') {
  const node = el('recap-status');
  node.textContent = message;
  node.classList.toggle('is-error', tone === 'error');
  window.clearTimeout(state.recapStatusTimer);
  if (message) {
    state.recapStatusTimer = window.setTimeout(() => {
      node.textContent = '';
      node.classList.remove('is-error');
    }, 3800);
  }
}

function updateRecapPreview() {
  const mode = state.recapMode;
  const selectedItem = getCurrentItem();
  const text = formatRekapTeks(state.products, {
    mode,
    selectedItem,
    sealerCost: readForm().modalAlat,
  });
  const preview = el('recap-preview');
  const copyBtn = el('copy-recap-btn');

  if (!text) {
    preview.classList.add('is-empty');
    preview.textContent = mode === 'all'
      ? 'Belum ada produk di tabel. Simpan produk terlebih dahulu.'
      : 'Lengkapi form atau klik Edit pada produk untuk membuat rekap per produk.';
    copyBtn.disabled = true;
    return;
  }

  preview.classList.remove('is-empty');
  const limit = 360;
  preview.textContent = text.length > limit
    ? `${text.slice(0, limit).trimEnd()}\n…`
    : text;
  copyBtn.disabled = false;
}

function setRecapMode(mode) {
  state.recapMode = mode === 'all' ? 'all' : 'single';
  document.querySelectorAll('[data-recap-mode]').forEach((button) => {
    const active = button.dataset.recapMode === state.recapMode;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  showRecapStatus('');
  updateRecapPreview();
}

async function salinTeksRekap({ mode = state.recapMode, selectedItem = getCurrentItem() } = {}) {
  const text = formatRekapTeks(state.products, {
    mode,
    selectedItem,
    sealerCost: readForm().modalAlat,
  });

  if (!text) {
    const message = mode === 'all'
      ? 'Belum ada produk di tabel untuk disalin.'
      : 'Lengkapi data produk untuk membuat rekap per produk.';
    showRecapStatus(message, 'error');
    showToast(message);
    return false;
  }

  const button = el('copy-recap-btn');
  const label = button.textContent;
  button.disabled = true;

  try {
    await copyToClipboard(text);
    showRecapStatus('Tersalin ke clipboard');
    showToast(mode === 'all' ? 'Rekap semua produk tersalin.' : 'Rekap produk tersalin.');
    button.textContent = 'Tersalin';
    window.setTimeout(() => {
      if (button.textContent === 'Tersalin') button.textContent = label;
    }, 1600);
    return true;
  } catch {
    showRecapStatus('Gagal menyalin', 'error');
    showToast('Gagal menyalin. Browser menolak akses clipboard.');
    return false;
  } finally {
    updateRecapPreview();
  }
}

/* ------------------------------ Inisialisasi ------------------------------ */

function initDashboard() {
  if (state.dashboardReady) return;
  state.dashboardReady = true;

  state.products = cacheRead();
  renderTable();
  updateSummary();
  setConnection(apiReady() ? 'loading' : 'local', apiReady() ? 'Memuat data' : 'Mode lokal');

  el('hpp-form').addEventListener('input', handleFormInput);
  el('hpp-form').addEventListener('submit', handleSave);
  el('reset-btn').addEventListener('click', () => resetForm());
  el('cancel-edit-btn').addEventListener('click', () => resetForm());
  el('refresh-btn').addEventListener('click', () => loadFromSheets({ manual: true }));
  el('copy-json-btn').addEventListener('click', copyCatalog);
  el('copy-recap-btn').addEventListener('click', () => {
    salinTeksRekap({ mode: state.recapMode, selectedItem: getCurrentItem() });
  });
  document.querySelectorAll('[data-recap-mode]').forEach((button) => {
    button.addEventListener('click', () => setRecapMode(button.dataset.recapMode));
  });
  el('lock-btn').addEventListener('click', lockPanel);

  el('product-body').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const row = state.products[Number(button.dataset.index)];
    if (!row) return;
    if (button.dataset.action === 'edit') fillForm(row);
    if (button.dataset.action === 'delete') handleDelete(row, button);
  });

  if (apiReady()) loadFromSheets();
}

el('pin-form').addEventListener('submit', handlePinSubmit);
el('pin-input').addEventListener('input', () => {
  el('pin-error').textContent = '';
  el('pin-input').removeAttribute('aria-invalid');
});

if (sessionGet()) {
  unlockScreen();
} else {
  showLockScreen();
}
