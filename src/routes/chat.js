const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../db');
const cfg = require('../config');
const { requireAuth } = require('../middleware/auth');
const asyncHandler = require('../middleware/asyncHandler');
const { EMOTION_KEYS } = require('../bot/jokes');
const { generateAnalysisReply, generateNoFaceReply, generateTextReply, wantsAI } = require('../bot/replyEngine');
const ai = require('../ai');
const { answerQuestion, answerQuestionStream } = require('../aiChat');
const { handleDeleteMessages } = require('../chatStore');

const router = express.Router();
router.use(requireAuth);

const PHOTO_MARK = '__PHOTO__';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: cfg.MAX_UPLOAD, files: 1, fields: 5 } });

const q = {
  settings: db.prepare('SELECT save_photo FROM settings WHERE user_id = ?'),
  insertAnalysis: db.prepare(
    `INSERT INTO analyses (user_id, image_path, dominant_emotion, confidence, emotions_json, face_count, joke)
     VALUES (@user_id, @image_path, @dominant, @confidence, @emotions_json, @face_count, @joke)`
  ),
  insertMessage: db.prepare('INSERT INTO messages (user_id, sender, content, analysis_id) VALUES (?, ?, ?, ?)'),
  getMessage: db.prepare('SELECT * FROM messages WHERE id = ?'),
  getAnalysis: db.prepare('SELECT * FROM analyses WHERE id = ? AND user_id = ?'),
  history: db.prepare('SELECT * FROM messages WHERE user_id = ? ORDER BY id DESC LIMIT ?'),
  historyBefore: db.prepare('SELECT * FROM messages WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT ?'),
};

function handleUpload(req, res, next) {
  upload.single('photo')(req, res, (err) => {
    if (!err) return next();
    res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Ukuran foto maksimal 5 MB.' : 'Upload foto gagal.' });
  });
}

// Validasi tipe file dari isi file (magic bytes), bukan dari nama/header.
function detectImage(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

const round1 = (n) => Math.round(n * 10) / 10;

// Memvalidasi hasil deteksi yang dikirim browser.
function parseResult(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const W = Number(data && data.imageWidth);
  const H = Number(data && data.imageHeight);
  if (!(W > 0 && H > 0 && W <= 10000 && H <= 10000)) return null;
  if (!Array.isArray(data.faces) || data.faces.length > 30) return null;

  const faces = [];
  for (const f of data.faces) {
    const emotions = {};
    let sum = 0;
    for (const k of EMOTION_KEYS) {
      const v = Number(f && f.emotions && f.emotions[k]);
      if (!Number.isFinite(v) || v < 0 || v > 100.01) return null;
      emotions[k] = v;
      sum += v;
    }
    if (sum <= 0) return null;
    for (const k of EMOTION_KEYS) emotions[k] = round1((emotions[k] / sum) * 100);
    const b = f.box || {};
    const x = Math.max(0, Math.round(Number(b.x)));
    const y = Math.max(0, Math.round(Number(b.y)));
    const w = Math.min(W - x, Math.round(Number(b.w)));
    const h = Math.min(H - y, Math.round(Number(b.h)));
    if (![x, y, w, h].every(Number.isFinite) || w < 1 || h < 1) return null;
    const dominant = EMOTION_KEYS.reduce((a, c) => (emotions[c] > emotions[a] ? c : a), EMOTION_KEYS[0]);
    const score = Math.min(1, Math.max(0, Math.round(Number(f.score) * 100) / 100 || 0));
    faces.push({ box: { x, y, w, h }, score, dominant, confidence: emotions[dominant], emotions });
  }
  faces.forEach((f, i) => { f.index = i + 1; });
  return { imageWidth: Math.round(W), imageHeight: Math.round(H), faces };
}

// Emosi dominan satu foto: yang paling banyak muncul antar wajah (seri: total probabilitas terbesar).
function overallDominant(faces) {
  const agg = {};
  for (const f of faces) {
    const a = (agg[f.dominant] = agg[f.dominant] || { n: 0, sum: 0 });
    a.n += 1;
    a.sum += f.confidence;
  }
  const best = Object.entries(agg).sort((a, b) => b[1].n - a[1].n || b[1].sum - a[1].sum)[0];
  return { emotion: best[0], confidence: round1(best[1].sum / best[1].n) };
}

function toAnalysis(row) {
  let data = {};
  try { data = JSON.parse(row.emotions_json); } catch { /* data rusak diabaikan */ }
  return {
    id: row.id, createdAt: row.created_at, dominant: row.dominant_emotion, confidence: row.confidence,
    faceCount: row.face_count, hasPhoto: !!row.image_path, imageWidth: data.imageWidth, imageHeight: data.imageHeight,
    summary: data.summary || null, faces: data.faces || [], joke: row.joke,
  };
}

function hydrate(m, cache = {}) {
  const out = { id: m.id, sender: m.sender, content: m.content, createdAt: m.created_at, analysis: null };
  if (m.analysis_id) {
    if (cache[m.analysis_id] === undefined) {
      const row = q.getAnalysis.get(m.analysis_id, m.user_id);
      cache[m.analysis_id] = row ? toAnalysis(row) : null;
    }
    out.analysis = cache[m.analysis_id];
  }
  return out;
}

// Status asisten AI untuk antarmuka (kunci API tidak pernah dikirim ke browser)
router.get('/ai-status', (req, res) => {
  const st = ai.status();
  res.json({ enabled: st.enabled, provider: st.provider, label: st.label, model: st.model });
});

router.get('/history', (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 40, 1), 100);
  const before = parseInt(req.query.before, 10);
  const search = String(req.query.q || '').trim().slice(0, 100);
  let rows;
  if (search) {
    const like = `%${search.replace(/[%_]/g, '\\$&')}%`;
    const sql = before
      ? "SELECT * FROM messages WHERE user_id = ? AND id < ? AND content LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT ?"
      : "SELECT * FROM messages WHERE user_id = ? AND content LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT ?";
    rows = before
      ? db.prepare(sql).all(req.user.id, before, like, limit)
      : db.prepare(sql).all(req.user.id, like, limit);
  } else {
    rows = before ? q.historyBefore.all(req.user.id, before, limit) : q.history.all(req.user.id, limit);
  }
  const cache = {};
  res.json({ messages: rows.reverse().map((m) => hydrate(m, cache)), hasMore: rows.length === limit, q: search });
});

// Jawaban AI mengalir per potongan (SSE); tombol batal di browser memutus koneksi ini.
router.post('/text/stream', asyncHandler(async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 2000);
  if (!text) return res.status(400).json({ error: 'Pesan tidak boleh kosong.' });

  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  const send = (obj) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(obj)}\n\n`); };
  const ctrl = new AbortController();
  let closedByClient = false;
  res.on('close', () => {
    if (!res.writableEnded) { closedByClient = true; ctrl.abort(); }
  });

  const useAI = ai.status().enabled && wantsAI(text);
  let reply = '';
  try {
    if (useAI) {
      reply = await answerQuestionStream(db, req.user.id, text, {
        signal: ctrl.signal,
        onToken: (piece) => { if (!closedByClient) send({ type: 'token', text: piece }); },
      });
    } else {
      reply = generateTextReply(text);
    }
    if (closedByClient) return;
    const ids = db.transaction(() => [
      q.insertMessage.run(req.user.id, 'user', text, null).lastInsertRowid,
      q.insertMessage.run(req.user.id, 'bot', reply, null).lastInsertRowid,
    ])();
    send({ type: 'done', userMessage: hydrate(q.getMessage.get(ids[0])), botMessage: hydrate(q.getMessage.get(ids[1])) });
  } catch (e) {
    if (closedByClient || (e && e.code === 'cancel')) return;
    console.error(`[ai-stream] ${e && e.code ? e.code : 'error'}: ${e && e.message}`);
    send({ type: 'error', error: e && e.userMessage ? e.userMessage : 'Terjadi masalah saat menghubungi asisten AI. Coba lagi.' });
  } finally {
    if (!res.writableEnded) res.end();
  }
}));

router.post('/text', asyncHandler(async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 2000);
  if (!text) return res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
  // Pertanyaan lanjutan dijawab AI bila diaktifkan; selain itu (atau untuk sapaan pendek) memakai template.
  const reply = ai.status().enabled && wantsAI(text)
    ? await answerQuestion(db, req.user.id, text)
    : generateTextReply(text);
  const ids = db.transaction(() => [
    q.insertMessage.run(req.user.id, 'user', text, null).lastInsertRowid,
    q.insertMessage.run(req.user.id, 'bot', reply, null).lastInsertRowid,
  ])();
  res.status(201).json({ userMessage: hydrate(q.getMessage.get(ids[0])), botMessage: hydrate(q.getMessage.get(ids[1])) });
}));

router.post('/analyze', handleUpload, asyncHandler(async (req, res) => {
  const userId = req.user.id;
  const result = parseResult(req.body.result);
  if (!result) return res.status(400).json({ error: 'Data hasil analisis tidak valid.' });

  // Tidak ada wajah: balas ramah, tidak masuk statistik
  if (result.faces.length === 0) {
    const ids = db.transaction(() => [
      q.insertMessage.run(userId, 'user', PHOTO_MARK, null).lastInsertRowid,
      q.insertMessage.run(userId, 'bot', generateNoFaceReply(), null).lastInsertRowid,
    ])();
    return res.status(201).json({ userMessage: hydrate(q.getMessage.get(ids[0])), botMessage: hydrate(q.getMessage.get(ids[1])) });
  }

  const reply = await generateAnalysisReply(result.faces, { userKey: userId });
  const overall = overallDominant(result.faces);

  // Simpan foto hanya jika pengguna mengaktifkan opsi tersebut
  let imagePath = null;
  let absPath = null;
  const setting = q.settings.get(userId);
  if (setting && setting.save_photo && req.file) {
    const type = detectImage(req.file.buffer);
    if (type) {
      const dir = path.join(cfg.UPLOAD_DIR, String(userId));
      fs.mkdirSync(dir, { recursive: true });
      const name = `${crypto.randomUUID()}.${type.ext}`;
      absPath = path.join(dir, name);
      fs.writeFileSync(absPath, req.file.buffer);
      imagePath = `${userId}/${name}`;
    }
  }

  try {
    const ids = db.transaction(() => {
      const analysisId = q.insertAnalysis.run({
        user_id: userId, image_path: imagePath, dominant: overall.emotion, confidence: overall.confidence,
        emotions_json: JSON.stringify({ imageWidth: result.imageWidth, imageHeight: result.imageHeight, summary: reply.summary, faces: reply.faces }),
        face_count: result.faces.length, joke: reply.text,
      }).lastInsertRowid;
      return [
        q.insertMessage.run(userId, 'user', PHOTO_MARK, analysisId).lastInsertRowid,
        q.insertMessage.run(userId, 'bot', reply.text, analysisId).lastInsertRowid,
      ];
    })();
    res.status(201).json({ userMessage: hydrate(q.getMessage.get(ids[0])), botMessage: hydrate(q.getMessage.get(ids[1])) });
  } catch (err) {
    if (absPath) fs.rmSync(absPath, { force: true });
    console.error('[analyze]', err);
    res.status(500).json({ error: 'Gagal menyimpan hasil analisis.' });
  }
}));

// Menghapus pesan terpilih (bukan seluruh chat). Body: { ids: [..], alsoAnalyses?: boolean }
router.delete('/messages', (req, res) => {
  const r = handleDeleteMessages(db, cfg.UPLOAD_DIR, req.user.id, req.body);
  res.status(r.status).json(r.body);
});

router.get('/photo/:id', (req, res) => {
  const row = q.getAnalysis.get(parseInt(req.params.id, 10) || 0, req.user.id);
  if (!row || !row.image_path) return res.status(404).json({ error: 'Foto tidak ditemukan.' });
  const abs = path.resolve(cfg.UPLOAD_DIR, row.image_path);
  if (!abs.startsWith(path.resolve(cfg.UPLOAD_DIR) + path.sep) || !fs.existsSync(abs)) return res.status(404).json({ error: 'Foto tidak ditemukan.' });
  res.set('Cache-Control', 'private, max-age=3600');
  res.sendFile(row.image_path, { root: cfg.UPLOAD_DIR });
});

module.exports = router;
