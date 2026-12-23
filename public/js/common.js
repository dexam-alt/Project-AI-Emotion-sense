// Utilitas bersama. Tidak ada innerHTML dengan data pengguna: semua teks lewat textContent (anti XSS).
(function () {
  document.documentElement.dataset.theme = localStorage.getItem('es-theme') || 'dark';
})();

const ES = (() => {
  const EMOTIONS = [
    { key: 'happy', label: 'Senang', emoji: '😁', color: '#facc15' },
    { key: 'sad', label: 'Sedih', emoji: '😞', color: '#60a5fa' },
    { key: 'angry', label: 'Marah', emoji: '😠', color: '#f87171' },
    { key: 'surprised', label: 'Terkejut', emoji: '😲', color: '#c084fc' },
    { key: 'neutral', label: 'Netral', emoji: '😐', color: '#94a3b8' },
    { key: 'fearful', label: 'Takut', emoji: '😨', color: '#2dd4bf' },
    { key: 'disgusted', label: 'Jijik', emoji: '🤢', color: '#84cc16' },
  ];
  const EMO = Object.fromEntries(EMOTIONS.map((e) => [e.key, e]));

  const ICONS = {
    logo: '<svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs><rect x="2" y="2" width="44" height="44" rx="14" fill="url(#lg)"/><circle cx="17" cy="20" r="3" fill="#fff"/><circle cx="31" cy="20" r="3" fill="#fff"/><path d="M15 29c2.5 5 15.5 5 18 0" stroke="#facc15" stroke-width="3.2" stroke-linecap="round" fill="none"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="1.8"/><path d="M21 16l-5-5-9 10"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/></svg>',
  };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  // Menyisipkan SVG statis milik aplikasi (bukan input pengguna)
  function icon(name) {
    const span = document.createElement('span');
    span.style.display = 'inline-flex';
    span.innerHTML = ICONS[name]; // konstanta di atas, aman
    return span;
  }

  async function api(url, opts = {}) {
    const init = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
    if (opts.json !== undefined) {
      init.body = JSON.stringify(opts.json);
      init.headers['Content-Type'] = 'application/json';
    } else if (opts.form) {
      init.body = opts.form;
    }
    let res;
    try {
      res = await fetch(url, init);
    } catch {
      throw new Error('Tidak bisa terhubung ke server. Pastikan server masih berjalan.');
    }
    if (res.status === 401 && !opts.noRedirect) {
      location.href = '/login';
      throw new Error('Sesi berakhir, silakan login lagi.');
    }
    let data = null;
    if ((res.headers.get('content-type') || '').includes('application/json')) data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) || `Permintaan gagal (${res.status}).`);
    return data;
  }

  const parseSql = (s) => new Date(String(s).includes('T') ? s : String(s).replace(' ', 'T') + 'Z'); // DB menyimpan UTC
  const fmtTime = (s) => parseSql(s).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const fmtDateTime = (s) => parseSql(s).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const nowSql = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

  function toast(message, type = '') {
    const t = h('div', { class: `toast ${type}`, role: 'status' }, message);
    document.body.append(t);
    setTimeout(() => t.remove(), 3800);
  }

  function dot(color) {
    const d = h('span', { class: 'dot' });
    d.style.background = color;
    return d;
  }

  function toggleTheme() {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('es-theme', next);
    document.dispatchEvent(new CustomEvent('es-theme'));
  }

  function brand(href) {
    const a = h('a', { class: 'brand', href }, icon('logo'), h('span', null, 'Emotion Sense'));
    return a;
  }

  function mountBrand(container, href = '/') {
    container.replaceChildren(brand(href));
  }

  // Memuat info pengguna lalu menggambar header navigasi. Mengembalikan user, atau null jika belum login.
  async function initShell(active) {
    let me;
    try {
      me = await api('/api/auth/me');
    } catch {
      return null;
    }
    const nav = [['chat', '/chat', 'Chat'], ['dashboard', '/dashboard', 'Dashboard'], ['settings', '/settings', 'Pengaturan']];
    const header = h('header', { class: 'topbar glass' },
      brand('/chat'),
      h('nav', null, nav.map(([key, href, label]) => h('a', { href, class: key === active ? 'active' : '' }, label))),
      h('div', { class: 'top-actions' },
        h('span', { class: 'user-chip' }, me.user.username),
        h('button', { class: 'btn small', type: 'button', onclick: toggleTheme }, 'Ganti tema'),
        h('button', { class: 'btn small', type: 'button', onclick: async () => {
          await api('/api/auth/logout', { method: 'POST', noRedirect: true }).catch(() => {});
          location.href = '/login';
        } }, 'Keluar'))
    );
    document.getElementById('app-header').replaceWith(header);
    return me.user;
  }

  return { EMOTIONS, EMO, h, icon, api, fmtTime, fmtDateTime, nowSql, toast, dot, initShell, mountBrand };
})();
