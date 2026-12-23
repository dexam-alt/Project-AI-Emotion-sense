require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(ROOT, 'uploads');
const PUBLIC_DIR = path.join(ROOT, 'public');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function loadSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) return process.env.JWT_SECRET;
  const file = path.join(DATA_DIR, '.jwt_secret');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch {
    const secret = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
}

// Asisten AI (opsional). Kunci API hanya dibaca di server dan tidak pernah dikirim ke browser.
// AI_PROVIDER: gemini | openai | ollama | off. Kosong = otomatis (gemini jika GEMINI_API_KEY ada, lalu openai, selain itu off).
function aiProvider() {
  const v = String(process.env.AI_PROVIDER || '').trim().toLowerCase();
  if (['gemini', 'openai', 'ollama', 'off'].includes(v)) return v;
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.OPENAI_API_KEY) return 'openai';
  return 'off';
}
const trimSlash = (u) => String(u).replace(/\/+$/, '');
const AI_PROVIDER = aiProvider();
const AI = {
  provider: AI_PROVIDER,
  // Model lokal butuh waktu lebih lama saat pertama kali dimuat ke memori.
  timeoutMs: Math.max(3000, parseInt(process.env.AI_TIMEOUT_MS || (AI_PROVIDER === 'ollama' ? '180000' : '25000'), 10) || 25000),
  gemini: {
    key: (process.env.GEMINI_API_KEY || '').trim(),
    model: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
    baseUrl: trimSlash(process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta'),
  },
  openai: {
    key: (process.env.OPENAI_API_KEY || '').trim(),
    model: (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim(),
    baseUrl: trimSlash(process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1'),
  },
  ollama: {
    model: (process.env.OLLAMA_MODEL || 'llama3.2').trim(),
    baseUrl: trimSlash(process.env.OLLAMA_URL || 'http://127.0.0.1:11434'),
  },
};

// Override runtime dari Pengaturan (disimpan di data/ai.json) agar bertahan setelah restart.
try {
  const ov = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'ai.json'), 'utf8'));
  if (ov && ov.ollama && typeof ov.ollama === 'object') {
    if (typeof ov.ollama.model === 'string' && ov.ollama.model.trim()) AI.ollama.model = ov.ollama.model.trim();
    if (typeof ov.ollama.baseUrl === 'string' && ov.ollama.baseUrl.trim()) AI.ollama.baseUrl = trimSlash(ov.ollama.baseUrl.trim());
  }
  if (Number.isFinite(Number(ov && ov.timeoutMs)) && Number(ov.timeoutMs) >= 3000) AI.timeoutMs = Number(ov.timeoutMs);
} catch { /* belum ada override */ }

module.exports = {
  AI,
  ROOT, DATA_DIR, UPLOAD_DIR, PUBLIC_DIR,
  PORT: parseInt(process.env.PORT || '3000', 10),
  HOST: process.env.HOST || '127.0.0.1',
  JWT_SECRET: loadSecret(),
  COOKIE_SECURE: process.env.COOKIE_SECURE === 'true',
  MAX_UPLOAD: 5 * 1024 * 1024,
  ADMIN: {
    username: process.env.ADMIN_USERNAME || 'admin',
    email: process.env.ADMIN_EMAIL || 'admin@emotionsense.local',
    password: process.env.ADMIN_PASSWORD || 'Admin12345!',
  },
};
