// yein Studio API: 6-digit code -> API token (Bearer). Tokens are stored as SHA-256 hashes.
// Submissions / previews accept the Bearer token through auth.userFromReq().
import { makeRouter } from '../lib/router.mjs';
import { HttpError, readJson, sendJson, clientIp } from '../lib/http.mjs';
import { randomToken, sha256 } from '../lib/crypto.mjs';
import { normEmail, LIMITS, HOUR } from './auth.mjs';

export function setup(ctx) {
  const { db, auth } = ctx;
  const now = ctx.now;
  const r = makeRouter();

  // Ask for a login mail from Studio (no cookies involved, so no Origin check). Same answer for unknown addresses.
  r.post('/api/studio/login', async (req, res) => {
    const body = await readJson(req);
    const email = normEmail(body.email);
    if (!email) throw new HttpError(400, 'bad_email');
    if (!ctx.limits.hit(`mail-ip:${clientIp(req)}`, LIMITS.mailPerIp, HOUR)) throw new HttpError(429, 'rate_limited');
    if (!ctx.limits.hit(`mail-email:${email}`, LIMITS.mailPerEmail, HOUR)) throw new HttpError(429, 'rate_limited');
    const user = db.get('SELECT * FROM users WHERE email = ?', email);
    if (user) await auth.sendLoginMail(user);
    sendJson(res, 200, { ok: true, sent: true });
  });

  r.post('/api/studio/token', async (req, res) => {
    const body = await readJson(req);
    const user = auth.verifyCode(req, body.email, body.code);
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 40) : 'yein Studio';
    const token = 'ys_' + randomToken(32);
    const info = db.run('INSERT INTO api_tokens(user_id, token_hash, name, created_at) VALUES(?,?,?,?)', user.id, sha256(token), name, now());
    ctx.audit(user, 'token_create', name, { tokenId: Number(info.lastInsertRowid) });
    sendJson(res, 200, { ok: true, token, tokenId: Number(info.lastInsertRowid), user: auth.publicUser(user) });
  });

  r.get('/api/tokens', async (req, res) => {
    const user = auth.requireUser(req);
    const rows = db.all('SELECT * FROM api_tokens WHERE user_id = ? ORDER BY id DESC', user.id);
    sendJson(res, 200, {
      ok: true,
      tokens: rows.map((t) => ({ id: t.id, name: t.name, createdAt: t.created_at, lastUsedAt: t.last_used_at, revokedAt: t.revoked_at, current: user.viaToken === t.id })),
    });
  });

  const own = (user, id) => {
    const t = db.get('SELECT * FROM api_tokens WHERE id = ?', Number(id));
    if (!t || t.user_id !== user.id) throw new HttpError(404, 'not_found');
    return t;
  };

  r.post('/api/tokens/:id/revoke', async (req, res, u) => {
    const user = auth.requireUser(req);
    const t = own(user, u.params.id);
    db.run('UPDATE api_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?', now(), t.id);
    ctx.audit(user, 'token_revoke', t.name, { tokenId: t.id });
    sendJson(res, 200, { ok: true });
  });

  r.del('/api/tokens/:id', async (req, res, u) => {
    const user = auth.requireUser(req);
    const t = own(user, u.params.id);
    db.run('DELETE FROM api_tokens WHERE id = ?', t.id);
    ctx.audit(user, 'token_delete', t.name, { tokenId: t.id });
    sendJson(res, 200, { ok: true });
  });

  ctx.devRoutes.push(r.handle);
}
