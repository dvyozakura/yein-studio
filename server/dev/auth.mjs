// Accounts: register, login mail (link + 6-digit code), sessions, /api/me, CSRF (Origin) check.
import { makeRouter } from '../lib/router.mjs';
import { HttpError, readJson, sendJson, parseCookies, clientIp, originOf } from '../lib/http.mjs';
import { randomToken, sha256, sixDigitCode, safeEqual } from '../lib/crypto.mjs';

export const LOGIN_TTL = 15 * 60_000;
export const SESSION_TTL = 30 * 24 * 3600_000;
export const HOUR = 3600_000;
export const LIMITS = { mailPerEmail: 5, mailPerIp: 20, codeFailures: 5, codePerIp: 30 };

const EMAIL_RE = /^[^\s@<>"',;:()\\[\]]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,63}$/;

export function normEmail(v) {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

export function normName(v) {
  if (typeof v !== 'string') return null;
  const n = v.trim().replace(/\s+/g, ' ');
  // eslint-disable-next-line no-control-regex
  if (!n || [...n].length > 30 || /[\u0000-\u001f\u007f<>]/.test(n)) return null;
  return n;
}

export function setup(ctx) {
  const { db, cfg } = ctx;
  const now = ctx.now;
  const r = makeRouter();

  const isAdmin = (user) => !!user && !!cfg.adminEmail && user.email === cfg.adminEmail;
  const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, isAdmin: isAdmin(u) });

  function userFromReq(req) {
    if (req._user !== undefined) return req._user;
    let user = null;
    const auth = req.headers.authorization;
    if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) {
      // API token (Studio). Cookies are ignored for Bearer requests.
      const tok = auth.replace(/^Bearer\s+/i, '').trim();
      const row = tok && tok.length < 200 ? db.get(
        `SELECT u.*, t.id AS token_id FROM api_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ? AND t.revoked_at IS NULL`, sha256(tok)) : null;
      if (row) {
        db.run('UPDATE api_tokens SET last_used_at = ? WHERE id = ?', now(), row.token_id);
        user = { id: row.id, email: row.email, name: row.name, viaToken: row.token_id };
      }
      req._bearer = true;
    } else {
      const sid = parseCookies(req).sid;
      if (sid && sid.length < 200) {
        const row = db.get(
          `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ? AND s.expires_at > ?`, sha256(sid), now());
        if (row) user = { id: row.id, email: row.email, name: row.name };
      }
    }
    req._user = user;
    return user;
  }
  function requireUser(req) {
    const u = userFromReq(req);
    if (!u) throw new HttpError(401, 'login_required');
    return u;
  }
  function requireAdmin(req) {
    const u = requireUser(req);
    if (!isAdmin(u)) throw new HttpError(403, 'forbidden');
    return u;
  }

  async function sendLoginMail(user) {
    const token = randomToken(32);
    const code = sixDigitCode();
    db.tx(() => {
      // Only the newest mail is valid.
      db.run('UPDATE login_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL', now(), user.id);
      db.run('INSERT INTO login_tokens(user_id, link_hash, code_hash, created_at, expires_at) VALUES(?,?,?,?,?)',
        user.id, sha256(token), sha256(`${user.id}:${code}`), now(), now() + LOGIN_TTL);
    });
    const link = `${cfg.appUrl}/login.html#t=${token}`;
    await ctx.mail({
      to: user.email,
      subject: 'yein dev ログイン',
      link, code,
      text: `${user.name} さん\n\nログイン用リンク(ブラウザ):\n${link}\n\nyein Studio 用コード: ${code}\n\n15 分で無効になります。1 回だけ使えます。\n心当たりがなければ、このメールは無視してください。\n`,
    });
  }

  function checkMailLimits(req, email) {
    const ip = clientIp(req);
    if (!ctx.limits.hit(`mail-ip:${ip}`, LIMITS.mailPerIp, HOUR)) throw new HttpError(429, 'rate_limited');
    if (!ctx.limits.hit(`mail-email:${email}`, LIMITS.mailPerEmail, HOUR)) throw new HttpError(429, 'rate_limited');
  }

  function createSession(res, user) {
    const sid = randomToken(32);
    db.run('INSERT INTO sessions(id_hash, user_id, created_at, expires_at) VALUES(?,?,?,?)', sha256(sid), user.id, now(), now() + SESSION_TTL);
    // No Domain attribute: the cookie stays on dev.yein.jp and never reaches play-dev.yein.jp.
    res.setHeader('Set-Cookie', `sid=${sid}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL / 1000}`);
  }

  /** Verify an email + 6-digit code. Returns the user or throws 400. Shared with the Studio token API. */
  function verifyCode(req, emailIn, codeIn) {
    const email = normEmail(emailIn);
    const code = typeof codeIn === 'string' ? codeIn.trim() : String(codeIn ?? '');
    const ip = clientIp(req);
    if (!ctx.limits.hit(`code-ip:${ip}`, LIMITS.codePerIp, HOUR)) throw new HttpError(429, 'rate_limited');
    if (!email || !/^\d{6}$/.test(code)) throw new HttpError(400, 'invalid_code');
    const user = db.get('SELECT * FROM users WHERE email = ?', email);
    if (!user) throw new HttpError(400, 'invalid_code');
    const tok = db.get(
      `SELECT * FROM login_tokens WHERE user_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1`, user.id, now());
    if (!tok) throw new HttpError(400, 'invalid_code');
    if (!safeEqual(tok.code_hash, sha256(`${user.id}:${code}`))) {
      const failures = tok.failures + 1;
      db.run('UPDATE login_tokens SET failures = ?, used_at = CASE WHEN ? >= ? THEN ? ELSE used_at END WHERE id = ?',
        failures, failures, LIMITS.codeFailures, now(), tok.id);
      throw new HttpError(400, 'invalid_code');
    }
    const ok = db.run('UPDATE login_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL', now(), tok.id);
    if (!ok.changes) throw new HttpError(400, 'invalid_code');
    if (!user.verified_at) db.run('UPDATE users SET verified_at = ? WHERE id = ?', now(), user.id);
    return user;
  }

  // --- CSRF: cookie-authenticated state changes must come from APP_URL. ---
  ctx.devRoutes.push(async (req, res, u) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return false;
    const auth = req.headers.authorization;
    if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) return false; // API tokens: no cookies involved
    // Studio endpoints never read or set cookies, so a cross-site request gains nothing.
    if (u.pathname === '/api/studio/token' || u.pathname === '/api/studio/login') return false;
    const origin = req.headers.origin;
    if (!origin || origin !== originOf(cfg.appUrl)) {
      sendJson(res, 403, { ok: false, error: 'bad_origin' });
      return true;
    }
    return false;
  });

  r.post('/api/auth/register', async (req, res) => {
    const body = await readJson(req);
    const email = normEmail(body.email);
    const name = normName(body.name);
    if (!email) throw new HttpError(400, 'bad_email');
    if (!name) throw new HttpError(400, 'bad_name');
    checkMailLimits(req, email);
    let user = db.get('SELECT * FROM users WHERE email = ?', email);
    if (!user) {
      const info = db.run('INSERT INTO users(email, name, created_at) VALUES(?,?,?)', email, name, now());
      user = { id: Number(info.lastInsertRowid), email, name };
    } else if (!user.verified_at) {
      db.run('UPDATE users SET name = ? WHERE id = ?', name, user.id);
      user.name = name;
    }
    await sendLoginMail(user);
    sendJson(res, 200, { ok: true, sent: true });
  });

  r.post('/api/auth/login', async (req, res) => {
    const body = await readJson(req);
    const email = normEmail(body.email);
    if (!email) throw new HttpError(400, 'bad_email');
    checkMailLimits(req, email);
    const user = db.get('SELECT * FROM users WHERE email = ?', email);
    if (user) await sendLoginMail(user);
    // Same answer whether or not the address is registered.
    sendJson(res, 200, { ok: true, sent: true });
  });

  r.post('/api/auth/link', async (req, res) => {
    const body = await readJson(req);
    const token = typeof body.token === 'string' ? body.token : '';
    if (!token || token.length > 200) throw new HttpError(400, 'invalid_link');
    const tok = db.get('SELECT * FROM login_tokens WHERE link_hash = ?', sha256(token));
    if (!tok || tok.used_at || tok.expires_at <= now()) throw new HttpError(400, 'invalid_link');
    const upd = db.run('UPDATE login_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL', now(), tok.id);
    if (!upd.changes) throw new HttpError(400, 'invalid_link');
    const user = db.get('SELECT * FROM users WHERE id = ?', tok.user_id);
    if (!user.verified_at) db.run('UPDATE users SET verified_at = ? WHERE id = ?', now(), user.id);
    createSession(res, user);
    sendJson(res, 200, { ok: true, user: publicUser(user) });
  });

  r.post('/api/auth/code', async (req, res) => {
    const body = await readJson(req);
    const user = verifyCode(req, body.email, body.code);
    createSession(res, user);
    sendJson(res, 200, { ok: true, user: publicUser(user) });
  });

  r.post('/api/auth/logout', async (req, res) => {
    const sid = parseCookies(req).sid;
    if (sid) db.run('DELETE FROM sessions WHERE id_hash = ?', sha256(sid));
    res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
    sendJson(res, 200, { ok: true });
  });

  r.get('/api/me', async (req, res) => {
    const u = requireUser(req);
    sendJson(res, 200, { ok: true, user: publicUser(u) });
  });

  ctx.auth = { userFromReq, requireUser, requireAdmin, isAdmin, verifyCode, sendLoginMail, publicUser };
  ctx.devRoutes.push(r.handle);

  // Housekeeping
  const sweep = () => {
    db.run('DELETE FROM sessions WHERE expires_at < ?', now());
    db.run('DELETE FROM login_tokens WHERE expires_at < ?', now() - 24 * HOUR);
    ctx.limits.cleanup();
  };
  sweep();
  const timer = setInterval(sweep, HOUR);
  timer.unref();
  ctx.onClose(() => clearInterval(timer));
}
