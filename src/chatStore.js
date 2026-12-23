// Operasi hapus pesan chat. Dipisah dari route supaya logikanya mudah diuji dan dipakai ulang.
//
// Satu analisis foto menghasilkan dua pesan yang berbagi analysis_id: pesan foto (user) dan hasilnya (bot).
// Menghapus pesan hanya menghapus pesan tersebut dari chat; data analisisnya di Dashboard tetap ada.
// Dengan alsoAnalyses = true, analisis terkait (beserta foto yang tersimpan) ikut dihapus, dan semua pesan
// yang berbagi analisis itu ikut terhapus juga (ON DELETE CASCADE).
const fs = require('fs');
const path = require('path');

const MAX_IDS = 200;

// Mengembalikan array id unik (bilangan bulat positif), atau null jika masukan tidak valid.
function parseIds(raw) {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_IDS) return null;
  const ids = [];
  for (const v of raw) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,12}$/.test(v) ? Number(v) : NaN;
    if (!Number.isSafeInteger(n) || n < 1) return null;
    ids.push(n);
  }
  return [...new Set(ids)];
}

// Hanya membuat tanda tanya sebanyak n; nilainya tetap diikat sebagai parameter (aman dari SQL injection).
const marks = (n) => new Array(n).fill('?').join(',');

function removeUpload(uploadDir, rel) {
  const root = path.resolve(uploadDir);
  const abs = path.resolve(root, rel);
  if (abs.startsWith(root + path.sep)) fs.rmSync(abs, { force: true });
}

/**
 * Menghapus pesan milik satu pengguna. Pesan milik orang lain diabaikan begitu saja.
 * @returns {{deletedIds: number[], deletedAnalyses: number}}
 */
function deleteMessages(db, uploadDir, userId, ids, alsoAnalyses = false) {
  const result = { deletedIds: [], deletedAnalyses: 0 };
  const files = [];

  db.transaction(() => {
    const rows = db
      .prepare(`SELECT id, analysis_id FROM messages WHERE user_id = ? AND id IN (${marks(ids.length)})`)
      .all(userId, ...ids);
    if (!rows.length) return;

    const doomed = new Set(rows.map((r) => r.id));
    if (alsoAnalyses) {
      const analysisIds = [...new Set(rows.map((r) => r.analysis_id).filter(Boolean))];
      if (analysisIds.length) {
        const owned = db
          .prepare(`SELECT id, image_path FROM analyses WHERE user_id = ? AND id IN (${marks(analysisIds.length)})`)
          .all(userId, ...analysisIds);
        const ownedIds = owned.map((a) => a.id);
        if (ownedIds.length) {
          db.prepare(`SELECT id FROM messages WHERE user_id = ? AND analysis_id IN (${marks(ownedIds.length)})`)
            .all(userId, ...ownedIds)
            .forEach((m) => doomed.add(m.id));
          owned.forEach((a) => { if (a.image_path) files.push(a.image_path); });
          db.prepare(`DELETE FROM analyses WHERE user_id = ? AND id IN (${marks(ownedIds.length)})`).run(userId, ...ownedIds);
          result.deletedAnalyses = ownedIds.length;
        }
      }
    }

    const all = [...doomed];
    db.prepare(`DELETE FROM messages WHERE user_id = ? AND id IN (${marks(all.length)})`).run(userId, ...all);
    result.deletedIds = all.sort((a, b) => a - b);
  })();

  // File dihapus setelah transaksi berhasil, supaya database tidak merujuk ke file yang sudah hilang
  files.forEach((rel) => removeUpload(uploadDir, rel));
  return result;
}

// Dipakai route: menerima body mentah, mengembalikan { status, body }.
function handleDeleteMessages(db, uploadDir, userId, body) {
  const ids = parseIds(body && body.ids);
  if (!ids) return { status: 400, body: { error: `Pilih 1 sampai ${MAX_IDS} pesan yang valid untuk dihapus.` } };
  if (body.alsoAnalyses !== undefined && typeof body.alsoAnalyses !== 'boolean') {
    return { status: 400, body: { error: 'Nilai opsi tidak valid.' } };
  }
  const r = deleteMessages(db, uploadDir, userId, ids, body.alsoAnalyses === true);
  if (!r.deletedIds.length) return { status: 404, body: { error: 'Pesan tidak ditemukan.' } };
  return { status: 200, body: { ok: true, deletedIds: r.deletedIds, deletedAnalyses: r.deletedAnalyses } };
}

module.exports = { MAX_IDS, parseIds, deleteMessages, handleDeleteMessages };
