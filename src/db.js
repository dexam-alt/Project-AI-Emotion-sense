const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const cfg = require('./config');

const db = new Database(path.join(cfg.DATA_DIR, 'emotion_sense.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS analyses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image_path TEXT,
  dominant_emotion TEXT NOT NULL,
  confidence REAL NOT NULL,
  emotions_json TEXT NOT NULL,
  face_count INTEGER NOT NULL DEFAULT 1,
  joke TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('user','bot')),
  content TEXT NOT NULL,
  analysis_id INTEGER REFERENCES analyses(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  save_photo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_analyses_user ON analyses(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id, id);
`);

function seedAdmin() {
  if (db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()) return;
  const hash = bcrypt.hashSync(cfg.ADMIN.password, 10);
  db.transaction(() => {
    const r = db
      .prepare("INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, 'admin')")
      .run(cfg.ADMIN.username, cfg.ADMIN.email, hash);
    db.prepare('INSERT INTO settings (user_id, save_photo) VALUES (?, 0)').run(r.lastInsertRowid);
  })();
  console.log(`[db] Akun admin dibuat: ${cfg.ADMIN.username} (ganti password setelah login pertama)`);
}
seedAdmin();

module.exports = db;
