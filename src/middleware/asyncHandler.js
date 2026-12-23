// Express 4 tidak meneruskan error dari handler async ke middleware error.
// Bungkus handler async dengan ini agar error diteruskan ke next(err).
module.exports = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
