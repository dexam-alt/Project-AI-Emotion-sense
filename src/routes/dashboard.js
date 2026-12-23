const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const cfg = require('../config');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { EMOTION_KEYS, LABELS } = require('../bot/jokes');

const router = express.Router();
router.use(requireAuth);

const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

router.get('/summary', (req, res) => {
  const uid = req.user.id;
  const total = db.prepare('SELECT COUNT(*) AS n, AVG(confidence) AS avg FROM analyses WHERE user_id = ?').get(uid);
  const top = db.prepare('SELECT dominant_emotion AS e, COUNT(*) AS c FROM analyses WHERE user_id = ? GROUP BY e ORDER BY c DESC LIMIT 1').get(uid);
  const today = db
    .prepare("SELECT COUNT(*) AS n FROM analyses WHERE user_id = ? AND date(created_at, 'localtime') = date('now', 'localtime')")
    .get(uid);
  res.json({
    total: total.n,
    topEmotion: top ? top.e : null,
    avgConfidence: total.avg ? Math.round(total.avg * 10) / 10 : 0,
    today: today.n,
  });
});

router.get('/distribution', (req, res) => {
  const rows = db.prepare('SELECT dominant_emotion AS e, COUNT(*) AS c FROM analyses WHERE user_id = ? GROUP BY e').all(req.user.id);
  const counts = Object.fromEntries(EMOTION_KEYS.map((k) => [k, 0]));
  rows.forEach((r) => { if (r.e in counts) counts[r.e] = r.c; });
  res.json({ counts });
});

router.get('/trend', (req, res) => {
  const days = req.query.days === '30' ? 30 : 7;
  const labels = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    labels.push(localDate(d));
  }
  const rows = db
    .prepare(
      `SELECT date(created_at, 'localtime') AS d, dominant_emotion AS e, COUNT(*) AS c
       FROM analyses WHERE user_id = ? AND date(created_at, 'localtime') >= ? GROUP BY d, e`
    )
    .all(req.user.id, labels[0]);
  const series = Object.fromEntries(EMOTION_KEYS.map((k) => [k, labels.map(() => 0)]));
  rows.forEach((r) => {
    const i = labels.indexOf(r.d);
    if (i >= 0 && series[r.e]) series[r.e][i] = r.c;
  });
  res.json({ days, labels, series });
});

router.get('/history', (req, res) => {
  const pageSize = 10;
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const emotion = EMOTION_KEYS.includes(req.query.emotion) ? req.query.emotion : null;
  const where = emotion ? 'user_id = ? AND dominant_emotion = ?' : 'user_id = ?';
  const args = emotion ? [req.user.id, emotion] : [req.user.id];
  const total = db.prepare(`SELECT COUNT(*) AS n FROM analyses WHERE ${where}`).get(...args).n;
  const rows = db
    .prepare(`SELECT id, image_path, dominant_emotion, confidence, face_count, joke, created_at FROM analyses WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...args, pageSize, (page - 1) * pageSize);
  res.json({
    items: rows.map((r) => ({
      id: r.id, createdAt: r.created_at, emotion: r.dominant_emotion, confidence: r.confidence,
      faceCount: r.face_count, joke: r.joke, hasPhoto: !!r.image_path,
    })),
    total, page, pages: Math.max(Math.ceil(total / pageSize), 1),
  });
});

router.delete('/history/:id', (req, res) => {
  const id = parseInt(req.params.id, 10) || 0;
  const row = db.prepare('SELECT image_path FROM analyses WHERE id = ? AND user_id = ?').get(id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Data tidak ditemukan.' });
  if (row.image_path) fs.rmSync(path.join(cfg.UPLOAD_DIR, row.image_path), { force: true });
  db.prepare('DELETE FROM analyses WHERE id = ? AND user_id = ?').run(id, req.user.id); // pesan terkait ikut terhapus (CASCADE)
  res.json({ ok: true });
});

// Mencegah CSV injection saat dibuka di Excel/Sheets
function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

router.get('/export.csv', (req, res) => {
  const rows = db
    .prepare('SELECT id, created_at, dominant_emotion, confidence, face_count, joke FROM analyses WHERE user_id = ? ORDER BY id DESC')
    .all(req.user.id);
  const lines = [['id', 'waktu_utc', 'emosi', 'keyakinan_persen', 'jumlah_wajah', 'komentar'].join(',')];
  rows.forEach((r) => {
    lines.push(
      [r.id, `${r.created_at.replace(' ', 'T')}Z`, LABELS[r.dominant_emotion] || r.dominant_emotion, r.confidence, r.face_count, r.joke.replace(/\n/g, ' ')]
        .map(csvCell).join(',')
    );
  });
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="emotion-sense-riwayat.csv"' });
  res.send('\ufeff' + lines.join('\r\n'));
});

router.get('/admin', requireAdmin, (req, res) => {
  const users = db
    .prepare(
      `SELECT u.id, u.username, u.email, u.role, u.created_at, COUNT(a.id) AS analyses
       FROM users u LEFT JOIN analyses a ON a.user_id = u.id GROUP BY u.id ORDER BY u.id`
    )
    .all();
  const totals = db.prepare('SELECT COUNT(*) AS n, AVG(confidence) AS avg FROM analyses').get();
  const today = db.prepare("SELECT COUNT(*) AS n FROM analyses WHERE date(created_at, 'localtime') = date('now', 'localtime')").get();
  const dist = Object.fromEntries(EMOTION_KEYS.map((k) => [k, 0]));
  db.prepare('SELECT dominant_emotion AS e, COUNT(*) AS c FROM analyses GROUP BY e').all().forEach((r) => { if (r.e in dist) dist[r.e] = r.c; });
  res.json({
    users,
    stats: { users: users.length, analyses: totals.n, avgConfidence: totals.avg ? Math.round(totals.avg * 10) / 10 : 0, today: today.n, distribution: dist },
  });
});

module.exports = router;
