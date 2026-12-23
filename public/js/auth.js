// Logika halaman login dan register
(() => {
  const form = document.getElementById('authForm');
  const errorEl = document.getElementById('formError');
  const mode = form.dataset.mode;
  ES.mountBrand(document.getElementById('brand'));

  if (mode === 'login' && new URLSearchParams(location.search).has('registered')) {
    document.getElementById('formOk').textContent = 'Akun berhasil dibuat. Silakan masuk.';
  }

  const val = (name) => form.elements[name].value;

  function validate() {
    if (mode === 'login') {
      if (!val('identifier').trim() || !val('password')) return 'Isi username/email dan password.';
      return null;
    }
    if (!/^[A-Za-z0-9_.-]{3,30}$/.test(val('username').trim())) return 'Username 3-30 karakter: huruf, angka, titik, garis bawah, atau strip.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val('email').trim())) return 'Format email tidak valid.';
    if (val('password').length < 8) return 'Password minimal 8 karakter.';
    if (val('password') !== val('confirm')) return 'Konfirmasi password tidak sama.';
    return null;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.textContent = '';
    const problem = validate();
    if (problem) { errorEl.textContent = problem; return; }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      if (mode === 'login') {
        await ES.api('/api/auth/login', { method: 'POST', json: { identifier: val('identifier').trim(), password: val('password') }, noRedirect: true });
        location.href = '/chat';
      } else {
        await ES.api('/api/auth/register', { method: 'POST', json: { username: val('username').trim(), email: val('email').trim(), password: val('password') }, noRedirect: true });
        location.href = '/login?registered=1';
      }
    } catch (err) {
      errorEl.textContent = err.message;
      btn.disabled = false;
    }
  });
})();
