const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('module');
const Database = require('better-sqlite3');

//隔离: gunakan DB in-memory dan direktori data sementara, tanpa menyentuh data asli pengguna.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'es-test-'));
const db = new Database(':memory:');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, email TEXT, role TEXT, password_hash TEXT);
  CREATE TABLE settings (user_id INTEGER PRIMARY KEY, save_photo INTEGER DEFAULT 0);
  CREATE TABLE analyses (
    id INTEGER PRIMARY KEY, user_id INTEGER, image_path TEXT, dominant_emotion TEXT,
    confidence REAL, emotions_json TEXT, face_count INTEGER, joke TEXT, created_at TEXT
  );
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY, user_id INTEGER, sender TEXT, content TEXT,
    analysis_id INTEGER REFERENCES analyses(id) ON DELETE CASCADE, created_at TEXT
  );
`);
db.prepare('INSERT INTO users (id, username, email, role, password_hash) VALUES (1, ?, ?, ?, ?)').run('tester', 't@x.local', 'user', 'hash');
const ins = db.prepare('INSERT INTO messages (user_id, sender, content, analysis_id) VALUES (1, ?, ?, NULL)');
ins.run('user', 'Warna favoritmu ungu');
ins.run('bot', 'Baik, saya ingat.');
ins.run('user', '100% setuju');

const cfg = require('../src/config');
cfg.DATA_DIR = tmp;

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '../db') return db;
  if (request === '../middleware/auth') {
    return { requireAuth: (req, res, next) => { req.user = { id: 1, username: 'tester', email: 't@x.local', role: 'user' }; next(); } };
  }
  return origLoad.apply(this, arguments);
};
const express = require('express');
const chatRoutes = require('../src/routes/chat');
const settingsRoutes = require('../src/routes/settings');
Module._load = origLoad;

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use('/api/chat', chatRoutes);
app.use('/api/settings', settingsRoutes);
const server = http.createServer(app);

const realFetch = global.fetch;
let base = '';
test.before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server.close();
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function sseEvents(text) {
  return text.split('\n\n')
    .map((part) => part.split(/\r?\n/).find((l) => l.startsWith('data:')))
    .filter(Boolean)
    .map((line) => JSON.parse(line.slice(5).trim()));
}

test('GET /api/chat/history?q= mencari teks dengan aman (escape LIKE)', async () => {
  const a = await (await fetch(`${base}/api/chat/history?q=${encodeURIComponent('ungu')}`)).json();
  assert.equal(a.messages.length, 1);
  assert.equal(a.messages[0].content, 'Warna favoritmu ungu');

  const b = await (await fetch(`${base}/api/chat/history?q=${encodeURIComponent('100%')}`)).json();
  assert.equal(b.messages.length, 1);
  assert.equal(b.messages[0].content, '100% setuju');

  const c = await (await fetch(`${base}/api/chat/history?q=zzzz`)).json();
  assert.equal(c.messages.length, 0);
});

test('POST /api/chat/text/stream: sapaan pendek pakai template dan tersimpan', async () => {
  const before = db.prepare('SELECT COUNT(*) c FROM messages').get().c;
  const res = await fetch(`${base}/api/chat/text/stream`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Halo' }),
  });
  assert.equal(res.status, 200);
  const evs = sseEvents(await res.text());
  assert.equal(evs.at(-1).type, 'done');
  assert.ok(evs.at(-1).botMessage.content);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM messages').get().c, before + 2);
});

test('POST /api/chat/text/stream: mengalirkan token AI lalu menyimpan jawaban penuh', async () => {
  const orig = global.fetch;
  const chunks = [
    'data: {"choices":[{"delta":{"content":"Wajah 1 "}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"dominan **senang**."}}]}\n\n',
    'data: [DONE]\n\n',
  ];
  try {
    global.fetch = async () => ({
      ok: true,
      body: {
        getReader() {
          let i = 0;
          return {
            read: async () => (i < chunks.length ? { done: false, value: Buffer.from(chunks[i++]) } : { done: true }),
            releaseLock() {},
          };
        },
      },
    });
    const before = db.prepare('SELECT COUNT(*) c FROM messages').get().c;
    const res = await realFetch(`${base}/api/chat/text/stream`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Jelaskan hasil pemindaian terakhir secara rinci' }),
    });
    assert.equal(res.status, 200);
    const evs = sseEvents(await res.text());
    assert.deepEqual(evs.filter((e) => e.type === 'token').map((e) => e.text), ['Wajah 1 ', 'dominan senang.']);
    assert.equal(evs.at(-1).type, 'done');
    assert.equal(evs.at(-1).botMessage.content, 'Wajah 1 dominan senang.');
    assert.equal(db.prepare('SELECT COUNT(*) c FROM messages').get().c, before + 2);
  } finally {
    global.fetch = orig;
  }
});

test('GET/PUT /api/settings/ai: daftar model dan simpan override', async () => {
  const orig = global.fetch;
  const savedModel = cfg.AI.ollama.model;
  const savedTimeout = cfg.AI.timeoutMs;
  try {
    global.fetch = async () => ({ ok: true, json: async () => ({ models: [{ name: 'llama3.2:latest' }, { name: 'qwen2.5:0.5b' }] }) });
    const before = await (await realFetch(`${base}/api/settings/ai`)).json();
    assert.deepEqual(before.ollamaModels, ['llama3.2:latest', 'qwen2.5:0.5b']);
    assert.equal(before.status.provider, 'ollama');

    const put = await (await realFetch(`${base}/api/settings/ai`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ollamaModel: 'qwen2.5:0.5b', ollamaUrl: 'http://127.0.0.1:11434/', timeoutMs: '120000' }),
    })).json();
    assert.equal(put.ok, true);
    assert.equal(put.config.ollama.model, 'qwen2.5:0.5b');
    assert.equal(put.config.timeoutMs, 120000);
    assert.ok(fs.existsSync(path.join(tmp, 'ai.json')));
    assert.equal(cfg.AI.ollama.model, 'qwen2.5:0.5b');
  } finally {
    global.fetch = orig;
    cfg.AI.ollama.model = savedModel;
    cfg.AI.timeoutMs = savedTimeout;
  }
});

test('GET /api/settings/backup: menghasilkan file SQLite valid', async () => {
  const res = await fetch(`${base}/api/settings/backup`);
  assert.equal(res.status, 200);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.slice(0, 15).toString(), 'SQLite format 3');
  assert.match(res.headers.get('content-disposition') || '', /attachment/);
});
