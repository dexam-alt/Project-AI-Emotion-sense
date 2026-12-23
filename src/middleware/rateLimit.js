// Rate limit sederhana di memori (cukup untuk penggunaan localhost).

// Membatasi jumlah percobaan GAGAL per kunci (dipakai untuk login).
function createAttemptLimiter({ windowMs, max }) {
  const store = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of store) if (v.reset <= now) store.delete(k);
  }, 60 * 1000).unref();

  return {
    // Mengembalikan sisa detik blokir (0 jika boleh mencoba)
    check(key) {
      const e = store.get(key);
      if (!e || e.reset <= Date.now()) return 0;
      return e.count >= max ? Math.ceil((e.reset - Date.now()) / 1000) : 0;
    },
    fail(key) {
      const now = Date.now();
      const e = store.get(key);
      if (!e || e.reset <= now) store.set(key, { count: 1, reset: now + windowMs });
      else e.count += 1;
    },
    clear(key) {
      store.delete(key);
    },
  };
}

// Middleware: membatasi jumlah request per IP dalam satu jendela waktu.
function rateLimit({ windowMs, max, message }) {
  const limiter = createAttemptLimiter({ windowMs, max });
  return (req, res, next) => {
    const wait = limiter.check(req.ip);
    if (wait) return res.status(429).json({ error: message || 'Terlalu banyak permintaan. Coba lagi nanti.' });
    limiter.fail(req.ip);
    next();
  };
}

module.exports = { createAttemptLimiter, rateLimit };
