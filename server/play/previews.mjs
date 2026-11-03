// Author previews ("一時公開"): zip -> previews/<token>/ -> PLAY_URL/p/<token> for 24 hours.
import fs from 'node:fs';
import path from 'node:path';
import { makeRouter } from '../lib/router.mjs';
import { HttpError, sendJson, sendHtml } from '../lib/http.mjs';
import { randomToken } from '../lib/crypto.mjs';
import { checkZip, extractTo } from '../lib/zipcheck.mjs';
import { removeInside } from '../lib/fsutil.mjs';
import { readZipUpload } from '../dev/submissions.mjs';
import { LIMITS } from '../../shared/submission-rules.mjs';
import { qrSvg } from '../../shared/qr.mjs';

export const PREVIEW_TTL = LIMITS.previewHours * 3600_000;
export const PREVIEW_SWEEP_MS = 10 * 60_000;
const TOKEN_RE = /^[A-Za-z0-9_-]{32,100}$/;

export function setup(ctx) {
  const { db, cfg, auth } = ctx;
  const now = ctx.now;
  const rooms = ctx.play.rooms;
  const dev = makeRouter();
  const play = makeRouter();

  const active = (token) => {
    if (!TOKEN_RE.test(String(token))) return null;
    return db.get('SELECT * FROM previews WHERE token = ? AND expires_at > ?', token, now()) || null;
  };

  function ensureRoom(pv) {
    let room = pv.room_code ? rooms.getRoom(pv.room_code) : null;
    if (room && room.meta.previewToken === pv.token) return room;
    const game = JSON.parse(fs.readFileSync(path.join(pv.dir, 'game.json'), 'utf8'));
    room = rooms.createRoom({ kind: 'preview', game: ctx.play.gameFromJson(game, `/g/p/${pv.token}`, game.id), meta: { previewToken: pv.token } });
    db.run('UPDATE previews SET room_code = ? WHERE token = ?', room.code, pv.token);
    return room;
  }

  function removePreview(pv, reason) {
    if (pv.room_code) {
      const room = rooms.getRoom(pv.room_code);
      if (room && room.meta.previewToken === pv.token) rooms.deleteRoom(room.code, reason);
    }
    try { removeInside(pv.dir, cfg.previewsDir); } catch (e) { ctx.log('error', `preview dir: ${e.message}`); }
    db.run('DELETE FROM previews WHERE token = ?', pv.token);
  }

  /** Delete expired previews (and orphan folders). Called at startup and every 10 minutes. */
  function sweep() {
    const expired = db.all('SELECT * FROM previews WHERE expires_at <= ?', now());
    for (const pv of expired) removePreview(pv, 'expired');
    try {
      const known = new Set(db.all('SELECT token FROM previews').map((r) => r.token));
      for (const name of fs.readdirSync(cfg.previewsDir)) {
        const base = name.split('.part-')[0];
        if (!known.has(base) || name.includes('.part-')) removeInside(path.join(cfg.previewsDir, name), cfg.previewsDir);
      }
    } catch (e) { ctx.log('error', `preview sweep: ${e.message}`); }
    return expired.length;
  }

  const view = (pv) => ({
    token: pv.token,
    url: `${cfg.playUrl}/p/${pv.token}`,
    name: pv.game_name,
    createdAt: pv.created_at,
    expiresAt: pv.expires_at,
  });

  dev.post('/api/previews', async (req, res) => {
    const user = auth.requireUser(req);
    if (!ctx.limits.hit(`preview-user:${user.id}`, 60, 3600_000)) throw new HttpError(429, 'rate_limited');
    const count = db.get('SELECT COUNT(*) AS n FROM previews WHERE user_id = ? AND expires_at > ?', user.id, now()).n;
    if (count >= LIMITS.previewsPerUser) throw new HttpError(429, 'preview_limit');
    const buf = await readZipUpload(req);
    const check = checkZip(buf);
    if (!check.ok) throw new HttpError(400, 'invalid_zip', { reasons: check.errors, warnings: check.warnings });
    const token = randomToken(32); // 43 chars, 256 bits
    const dir = path.join(cfg.previewsDir, token);
    extractTo(check.entries, dir);
    const t = now();
    db.run('INSERT INTO previews(token, user_id, dir, game_name, created_at, expires_at) VALUES(?,?,?,?,?,?)',
      token, user.id, dir, String(check.game?.name || '').slice(0, 60), t, t + PREVIEW_TTL);
    const pv = db.get('SELECT * FROM previews WHERE token = ?', token);
    let room;
    try {
      room = ensureRoom(pv);
    } catch (e) {
      removePreview(pv, 'error');
      if (e.code === 'room_limit') throw new HttpError(503, 'room_limit');
      throw e;
    }
    ctx.audit(user, 'preview_create', check.game?.name || '', { roomCode: room.code });
    const v = view(pv);
    sendJson(res, 200, { ok: true, preview: { ...v, roomCode: room.code }, qrSvg: qrSvg(v.url), warnings: check.warnings });
  });

  dev.get('/api/previews', async (req, res) => {
    const user = auth.requireUser(req);
    const rows = db.all('SELECT * FROM previews WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC', user.id, now());
    sendJson(res, 200, { ok: true, previews: rows.map(view) });
  });

  dev.del('/api/previews/:token', async (req, res, u) => {
    const user = auth.requireUser(req);
    const pv = db.get('SELECT * FROM previews WHERE token = ?', String(u.params.token));
    if (!pv || pv.user_id !== user.id) throw new HttpError(404, 'not_found');
    removePreview(pv, 'deleted');
    ctx.audit(user, 'preview_delete', pv.game_name);
    sendJson(res, 200, { ok: true });
  });

  const gone = (res) => sendHtml(res, 404, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>終了しました</title><body style="font-family:sans-serif;background:#0f1020;color:#eef0ff;padding:24px"><h1>この一時公開は終了しました</h1><p>一時公開は 24 時間で消えます。作者にもう一度送ってもらってください。</p></body>');

  play.get('/p/:token', async (req, res, u) => {
    const pv = active(u.params.token);
    if (!pv) return gone(res);
    let room;
    try { room = ensureRoom(pv); } catch { return sendHtml(res, 503, '<!doctype html><meta charset="utf-8"><p>部屋がいっぱいです。しばらくしてからもう一度開いてください。</p>'); }
    ctx.play.redirect(res, `/r/${room.code}`);
  });

  play.get('/g/p/:token/*', async (req, res, u) => {
    const pv = active(u.params.token);
    if (!pv) return sendJson(res, 404, { ok: false, error: 'not_found' });
    ctx.play.serveGameFile(req, res, pv.dir, u.params.rest);
  });

  ctx.previews = { sweep, active, ensureRoom, removePreview };
  ctx.devRoutes.push(dev.handle);
  ctx.playRoutes.unshift(play.handle); // before the generic play router
  sweep();
  const timer = setInterval(sweep, PREVIEW_SWEEP_MS);
  timer.unref();
  ctx.onClose(() => clearInterval(timer));
}
