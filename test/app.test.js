const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const { answerQuestion, answerQuestionStream, lastAnalysis, allAnalyses, recentHistory } = require('../src/aiChat');
const ai = require('../src/ai');
const { handleDeleteMessages, parseIds } = require('../src/chatStore');
const { wantsAI, generateTextReply, matchIntent } = require('../src/bot/replyEngine');

function makeDb() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT);
    CREATE TABLE analyses (
      id INTEGER PRIMARY KEY, user_id INTEGER, image_path TEXT, dominant_emotion TEXT,
      confidence REAL, emotions_json TEXT, face_count INTEGER, joke TEXT, created_at TEXT
    );
    CREATE TABLE messages (
      id INTEGER PRIMARY KEY, user_id INTEGER, sender TEXT, content TEXT,
      analysis_id INTEGER REFERENCES analyses(id) ON DELETE CASCADE, created_at TEXT
    );
  `);
  return db;
}

const face = (dominant, value) => ({
  index: 1, dominant, confidence: value,
  emotions: { happy: 0, sad: 0, angry: 0, surprised: 0, neutral: 0, fearful: 0, disgusted: 0, [dominant]: value },
});

test('recentHistory: seluruh chat teks, urut kronologis, tanpa pesan foto/analisis', () => {
  const db = makeDb();
  db.prepare('INSERT INTO analyses (id, user_id, emotions_json, created_at) VALUES (1, 1, ?, ?)').run('{}', '2026-01-01');
  const ins = db.prepare('INSERT INTO messages (user_id, sender, content, analysis_id) VALUES (1, ?, ?, ?)');
  ins.run('user', 'Warna favoritmu ungu', null);
  ins.run('user', '__PHOTO__', 1);
  ins.run('bot', 'Hasil deteksi', 1);
  ins.run('bot', 'Baik, saya ingat.', null);
  ins.run('user', 'Apa warna favoritku?', null);
  const h = recentHistory(db, 1);
  assert.deepEqual(h.map((m) => m.text), ['Warna favoritmu ungu', 'Baik, saya ingat.', 'Apa warna favoritku?']);
  assert.equal(h[0].role, 'user');
  assert.equal(h[1].role, 'assistant');
});

test('recentHistory: budget karakter memotong pesan tertua', () => {
  const db = makeDb();
  const ins = db.prepare('INSERT INTO messages (user_id, sender, content, analysis_id) VALUES (1, ?, ?, NULL)');
  ins.run('user', 'A'.repeat(3000));
  ins.run('user', 'B'.repeat(3000));
  ins.run('user', 'C'.repeat(3000));
  ins.run('user', 'D'.repeat(3000));
  ins.run('user', 'E'.repeat(3000));
  const h = recentHistory(db, 1);
  const joined = h.map((m) => m.text).join('');
  assert.ok(joined.length <= 12000);
  assert.ok(!joined.includes('AAAA'));
  assert.ok(joined.includes('EEEE'));
});

test('recentHistory: pagar jumlah baris 1000 untuk riwayat sangat panjang', () => {
  const db = makeDb();
  const ins = db.prepare('INSERT INTO messages (user_id, sender, content, analysis_id) VALUES (1, ?, ?, NULL)');
  db.transaction(() => { for (let i = 0; i < 1200; i++) ins.run('user', 'x'); })();
  const h = recentHistory(db, 1);
  assert.equal(h.length, 1000);
});

test('allAnalyses / lastAnalysis: terbaru dulu dan batasi sesuai budget', () => {
  const db = makeDb();
  const ins = db.prepare('INSERT INTO analyses (user_id, emotions_json, created_at) VALUES (1, ?, ?)');
  for (let i = 0; i < 12; i++) {
    ins.run(JSON.stringify({ faces: [face('happy', 80), face('sad', 15), face('neutral', 5)] }), `2026-01-${String(i + 1).padStart(2, '0')} 10:00:00`);
  }
  const list = allAnalyses(db, 1);
  assert.ok(list.length >= 2 && list.length <= 20);
  assert.equal(list[0].created_at, '2026-01-12 10:00:00');
  assert.equal(lastAnalysis(db, 1).created_at, '2026-01-12 10:00:00');
});

test('answerQuestion mengirim semua analisis + riwayat, dan menanganinya bila AI gagal', async () => {
  const db = makeDb();
  let seen = null;
  const mock = {
    ask: async (payload) => { seen = payload; return 'Jawaban dari AI'; },
  };
  assert.equal(await answerQuestion(db, 1, 'Apa hasilnya?', mock), 'Jawaban dari AI');
  assert.equal(seen.question, 'Apa hasilnya?');
  assert.ok(Array.isArray(seen.analysis));
  assert.ok(Array.isArray(seen.history));

  const broken = { ask: async () => { throw new ai.AIError('network', 'Tidak bisa terhubung ke Ollama.'); } };
  const msg = await answerQuestion(db, 1, 'Apa hasilnya?', broken);
  assert.ok(msg.includes('Tidak bisa terhubung ke Ollama.'));
});

test('answerQuestionStream meneruskan token dan melempar galat ke pemanggil', async () => {
  const db = makeDb();
  const mock = {
    askStream: async ({ onToken }) => { onToken('Halo '); onToken('dunia'); return 'Halo dunia'; },
  };
  const parts = [];
  const out = await answerQuestionStream(db, 1, 'Hai', { onToken: (t) => parts.push(t) }, mock);
  assert.equal(out, 'Halo dunia');
  assert.deepEqual(parts, ['Halo ', 'dunia']);

  const cancel = new ai.AIError('cancel', 'Jawaban dibatalkan.');
  await assert.rejects(
    () => answerQuestionStream(db, 1, 'Hai', {}, { askStream: async () => { throw cancel; } }),
    (e) => e.code === 'cancel',
  );
});

test('ai.describeAnalysis: kosong, tunggal, dan banyak pemindaian', () => {
  assert.match(ai.describeAnalysis(null), /Belum ada foto/);
  const one = ai.describeAnalysis({ faces: [face('happy', 80)] });
  assert.match(one, /Foto terakhir/);
  assert.match(one, /Wajah 1: senang 80%/);
  // Emosi 0% tetap dikirim supaya AI bisa membandingkan mis. netral / senang tanpa mengira "tidak ada".
  assert.match(one, /senang 80%,[^.]*\bnetral 0%/);
  const many = ai.describeAnalysis([
    { created_at: '2026-01-02 10:00:00', faces: [face('sad', 70)] },
    { created_at: '2026-01-01 10:00:00', faces: [face('happy', 90)] },
  ]);
  assert.match(many, /Pemindaian terbaru \(10:00\)/);
  assert.match(many, /Pemindaian 2/);
  assert.match(many, /Wajah 1: sedih 70%/);
  assert.match(many, /Wajah 1: senang 90%/);
});

test('ai.buildSystem menyertakan fakta perbandingan yang dihitung server', () => {
  const a = [{ faces: [face('sad', 100)] }];
  const s1 = ai.buildSystem(a, 'kalau dibandingkan dengan senang, apa bedanya?');
  assert.match(s1, /sedih 100% vs senang 0%, selisih 100 poin/);
  assert.match(s1, /jauh, bukan berdekatan/);
  assert.match(s1, /senang tidak terbaca/);

  const s2 = ai.buildSystem(a, 'berdekatan maksudnya');
  assert.match(s2, /Kata "berdekatan" pada pertanyaan tidak tepat/);

  const s3 = ai.buildSystem([{ faces: [face('sad', 55), face('happy', 50)] }], 'wajah 2 dibanding wajah 1');
  assert.ok(s3.includes('DATA HASIL'));
});

test('ai.normalizeHistory dan cleanReply', () => {
  assert.deepEqual(
    ai.normalizeHistory([{ role: 'assistant', text: 'A' }, { role: 'user', text: 'B' }, { role: 'user', text: 'C' }]),
    [{ role: 'user', text: 'B\nC' }],
  );
  assert.equal(ai.cleanReply('**Tebal**\n# Judul\n`kode`'), 'Tebal\nJudul\nkode');
});

test('ai.askStream meneruskan token dari SSE (Ollama / OpenAI-compatible)', async () => {
  const chunks = ['data: {"choices":[{"delta":{"content":"Wajah "}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"1 **senang**"}}]}\n\n',
    'data: [DONE]\n\n'];
  const orig = global.fetch;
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
    const parts = [];
    const cfg = { provider: 'ollama', ollama: { model: 'llama3.2', baseUrl: 'http://127.0.0.1:11434' }, timeoutMs: 5000 };
    const out = await ai.askStream({ question: 'Halo', history: [], analysis: null, onToken: (t) => parts.push(t) }, cfg);
    assert.equal(out, 'Wajah 1 senang');
    assert.deepEqual(parts, ['Wajah ', '1 senang']);
  } finally {
    global.fetch = orig;
  }
});

test('replyEngine: sapaan pendek pakai template, pertanyaan panjang ke AI', () => {
  assert.equal(wantsAI('Halo'), false);
  assert.equal(wantsAI('Jelaskan kenapa wajah 1 terlihat senang?'), true);
  assert.equal(typeof generateTextReply('Halo'), 'string');
  assert.ok(matchIntent('Halo'));
});

test('chatStore: hapus pesan terpilih dan opsi alsoAnalyses', () => {
  const db = makeDb();
  db.prepare('INSERT INTO users (id, username) VALUES (1, ?)').run('u1');
  db.prepare('INSERT INTO analyses (id, user_id, emotions_json, created_at) VALUES (1, 1, ?, ?)').run('{}', '2026-01-01');
  const ins = db.prepare('INSERT INTO messages (user_id, sender, content, analysis_id) VALUES (1, ?, ?, ?)');
  ins.run('user', '__PHOTO__', 1);
  ins.run('bot', 'Hasil', 1);
  ins.run('user', 'Pesan biasa', null);

  assert.deepEqual(parseIds(['1', 3, 3]), [1, 3]);
  assert.equal(parseIds([]), null);

  let r = handleDeleteMessages(db, '', 1, { ids: [3] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.deletedIds, [3]);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM analyses').get().c, 1);

  r = handleDeleteMessages(db, '', 1, { ids: [2], alsoAnalyses: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.deletedIds.sort((a, b) => a - b), [1, 2]);
  assert.equal(r.body.deletedAnalyses, 1);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM analyses').get().c, 0);
});
