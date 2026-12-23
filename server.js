const express = require('express');
const cookieParser = require('cookie-parser');
const fs = require('fs');
const path = require('path');
const cfg = require('./src/config');
require('./src/db');
const { requirePage, readUser } = require('./src/middleware/auth');
const { inspect: inspectModels } = require('./src/models');

// Pengaman terakhir agar error tak tertangani tetap tercatat di log, bukan diam-diam mematikan proses.
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
  process.exit(1);
});

const app = express();
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(self)',
    'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  });
  next();
});
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

// Tolak request yang mengubah data jika Origin bukan situs ini (lapisan tambahan anti-CSRF)
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (origin) {
    let ok = false;
    try { ok = new URL(origin).host === req.get('host'); } catch { /* origin rusak */ }
    if (!ok) return res.status(403).json({ error: 'Origin tidak diizinkan.' });
  }
  next();
});

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/chat', require('./src/routes/chat'));
app.use('/api/dashboard', require('./src/routes/dashboard'));
app.use('/api/settings', require('./src/routes/settings'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

const page = (name) => (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(`${name}.html`, { root: path.join(cfg.PUBLIC_DIR, 'pages') });
};
const guestPage = (name) => (req, res) => (readUser(req) ? res.redirect('/chat') : page(name)(req, res));

app.get('/', (req, res) => res.redirect(readUser(req) ? '/chat' : '/login'));
app.get('/login', guestPage('login'));
app.get('/register', guestPage('register'));
app.get('/chat', requirePage, page('chat'));
app.get('/dashboard', requirePage, page('dashboard'));
app.get('/settings', requirePage, page('settings'));

app.use('/pages', (req, res) => res.status(404).end()); // halaman hanya lewat route di atas
app.use(express.static(cfg.PUBLIC_DIR, { index: false }));

app.use((req, res) => res.status(404).send('Halaman tidak ditemukan.'));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error('[error]', err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
});

// Peringatan dini jika model / library front-end belum disiapkan
// (dibaca dari isi folder apa adanya, bukan dari nama file yang ditebak)
const modelState = inspectModels(path.join(cfg.PUBLIC_DIR, 'models'));
if (!modelState.ok) {
  console.warn(`\n[peringatan] Model face-api belum lengkap (${modelState.missing.map((s) => s.label).join(', ')}). Jalankan: npm run download-models\n`);
}
if (!fs.existsSync(path.join(cfg.PUBLIC_DIR, 'vendor', 'face-api.js'))) console.warn('[peringatan] public/vendor belum terisi. Jalankan: node scripts/copy-vendor.js\n');

app.listen(cfg.PORT, cfg.HOST, () => {
  console.log(`Emotion Sense berjalan di http://localhost:${cfg.PORT}`);
});
