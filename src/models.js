// Pengetahuan bersama tentang model face-api: daftar model, pola nama file yang dikenal,
// cara membaca manifest, dan pemeriksaan isi folder. Dipakai oleh server.js dan scripts/download-models.js.
//
// Kenapa ada banyak pola nama: setiap sumber model menamai file dengan cara berbeda, misalnya
//   <nama>-weights_manifest.json + <nama>.bin          (repo vladmandic/face-api)
//   <nama>-weights_manifest.json + <nama>-shard1, -shard2 (repo asli face-api.js)
//   <nama>.json + <nama>.bin                           (format lain)
// Karena itu nama file TIDAK ditebak satu per satu: kita coba semua pola, lalu daftar shard
// dibaca dari isi manifest, bukan dikarang.
const fs = require('fs');
const path = require('path');

// stems = nama dasar yang mungkin dipakai sumber model (urutan = prioritas)
const SPECS = [
  {
    key: 'ssdMobilenetv1',
    label: 'SSD MobileNet V1 (detektor wajah)',
    stems: ['ssd_mobilenetv1_model', 'ssd_mobilenetv1', 'ssd_mobilenet_v1_model', 'ssd_mobilenet_v1'],
  },
  {
    key: 'faceLandmark68Net',
    label: 'Face Landmark 68 titik',
    stems: ['face_landmark_68_model', 'face_landmark_68'],
  },
  {
    key: 'faceExpressionNet',
    label: 'Face Expression (7 emosi)',
    stems: ['face_expression_model', 'face_expression', 'face_expression_recognition_model'],
  },
];

const manifestNames = (stems) => stems.flatMap((s) => [`${s}-weights_manifest.json`, `${s}.json`]);

// Manifest bisa berupa array grup (format face-api.js) atau objek { weightsManifest: [...] } (format TF.js).
function manifestGroups(manifest) {
  const groups = Array.isArray(manifest) ? manifest : manifest && manifest.weightsManifest;
  if (!Array.isArray(groups) || groups.length === 0) return null;
  for (const g of groups) {
    if (!g || !Array.isArray(g.paths) || g.paths.length === 0 || !Array.isArray(g.weights)) return null;
  }
  return groups;
}

// Path shard harus relatif dan tidak boleh keluar dari folder model.
function isSafeRelPath(p) {
  if (typeof p !== 'string' || !p || p.length > 200) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(p) || p.startsWith('/') || p.startsWith('\\')) return false;
  return !p.split(/[\\/]/).some((seg) => seg === '..' || seg === '');
}

const DTYPE_BYTES = { float32: 4, int32: 4, bool: 1, uint8: 1, int8: 1, uint16: 2, int16: 2, float16: 2 };

// Total byte bobot yang diharapkan untuk satu grup, dihitung dari shape + dtype di manifest.
function expectedBytes(group) {
  let total = 0;
  for (const w of group.weights) {
    const count = (w.shape || []).reduce((a, b) => a * b, 1);
    const dtype = (w.quantization && w.quantization.dtype) || w.dtype;
    total += count * (DTYPE_BYTES[dtype] || 4);
  }
  return total;
}

// Cari manifest milik satu model di sebuah folder lokal (tanpa menebak: baca isi folder apa adanya).
// Mengembalikan { manifest, files } jika manifest valid dan semua shard-nya ada, atau null.
function resolveInDir(dir, spec) {
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const byLower = new Map(entries.map((e) => [e.toLowerCase(), e]));
  for (const candidate of manifestNames(spec.stems)) {
    const actual = byLower.get(candidate.toLowerCase());
    if (!actual) continue;
    let groups;
    try {
      groups = manifestGroups(JSON.parse(fs.readFileSync(path.join(dir, actual), 'utf8')));
    } catch {
      continue;
    }
    if (!groups) continue;
    const shards = groups.flatMap((g) => g.paths);
    if (!shards.every(isSafeRelPath)) continue;
    const ok = shards.every((s) => {
      try { return fs.statSync(path.join(dir, s)).size > 0; } catch { return false; }
    });
    if (ok) return { manifest: actual, files: [actual, ...shards] };
  }
  return null;
}

// Ringkasan: model mana yang siap di folder tersebut.
function inspect(dir) {
  const found = {};
  const missing = [];
  for (const spec of SPECS) {
    const r = resolveInDir(dir, spec);
    if (r) found[spec.key] = r;
    else missing.push(spec);
  }
  return { found, missing, ok: missing.length === 0 };
}

module.exports = { SPECS, manifestNames, manifestGroups, isSafeRelPath, expectedBytes, resolveInDir, inspect };
