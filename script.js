const ADMIN_WA = '6282142275853';
// TODO: ganti nomor WA admin jika nomor tujuan berubah.
const CART_KEY = 'renyahCart';
const rupiah = (number) => `Rp ${number.toLocaleString('id-ID')}`;
const productElements = document.querySelectorAll('.product-pick');
const cartBar = document.querySelector('.cart-bar');
const cartCount = document.querySelector('.cart-count');
const cartSubtotal = document.querySelector('.cart-subtotal');
const checkoutOpen = document.querySelector('.checkout-open');
const cartClear = document.querySelector('.cart-clear');
const dialog = document.querySelector('#checkout-dialog');
const checkoutItems = document.querySelector('.checkout-items');
const checkoutTotal = document.querySelector('.checkout-total strong');
const checkoutForm = document.querySelector('.checkout-form');
function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_KEY) || '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).filter(([id, quantity]) =>
      document.querySelector(`[data-product-id="${id}"]`) && Number.isInteger(quantity) && quantity > 0
    ));
  } catch {
    return {};
  }
}

let cart = loadCart();

const getProduct = (id) => {
  const element = document.querySelector(`[data-product-id="${id}"]`);
  return { id, name: element.closest('.product-info').querySelector('h3').textContent.trim(), price: Number(element.dataset.price) };
};

function saveCart() {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
}

function items() {
  return Object.entries(cart).filter(([, quantity]) => quantity > 0).map(([id, quantity]) => ({ ...getProduct(id), quantity }));
}

function total() {
  return items().reduce((sum, item) => sum + item.price * item.quantity, 0);
}

function setQuantity(id, quantity) {
  if (quantity > 0) cart[id] = quantity;
  else delete cart[id];
  saveCart();
  render();
}

function render() {
  const selected = items();
  const count = selected.reduce((sum, item) => sum + item.quantity, 0);
  cartCount.textContent = `${count} item`;
  cartSubtotal.textContent = rupiah(total());
  checkoutOpen.disabled = count === 0;
  cartClear.disabled = count === 0;
  productElements.forEach((element) => {
    const quantity = cart[element.dataset.productId] || 0;
    element.querySelector('.quantity-value').textContent = quantity;
    element.querySelector('.quantity-minus').disabled = quantity === 0;
    element.querySelector('.quantity-plus').textContent = quantity ? '+' : '+ Tambah';
  });
  if (dialog.open) renderSummary();
}

function renderSummary() {
  checkoutItems.innerHTML = items().map((item) => `<div class="checkout-item"><div class="checkout-item-name"><strong>${item.name}</strong><small>${rupiah(item.price)} / pack</small></div><div class="checkout-item-quantity"><button type="button" data-action="minus" data-id="${item.id}" aria-label="Kurangi ${item.name}">−</button><span>${item.quantity}</span><button type="button" data-action="plus" data-id="${item.id}" aria-label="Tambah ${item.name}">+</button></div><strong class="checkout-item-price">${rupiah(item.price * item.quantity)}</strong><button type="button" class="item-remove" data-action="remove" data-id="${item.id}">Hapus</button></div>`).join('');
  checkoutTotal.textContent = rupiah(total());
}

productElements.forEach((element) => {
  element.querySelector('.quantity-plus').addEventListener('click', () => setQuantity(element.dataset.productId, (cart[element.dataset.productId] || 0) + 1));
  element.querySelector('.quantity-minus').addEventListener('click', () => setQuantity(element.dataset.productId, (cart[element.dataset.productId] || 0) - 1));
});

checkoutItems.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-id]');
  if (!button) return;
  if (button.dataset.action === 'remove') setQuantity(button.dataset.id, 0);
  else {
    const amount = button.dataset.action === 'plus' ? 1 : -1;
    setQuantity(button.dataset.id, (cart[button.dataset.id] || 0) + amount);
  }
});

checkoutOpen.addEventListener('click', () => { if (items().length) { renderSummary(); dialog.showModal(); } });
document.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
cartClear.addEventListener('click', () => { cart = {}; saveCart(); render(); });

checkoutForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = new FormData(checkoutForm);
  const fields = ['name', 'phone', 'address'];
  let valid = true;
  fields.forEach((field) => {
    const input = checkoutForm.elements[field];
    const error = document.querySelector(`[data-error="${field}"]`);
    error.textContent = '';
    input.removeAttribute('aria-invalid');
    if (!input.value.trim()) { error.textContent = 'Bagian ini wajib diisi.'; input.setAttribute('aria-invalid', 'true'); valid = false; }
  });
  document.querySelector('.form-message').textContent = '';
  const phoneInput = checkoutForm.elements.phone;
  const phoneError = document.querySelector('[data-error="phone"]');
  if (phoneInput.value.trim() && phoneError.textContent === 'Masukkan nomor yang valid.') phoneError.textContent = '';
  if (phoneInput.value.trim() && !/^[+\d\s().-]{8,20}$/.test(phoneInput.value.trim())) {
    phoneError.textContent = 'Masukkan nomor yang valid.';
    phoneInput.setAttribute('aria-invalid', 'true');
    valid = false;
  }
  if (!valid) { document.querySelector('.form-message').textContent = 'Lengkapi data wajib sebelum mengirim pesanan.'; return; }
  const detail = items().map((item) => `- ${item.name} x${item.quantity} (${rupiah(item.price * item.quantity)})`).join('\n');
  const message = [`Halo renyah.id, saya ingin memesan:`, '', `Nama: ${form.get('name')}`, `Nomor : ${form.get('phone')}`, `Alamat: ${form.get('address')}`, `Metode penerimaan: ${form.get('delivery')}`, '', 'Rincian pesanan:', detail, '', `Subtotal: ${rupiah(total())}`, `Catatan: ${form.get('note') || '-'}`].join('\n');
  window.open(`https://wa.me/${ADMIN_WA}?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
});

const filterButtons = document.querySelectorAll('.filter-button');
const products = document.querySelectorAll('.product-card');
filterButtons.forEach((button) => button.addEventListener('click', () => {
  filterButtons.forEach((item) => item.classList.remove('active'));
  button.classList.add('active');
  products.forEach((product) => { product.hidden = button.dataset.filter !== 'semua' && product.dataset.category !== button.dataset.filter; });
}));
const menuButton = document.querySelector('.menu-toggle');
const navigation = document.querySelector('.main-nav');
menuButton?.addEventListener('click', () => { const open = navigation.classList.toggle('is-open'); menuButton.setAttribute('aria-expanded', open); });
navigation?.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => { navigation.classList.remove('is-open'); menuButton?.setAttribute('aria-expanded', 'false'); }));
render();
