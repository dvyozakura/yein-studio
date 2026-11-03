// Fixed-window rate limits stored in SQLite (survive restarts).
export function createRateLimiter(db, now) {
  return {
    /** Count one hit. Returns true if still within `limit` for this window. */
    hit(key, limit, windowMs) {
      const t = now();
      return db.tx(() => {
        const row = db.get('SELECT window_start, count FROM rate_limits WHERE key = ?', key);
        if (!row || t - row.window_start >= windowMs) {
          db.run('INSERT INTO rate_limits(key, window_start, count) VALUES(?, ?, 1) ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, count = 1', key, t);
          return 1 <= limit;
        }
        if (row.count >= limit) return false;
        db.run('UPDATE rate_limits SET count = count + 1 WHERE key = ?', key);
        return true;
      });
    },
    /** True if `key` has already used up its limit (without counting). */
    blocked(key, limit, windowMs) {
      const row = db.get('SELECT window_start, count FROM rate_limits WHERE key = ?', key);
      return !!row && now() - row.window_start < windowMs && row.count >= limit;
    },
    cleanup(maxAgeMs = 2 * 24 * 3600_000) {
      db.run('DELETE FROM rate_limits WHERE window_start < ?', now() - maxAgeMs);
    },
  };
}
