import { httpError } from './error.js';

// At most `max` requests per visitor in `windowMs`: by account when signed in, otherwise by IP address.
// Kept in memory, which is enough for the single server this app runs on.
export function rateLimit({ max, windowMs, message }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    hits.forEach((times, key) => { if (now - times.at(-1) >= windowMs) hits.delete(key); });
  }, windowMs).unref();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.user ? `user:${req.user._id}` : `ip:${req.ip}`;
    const times = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (times.length >= max) {
      const wait = Math.ceil((times[0] + windowMs - now) / 1000);
      res.set('Retry-After', String(wait));
      return next(httpError(429, message(wait)));
    }
    hits.set(key, [...times, now]);
    return next();
  };
}
