const jwt = require('jsonwebtoken');
const db = require('../db');
const cfg = require('../config');

const COOKIE = 'es_token';
const WEEK = 7 * 24 * 60 * 60 * 1000;
const getUser = db.prepare('SELECT id, username, email, role, created_at FROM users WHERE id = ?');

function readUser(req) {
  const token = req.cookies && req.cookies[COOKIE];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, cfg.JWT_SECRET, { algorithms: ['HS256'] });
    return getUser.get(payload.uid) || null;
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const user = readUser(req);
  if (!user) return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
  req.user = user;
  next();
}

function requirePage(req, res, next) {
  const user = readUser(req);
  if (!user) return res.redirect('/login');
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') return res.status(403).json({ error: 'Khusus admin.' });
  next();
}

function issueCookie(res, user) {
  const token = jwt.sign({ uid: user.id }, cfg.JWT_SECRET, { algorithm: 'HS256', expiresIn: '7d' });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: cfg.COOKIE_SECURE, maxAge: WEEK, path: '/' });
}

function clearCookie(res) {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'strict', secure: cfg.COOKIE_SECURE, path: '/' });
}

module.exports = { readUser, requireAuth, requirePage, requireAdmin, issueCookie, clearCookie };
