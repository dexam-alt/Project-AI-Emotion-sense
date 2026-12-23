// Bank teks bot.
// Komentar per wajah terdiri dari dua bagian yang ditampilkan terpisah:
//   Ekspresi = penjelasan singkat ekspresi di foto ("look", memakai emoji ekspresi di dalam kurung)
//              + emosi kedua yang ikut terbaca / catatan keyakinan rendah
//   Komentar = satu candaan kering bernada dewasa ("quip", tanpa emoji)
// "look" dibedakan menurut tingkat keyakinan: high (>= 85%) dan mid (< 85%).
// Teks lain (sapaan, bantuan, dsb.) juga tanpa emoji.

const EMOTIONS = [
  { key: 'happy', label: 'Senang' },
  { key: 'sad', label: 'Sedih' },
  { key: 'angry', label: 'Marah' },
  { key: 'surprised', label: 'Terkejut' },
  { key: 'neutral', label: 'Netral' },
  { key: 'fearful', label: 'Takut' },
  { key: 'disgusted', label: 'Jijik' },
];
const EMOTION_KEYS = EMOTIONS.map((e) => e.key);
const LABELS = Object.fromEntries(EMOTIONS.map((e) => [e.key, e.label]));

// Bentuk "look": "<Nama ekspresi> (<emoji>), <penjelasan singkat>."
// Emoji HANYA dipakai di bagian ekspresi ini. Bagian "quips" (candaan) sengaja tanpa emoji.
const BANK = {
  happy: {
    high: [
      'Senyum lebar (😁), sudut bibir naik tinggi dan pipi ikut terangkat.',
      'Senyum penuh (😄), mata ikut menyipit dan gigi terlihat.',
      'Tersenyum lebar (😀), ekspresinya terbuka dan simetris.',
      'Sumringah (😄), bibir melebar dan mata berbinar.',
      'Senyum cerah (😁), otot pipi bekerja maksimal.',
    ],
    mid: [
      'Senyum tipis (🙂), sudut bibir naik sedikit.',
      'Senyum kecil (🙂), terlihat tenang dan tidak dipaksakan.',
      'Senyum tertahan (😊), bibir melengkung ringan.',
      'Tersenyum halus (😊), mata terlihat rileks.',
      'Senyum samar (🙂), hampir tidak ketahuan.',
    ],
    quips: [
      'Senyum seperti ini biasanya muncul setelah gaji masuk dan sebelum notifikasi tagihan terbaca.',
      'Ada kemungkinan baru saja menyelesaikan sesuatu yang sudah ditunda tiga minggu.',
      'Suasana hati sebagus ini patut dicatat, mengingat masih ada rapat setelah makan siang.',
      'Orang yang tersenyum tanpa alasan jelas biasanya sedang tidak punya tenggat. Atau sudah menyerah pada tenggatnya.',
      'Entah kabar baik, entah kopinya akhirnya bekerja.',
      'Tampaknya hari ini berjalan sesuai rencana, dan itu sendiri sudah langka.',
      'Wajah orang yang sudah membalas semua email dan belum membuka yang baru.',
      'Semoga alasannya tidak bergantung pada jawaban "nanti kita bahas lagi".',
    ],
  },
  sad: {
    high: [
      'Sedih (😞), sudut bibir turun dan alis bagian dalam terangkat.',
      'Murung (😔), kelopak mata agak turun dan tatapannya berat.',
      'Ekspresi sendu (😢), bibir tertarik ke bawah dengan jelas.',
      'Mata sayu (😞), alis menekuk ke atas di bagian tengah.',
      'Lesu (😔), seluruh garis wajah condong ke bawah.',
    ],
    mid: [
      'Agak murung (😕), sudut bibir turun tipis.',
      'Sedikit lesu (😔), tatapan agak redup.',
      'Sendu tipis (🙁), terlihat di bagian alis.',
      'Kurang bersemangat (😕), belum sampai muram.',
      'Mendung (😔), tapi masih bisa ditahan.',
    ],
    quips: [
      'Wajah seperti ini sering muncul setelah membaca ulang percakapan lama, atau melihat saldo yang baru.',
      'Hari Senin memang tidak memerlukan alasan lain untuk terlihat begini.',
      'Mungkin bukan satu hal besar, melainkan banyak hal kecil yang menumpuk sejak pagi.',
      'Tidak perlu memaksakan senyum untuk foto. Foto yang jujur biasanya lebih awet.',
      'Kalau penyebabnya makan siang yang ternyata sudah habis, itu tetap alasan yang sah.',
      'Setelah hari yang panjang, ekspresi ini hampir bisa dianggap wajar.',
      'Ekspresi orang yang menunggu balasan pesan sejak kemarin sore.',
      'Semoga cuma kurang tidur. Itu salah satu penyebab yang paling mudah diperbaiki.',
    ],
  },
  angry: {
    high: [
      'Marah (😠), alis turun dan menyatu, rahang mengeras.',
      'Tatapan tajam (😡), alis menukik dan bibir mengatup keras.',
      'Geram (😠), dahi berkerut dan otot rahang tegang.',
      'Menahan emosi (😤), mata menyipit dan bibir menipis.',
      'Kesal berat (😡), alis menukik dengan ekspresi tegang.',
    ],
    mid: [
      'Agak kesal (😒), alis sedikit turun dan bibir rapat.',
      'Tegang (😠), ada kerutan tipis di dahi dan rahang.',
      'Menahan diri (😤), alis berkerut tipis.',
      'Masam (😒), belum sampai meledak.',
      'Serius dan kesal (😒), tatapannya lurus dan dingin.',
    ],
    quips: [
      'Ekspresi ini biasanya lahir dari email yang diawali "Sesuai pembicaraan sebelumnya".',
      'Seseorang di suatu tempat baru saja membalas "oke" untuk pesan sepanjang lima paragraf.',
      'Menahan diri sambil tetap terlihat profesional memang melelahkan. Ekspresinya sudah menjelaskan.',
      'Sebaiknya jangan ada yang bertanya "kenapa?" dalam lima menit ke depan.',
      'Kalau penyebabnya rapat yang seharusnya cukup lewat email, kemarahan ini masuk akal.',
      'Rahang setegang ini biasanya punya riwayat panjang, bukan baru terjadi hari ini.',
      'Semoga sasarannya cuma printer, bukan orang.',
      'Makan dulu. Sebagian besar kekesalan ternyata urusan gula darah.',
    ],
  },
  surprised: {
    high: [
      'Terkejut (😲), alis naik tinggi, mata lebar, mulut terbuka.',
      'Melongo (😮), rahang turun dan mata membelalak.',
      'Mata membelalak (😲), bibir membentuk huruf O.',
      'Tercengang (😮), alis, mata, dan mulut bergerak bersamaan.',
      'Kaget total (😲), kelopak mata terbuka maksimal.',
    ],
    mid: [
      'Agak kaget (😯), alis terangkat dan mata sedikit lebar.',
      'Tertegun (😮), mulut setengah terbuka.',
      'Heran (😯), mata melebar sedikit.',
      'Terkejut ringan (😯), masih terkendali.',
      'Alis naik (😯), seperti baru mendengar hal tak terduga.',
    ],
    quips: [
      'Ekspresi orang yang baru tahu rapat hari ini ternyata sudah dibatalkan sejak kemarin.',
      'Entah kabar baik, entah tagihan yang angkanya lebih panjang dari perkiraan.',
      'Kalau ini reaksi terhadap saldo, mari berharap arahnya naik.',
      'Wajar. Tidak semua orang siap ketika notifikasi gaji masuk lebih awal dari biasanya.',
      'Reaksi seperti ini biasanya menyertai kalimat "eh, itu kan sudah dibahas minggu lalu".',
      'Sulit memastikan kejutan ini menyenangkan atau tidak. Wajahnya belum memberi petunjuk.',
      'Seperti baru menyadari bahwa tenggat yang dulu terasa jauh jatuh pada hari ini.',
      'Kamera pun ikut kaget dan sedang menunggu penjelasan.',
    ],
  },
  neutral: {
    high: [
      'Datar (😐), alis diam dan bibir lurus.',
      'Ekspresi tenang (😐), otot wajah dalam posisi istirahat.',
      'Netral (😑), tatapan lurus dan bibir rapat.',
      'Poker face (😐), tanpa tanda emosi yang kuat.',
      'Datar total (😑), seperti foto untuk dokumen.',
    ],
    mid: [
      'Hampir datar (😐), ada jejak emosi yang samar.',
      'Santai (😌), wajah rileks dengan sedikit petunjuk emosi lain.',
      'Cenderung datar (😐), sedikit gerak di sekitar mulut.',
      'Netral tipis (😶), tidak sepenuhnya kosong.',
      'Kalem (😌), gerakan wajahnya sangat tipis.',
    ],
    quips: [
      'Ekspresi andalan untuk pas foto, rapat panjang, dan pertanyaan "jadi menurutmu bagaimana?".',
      'Sulit ditebak: bisa tenang, bisa juga sedang memikirkan makan siang.',
      'Wajah yang tidak memberi informasi apa pun kepada pihak lawan.',
      'Tidak ada drama di permukaan. Bagian dalamnya di luar jangkauan kamera.',
      'Ekspresi ini sering disalahartikan sebagai dingin, padahal biasanya hanya hemat energi.',
      'Cocok untuk wawancara kerja, foto KTP, dan menunggu antrean.',
      'Mode hemat daya, tetapi masih menyala.',
      'Orang dengan wajah begini biasanya yang paling tenang saat server mati.',
    ],
  },
  fearful: {
    high: [
      'Takut (😨), mata terbuka lebar dan alis naik menarik ke tengah.',
      'Panik (😰), alis menegang dan bibir tertarik ke samping.',
      'Waspada penuh (😨), mata membesar dan mulut menegang.',
      'Tegang berat (😱), kelopak atas terangkat tinggi.',
      'Ketakutan (😨), wajah kaku dan mata melebar.',
    ],
    mid: [
      'Agak cemas (😟), alis sedikit naik dan menegang.',
      'Gelisah (😰), tatapan waspada.',
      'Was-was (😟), bibir agak kaku.',
      'Ragu dan tegang (😧), mata sedikit melebar.',
      'Sedikit khawatir (😟), terlihat di alis dan mulut.',
    ],
    quips: [
      'Kalau penyebabnya tenggat besok pagi, kamu tidak sendirian.',
      'Seperti baru ingat belum menyimpan berkas sejak tadi pagi.',
      'Ekspresi ini wajar muncul saat ada panggilan dari nomor tak dikenal jam sebelas malam.',
      'Mungkin baru sadar salah menekan "balas semua".',
      'Wajah orang yang akan membuka hasil ujian atau laporan bank.',
      'Semoga yang terlihat hanya laba-laba kecil, bukan pesan "bisa bicara sebentar?".',
      'Tarik napas. Sebagian besar hal yang ditakutkan tidak seburuk bayangannya.',
      'Ketegangan seperti ini biasanya reda setelah masalahnya benar-benar dikerjakan.',
    ],
  },
  disgusted: {
    high: [
      'Jijik (🤢), hidung berkerut dan bibir atas naik.',
      'Mengernyit jelas (😖), hidung dan bibir atas tertarik.',
      'Ekspresi jijik (🤢), pipi mengerut dan alis turun.',
      'Mengernyit (😖), mata menyipit dan hidung berkerut.',
      'Jijik tegas (🤢), bibir atas terangkat jelas.',
    ],
    mid: [
      'Agak jijik (😒), hidung sedikit berkerut.',
      'Tidak nyaman (😬), seperti mencium sesuatu yang kurang sedap.',
      'Mengernyit tipis (😖), belum terlalu jelas.',
      'Enggan (😒), alis turun sedikit dan bibir menarik ke samping.',
      'Risi (😬), ekspresinya ragu-ragu.',
    ],
    quips: [
      'Reaksi yang sama persis seperti membuka wadah makan yang lupa dicuci seminggu.',
      'Ekspresi orang yang baru membaca komentar berawalan "maaf nih, tapi...".',
      'Kalau ini soal bau kaus kaki kemarin, keputusan untuk menjauh sangat masuk akal.',
      'Penilaian akhir: tidak lolos kurasi.',
      'Semoga yang dilihat bukan makanan di kulkas yang sudah tiga minggu.',
      'Ekspresi ini juga muncul saat melihat rincian biaya admin yang tidak pernah dijelaskan.',
      'Wajar mengernyit. Beberapa hal memang tidak layak dinikmati.',
      'Sepertinya ada sesuatu yang disajikan dengan percaya diri berlebihan.',
    ],
  },
};

const HEDGES = [
  'Keyakinan model di bawah 50 persen, jadi anggap ini tebakan.',
  'Sinyalnya samar, hasil ini lebih cocok dibaca sebagai perkiraan kasar.',
  'Model kurang yakin untuk foto ini, jadi jangan dijadikan patokan.',
];

// Catatan tentang emosi KEDUA yang ikut terbaca (tampil bila porsinya cukup besar). {pct} diisi oleh replyEngine.
// Kuncinya adalah emosi kedua itu sendiri, supaya kalimatnya cocok dengan ekspresinya.
const SECONDARY_NOTES = {
  happy: ['Terselip kesan senang ({pct}%) di balik ekspresi utamanya.', 'Ada unsur senang sekitar {pct}% yang ikut terbaca.'],
  sad: ['Terselip nada murung sekitar {pct}%.', 'Ada kesan sedih ({pct}%) di baliknya.'],
  angry: ['Ada ketegangan bernada kesal sekitar {pct}%.', 'Terselip kesan marah ({pct}%) yang tertahan.'],
  surprised: ['Ada unsur terkejut sekitar {pct}% yang ikut terbaca.', 'Terselip kesan kaget ({pct}%).'],
  neutral: ['Sisanya condong datar ({pct}%), jadi ekspresinya terbaca cukup tertahan.', 'Ada {pct}% ekspresi datar yang ikut terbaca; emosinya tidak sepenuhnya diperlihatkan.'],
  fearful: ['Ada nada cemas sekitar {pct}% di baliknya.', 'Terselip kesan takut ({pct}%).'],
  disgusted: ['Terselip kesan tidak nyaman ({pct}%), mirip ekspresi jijik.', 'Ada unsur jijik sekitar {pct}% yang ikut terbaca.'],
};

// {n} dan {label} untuk foto grup dengan emosi seragam; {counts} untuk yang campuran
const GROUP_SAME = [
  'Semua {n} wajah terbaca {label}. Jarang ada foto grup yang sekompak ini.',
  'Seluruh {n} wajah menunjukkan ekspresi {label}. Suasananya seragam.',
  '{n} wajah, satu suasana: {label}.',
];
const GROUP_MIXED = [
  'Ada {n} wajah dengan ekspresi campuran ({counts}). Suasana grup ini belum sepakat.',
  '{n} wajah terdeteksi dengan suasana yang beragam ({counts}). Setiap orang punya hari yang berbeda.',
  'Hasil untuk {n} wajah: {counts}. Tidak ada yang kompak, tapi itu wajar.',
];

const NO_FACE = [
  'Aku tidak menemukan wajah di foto ini. Coba foto dengan wajah menghadap kamera, cahaya cukup, dan tidak tertutup.',
  'Wajah belum terdeteksi. Foto yang lebih terang dan lebih dekat biasanya membantu.',
  'Belum ada wajah yang terbaca. Pastikan wajah terlihat jelas, tidak terlalu kecil, dan tidak tertutup tangan atau masker.',
];

const GREETINGS = [
  'Halo. Kirim foto wajahmu, nanti aku baca ekspresinya.',
  'Hai. Unggah satu foto atau ambil dari kamera, aku tebak suasana hatinya.',
  'Halo, selamat datang. Siap membaca ekspresi kapan saja kamu kirim foto.',
];

const HELP =
  'Cara pakai Emotion Sense:\n' +
  '1. Unggah foto (klik tombol gambar atau seret ke area chat) atau ambil dari kamera.\n' +
  '2. Cek pratinjau, lalu tekan Analisis.\n' +
  '3. Aku balas dengan emosi dominan, persentase tiap emosi, dan komentar singkat.\n' +
  'Foto dengan beberapa wajah juga bisa. Format yang didukung: JPG, PNG, WEBP, maksimal 5 MB. ' +
  'Hasil hanya perkiraan dan untuk hiburan.';

const THANKS = ['Sama-sama. Kirim foto lain kapan pun kamu mau.', 'Siap. Kalau mau coba ekspresi lain, kirim saja fotonya.'];
const ABOUT = 'Aku Emotion Sense, chatbot yang membaca ekspresi wajah dari foto. Analisisnya berjalan di browsermu dan hasilnya hanya perkiraan untuk hiburan.';
const ACCURACY = 'Akurasi deteksi emosi hanya perkiraan. Pencahayaan, sudut wajah, dan ekspresi yang ambigu bisa memengaruhi hasil, jadi anggap ini hiburan.';
const FALLBACKS = [
  'Kirim foto wajahmu, nanti aku tebak mood-nya.',
  'Aku belum paham pesan itu. Coba kirim foto, atau ketik "bantuan" untuk melihat caranya.',
];

module.exports = {
  EMOTIONS, EMOTION_KEYS, LABELS, BANK, HEDGES, SECONDARY_NOTES,
  GROUP_SAME, GROUP_MIXED, NO_FACE, GREETINGS, HELP, THANKS, ABOUT, ACCURACY, FALLBACKS,
};
