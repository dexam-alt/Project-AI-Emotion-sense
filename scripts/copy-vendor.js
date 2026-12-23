// Menyalin library front-end dari node_modules ke public/vendor (agar bisa offline, tanpa CDN)
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dest = path.join(root, 'public', 'vendor');
fs.mkdirSync(dest, { recursive: true });

const jobs = [
  { out: 'face-api.js', from: ['node_modules/@vladmandic/face-api/dist/face-api.js'] },
  { out: 'chart.umd.js', from: ['node_modules/chart.js/dist/chart.umd.js', 'node_modules/chart.js/dist/chart.umd.min.js'] },
];

for (const job of jobs) {
  const src = job.from.map((p) => path.join(root, p)).find((p) => fs.existsSync(p));
  if (!src) {
    console.warn(`[vendor] Tidak menemukan sumber untuk ${job.out}. Jalankan "npm install" lagi.`);
    continue;
  }
  fs.copyFileSync(src, path.join(dest, job.out));
  console.log(`[vendor] ${job.out} OK`);
}
