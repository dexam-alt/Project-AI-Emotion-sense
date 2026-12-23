// Mesin balasan bot (rule-based).
// Fungsi generateReply(emotion, confidence, opts) sengaja dibuat async dan mengembalikan objek,
// sehingga isinya bisa diganti dengan panggilan LLM nanti tanpa mengubah route.
const J = require('./jokes');

const lastPick = new Map();

// Pilih acak, tetapi tidak pernah sama dengan pilihan sebelumnya untuk kunci yang sama.
function pick(list, key) {
  if (list.length === 1) return list[0];
  let i = Math.floor(Math.random() * list.length);
  const prev = lastPick.get(key);
  if (prev === i) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
  lastPick.set(key, i);
  return list[i];
}

const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));

// Emosi kedua baru disebut jika porsinya sedikitnya segini (persen)
const SECONDARY_MIN = 20;

/**
 * @param {string} emotion  salah satu dari EMOTION_KEYS
 * @param {number} confidence  persen 0..100
 * @param {{secondary?: {emotion: string, prob: number}, userKey?: string|number}} [opts]
 * @returns {Promise<{look: string, note: string, explain: string, quip: string, text: string, tier: string}>}
 *   explain = penjelasan ekspresi (look + catatan), quip = candaan, text = gabungan untuk riwayat/CSV
 */
async function generateReply(emotion, confidence, opts = {}) {
  const bank = J.BANK[emotion] || J.BANK.neutral;
  const uk = opts.userKey ?? 'anon';
  const tier = confidence >= 85 ? 'high' : 'mid';
  const look = pick(bank[tier], `${uk}:${emotion}:${tier}`);
  const quip = pick(bank.quips, `${uk}:${emotion}:quip`);

  const notes = [];
  const sec = opts.secondary;
  const secTemplates = sec && J.SECONDARY_NOTES[sec.emotion];
  if (secTemplates && sec.prob >= SECONDARY_MIN) {
    notes.push(fill(pick(secTemplates, `${uk}:sec:${sec.emotion}`), { pct: Math.round(sec.prob) }));
  }
  if (confidence < 50) notes.push(pick(J.HEDGES, `${uk}:hedge`));

  const note = notes.join(' ');
  const explain = [look, note].filter(Boolean).join(' ');
  return { look, note, explain, quip, tier, text: [explain, quip].join(' ') };
}

function groupSummary(faces, userKey) {
  const n = faces.length;
  const counts = {};
  for (const f of faces) counts[f.dominant] = (counts[f.dominant] || 0) + 1;
  const kinds = Object.keys(counts);
  if (kinds.length === 1) {
    return fill(pick(J.GROUP_SAME, `${userKey}:gsame`), { n, label: J.LABELS[kinds[0]].toLowerCase() });
  }
  const text = kinds
    .sort((a, b) => counts[b] - counts[a])
    .map((k) => `${counts[k]} ${J.LABELS[k].toLowerCase()}`)
    .join(', ');
  return fill(pick(J.GROUP_MIXED, `${userKey}:gmixed`), { n, counts: text });
}

/**
 * Membuat komentar untuk semua wajah dalam satu foto.
 * @param {Array<{dominant: string, confidence: number, emotions: Object<string, number>}>} faces
 */
async function generateAnalysisReply(faces, { userKey = 'anon' } = {}) {
  const out = [];
  for (const f of faces) {
    const ranked = Object.entries(f.emotions).sort((a, b) => b[1] - a[1]);
    const second = ranked.find(([k]) => k !== f.dominant);
    const comment = await generateReply(f.dominant, f.confidence, {
      userKey,
      secondary: second ? { emotion: second[0], prob: second[1] } : null,
    });
    out.push({ ...f, comment });
  }
  const summary = faces.length > 1 ? groupSummary(faces, userKey) : null;
  const lines = out.map((f) => (faces.length > 1 ? `Wajah ${f.index}: ${f.comment.text}` : f.comment.text));
  const text = (summary ? [summary, ...lines] : lines).join('\n');
  return { faces: out, summary, text };
}

function generateNoFaceReply() {
  return pick(J.NO_FACE, 'noface');
}

// Mengenali percakapan ringan (sapaan, bantuan, terima kasih, dst). Mengembalikan balasan atau null.
function matchIntent(raw) {
  const t = ` ${String(raw || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()} `;
  const has = (...words) => words.some((w) => t.includes(` ${w} `));
  if (t.includes(' akura') || has('salah', 'ngawur')) return J.ACCURACY;
  if (has('bantuan', 'help', 'menu', 'cara', 'gimana', 'bagaimana', 'tolong')) return J.HELP;
  if (has('terima kasih', 'makasih', 'terimakasih', 'thanks', 'thx')) return pick(J.THANKS, 'thanks');
  if (has('siapa kamu', 'kamu siapa', 'apa ini', 'emotion sense')) return J.ABOUT;
  if (has('halo', 'hai', 'hi', 'hello', 'hey', 'pagi', 'siang', 'sore', 'malam', 'assalamualaikum', 'permisi')) {
    return pick(J.GREETINGS, 'greet');
  }
  return null;
}

function generateTextReply(raw) {
  return matchIntent(raw) || pick(J.FALLBACKS, 'fallback');
}

// Apakah pesan ini sebaiknya dijawab AI? Pesan pendek yang cocok dengan percakapan ringan ("Halo", "Bantuan")
// tetap dijawab template agar cepat; kalimat yang lebih panjang atau berupa pertanyaan diserahkan ke AI.
function wantsAI(raw) {
  const words = String(raw || '').trim().split(/\s+/).filter(Boolean).length;
  return !(words <= 3 && matchIntent(raw));
}

module.exports = { generateReply, generateAnalysisReply, generateNoFaceReply, generateTextReply, matchIntent, wantsAI };
