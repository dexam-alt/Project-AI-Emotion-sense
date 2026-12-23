// Deteksi wajah + ekspresi di browser dengan @vladmandic/face-api.
//
// Kenapa wajah di foto grup atau yang buram sering terlewat: SSD MobileNet V1 selalu mengecilkan gambar ke
// 512 piksel. Pada foto dengan banyak orang, tiap wajah jadi sangat kecil dan skornya turun. Karena itu
// deteksi dilakukan dua tahap (semua pakai model yang sama, tanpa unduhan tambahan):
//
//   Tahap 0, jalur dasar: deteksi langsung pada foto utuh (landmark + ekspresi) dengan validasi yang sama seperti
//            versi lama. Wajah yang lolos di sini SELALU dipertahankan, sehingga pipeline baru tidak mungkin
//            lebih buruk daripada versi lama pada foto yang dulu sudah terbaca.
//   Tahap 1, mencari kandidat tambahan: foto dipindai utuh, lalu per potongan (tile) yang tumpang tindih, sehingga
//            wajah kecil tampil lebih besar bagi detektor. Kandidat digabung (NMS).
//   Tahap 2, memverifikasi: tiap kandidat TAMBAHAN (yang belum ditemukan tahap 0) dipotong dengan margin lalu DIPERBESAR, dan dideteksi ulang bersama
//            landmark 68 titik + ekspresi. Kandidat hanya lolos jika skornya cukup DAN susunan landmark
//            masuk akal sebagai wajah (mata di atas hidung di atas mulut, jarak wajar). Ini yang menyaring
//            kepalan tangan, tekstur, dan objek lain yang bukan wajah.
//
// Tiga mode (disimpan di browser): Ketat (setara perilaku lama, paling sedikit salah deteksi), Seimbang
// (default, memindai per bagian), dan Sensitif (wajah kecil atau buram, tetapi lebih mungkin salah deteksi).
// Semua ambang ada di CFG dan MODES. Buka halaman chat dengan ?debug=1 untuk melihat alasan setiap
// kandidat yang ditolak di console.
const FaceDetect = (() => {
  const CFG = {
    modelUrl: '/models',
    maxSide: 1600,          // gambar diperkecil ke sisi terpanjang ini sebelum dianalisis
    maxFaces: 20,           // batas wajah per foto
    maxProposals: 16,       // batas kandidat yang diverifikasi
    maxPasses: 28,          // batas jumlah pemindaian tahap 1 (penuh + tile)
    minTileSide: 240,       // tile lebih kecil dari ini dilewati (tidak ada gunanya)
    tileStride: 0.7,        // jarak antar tile relatif terhadap ukuran tile (0.7 = tumpang tindih 30%)
    cropMargin: 0.45,       // margin di sekitar kandidat saat verifikasi (relatif ukuran kotak)
    cropTarget: 384,        // sisi terpanjang crop verifikasi (piksel), memperbesar wajah kecil
    maxUpscale: 5,          // batas perbesaran crop
    matchIou: 0.25,         // kotak hasil verifikasi harus beririsan sebesar ini dengan kandidat
    aspectMin: 0.7,         // tinggi/lebar kotak wajah
    aspectMax: 1.7,
    nmsIou: 0.4,
    nmsIoMin: 0.7,          // kotak yang 70% areanya berada di kotak lain dianggap duplikat
    iodToBoxMin: 0.22,      // jarak antar mata dibanding lebar kotak
    iodToBoxMax: 0.85,
    eyeMouthMin: 0.6,       // jarak garis mata ke mulut dibanding jarak antar mata
    eyeMouthMax: 2.0,
    maxTiltDeg: 50,         // kemiringan garis mata
    maxNoseOffset: 0.65,    // geseran hidung ke samping dibanding jarak antar mata
    maxMouthOffset: 0.9,
    insideRatioMin: 0.85,   // porsi titik landmark yang harus berada di sekitar kotak
    debug: new URLSearchParams(location.search).has('debug'),
  };

  // tiles: pecahan sisi terpanjang foto untuk ukuran tile tiap tingkat pemindaian (kosong = hanya foto utuh)
  const MODES = {
    // Ketat: lebih ketat dari versi sebelumnya (skor minimal 0.7, foto dipindai utuh saja)
    ketat: { label: 'Ketat', tiles: [], proposalScore: 0.7, verifyScore: 0.7, extraFaceScore: 0.8, minFacePx: 36, minFaceRatio: 0.025 },
    // Seimbang: skor verifikasi sama dengan batas versi sebelumnya (0.65). Wajah kecil/buram tertangkap karena
    // dipindai per bagian dan diperbesar saat diverifikasi (skornya naik), bukan karena ambangnya dilonggarkan.
    seimbang: { label: 'Seimbang', tiles: [0.6, 0.4], proposalScore: 0.45, verifyScore: 0.65, extraFaceScore: 0.72, minFacePx: 28, minFaceRatio: 0.018 },
    // Sensitif: ambang lebih rendah. Lebih banyak wajah kecil/buram, tetapi objek mirip wajah lebih mudah lolos.
    sensitif: { label: 'Sensitif', tiles: [0.6, 0.4, 0.28], proposalScore: 0.3, verifyScore: 0.55, extraFaceScore: 0.65, minFacePx: 20, minFaceRatio: 0.012 },
  };
  const MODE_KEY = 'es-detect-mode';
  let modeName = 'seimbang';
  try { const saved = localStorage.getItem(MODE_KEY); if (saved && MODES[saved]) modeName = saved; } catch { /* penyimpanan tidak tersedia */ }
  const getMode = () => modeName;
  function setMode(name) {
    if (!MODES[name]) return;
    modeName = name;
    try { localStorage.setItem(MODE_KEY, name); } catch { /* abaikan */ }
  }

  const KEYS = ['happy', 'sad', 'angry', 'surprised', 'neutral', 'fearful', 'disgusted'];
  let initPromise = null;

  // Model yang dibutuhkan. "key" = nama di faceapi.nets. "stems" = nama dasar file yang mungkin dipakai
  // sumber model (cermin dari src/models.js). Nama file TIDAK ditebak: lihat resolveManifests().
  const SPECS = [
    { key: 'ssdMobilenetv1', label: 'SSD MobileNet V1', stems: ['ssd_mobilenetv1_model', 'ssd_mobilenetv1', 'ssd_mobilenet_v1_model', 'ssd_mobilenet_v1'] },
    { key: 'faceLandmark68Net', label: 'Face Landmark 68', stems: ['face_landmark_68_model', 'face_landmark_68'] },
    { key: 'faceExpressionNet', label: 'Face Expression', stems: ['face_expression_model', 'face_expression', 'face_expression_recognition_model'] },
  ];
  const manifestNames = (stems) => stems.flatMap((s) => [`${s}-weights_manifest.json`, `${s}.json`]);

  async function fileExists(url) {
    try {
      const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      return r.ok && !(r.headers.get('content-type') || '').includes('text/html');
    } catch {
      return false;
    }
  }

  // Menentukan nama manifest yang benar-benar ada di server:
  //   1. models.json, yang ditulis "npm run download-models" berisi nama file yang berhasil diunduh
  //   2. jika tidak ada/tidak cocok, coba semua pola nama yang dikenal sampai satu ketemu
  async function resolveManifests() {
    let recorded = {};
    try {
      const r = await fetch(`${CFG.modelUrl}/models.json`, { cache: 'no-store' });
      if (r.ok) recorded = ((await r.json()) || {}).models || {};
    } catch { /* tanpa indeks, lanjut ke pencarian */ }

    const found = {};
    for (const spec of SPECS) {
      const name = recorded[spec.key] && recorded[spec.key].manifest;
      if (typeof name === 'string' && /^[\w.-]+$/.test(name) && (await fileExists(`${CFG.modelUrl}/${name}`))) {
        found[spec.key] = name;
        continue;
      }
      for (const candidate of manifestNames(spec.stems)) {
        if (await fileExists(`${CFG.modelUrl}/${candidate}`)) { found[spec.key] = candidate; break; }
      }
    }
    return found;
  }

  // Memuat satu net dari URL manifest lengkap. Cadangan: URI folder (hanya berlaku untuk nama bawaan library).
  async function loadNet(spec, manifestName) {
    const net = faceapi.nets[spec.key];
    try {
      await net.loadFromUri(`${CFG.modelUrl}/${manifestName}`);
    } catch (first) {
      try {
        await net.loadFromUri(CFG.modelUrl);
      } catch {
        throw new Error(`Model ${spec.label} gagal dimuat dari ${manifestName}: ${(first && first.message) || first}. Jalankan "npm run download-models -- --force" lalu muat ulang halaman (Ctrl+F5).`);
      }
    }
  }

  function init() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      if (typeof faceapi === 'undefined') throw new Error('Library face-api tidak ditemukan. Jalankan "npm install" lalu mulai ulang server.');
      let ok = false;
      try { ok = await faceapi.tf.setBackend('webgl'); } catch { /* lanjut ke cpu */ }
      if (!ok) await faceapi.tf.setBackend('cpu');
      await faceapi.tf.ready();

      const names = await resolveManifests();
      const missing = SPECS.filter((s) => !names[s.key]);
      if (missing.length) {
        throw new Error(`Model tidak ditemukan di ${CFG.modelUrl}: ${missing.map((s) => s.label).join(', ')}. Jalankan "npm run download-models" lalu muat ulang halaman.`);
      }
      if (CFG.debug) console.debug('[FaceDetect] manifest yang dipakai', names);
      await Promise.all(SPECS.map((s) => loadNet(s, names[s.key])));
    })();
    initPromise.catch(() => { initPromise = null; }); // boleh dicoba lagi
    return initPromise;
  }

  // Muat file ke canvas (EXIF diterapkan, diperkecil jika terlalu besar)
  async function toCanvas(file) {
    let src;
    let w;
    let h;
    let cleanup = () => {};
    try {
      src = await createImageBitmap(file, { imageOrientation: 'from-image' });
      w = src.width; h = src.height;
      cleanup = () => src.close && src.close();
    } catch {
      const url = URL.createObjectURL(file);
      src = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('File gambar tidak bisa dibuka.'));
        img.src = url;
      });
      w = src.naturalWidth; h = src.naturalHeight;
      cleanup = () => URL.revokeObjectURL(url);
    }
    const scale = Math.min(1, CFG.maxSide / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
    cleanup();
    return canvas;
  }

  const mean = (pts) => ({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length });
  const dot2 = (a, b) => a.x * b.x + a.y * b.y;

  // Mengembalikan null jika susunan landmark masuk akal sebagai wajah, atau teks alasan penolakan.
  function landmarkProblem(landmarks, rawBox) {
    // terima kotak {x,y,w,h} maupun Box face-api {x,y,width,height}
    const box = { x: rawBox.x, y: rawBox.y, w: rawBox.w ?? rawBox.width, h: rawBox.h ?? rawBox.height };
    const eyes = [mean(landmarks.getLeftEye()), mean(landmarks.getRightEye())].sort((p, q) => p.x - q.x);
    const [a, b] = eyes;
    const nose = mean(landmarks.getNose());
    const mouth = mean(landmarks.getMouth());
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const iod = Math.hypot(dx, dy);
    if (iod < 1) return 'mata berimpit';

    const u = { x: dx / iod, y: dy / iod };     // arah garis mata
    const v = { x: -u.y, y: u.x };              // tegak lurus, mengarah ke bawah wajah
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const nVec = { x: nose.x - mid.x, y: nose.y - mid.y };
    const mVec = { x: mouth.x - mid.x, y: mouth.y - mid.y };
    const nDown = dot2(nVec, v);
    const mDown = dot2(mVec, v);

    const tilt = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI);
    if (tilt > CFG.maxTiltDeg) return `garis mata terlalu miring (${tilt.toFixed(0)} derajat)`;
    const ratio = iod / box.w;
    if (ratio < CFG.iodToBoxMin || ratio > CFG.iodToBoxMax) return `jarak mata/kotak tidak wajar (${ratio.toFixed(2)})`;
    if (nDown < 0.1 * iod) return 'hidung tidak berada di bawah mata';
    if (mDown < nDown + 0.15 * iod) return 'mulut tidak berada di bawah hidung';
    const em = mDown / iod;
    if (em < CFG.eyeMouthMin || em > CFG.eyeMouthMax) return `jarak mata-mulut tidak wajar (${em.toFixed(2)})`;
    if (Math.abs(dot2(nVec, u)) / iod > CFG.maxNoseOffset) return 'hidung terlalu bergeser ke samping';
    if (Math.abs(dot2(mVec, u)) / iod > CFG.maxMouthOffset) return 'mulut terlalu bergeser ke samping';

    const eyeY = (mid.y - box.y) / box.h;
    const mouthY = (mouth.y - box.y) / box.h;
    if (eyeY > 0.65) return 'mata terlalu rendah di dalam kotak';
    if (mouthY < 0.5) return 'mulut terlalu tinggi di dalam kotak';

    const padX = box.w * 0.2;
    const padY = box.h * 0.2;
    const pts = landmarks.positions;
    const inside = pts.filter((p) => p.x >= box.x - padX && p.x <= box.x + box.w + padX && p.y >= box.y - padY && p.y <= box.y + box.h + padY).length;
    if (inside / pts.length < CFG.insideRatioMin) return 'landmark keluar dari kotak';
    return null;
  }

  function overlap(p, q) {
    const x1 = Math.max(p.x, q.x);
    const y1 = Math.max(p.y, q.y);
    const x2 = Math.min(p.x + p.w, q.x + q.w);
    const y2 = Math.min(p.y + p.h, q.y + q.h);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    const areaP = p.w * p.h;
    const areaQ = q.w * q.h;
    return { iou: inter / (areaP + areaQ - inter || 1), iomin: inter / (Math.min(areaP, areaQ) || 1) };
  }
  const iou = (p, q) => overlap(p, q).iou;
  const isDuplicate = (p, q) => { const o = overlap(p, q); return o.iou > CFG.nmsIou || o.iomin > CFG.nmsIoMin; };

  function reject(reason, c) {
    if (CFG.debug) console.debug(`[FaceDetect] ditolak (${reason})`, { score: +c.score.toFixed(3), box: c.box });
  }

  const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 0)); // beri kesempatan UI menggambar

  // Memotong bagian kanvas (opsional diperbesar) ke kanvas baru dengan interpolasi halus.
  function cropCanvas(src, x, y, w, h, scale = 1) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
    return c;
  }

  // Posisi tile sepanjang satu sumbu, merata dari tepi ke tepi
  function axisStarts(len, tile) {
    if (tile >= len) return [0];
    const n = Math.ceil((len - tile) / (tile * CFG.tileStride)) + 1;
    return Array.from({ length: n }, (_, i) => Math.round((i * (len - tile)) / (n - 1)));
  }

  // Tile persegi (kira-kira) dengan sisi = frac x sisi terpanjang foto
  function makeTiles(W, H, frac) {
    const side = Math.round(frac * Math.max(W, H));
    if (side < CFG.minTileSide) return [];
    const tw = Math.min(W, side);
    const th = Math.min(H, side);
    if (tw >= W && th >= H) return [];
    const tiles = [];
    for (const y of axisStarts(H, th)) for (const x of axisStarts(W, tw)) tiles.push({ x, y, w: tw, h: th });
    return tiles;
  }

  // Menggabungkan kotak yang berdekatan; yang skornya tertinggi dipertahankan.
  function suppress(items) {
    const kept = [];
    for (const it of [...items].sort((p, q) => q.score - p.score)) {
      if (!kept.some((k) => isDuplicate(k.box, it.box))) kept.push(it);
    }
    return kept;
  }

  // Tahap 1: kumpulkan kandidat dari foto utuh + tile
  async function findProposals(canvas, mode, report) {
    const W = canvas.width;
    const H = canvas.height;
    const backend = faceapi.tf.getBackend ? faceapi.tf.getBackend() : 'webgl';
    const levels = backend === 'cpu' ? mode.tiles.slice(0, 1) : mode.tiles; // tanpa GPU: hemat waktu
    const passes = [{ x: 0, y: 0, w: W, h: H }, ...levels.flatMap((f) => makeTiles(W, H, f))].slice(0, CFG.maxPasses);
    const options = new faceapi.SsdMobilenetv1Options({ minConfidence: mode.proposalScore, maxResults: CFG.maxFaces });
    const found = [];
    for (let i = 0; i < passes.length; i += 1) {
      report('scan', i, passes.length);
      const t = passes[i];
      const whole = t.w === W && t.h === H;
      const src = whole ? canvas : cropCanvas(canvas, t.x, t.y, t.w, t.h);
      const dets = await faceapi.detectAllFaces(src, options);
      if (!whole) { src.width = 0; src.height = 0; } // lepaskan memori kanvas sementara
      for (const d of dets) {
        const x = Math.max(0, t.x + d.box.x);
        const y = Math.max(0, t.y + d.box.y);
        found.push({ box: { x, y, w: Math.min(W - x, d.box.width), h: Math.min(H - y, d.box.height) }, score: d.score });
      }
      await nextFrame();
    }
    const unique = suppress(found).slice(0, CFG.maxProposals);
    if (CFG.debug) console.debug(`[FaceDetect] ${passes.length} pemindaian -> ${found.length} kotak -> ${unique.length} kandidat`);
    return { proposals: unique, passes: passes.length, rawCount: found.length };
  }

  // Pemeriksaan bentuk yang dipakai kedua jalur: ukuran, rasio kotak, dan susunan landmark.
  // box = kotak wajah di koordinat foto; lmBox = kotak yang sama di koordinat tempat landmark dihitung.
  function shapeProblem(c, landmarks, lmBox, W, H, mode) {
    const minPx = Math.max(mode.minFacePx, mode.minFaceRatio * Math.max(W, H));
    if (c.box.w < minPx || c.box.h < minPx) return 'ukuran terlalu kecil';
    const aspect = c.box.h / c.box.w;
    if (aspect < CFG.aspectMin || aspect > CFG.aspectMax) return `rasio kotak ${aspect.toFixed(2)}`;
    return landmarkProblem(landmarks, lmBox);
  }

  // Tahap 0: jalur dasar. Satu kali deteksi pada foto utuh, persis seperti versi lama.
  async function baselineFaces(canvas, mode) {
    const W = canvas.width;
    const H = canvas.height;
    const options = new faceapi.SsdMobilenetv1Options({ minConfidence: mode.verifyScore, maxResults: CFG.maxFaces });
    const results = await faceapi.detectAllFaces(canvas, options).withFaceLandmarks().withFaceExpressions();
    const out = [];
    for (const r of results) {
      const b = r.detection.box;
      const c = { r, box: { x: b.x, y: b.y, w: b.width, h: b.height }, score: r.detection.score, from: 'dasar' };
      // landmarkProblem membaca kotak sebagai {x,y,w,h}; Box milik face-api memakai width/height
      const problem = shapeProblem(c, r.landmarks, c.box, W, H, mode);
      if (problem) { reject(`jalur dasar: ${problem}`, c); continue; }
      out.push(c);
    }
    if (CFG.debug) console.debug(`[FaceDetect] jalur dasar: ${results.length} kotak -> ${out.length} lolos`);
    return out;
  }

  // Tahap 2: periksa ulang satu kandidat pada crop yang diperbesar. Mengembalikan wajah yang lolos atau null.
  async function verifyProposal(canvas, p, mode) {
    const W = canvas.width;
    const H = canvas.height;
    const mx = p.box.w * CFG.cropMargin;
    const my = p.box.h * CFG.cropMargin;
    const cx0 = Math.max(0, p.box.x - mx);
    const cy0 = Math.max(0, p.box.y - my);
    const cx1 = Math.min(W, p.box.x + p.box.w + mx);
    const cy1 = Math.min(H, p.box.y + p.box.h + my);
    const cw = cx1 - cx0;
    const ch = cy1 - cy0;
    const scale = Math.min(CFG.maxUpscale, Math.max(1, CFG.cropTarget / Math.max(cw, ch)));
    const crop = cropCanvas(canvas, cx0, cy0, cw, ch, scale);
    const options = new faceapi.SsdMobilenetv1Options({ minConfidence: mode.verifyScore, maxResults: 6 });
    let results;
    try {
      results = await faceapi.detectAllFaces(crop, options).withFaceLandmarks().withFaceExpressions();
    } finally {
      crop.width = 0;
      crop.height = 0;
    }

    // pilih hasil yang paling beririsan dengan kandidat awal (di koordinat foto)
    let best = null;
    for (const r of results) {
      const db = r.detection.box;
      const box = { x: cx0 + db.x / scale, y: cy0 + db.y / scale, w: db.width / scale, h: db.height / scale };
      const o = iou(box, p.box);
      if (o >= CFG.matchIou && (!best || o > best.o)) best = { r, box, o, cropBox: { x: db.x, y: db.y, w: db.width, h: db.height } };
    }
    if (!best) { reject('tidak terkonfirmasi pada crop yang diperbesar', p); return null; }

    const c = { r: best.r, box: best.box, score: best.r.detection.score, from: 'tambahan' };
    if (c.score < mode.verifyScore) { reject(`skor verifikasi ${c.score.toFixed(2)} di bawah ${mode.verifyScore}`, c); return null; }
    const problem = shapeProblem(c, best.r.landmarks, best.cropBox, W, H, mode); // landmark berada di koordinat crop
    if (problem) { reject(problem, c); return null; }
    return c;
  }

  // file: File/Blob gambar. Hasil: { canvas, width, height, faces: [{ box:{x,y,w,h}, score, emotions:{key: persen} }] }
  // opts.onProgress({ stage: 'scan' | 'verify', done, total }) dipanggil sepanjang proses (opsional).
  async function analyze(file, opts = {}) {
    await init();
    const mode = MODES[modeName];
    const report = (stage, done, total) => { if (opts.onProgress) { try { opts.onProgress({ stage, done, total }); } catch { /* abaikan */ } } };
    const canvas = await toCanvas(file);
    const W = canvas.width;
    const H = canvas.height;

    // Tahap 0: jalur dasar (hasilnya selalu dipertahankan)
    report('scan', 0, 1);
    let baseline = [];
    try { baseline = await baselineFaces(canvas, mode); } catch (e) { if (CFG.debug) console.debug('[FaceDetect] jalur dasar gagal', e); }

    // Tahap 1: kandidat tambahan; yang sudah ditemukan jalur dasar tidak perlu diverifikasi ulang
    const found = await findProposals(canvas, mode, report);
    const passes = found.passes;
    const proposals = found.proposals.filter((p) => !baseline.some((b) => isDuplicate(b.box, p.box)));

    // Tahap 2: verifikasi kandidat tambahan pada crop yang diperbesar
    const verified = [...baseline];
    for (let i = 0; i < proposals.length; i += 1) {
      report('verify', i, proposals.length);
      try {
        const v = await verifyProposal(canvas, proposals[i], mode);
        if (v) verified.push(v);
      } catch (e) { if (CFG.debug) console.debug('[FaceDetect] verifikasi gagal untuk satu kandidat', e); }
      await nextFrame();
    }

    // gabungkan duplikat hasil verifikasi, lalu terapkan aturan wajah tambahan (skor lebih ketat dari wajah utama)
    const kept = [];
    for (const c of suppress(verified)) {
      if (kept.length > 0 && c.score < mode.extraFaceScore) { reject('skor wajah tambahan kurang', c); continue; }
      kept.push(c);
      if (kept.length >= CFG.maxFaces) break;
    }

    kept.sort((p, q) => p.box.x + p.box.w / 2 - (q.box.x + q.box.w / 2)); // kiri ke kanan
    const faces = kept.map((c) => {
      const probs = KEYS.map((k) => Math.max(0, Number(c.r.expressions[k]) || 0));
      const sum = probs.reduce((acc, v) => acc + v, 0) || 1;
      const emotions = {};
      KEYS.forEach((k, i) => { emotions[k] = Math.round((probs[i] / sum) * 1000) / 10; });
      const x = Math.max(0, Math.round(c.box.x));
      const y = Math.max(0, Math.round(c.box.y));
      return {
        box: { x, y, w: Math.min(W - x, Math.round(c.box.w)), h: Math.min(H - y, Math.round(c.box.h)) },
        score: Math.round(c.score * 100) / 100,
        emotions,
      };
    });
    return { canvas, width: W, height: H, faces, info: { mode: modeName, passes, baseline: baseline.length, proposals: proposals.length, verified: verified.length } };
  }

  return { init, analyze, CFG, MODES, getMode, setMode };
})();
