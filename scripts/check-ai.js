#!/usr/bin/env node
// Menguji koneksi ke asisten AI sesuai isi file .env. Pakai: npm run check-ai
const cfg = require('../src/config');
const ai = require('../src/ai');

async function listGeminiModels() {
  try {
    const g = cfg.AI.gemini;
    const res = await fetch(`${g.baseUrl}/models?pageSize=100`, { headers: { 'x-goog-api-key': g.key }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => String(m.name).replace(/^models\//, ''))
      .filter((n) => n.startsWith('gemini'));
  } catch { return []; }
}

(async () => {
  const st = ai.status();
  console.log(`Penyedia : ${st.provider}${st.model ? ` (model: ${st.model})` : ''}`);
  if (!st.enabled) {
    console.log('\nAsisten AI belum aktif. Isi file .env, misalnya:');
    console.log('  GEMINI_API_KEY=kunci_dari_aistudio.google.com/apikey');
    console.log('lalu jalankan perintah ini lagi. (Salin .env.example menjadi .env jika belum ada.)');
    process.exit(1);
  }
  const t0 = Date.now();
  try {
    const out = await ai.ask({
      analysis: { faces: [{ index: 1, dominant: 'happy', confidence: 90, emotions: { happy: 90, neutral: 10 } }] },
      history: [],
      question: 'Jelaskan singkat ekspresi wajah 1.',
    });
    console.log(`Status   : BERHASIL (${Date.now() - t0} ms)\n\nContoh jawaban:\n${out}`);
  } catch (e) {
    console.log(`Status   : GAGAL\nAlasan   : ${e.userMessage || e.message}`);
    if (st.provider === 'gemini' && e.code === 'http_404') {
      const names = await listGeminiModels();
      if (names.length) console.log(`\nModel yang tersedia untuk kunci ini:\n  ${names.slice(0, 20).join('\n  ')}\nSalah satunya bisa dipakai di GEMINI_MODEL pada file .env.`);
    }
    process.exit(1);
  }
})();
