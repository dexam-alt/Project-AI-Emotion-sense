const ai = require('./src/ai');
const cfg = require('./src/config');
const c = { ...cfg.AI, ollama: { ...cfg.AI.ollama, model: 'qwen2.5:3b' } };
const analysis = {
  created_at: '2026-12-22 13:03:00',
  faces: [{ index: 1, dominant: 'sad', confidence: 100, emotions: { happy: 0, sad: 100, angry: 0, surprised: 0, neutral: 0, fearful: 0, disgusted: 0 } }],
};
console.log('MODEL:', c.ollama.model);
console.log('--- SYSTEM ---\n' + ai.buildSystem([analysis], 'kalau dibandingkan dengan senang, apa bedanya?') + '\n');
const qs = [
  'wajah 1 expresinya bagaimana?',
  'kalau di bandingkan dengan senang, apa bedanya?',
  'berdekatan maksudnya',
  'kenapa begitu',
  'kalau dengan netral, apa bedanya',
];
(async () => {
  const history = [];
  for (const q of qs) {
    const t0 = Date.now();
    const out = await ai.ask({ analysis: [analysis], history, question: q }, c);
    console.log(`Q: ${q}\nA: ${out}\n(${Date.now() - t0} ms)\n`);
    history.push({ role: 'user', text: q }, { role: 'assistant', text: out });
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
