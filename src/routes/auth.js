const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { readUser, issueCookie, clearCookie } = require('../middleware/auth');
const asyncHandler = require('../middleware/asyncHandler');
const { createAttemptLimiter, rateLimit } = require('../middleware/rateLimit');

const router = express.Router();
const loginLimiter = createAttemptLimiter({ windowMs: 15 * 60 * 1000, max: 5 }); // per IP + akun
const ipLimiter = createAttemptLimiter({ windowMs: 15 * 60 * 1000, max: 20 }); // per IP
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, message: 'Terlalu banyak pendaftaran dari perangkat ini. Coba lagi nanti.' });
const DUMMY_HASH = bcrypt.hashSync('password-pembanding', 10);

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const publicUser = (u) => ({ id: u.id, username: u.username, email: u.email, role: u.role });

function validateRegister({ username, email, password }) {
  if (!USERNAME_RE.test(username)) return 'Username 3-30 karakter, hanya huruf, angka, titik, garis bawah, atau strip.';
  if (email.length > 254 || !EMAIL_RE.test(email)) return 'Format email tidak valid.';
  if (password.length < 8) return 'Password minimal 8 karakter.';
  if (password.length > 72) return 'Password maksimal 72 karakter.';
  return null;
}

router.post('/register', registerLimiter, asyncHandler(async (req, res) => {
  const username = String(req.body.username || '').trim();
  const email = String(req.body.email || '').trim();
  const password = String(req.body.password || '');
  const error = validateRegister({ username, email, password });
  if (error) return res.status(400).json({ error });

  const exists = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, email);
  if (exists) return res.status(409).json({ error: 'Username atau email sudah dipakai.' });

  const hash = await bcrypt.hash(password, 10);
  try {
    db.transaction(() => {
      const r = db.prepare("INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, 'user')").run(username, email, hash);
      db.prepare('INSERT INTO settings (user_id, save_photo) VALUES (?, 0)').run(r.lastInsertRowid);
    })();
  } catch {
    return res.status(409).json({ error: 'Username atau email sudah dipakai.' });
  }
  res.status(201).json({ ok: true });
}));

router.post('/login', asyncHandler(async (req, res) => {
  const identifier = String(req.body.identifier || '').trim().slice(0, 254);
  const password = String(req.body.password || '').slice(0, 200);
  if (!identifier || !password) return res.status(400).json({ error: 'Isi username/email dan password.' });

  const keyAccount = `${req.ip}|${identifier.toLowerCase()}`;
  const keyIp = `ip|${req.ip}`;
  const wait = Math.max(loginLimiter.check(keyAccount), ipLimiter.check(keyIp));
  if (wait) {
    return res.status(429).json({ error: `Terlalu banyak percobaan login. Coba lagi dalam ${Math.ceil(wait / 60)} menit.` });
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(identifier, identifier);
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    loginLimiter.fail(keyAccount);
    ipLimiter.fail(keyIp);
    return res.status(401).json({ error: 'Username/email atau password salah.' });
  }
  loginLimiter.clear(keyAccount);
  issueCookie(res, user);
  res.json({ user: publicUser(user) });
}));

router.post('/logout', (req, res) => {
  clearCookie(res);
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const user = readUser(req);
  if (!user) return res.status(401).json({ error: 'Belum login.' });
  res.json({ user: publicUser(user) });
});

module.exports = router;
