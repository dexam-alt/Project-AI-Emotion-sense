const express = require('express');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('../db');
const cfg = require('../config');
const { requireAuth } = require('../middleware/auth');
const asyncHandler = require('../middleware/asyncHandler');
const ai = require('../ai');

const router = express.Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const s = db.prepare('SELECT save_photo FROM settings WHERE user_id = ?').get(req.user.id);
  res.json({ save_photo: !!(s && s.save_photo), user: { username: req.user.username, email: req.user.email, role: req.user.role } });
});

router.put('/', (req, res) => {
  if (typeof req.body.save_photo !== 'boolean') return res.status(400).json({ error: 'Nilai pengaturan tidak valid.' });
  db.prepare(
    'INSERT INTO settings (user_id, save_photo) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET save_photo = excluded.save_photo'
  ).run(req.user.id, req.body.save_photo ? 1 : 0);
  res.json({ save_photo: req.body.save_photo });
});

router.put('/password', asyncHandler(async (req, res) => {
  const current = String(req.body.current || '');
  const next = String(req.body.next || '');
  if (next.length < 8) return res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
  if (next.length > 72) return res.status(400).json({ error: 'Password maksimal 72 karakter.' });
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!(await bcrypt.compare(current, user.password_hash))) return res.status(400).json({ error: 'Password saat ini salah.' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await bcrypt.hash(next, 10), req.user.id);
  res.json({ ok: true });
}));

// Menghapus riwayat analisis, chat, dan foto milik pengguna. Akun tetap ada.
router.delete('/data', (req, res) => {
  const uid = req.user.id;
  db.transaction(() => {
    db.prepare('DELETE FROM analyses WHERE user_id = ?').run(uid);
    db.prepare('DELETE FROM messages WHERE user_id = ?').run(uid);
  })();
  fs.rmSync(path.join(cfg.UPLOAD_DIR, String(uid)), { recursive: true, force: true });
  res.json({ ok: true });
});

// Backup database SQLite (file utuh, aman untuk WAL via better-sqlite3 backup API)
router.get('/backup', asyncHandler(async (req, res) => {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `emotion-sense-backup-${ts}.db`;
  const dest = path.join(cfg.DATA_DIR, name);
  await db.backup(dest);
  res.download(dest, name, (err) => {
    fs.rmSync(dest, { force: true });
    if (err && !res.headersSent) res.status(500).json({ error: 'Gagal membuat backup.' });
  });
}));

// Info AI + model Ollama yang tersedia (untuk Pengaturan)
router.get('/ai', asyncHandler(async (req, res) => {
  const st = ai.status();
  let ollamaModels = [];
  let ollamaError = '';
  try {
    const r = await fetch(`${cfg.AI.ollama.baseUrl}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (r.ok) {
      const data = await r.json();
      ollamaModels = Array.isArray(data.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
    } else {
      ollamaError = `HTTP ${r.status}`;
    }
  } catch (e) {
    ollamaError = e && e.message ? e.message : 'tidak bisa terhubung';
  }
  res.json({
    status: st,
    config: { provider: cfg.AI.provider, timeoutMs: cfg.AI.timeoutMs, ollama: { model: cfg.AI.ollama.model, baseUrl: cfg.AI.ollama.baseUrl } },
    ollamaModels,
    ollamaError,
  });
}));

// Simpan override AI ke data/ai.json dan terapkan ke runtime (tanpa edit .env)
router.put('/ai', asyncHandler(async (req, res) => {
  const model = String(req.body.ollamaModel || '').trim().slice(0, 120);
  const baseUrl = String(req.body.ollamaUrl || '').trim().slice(0, 300);
  const timeoutMs = parseInt(req.body.timeoutMs, 10);
  if (baseUrl && !/^https?:\/\//i.test(baseUrl)) return res.status(400).json({ error: 'URL Ollama tidak valid.' });
  if (model) cfg.AI.ollama.model = model;
  if (baseUrl) cfg.AI.ollama.baseUrl = baseUrl.replace(/\/+$/, '');
  if (Number.isFinite(timeoutMs) && timeoutMs >= 3000) cfg.AI.timeoutMs = Math.min(timeoutMs, 600000);
  const payload = { ollama: { model: cfg.AI.ollama.model, baseUrl: cfg.AI.ollama.baseUrl }, timeoutMs: cfg.AI.timeoutMs };
  fs.writeFileSync(path.join(cfg.DATA_DIR, 'ai.json'), JSON.stringify(payload, null, 2));
  res.json({ ok: true, config: payload, status: ai.status() });
}));

module.exports = router;
