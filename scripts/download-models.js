// Menyiapkan model face-api di public/models. TIDAK menebak satu nama file saja.
//
// Cara kerja, per model (SSD MobileNet V1, Face Landmark 68, Face Expression):
//   1. Jika sudah ada dan valid di public/models, dilewati (kecuali --force).
//   2. Cari manifest dengan SEMUA pola nama yang dikenal (lihat src/models.js), di beberapa sumber
//      berurutan: folder --from, paket npm @vladmandic/face-api, lalu beberapa mirror internet.
//   3. Daftar shard (.bin / -shardN) dibaca dari ISI manifest, bukan dikarang.
//   4. Ukuran shard dicocokkan dengan manifest, supaya unduhan terpotong ketahuan.
//   5. Nama file yang benar-benar berhasil dicatat di public/models/models.json
//      (dipakai browser) dan dicetak di ringkasan akhir.
//
// Pemakaian:
//   npm run download-models                      siapkan model yang belum ada
//   npm run download-models -- --force           unduh ulang semuanya
//   npm run download-models -- --check           hanya periksa, tidak mengunduh
//   npm run download-models -- --from <folder>   ambil dari folder lokal (mis. hasil unduh manual)
//   npm run download-models -- --source <url>    pakai mirror sendiri (boleh diulang), menggantikan daftar bawaan
//   npm run download-models -- --verbose         tampilkan semua percobaan, termasuk yang 404
// Variabel lingkungan MODEL_SOURCES (dipisah koma) sama dengan --source.
const fs = require('fs');
const path = require('path');
const { SPECS, manifestNames, manifestGroups, isSafeRelPath, expectedBytes, inspect } = require('../src/models');

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'public', 'models');
const pkgModels = path.join(root, 'node_modules', '@vladmandic', 'face-api', 'model');
const INDEX_FILE = 'models.json';

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const values = (flag) => args.flatMap((a, i) => (a === flag && args[i + 1] ? [args[i + 1]] : []));
const force = has('--force');
const verbose = has('--verbose');

// Mirror bawaan. Semuanya dicoba berurutan sampai satu berhasil.
const DEFAULT_REMOTE = [
  { name: 'jsDelivr: paket npm @vladmandic/face-api', base: 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/' },
  { name: 'GitHub: vladmandic/face-api', base: 'https://raw.githubusercontent.com/vladmandic/face-api/master/model/' },
  { name: 'jsDelivr: GitHub vladmandic/face-api', base: 'https://cdn.jsdelivr.net/gh/vladmandic/face-api@master/model/' },
  { name: 'unpkg: paket npm @vladmandic/face-api', base: 'https://unpkg.com/@vladmandic/face-api/model/' },
  { name: 'GitHub Pages: vladmandic', base: 'https://vladmandic.github.io/face-api/model/' },
  { name: 'GitHub: justadudewhohacks/face-api.js (bobot asli)', base: 'https://raw.githubusercontent.com/justadudewhohacks/face-api.js/master/weights/' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = { 'user-agent': 'emotion-sense-setup (node)' };

function dirSource(name, dir) {
  return {
    name,
    where: dir,
    dead: false,
    async get(file) {
      if (!isSafeRelPath(file)) return { ok: false, reason: 'path tidak aman' };
      try {
        return { ok: true, buf: fs.readFileSync(path.join(dir, file)) };
      } catch (e) {
        return { ok: false, reason: e.code === 'ENOENT' ? 'tidak ada' : e.code || e.message };
      }
    },
  };
}

function httpSource(name, base) {
  const b = base.endsWith('/') ? base : `${base}/`;
  return {
    name,
    where: b,
    dead: false,
    async get(file) {
      if (!isSafeRelPath(file)) return { ok: false, reason: 'path tidak aman' };
      const url = new URL(file.split('/').map(encodeURIComponent).join('/'), b).href;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000), redirect: 'follow' });
          if (res.status === 200) return { ok: true, buf: Buffer.from(await res.arrayBuffer()) };
          return { ok: false, reason: `HTTP ${res.status}` };
        } catch (e) {
          const why = (e.cause && (e.cause.code || e.cause.message)) || e.name || e.message;
          if (attempt === 2) return { ok: false, reason: `jaringan: ${why}`, network: true };
          await sleep(800);
        }
      }
      return { ok: false, reason: 'jaringan', network: true };
    },
  };
}

function buildSources() {
  const sources = [];
  for (const dir of values('--from')) {
    const abs = path.resolve(dir);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
      console.error(`Folder --from tidak ditemukan: ${abs}`);
      process.exit(1);
    }
    sources.push(dirSource(`folder lokal ${abs}`, abs));
  }
  if (fs.existsSync(pkgModels)) sources.push(dirSource('node_modules/@vladmandic/face-api/model', pkgModels));

  const custom = [...values('--source'), ...String(process.env.MODEL_SOURCES || '').split(',').map((s) => s.trim()).filter(Boolean)];
  const remote = custom.length ? custom.map((u) => ({ name: `sumber kustom ${u}`, base: u })) : DEFAULT_REMOTE;
  for (const r of remote) sources.push(httpSource(r.name, r.base));
  return sources;
}

// Mencari satu model di semua sumber. Mengembalikan data file yang sudah terverifikasi, atau null.
async function fetchModel(spec, sources, attempts) {
  for (const src of sources) {
    if (src.dead) {
      attempts.push({ source: src.name, file: '-', reason: 'dilewati, host tidak terjangkau pada percobaan sebelumnya' });
      continue;
    }
    for (const candidate of manifestNames(spec.stems)) {
      if (src.dead) break;
      const first = await src.get(candidate);
      if (!first.ok) {
        attempts.push({ source: src.name, file: candidate, reason: first.reason });
        if (first.network) src.dead = true; // host tidak terjangkau: jangan buang waktu mencoba nama lain
        continue;
      }
      let groups = null;
      try { groups = manifestGroups(JSON.parse(first.buf.toString('utf8'))); } catch { /* bukan JSON */ }
      if (!groups) { attempts.push({ source: src.name, file: candidate, reason: 'ada, tetapi bukan manifest model yang valid' }); continue; }
      const shardNames = groups.flatMap((g) => g.paths);
      if (!shardNames.every(isSafeRelPath)) { attempts.push({ source: src.name, file: candidate, reason: 'manifest berisi path shard yang tidak aman' }); continue; }

      const shards = [];
      let problem = null;
      for (const g of groups) {
        let actual = 0;
        for (const p of g.paths) {
          const s = await src.get(p);
          if (!s.ok) { problem = `shard ${p}: ${s.reason}`; break; }
          shards.push({ name: p, buf: s.buf });
          actual += s.buf.length;
        }
        if (problem) break;
        const want = expectedBytes(g);
        if (actual < want) { problem = `ukuran shard ${actual} byte, manifest meminta ${want} byte (unduhan terpotong?)`; break; }
        if (actual !== want) console.warn(`  ! ukuran shard ${actual} byte berbeda dari perkiraan manifest (${want}), tetap dipakai`);
      }
      if (problem) { attempts.push({ source: src.name, file: candidate, reason: problem }); continue; }
      return { source: src.name, manifest: { name: candidate, buf: first.buf }, shards };
    }
  }
  return null;
}

function writeAtomic(file, buf) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
}

function readOldIndex() {
  try { return JSON.parse(fs.readFileSync(path.join(outDir, INDEX_FILE), 'utf8')); } catch { return null; }
}

function writeIndex(downloadedFrom) {
  const old = readOldIndex();
  const { found } = inspect(outDir);
  const models = {};
  for (const [key, r] of Object.entries(found)) {
    const oldEntry = old && old.models && old.models[key];
    models[key] = {
      manifest: r.manifest,
      files: r.files,
      source: downloadedFrom[key] || (oldEntry && oldEntry.manifest === r.manifest ? oldEntry.source : 'file lokal'),
    };
  }
  writeAtomic(path.join(outDir, INDEX_FILE), Buffer.from(`${JSON.stringify({ generatedAt: new Date().toISOString(), models }, null, 2)}\n`));
  return models;
}

function printModels(models) {
  for (const spec of SPECS) {
    const m = models[spec.key];
    if (!m) { console.log(`  [KOSONG] ${spec.label}`); continue; }
    console.log(`  [OK] ${spec.label}`);
    console.log(`       manifest : ${m.manifest}`);
    console.log(`       bobot    : ${m.files.filter((f) => f !== m.manifest).join(', ')}`);
    console.log(`       sumber   : ${m.source}`);
  }
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });

  if (has('--check')) {
    const { found, missing } = inspect(outDir);
    const models = {};
    const old = readOldIndex();
    for (const [k, r] of Object.entries(found)) models[k] = { manifest: r.manifest, files: r.files, source: (old && old.models && old.models[k] && old.models[k].source) || 'file lokal' };
    console.log(`Pemeriksaan ${path.relative(root, outDir)}:`);
    printModels(models);
    if (missing.length) { console.error('\nModel belum lengkap. Jalankan: npm run download-models'); process.exit(1); }
    console.log('\nSemua model lengkap.');
    return;
  }

  const sources = buildSources();
  const downloadedFrom = {};
  const failed = [];
  const attemptsByModel = {};

  for (const spec of SPECS) {
    if (!force && inspect(outDir).found[spec.key]) {
      console.log(`- ${spec.label}: sudah ada, dilewati`);
      continue;
    }
    process.stdout.write(`- ${spec.label}: mencari... `);
    const attempts = [];
    const r = await fetchModel(spec, sources, attempts);
    if (verbose) { console.log(''); attempts.forEach((a) => console.log(`    x ${a.source} / ${a.file} -> ${a.reason}`)); }
    if (!r) { console.log('GAGAL'); failed.push(spec); attemptsByModel[spec.key] = attempts; continue; }

    writeAtomic(path.join(outDir, r.manifest.name), r.manifest.buf);
    const seen = new Set();
    for (const s of r.shards) {
      if (seen.has(s.name)) continue;
      seen.add(s.name);
      writeAtomic(path.join(outDir, s.name), s.buf);
    }
    downloadedFrom[spec.key] = r.source;
    console.log(`berhasil (${r.manifest.name} + ${seen.size} file bobot, dari ${r.source})`);
  }

  const models = writeIndex(downloadedFrom);
  if (Object.keys(models).length) {
    console.log('\nNama file yang benar-benar terpakai (dicatat di public/models/models.json):');
    printModels(models);
  }

  if (failed.length) {
    console.error('\nModel berikut belum berhasil disiapkan:');
    for (const spec of failed) {
      console.error(`\n  ${spec.label}`);
      const list = attemptsByModel[spec.key] || [];
      if (verbose) { console.error('    (semua percobaan sudah ditampilkan di atas)'); continue; }
      const shown = list.filter((a) => !/^HTTP 404$|^tidak ada$/.test(a.reason));
      shown.slice(0, 12).forEach((a) => console.error(`    x ${a.source} / ${a.file} -> ${a.reason}`));
      const notFound = list.length - shown.length;
      if (notFound > 0) console.error(`    (${notFound} percobaan lain: file tidak ditemukan; tambahkan --verbose untuk melihat semuanya)`);
    }
    const allNetwork = sources.filter((s) => s.where.startsWith('http')).every((s) => s.dead);
    console.error('\nLangkah berikutnya:');
    if (allNetwork) console.error('  - Semua sumber internet tidak terjangkau. Periksa koneksi, VPN, atau proxy, lalu ulangi.');
    console.error('  - Jalankan "npm install" lagi: paket @vladmandic/face-api membawa folder model, dan skrip ini membacanya otomatis.');
    console.error('  - Atau unduh folder "model" dari https://github.com/vladmandic/face-api secara manual, lalu jalankan:');
    console.error('      npm run download-models -- --from <folder-model-hasil-unduhan>');
    process.exit(1);
  }
  console.log('\nSelesai. Model siap di public/models.');
}

main().catch((err) => {
  console.error(`Skrip berhenti karena kesalahan tak terduga: ${err.message}`);
  process.exit(1);
});
