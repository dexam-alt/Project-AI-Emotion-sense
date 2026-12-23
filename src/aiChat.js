// Menjawab pertanyaan lanjutan pengguna dengan AI, berdasarkan hasil pemindaian terakhir mereka.
// db dan modul AI diberikan dari luar supaya mudah diuji.
const ai = require('./ai');

const PHOTO_MARK = '__PHOTO__';

// Hasil analisis terakhir milik pengguna, dalam bentuk { faces: [...] }
function lastAnalysis(db, userId) {
  const list = allAnalyses(db, userId, 1);
  return list[0] || null;
}

// Semua hasil pemindaian pengguna (terbaru dulu), dibatasi jumlah dan ukuran agar aman untuk konteks model.
const ANALYSIS_MAX = 20;
const ANALYSIS_CHAR_BUDGET = 6000;

function allAnalyses(db, userId, limit = ANALYSIS_MAX) {
  const rows = db.prepare('SELECT emotions_json, created_at FROM analyses WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit);
  const out = [];
  let chars = 0;
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.emotions_json);
      if (!parsed || !Array.isArray(parsed.faces) || !parsed.faces.length) continue;
      const item = { created_at: row.created_at, faces: parsed.faces, imageWidth: parsed.imageWidth, imageHeight: parsed.imageHeight };
      const size = JSON.stringify(item.faces).length;
      if (out.length && chars + size > ANALYSIS_CHAR_BUDGET) break;
      out.push(item);
      chars += size;
      if (chars >= ANALYSIS_CHAR_BUDGET) break;
    } catch { /* lewati data rusak */ }
  }
  return out;
}

// Seluruh pesan teks pengguna (tanpa pesan foto dan hasil analisis) sebagai konteks tanya jawab.
// Batas karakter menjaga total konteks tetap aman untuk model lokal (biasanya ~8k token),
// dengan menyisakan ruang untuk instruksi sistem, hasil pemindaian terakhir, dan jawaban.
// Jika riwayat sangat panjang, pesan tertua yang terpotong lebih dulu.
const HISTORY_CHAR_BUDGET = 12000;
// Pagar jumlah baris agar query tidak memindai seluruh tabel pada akun dengan riwayat sangat panjang.
const HISTORY_MAX_ROWS = 1000;

function recentHistory(db, userId, limit = 0) {
  const cap = limit > 0 ? limit : HISTORY_MAX_ROWS;
  const rows = db
    .prepare('SELECT sender, content FROM messages WHERE user_id = ? AND analysis_id IS NULL AND content != ? ORDER BY id DESC LIMIT ?')
    .all(userId, PHOTO_MARK, cap);
  const kept = [];
  let chars = 0;
  for (const m of rows) {
    const text = String(m.content || '');
    if (kept.length && chars + text.length > HISTORY_CHAR_BUDGET) break;
    const clipped = text.length > HISTORY_CHAR_BUDGET ? text.slice(-HISTORY_CHAR_BUDGET) : text;
    kept.push({ role: m.sender === 'bot' ? 'assistant' : 'user', text: clipped });
    chars += clipped.length;
    if (chars >= HISTORY_CHAR_BUDGET) break;
  }
  return kept.reverse();
}

/**
 * Selalu mengembalikan teks yang aman ditampilkan ke pengguna (galat diubah menjadi kalimat biasa).
 * @param {{ ask?: Function }} [client] pengganti modul AI untuk pengujian
 */
async function answerQuestion(db, userId, question, client = ai) {
  try {
    return await client.ask({ analysis: allAnalyses(db, userId), history: recentHistory(db, userId), question });
  } catch (e) {
    console.error(`[ai] ${e && e.code ? e.code : 'error'}: ${e && e.message}`);
    const why = e && e.userMessage ? e.userMessage : 'Terjadi masalah saat menghubungi asisten AI.';
    return `Maaf, asisten AI belum bisa menjawab. ${why} Hasil pemindaian di atas tetap bisa dibaca.`;
  }
}

// Versi streaming: galat dilempar ke pemanggil agar SSE bisa mengirim event error yang jelas.
async function answerQuestionStream(db, userId, question, { onToken, signal } = {}, client = ai) {
  const payload = { analysis: allAnalyses(db, userId), history: recentHistory(db, userId), question };
  if (typeof client.askStream === 'function') return client.askStream({ ...payload, onToken, signal });
  const out = await client.ask(payload);
  if (onToken && out) onToken(out);
  return out;
}

module.exports = { answerQuestion, answerQuestionStream, lastAnalysis, allAnalyses, recentHistory };
