# Emotion Sense

Chatbot yang membaca ekspresi wajah dari **foto** (bukan video). Unggah foto atau ambil satu jepretan dari webcam, lalu bot membalas dengan emosi dominan, persentase 7 emosi, kotak penanda wajah, dan komentar singkat. Semuanya berjalan 100% di localhost.

> Catatan: akurasi deteksi emosi hanya perkiraan dan hasilnya untuk hiburan.

## Prasyarat

- Node.js 20 atau lebih baru (disarankan versi LTS)
- Browser modern (Chrome, Edge, Firefox, Safari)
- Internet hanya untuk `npm install` (dan unduh model jika diperlukan). Setelah itu aplikasi berjalan offline.

## Instalasi

```bash
npm install
npm run download-models
npm start
```

Buka http://localhost:3000

- `npm install` memasang dependensi dan otomatis menyalin `face-api.js` serta `chart.js` ke `public/vendor` (tanpa CDN).
- `npm run download-models` menyiapkan 3 model di `public/models` (detektor SSD MobileNet V1, Face Landmark 68, Face Expression). Skrip ini **tidak menebak nama file**: lihat bagian "Cara kerja download model" di bawah. `npm run check-models` hanya memeriksa, tanpa mengunduh.
- `npm start` menjalankan server. Database SQLite `data/emotion_sense.db` dibuat otomatis dan datanya tetap ada setelah server di-restart.

## Akun admin default

| Username | Password |
|----------|----------|
| `admin` | `Admin12345!` |

Segera ganti lewat menu **Pengaturan > Ubah password**. Kamu juga bisa menentukan kredensial awal lewat file `.env` (salin dari `.env.example`) sebelum server pertama kali dijalankan.

## Cara pakai

1. Daftar akun, lalu login.
2. Di halaman **Chat**, unggah foto (klik tombol gambar, seret ke area chat, atau tempel dari clipboard) atau pakai tombol kamera.
3. Cek pratinjau, tekan **Analisis**.
4. Bot menampilkan hasil: banner jumlah wajah, foto asli dan hasil deteksi berkotak, persentase tiap emosi per wajah, serta catatan ringan.
5. Lihat statistik di **Dashboard** (grafik, riwayat, ekspor CSV). Di **Chat** ada tombol **Cari** untuk mencari riwayat; di **Pengaturan** ada pengaturan AI/Model Ollama dan unduh backup database.

Foto dengan beberapa wajah dianalisis semuanya ("Wajah 1", "Wajah 2", ...), diurutkan dari kiri ke kanan.

### Menghapus pesan tertentu

Tekan **Pilih pesan** di header chat, centang pesan yang ingin dihapus (atau **Pilih semua**), lalu tekan **Hapus** dan konfirmasi. Hanya pesan yang dicentang yang hilang, bukan seluruh chat. Tekan Esc atau **Batal** untuk keluar dari mode pilih.

- Secara bawaan hanya **pesan di chat** yang dihapus. Data analisisnya di Dashboard tetap ada.
- Opsi **Hapus juga datanya di Dashboard** (muncul jika ada pesan hasil foto yang dipilih) ikut menghapus analisis terkait beserta foto yang tersimpan. Pasangan pesan foto dan hasilnya ikut terhapus bersama, karena keduanya berbagi satu analisis.
- Server memeriksa kepemilikan setiap pesan, jadi pesan pengguna lain tidak bisa dihapus. Endpoint: `DELETE /api/chat/messages` dengan body `{ "ids": [..], "alsoAnalyses": false }` (maksimal 200 id per permintaan).

### Mencari riwayat chat

Tekan **Cari** di header chat, ketik kata kunci, lalu Enter atau **Cari**. Hasil menampilkan pesan yang cocok (dari seluruh riwayat Anda) dengan tombol **Muat hasil lain** bila lebih dari 40. **Tutup Cari** atau Esc kembali ke percakapan normal. Endpoint: `GET /api/chat/history?q=...`.

## Cara kerja download model

Nama file model berbeda-beda antar sumber (misalnya `<nama>-weights_manifest.json` + `<nama>.bin`, atau `<nama>-shard1`, atau `<nama>.json`). Karena itu `scripts/download-models.js` bekerja seperti ini, per model:

1. Jika sudah ada dan valid di `public/models`, dilewati.
2. Mencari manifest dengan **semua pola nama yang dikenal**, di beberapa sumber berurutan: folder `--from` (jika diberikan), folder `model` di paket npm `@vladmandic/face-api` (tanpa internet), lalu mirror jsDelivr, GitHub, unpkg, dan GitHub Pages.
3. Daftar file bobot dibaca dari **isi manifest**, bukan dikarang.
4. Ukuran file bobot dicocokkan dengan manifest, jadi unduhan yang terpotong ketahuan dan sumber berikutnya dicoba.
5. Nama file yang benar-benar berhasil dicatat di `public/models/models.json` dan dicetak di ringkasan akhir. Browser membaca catatan itu; jika tidak ada, browser mencari sendiri dengan pola nama yang sama.

Opsi tambahan:

```bash
npm run download-models -- --force            # unduh ulang semuanya
npm run download-models -- --verbose          # tampilkan semua percobaan, termasuk yang 404
npm run download-models -- --from <folder>    # ambil dari folder lokal (mis. hasil unduh manual)
npm run download-models -- --source <url>     # pakai mirror sendiri (menggantikan daftar bawaan)
npm run check-models                          # periksa tanpa mengunduh
```

## Soal deteksi

### Kenapa bukan TinyFaceDetector

TinyFaceDetector cepat tetapi sering menganggap objek lain (misalnya kepalan tangan) sebagai wajah. Karena itu dipakai **SSD MobileNet V1** yang lebih teliti, dengan validasi tambahan berupa landmark 68 titik.

### Kenapa wajah kecil, buram, atau banyak orang sering terlewat

SSD MobileNet V1 di face-api selalu mengecilkan seluruh foto menjadi **512x512 piksel** sebelum mencari wajah. Pada foto grup, wajah yang tadinya 60 piksel bisa menyusut menjadi 15 sampai 20 piksel, terlalu kecil untuk dikenali. Wajah yang agak buram makin sulit lagi. Masalahnya ada di ukuran input, bukan semata di "kualitas model".

### Pipeline dua tahap (`public/js/faceDetect.js`)

1. **Tahap 1, mencari calon wajah.** Detektor dijalankan pada seluruh foto **dan** pada potongan-potongan persegi yang saling tumpang tindih (ubin). Tiap potongan diperbesar ke 512 piksel, sehingga wajah kecil terlihat lebih besar bagi detektor. Hasil duplikat digabung (NMS).
2. **Tahap 2, memverifikasi tiap calon.** Setiap calon dipotong dengan margin, diperbesar, lalu dideteksi ulang bersama landmark dan ekspresi. Calon harus lolos ambang skor, ukuran, rasio kotak, dan **validasi susunan landmark** (mata di atas hidung, hidung di atas mulut, jarak antar fitur wajar). Lapisan landmark inilah yang menolak kepalan tangan.
3. **FaceExpressionNet** membaca 7 emosi hanya untuk wajah yang lolos.

### Mode deteksi

Pilih lewat menu **Deteksi** di header chat (pilihan diingat di browser).

| Mode | Cocok untuk | Perilaku |
|------|-------------|----------|
| Ketat | Foto selfie, ingin nol salah deteksi | Tanpa pemindaian ubin, ambang skor paling tinggi (lebih ketat daripada versi sebelumnya) |
| Seimbang (bawaan) | Pemakaian umum dan foto grup | Pemindaian ubin 2 tingkat, ambang skor setara versi sebelumnya |
| Sensitif | Wajah kecil, buram, atau banyak orang | Ubin 3 tingkat, ambang lebih rendah. Wajah lebih banyak tertangkap, tetapi objek mirip wajah lebih mungkin lolos |

Pada perangkat tanpa akselerasi GPU (backend CPU), hanya satu tingkat ubin yang dipakai agar tidak lambat; progresnya tampil di gelembung "sedang menganalisis".

### Apakah ada model gratis yang lebih baik?

Ada beberapa, tetapi tidak ada yang otomatis lebih baik untuk kebutuhan ini:

- **BlazeFace (MediaPipe)**: sangat cepat, tetapi inputnya hanya 128 atau 192 piksel dan dirancang untuk wajah dekat kamera. Untuk foto grup justru lebih lemah.
- **YuNet (OpenCV)**: akurat untuk wajah menengah, tetapi pada wajah sangat kecil juga bermasalah, dan perlu runtime lain.
- **RetinaFace**: akurat untuk wajah kecil, tetapi berat dan sulit dijalankan nyaman di browser tanpa GPU.
- **Library Human (@vladmandic/human)**: bisa dipakai, tetapi detektor bawaannya BlazeFace, jadi tidak otomatis menyelesaikan masalah wajah kecil.

Karena itu perbaikan yang dipilih berada di dalam stack yang sama (pemindaian ubin dan verifikasi dua tahap), tanpa dependensi baru dan tanpa layanan eksternal. Kelemahan yang tetap ada: wajah yang benar-benar buram, sangat kecil (di bawah sekitar 20 piksel), atau berpaling tidak akan terbaca.

### Menyetel ambang

Semua ambang ada di objek `MODES` dan `CFG` pada awal `faceDetect.js`. Jika ada objek yang masih lolos sebagai wajah atau wajah asli tertolak, buka `http://localhost:3000/chat?debug=1`, lalu lihat console browser: setiap calon yang ditolak dicatat beserta alasannya, dan jumlah proses (passes, proposals, verified) dicetak per foto. Mulai dari mengganti mode, baru ubah angka jika perlu.

## Komentar bot

Setiap wajah mendapat catatan ringkas dua baris (penjelasan, lalu komentar miring berwarna abu-abu di bawahnya):

- **Ekspresi**: penjelasan singkat ekspresi di foto (dengan emoji ekspresi di dalam kurung), ditambah emosi kedua yang ikut terbaca bila porsinya >= 20%, dan catatan "hanya perkiraan kasar" jika keyakinan di bawah 50%.
- **Komentar**: satu celetukan kering bernada dewasa, **tanpa emoji**, bertema kehidupan sehari-hari (kerja, tenggat, rapat, kopi).

Contoh untuk satu wajah:

> Senyum tipis (🙂), sudut bibir naik sedikit. Ada 31% ekspresi datar yang ikut terbaca; emosinya tidak sepenuhnya diperlihatkan.
> *Tampaknya hari ini berjalan sesuai rencana, dan itu sendiri sudah langka.*

Bank teks ada di `src/bot/jokes.js`: 5 variasi penjelasan per tingkat keyakinan (>= 85% dan di bawahnya) dan 8 celetukan per emosi, dipilih tanpa pengulangan beruntun. Catatan emosi kedua tersedia per emosi (`SECONDARY_NOTES`). Untuk foto beberapa wajah, tiap wajah mendapat komentar sendiri plus ringkasan suasana grup. Logikanya ada di `src/bot/replyEngine.js` lewat `generateReply(emotion, confidence, opts)`, yang mengembalikan `{ look, note, explain, quip, text, tier }` dan bisa diganti dengan LLM tanpa mengubah route. Riwayat lama yang disimpan dalam format sebelumnya tetap tampil dengan benar.

## Asisten AI (opsional)

Setelah foto dipindai, pengguna bisa bertanya lagi kepada AI, misalnya "bagaimana ekspresi orang nomor satu?" atau "apa yang mungkin dirasakan?". AI menjawab berdasarkan ringkasan hasil pemindaian yang tersimpan (emosi tiap wajah dalam persen), bukan menebak dari foto. Jawaban **mengalir kata demi kata** (streaming) dan bisa dihentikan dengan tombol **Batal**; bila dibatalkan, pesan tidak disimpan ke riwayat.

**Yang dikirim ke penyedia AI hanya teks**: hasil emosi dalam angka (termasuk riwayat hasil pemindaian), riwayat chat teks Anda (dengan batas aman), dan pertanyaan. **Foto tidak pernah dikirim.** Kunci API hanya dibaca di server (file `.env`) dan tidak pernah sampai ke browser. Tanpa pengaturan ini aplikasi tetap berjalan 100% lokal seperti biasa, dengan komentar berbasis template.

### Mengaktifkan (contoh: Gemini, gratis)
1. Buat kunci API gratis di https://aistudio.google.com/apikey (tanpa kartu kredit).
2. Salin `.env.example` menjadi `.env` (jika belum ada), lalu isi:
   ```
   GEMINI_API_KEY=kunci_kamu
   ```
3. Uji koneksi: `npm run check-ai`. Jika berhasil, akan tampil contoh jawaban.
4. Mulai ulang server (`npm start`). Di chat muncul lencana **AI: Gemini** dan tombol saran pertanyaan.

### Pilihan penyedia (`AI_PROVIDER` di `.env`)
| Nilai | Keterangan |
|-------|------------|
| `gemini` | Google Gemini lewat AI Studio. Ada kuota gratis; nama model diatur di `GEMINI_MODEL` |
| `openai` | OpenAI, atau layanan yang kompatibel dengan format OpenAI (Groq, OpenRouter, dll.) dengan mengganti `OPENAI_BASE_URL`. API OpenAI umumnya berbayar |
| `ollama` | Model bahasa lokal lewat Ollama (`ollama pull llama3.2`). Tanpa internet dan tanpa kunci |
| `off` | Nonaktif |

Jika kosong, dipilih otomatis: Gemini jika `GEMINI_API_KEY` terisi, lalu OpenAI jika `OPENAI_API_KEY` terisi, selain itu nonaktif.

### Cara kerja
- Sapaan pendek ("Halo", "Bantuan", "Terima kasih") tetap dijawab template agar cepat. Kalimat yang lebih panjang atau berupa pertanyaan dijawab AI.
- Instruksi ke AI (`src/ai.js`): ngobrol santai secara alami (1–2 kalimat untuk pertanyaan biasa), dasarkan jawaban hanya pada angka hasil, dilarang mengarang ciri fisik atau perasaan psikologis, "orang nomor satu" berarti wajah 1 (urut kiri ke kanan), tanpa emoji/markdown. Ketujuh emosi selalu dikirim lengkap termasuk yang 0%, dan fakta perbandingan (selisih poin, "jauh"/"berdekatan", emosi yang tidak terbaca) dihitung di server sebagai `CATATAN ANGKA` agar AI kecil tidak salah menyimpulkan. Pertanyaan pengguna dikirim sebagai pesan pengguna, bukan bagian dari instruksi sistem.
- Seluruh riwayat chat teks pengguna dan ringkasan hasil pemindaian (terbaru dulu, dengan batas aman) dikirim sebagai konteks, sehingga AI bisa mengingat percakapan dan membandingkan hasil scan sebelumnya. Tanpa batas jumlah pertanyaan per menit dari sisi aplikasi.
- Untuk Ollama, jawaban dikirim lewat SSE (`POST /api/chat/text/stream`) sehingga tampil bertahap; tombol **Batal** memutus permintaan dan membatalkan penyimpanan. Gemini memakai jawaban utuh sekaligus.
- Model Ollama, URL server, dan batas waktu bisa diubah di halaman **Pengaturan > Asisten AI** (tersimpan di `data/ai.json`, langsung berlaku tanpa menyunting `.env`). Tombol **Cek model** menampilkan daftar model yang sudah di-`pull`.
- Jika AI gagal (kuota habis, tidak ada internet, kunci salah, terlalu lama), chat menampilkan penjelasan singkat dan aplikasi tetap berjalan. Detail galat hanya dicatat di terminal server.
- Nama model gratis bisa berubah dari waktu ke waktu. Jika muncul pesan "Model ... tidak ditemukan", jalankan `npm run check-ai` untuk melihat daftar model yang tersedia untuk kuncimu, lalu ubah `GEMINI_MODEL`.

## Cadangkan data

Di **Pengaturan > Cadangkan data**, tekan **Unduh backup database** untuk menyimpan salinan lengkap `data/emotion_sense.db` (memakai API backup `better-sqlite3`, aman saat mode WAL). Endpoint: `GET /api/settings/backup`.

## Pengujian

```bash
npm test            # tes unit & HTTP (DB in-memory, tanpa menyentuh data asli)
npm run check-ai    # uji koneksi ke penyedia AI yang aktif
npm run check-models
```

## Struktur folder

```
emotion-sense/
├── server.js
├── package.json
├── .env.example
├── data/                 database SQLite (di-gitignore)
├── uploads/              foto opsional (di-gitignore)
├── src/
│   ├── config.js, db.js, models.js   (models.js: daftar model & pola nama file)
│   ├── chatStore.js      logika hapus pesan terpilih (diuji terpisah dari route)
│   ├── ai.js, aiChat.js  asisten AI opsional (Gemini/OpenAI/Ollama) dan konteks tanya jawab
│   ├── routes/           auth.js, chat.js, dashboard.js, settings.js
│   ├── middleware/       auth.js, rateLimit.js, asyncHandler.js
│   └── bot/              jokes.js, replyEngine.js
├── public/
│   ├── css/style.css
│   ├── js/               common.js, auth.js, chat.js, dashboard.js, settings.js, faceDetect.js
│   ├── models/           model face-api.js + models.json (hasil download-models)
│   ├── vendor/           face-api.js, chart.umd.js (hasil npm install)
│   └── pages/            login, register, chat, dashboard, settings (.html)
├── scripts/              download-models.js, copy-vendor.js, check-ai.js
└── test/                 app.test.js, http.test.js (node --test)
```

## Keamanan & privasi

- Password di-hash dengan bcrypt (paket `bcryptjs`), sesi memakai JWT di cookie httpOnly + SameSite=Strict.
- Rate limit login: 5 percobaan gagal per akun per 15 menit (dan 20 per IP).
- Query memakai prepared statements. Semua teks ditampilkan lewat `textContent` (tanpa `innerHTML` untuk data pengguna).
- Upload: hanya JPG/PNG/WEBP, maksimal 5 MB, tipe dicek dari isi file.
- Foto **tidak** disimpan ke server kecuali kamu mengaktifkan opsinya. Deteksi berjalan di browser, foto tidak dikirim ke layanan luar.
- Server hanya mendengarkan `127.0.0.1` secara default.

## Troubleshooting

- **Kamera tidak bisa dibuka**: izinkan akses kamera di ikon gembok pada address bar. Kamera hanya berfungsi di `localhost` atau HTTPS. Jika gagal, aplikasi membuka pemilih foto sebagai cadangan.
- **"Model tidak ditemukan di /models"**: jalankan `npm run download-models`, lalu muat ulang halaman (Ctrl+F5). Cek hasilnya dengan `npm run check-models`. Jika gagal, jalankan `npm run download-models -- --verbose` untuk melihat sumber dan nama file mana yang dicoba beserta alasannya.
- **Unduhan model gagal (404, jaringan, atau terpotong)**: skrip mencoba beberapa sumber otomatis. Jika semuanya gagal: (1) jalankan `npm install` ulang, karena paket `@vladmandic/face-api` membawa folder model yang dibaca skrip tanpa internet; (2) atau unduh folder `model` dari https://github.com/vladmandic/face-api, lalu jalankan `npm run download-models -- --from <folder-hasil-unduhan>`. Jika kamu memakai proxy, pada Node versi baru set `NODE_USE_ENV_PROXY=1` bersama `HTTPS_PROXY`.
- **"Model ... gagal dimuat"**: file model rusak atau tidak lengkap. Jalankan `npm run download-models -- --force`.
- **"Library face-api tidak ditemukan" atau grafik kosong**: jalankan `node scripts/copy-vendor.js`, lalu muat ulang.
- **Gagal `npm install` pada better-sqlite3**: pakai Node LTS terbaru agar tersedia binary siap pakai. Jika tidak, pasang build tools (Windows: "Desktop development with C++", macOS: `xcode-select --install`, Linux: `build-essential` dan `python3`).
- **Port 3000 terpakai**: ubah `PORT` di `.env`.
- **Lupa password admin**: hapus `data/emotion_sense.db*` (semua data hilang), lalu jalankan ulang server.
- **Wajah tidak terdeteksi**: gunakan foto lebih terang, wajah menghadap kamera, tidak tertutup, dan tidak terlalu kecil.
