// Submissions: zip upload (validated while inflating), versions, rule agreement, limits, admin mail.
import path from 'node:path';
import { makeRouter } from '../lib/router.mjs';
import { HttpError, readBody, sendJson } from '../lib/http.mjs';
import { randomToken } from '../lib/crypto.mjs';
import { checkZip, extractTo } from '../lib/zipcheck.mjs';
import { removeInside } from '../lib/fsutil.mjs';
import { LIMITS, GAME_ID_RE } from '../../shared/submission-rules.mjs';

export const STATUSES = ['review', 'debug', 'published', 'rejected', 'withdrawn'];
const DAY = 24 * 3600_000;

/** Read an uploaded zip (raw body, application/zip). */
export async function readZipUpload(req) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!['application/zip', 'application/x-zip-compressed', 'application/octet-stream'].includes(type)) {
    throw new HttpError(415, 'zip_required');
  }
  return readBody(req, LIMITS.zipMax);
}

export function agreed(req) {
  const v = String(req.headers['x-agree-rules'] || '').toLowerCase();
  return v === '1' || v === 'yes' || v === 'true';
}

export function setup(ctx) {
  const { db, cfg, auth } = ctx;
  const now = ctx.now;
  const r = makeRouter();

  const usage = (userId) => {
    const used = db.get(
      `SELECT COALESCE(SUM(v.unpacked_size), 0) AS n FROM submission_versions v JOIN submissions s ON s.id = v.submission_id
       WHERE s.user_id = ? AND v.deleted_at IS NULL`, userId).n;
    const today = db.get(
      `SELECT COUNT(*) AS n FROM submission_versions v JOIN submissions s ON s.id = v.submission_id
       WHERE s.user_id = ? AND v.created_at > ?`, userId, now() - DAY).n;
    return { used, limit: LIMITS.storagePerUser, today, dailyLimit: LIMITS.dailySubmissions };
  };

  const versionView = (v) => ({
    id: v.id,
    version: v.version,
    zipSize: v.zip_size,
    unpackedSize: v.unpacked_size,
    fileCount: v.file_count,
    createdAt: v.created_at,
    deleted: !!v.deleted_at,
    warnings: JSON.parse(v.check_json).warnings || [],
  });

  r.post('/api/submissions', async (req, res) => {
    const user = auth.requireUser(req);
    if (!agreed(req)) throw new HttpError(400, 'must_agree');
    if (!ctx.limits.hit(`submit-user:${user.id}`, 60, 3600_000)) throw new HttpError(429, 'rate_limited');
    const u0 = usage(user.id);
    if (u0.today >= LIMITS.dailySubmissions) throw new HttpError(429, 'daily_limit');
    const buf = await readZipUpload(req);
    const check = checkZip(buf);
    const headerId = String(req.headers['x-game-id'] || '').trim();
    const gameId = headerId || (check.game && typeof check.game.id === 'string' ? check.game.id : '');
    if (!check.ok) throw new HttpError(400, 'invalid_zip', { reasons: check.errors, warnings: check.warnings });
    if (!GAME_ID_RE.test(gameId)) throw new HttpError(400, 'bad_game_id');
    if (u0.used + check.totalSize > LIMITS.storagePerUser) throw new HttpError(400, 'storage_limit', { usage: u0 });

    const result = db.tx(() => {
      let sub = db.get('SELECT * FROM submissions WHERE user_id = ? AND game_id = ?', user.id, gameId);
      if (!sub) {
        const info = db.run('INSERT INTO submissions(user_id, game_id, status, created_at, updated_at) VALUES(?,?,?,?,?)', user.id, gameId, 'review', now(), now());
        sub = db.get('SELECT * FROM submissions WHERE id = ?', Number(info.lastInsertRowid));
      } else {
        db.run("UPDATE submissions SET status = CASE WHEN status IN ('withdrawn','rejected') THEN 'review' ELSE status END, updated_at = ? WHERE id = ?", now(), sub.id);
      }
      const version = db.get('SELECT COALESCE(MAX(version), 0) + 1 AS n FROM submission_versions WHERE submission_id = ?', sub.id).n;
      const dir = path.join(cfg.submissionsDir, String(user.id), gameId, `v${version}`);
      extractTo(check.entries, dir);
      const info = db.run(
        `INSERT INTO submission_versions(submission_id, version, dir, serve_key, zip_size, unpacked_size, file_count, files_json, game_json, check_json, created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        sub.id, version, dir, randomToken(24), buf.length, check.totalSize, check.files.length,
        JSON.stringify(check.files), JSON.stringify(check.game), JSON.stringify({ errors: check.errors, warnings: check.warnings }), now());
      return { sub, version, versionId: Number(info.lastInsertRowid) };
    });
    ctx.audit(user, 'submit', `${gameId} v${result.version}`, { submissionId: result.sub.id, versionId: result.versionId });
    if (cfg.adminEmail) {
      await ctx.mail({
        to: cfg.adminEmail,
        subject: `[yein dev] 新しい投稿: ${check.game.name} (${gameId} v${result.version})`,
        text: `作者: ${user.name} <${user.email}>\nゲーム: ${check.game.name}\nID: ${gameId} v${result.version}\nサイズ: ${check.totalSize} bytes / ${check.files.length} files\n警告: ${check.warnings.length} 件\n\n管理画面: ${cfg.appUrl}/admin/#s=${result.sub.id}\n`,
      });
    }
    sendJson(res, 200, {
      ok: true,
      submission: { id: result.sub.id, gameId, version: result.version, versionId: result.versionId, status: db.get('SELECT status FROM submissions WHERE id = ?', result.sub.id).status },
      warnings: check.warnings,
    });
  });

  r.get('/api/submissions/mine', async (req, res) => {
    const user = auth.requireUser(req);
    const subs = db.all('SELECT * FROM submissions WHERE user_id = ? ORDER BY updated_at DESC', user.id);
    const list = subs.map((s) => {
      const versions = db.all('SELECT * FROM submission_versions WHERE submission_id = ? ORDER BY version DESC', s.id);
      const latest = versions.find((v) => !v.deleted_at);
      return {
        id: s.id, gameId: s.game_id, status: s.status, note: s.note, createdAt: s.created_at, updatedAt: s.updated_at,
        name: latest ? JSON.parse(latest.game_json)?.name : '',
        versions: versions.filter((v) => !v.deleted_at).map(versionView),
      };
    });
    sendJson(res, 200, { ok: true, submissions: list, usage: usage(user.id) });
  });

  const ownSubmission = (req, user, id) => {
    const sub = db.get('SELECT * FROM submissions WHERE id = ?', Number(id));
    if (!sub || sub.user_id !== user.id) throw new HttpError(404, 'not_found');
    return sub;
  };

  r.post('/api/submissions/:id/withdraw', async (req, res, u) => {
    const user = auth.requireUser(req);
    const sub = ownSubmission(req, user, u.params.id);
    db.run("UPDATE submissions SET status = 'withdrawn', updated_at = ? WHERE id = ?", now(), sub.id);
    ctx.audit(user, 'withdraw', sub.game_id, { submissionId: sub.id });
    sendJson(res, 200, { ok: true });
  });

  r.del('/api/submissions/:id/versions/:version', async (req, res, u) => {
    const user = auth.requireUser(req);
    const sub = ownSubmission(req, user, u.params.id);
    const v = db.get('SELECT * FROM submission_versions WHERE submission_id = ? AND version = ? AND deleted_at IS NULL', sub.id, Number(u.params.version));
    if (!v) throw new HttpError(404, 'not_found');
    db.run('UPDATE submission_versions SET deleted_at = ? WHERE id = ?', now(), v.id);
    try { removeInside(v.dir, cfg.submissionsDir); } catch (e) { ctx.log('error', `delete version dir: ${e.message}`); }
    ctx.audit(user, 'delete_version', `${sub.game_id} v${v.version}`, { submissionId: sub.id, versionId: v.id });
    sendJson(res, 200, { ok: true, usage: usage(user.id) });
  });

  ctx.submissions = {
    getVersion: (id) => db.get('SELECT * FROM submission_versions WHERE id = ?', Number(id)),
    getVersionByKey: (key) => db.get('SELECT * FROM submission_versions WHERE serve_key = ? AND deleted_at IS NULL', key),
    usage,
    versionView,
  };
  ctx.devRoutes.push(r.handle);
}
