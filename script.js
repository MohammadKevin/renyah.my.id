const filterButtons = document.querySelectorAll('.filter-button');
const products = document.querySelectorAll('.product-card');
const menuButton = document.querySelector('.menu-toggle');
const navigation = document.querySelector('.main-nav');

filterButtons.forEach((button) => {
  button.addEventListener('click', () => {
    filterButtons.forEach((item) => item.classList.remove('active'));
    button.classList.add('active');
    const filter = button.dataset.filter;
    products.forEach((product) => {
      product.hidden = filter !== 'semua' && product.dataset.category !== filter;
    });
  });
});

menuButton?.addEventListener('click', () => {
  const open = navigation.classList.toggle('is-open');
  menuButton.setAttribute('aria-expanded', open);
});

navigation?.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
  navigation.classList.remove('is-open');
  menuButton?.setAttribute('aria-expanded', 'false');
}));

// Ganti nomor pada link di index.html dengan nomor toko yang aktif.
