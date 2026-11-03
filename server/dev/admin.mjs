// Admin screen + API. Every request re-checks ADMIN_EMAIL on the server.
import path from 'node:path';
import { makeRouter } from '../lib/router.mjs';
import { HttpError, readJson, sendJson, serveFile, safeJoin } from '../lib/http.mjs';
import { STATUSES } from './submissions.mjs';
import { DEV_CSP } from './pages.mjs';
import { qrSvg } from '../../shared/qr.mjs';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { checkDirectory } from '../lib/zipcheck.mjs';
import { copyDir, isInside, renameRetry } from '../lib/fsutil.mjs';
import { GAME_ID_RE } from '../../shared/submission-rules.mjs';

function stamp(t) {
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/**
 * Copy a checked version folder to YEIN_GAMES_DIR/<id>/. An existing folder is moved to
 * backups/<id>-<yyyyMMdd-HHmmss>/ first. Staging happens inside backups/ so the portal never
 * sees a half-copied game.
 */
export function publishDir(srcDir, gameId, cfg, t) {
  const gamesDir = path.resolve(cfg.gamesDir);
  const target = path.join(gamesDir, gameId);
  if (!isInside(target, gamesDir)) throw new HttpError(400, 'bad_game_id');
  fs.mkdirSync(gamesDir, { recursive: true });
  fs.mkdirSync(cfg.backupsDir, { recursive: true });
  const staging = path.join(cfg.backupsDir, `.staging-${gameId}-${crypto.randomBytes(4).toString('hex')}`);
  copyDir(srcDir, staging);
  let backup = null;
  try {
    if (fs.existsSync(target)) {
      let name = `${gameId}-${stamp(t)}`;
      for (let i = 2; fs.existsSync(path.join(cfg.backupsDir, name)); i++) name = `${gameId}-${stamp(t)}-${i}`;
      backup = path.join(cfg.backupsDir, name);
      moveDir(target, backup);
    }
    moveDir(staging, target);
  } catch (e) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw e;
  }
  return { target, backup };
}

function moveDir(from, to) {
  try {
    renameRetry(from, to);
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    copyDir(from, to); // different drive
    fs.rmSync(from, { recursive: true, force: true });
  }
}

export function setup(ctx) {
  const { db, auth } = ctx;
  const now = ctx.now;
  const r = makeRouter();
  const pageRoot = path.join(ctx.cfg.root, 'server', 'dev', 'admin-page');

  const servePage = async (req, res, u) => {
    auth.requireAdmin(req);
    const rest = (u.params.rest || []).filter((s, i, a) => !(s === '' && i === a.length - 1));
    const file = safeJoin(pageRoot, rest.length ? rest : ['index.html']);
    if (!file || !serveFile(req, res, file, { 'Content-Security-Policy': DEV_CSP, 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store' })) {
      throw new HttpError(404, 'not_found');
    }
  };
  r.get('/admin', async (req, res) => {
    auth.requireAdmin(req);
    res.writeHead(302, { Location: '/admin/' });
    res.end();
  });
  r.get('/admin/*', servePage);

  const subView = (s) => {
    const latest = db.get('SELECT * FROM submission_versions WHERE submission_id = ? AND deleted_at IS NULL ORDER BY version DESC LIMIT 1', s.id);
    const count = db.get('SELECT COUNT(*) AS n FROM submission_versions WHERE submission_id = ? AND deleted_at IS NULL', s.id).n;
    return {
      id: s.id, gameId: s.game_id, status: s.status, note: s.note, createdAt: s.created_at, updatedAt: s.updated_at,
      author: { id: s.user_id, name: s.author_name, email: s.author_email },
      name: latest ? JSON.parse(latest.game_json)?.name || '' : '',
      latestVersion: latest ? latest.version : null,
      versionCount: count,
    };
  };

  r.get('/api/admin/submissions', async (req, res, u) => {
    auth.requireAdmin(req);
    const status = u.query.get('status');
    if (status && !STATUSES.includes(status)) throw new HttpError(400, 'bad_status');
    const rows = status
      ? db.all(`SELECT s.*, u.name AS author_name, u.email AS author_email FROM submissions s JOIN users u ON u.id = s.user_id WHERE s.status = ? ORDER BY s.updated_at DESC, s.id DESC LIMIT 500`, status)
      : db.all(`SELECT s.*, u.name AS author_name, u.email AS author_email FROM submissions s JOIN users u ON u.id = s.user_id ORDER BY s.updated_at DESC, s.id DESC LIMIT 500`);
    sendJson(res, 200, { ok: true, submissions: rows.map(subView) });
  });

  r.get('/api/admin/submissions/:id', async (req, res, u) => {
    auth.requireAdmin(req);
    const s = db.get(`SELECT s.*, u.name AS author_name, u.email AS author_email FROM submissions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`, Number(u.params.id));
    if (!s) throw new HttpError(404, 'not_found');
    const versions = db.all('SELECT * FROM submission_versions WHERE submission_id = ? ORDER BY version DESC', s.id).map((v) => ({
      id: v.id, version: v.version, createdAt: v.created_at, deleted: !!v.deleted_at,
      zipSize: v.zip_size, unpackedSize: v.unpacked_size, fileCount: v.file_count,
      files: JSON.parse(v.files_json), game: JSON.parse(v.game_json), check: JSON.parse(v.check_json),
    }));
    sendJson(res, 200, { ok: true, submission: subView(s), versions });
  });

  r.post('/api/admin/submissions/:id/status', async (req, res, u) => {
    const admin = auth.requireAdmin(req);
    const body = await readJson(req);
    const s = db.get('SELECT * FROM submissions WHERE id = ?', Number(u.params.id));
    if (!s) throw new HttpError(404, 'not_found');
    if (!STATUSES.includes(body.status)) throw new HttpError(400, 'bad_status');
    const note = typeof body.note === 'string' ? body.note.slice(0, 2000) : s.note;
    db.run('UPDATE submissions SET status = ?, note = ?, updated_at = ? WHERE id = ?', body.status, note, now(), s.id);
    ctx.audit(admin, 'status', s.game_id, { submissionId: s.id, from: s.status, to: body.status, note });
    sendJson(res, 200, { ok: true });
  });

  r.post('/api/admin/versions/:vid/debug-room', async (req, res, u) => {
    const admin = auth.requireAdmin(req);
    const v = ctx.submissions.getVersion(u.params.vid);
    if (!v || v.deleted_at) throw new HttpError(404, 'not_found');
    const s = db.get('SELECT * FROM submissions WHERE id = ?', v.submission_id);
    const game = ctx.play.gameFromJson(JSON.parse(v.game_json), `/g/v/${v.serve_key}`, s.game_id);
    let room;
    try {
      room = ctx.play.rooms.createRoom({ kind: 'debug', game, meta: { versionId: v.id } });
    } catch (e) {
      if (e.code === 'room_limit') throw new HttpError(503, 'room_limit');
      throw e;
    }
    const url = ctx.play.roomUrl(room.code);
    ctx.audit(admin, 'debug_room', `${s.game_id} v${v.version}`, { roomCode: room.code, versionId: v.id });
    sendJson(res, 200, { ok: true, code: room.code, url, qrSvg: qrSvg(url) });
  });

  // Debug rooms on play-dev (admin-made only; authors' 一時公開 rooms are not listed or closable here).
  const roomView = (room) => {
    const v = room.meta?.versionId ? ctx.submissions.getVersion(room.meta.versionId) : null;
    const s = v ? db.get('SELECT game_id FROM submissions WHERE id = ?', v.submission_id) : null;
    const players = [...room.players.values()];
    return {
      code: room.code, url: ctx.play.roomUrl(room.code), name: room.game.name,
      gameId: s ? s.game_id : null, version: v ? v.version : null, submissionId: v ? v.submission_id : null,
      phase: room.phase, players: players.length, online: players.filter((p) => p.sockets && p.sockets.size > 0).length,
      createdAt: room.createdAt, lastSeen: room.lastSeen,
    };
  };
  r.get('/api/admin/rooms', async (req, res) => {
    auth.requireAdmin(req);
    const list = [...ctx.play.rooms.rooms.values()].filter((x) => x.kind === 'debug').sort((a, b) => b.createdAt - a.createdAt).map(roomView);
    sendJson(res, 200, { ok: true, rooms: list });
  });
  r.post('/api/admin/rooms/:code/close', async (req, res, u) => {
    const admin = auth.requireAdmin(req);
    const room = ctx.play.rooms.getRoom(u.params.code);
    if (!room || room.kind !== 'debug') throw new HttpError(404, 'not_found');
    const view = roomView(room);
    ctx.play.rooms.deleteRoom(room.code, 'closed_by_admin');
    ctx.audit(admin, 'close_room', view.gameId ? `${view.gameId} v${view.version}` : room.code, { roomCode: room.code, players: view.players });
    sendJson(res, 200, { ok: true });
  });

  // Text of one file of a version, as JSON only (never served raw on the dev origin: the admin's cookies live here).
  // The path must be in the version's recorded file list; text formats only; 512KB max.
  const VIEW_EXT = new Set(['html', 'js', 'css', 'json', 'svg', 'txt', 'md']);
  const VIEW_MAX = 512 * 1024;
  r.get('/api/admin/versions/:vid/file', async (req, res, u) => {
    auth.requireAdmin(req);
    const v = ctx.submissions.getVersion(u.params.vid);
    if (!v || v.deleted_at) throw new HttpError(404, 'not_found');
    const rel = u.query.get('path') || '';
    const entry = JSON.parse(v.files_json).find((f) => f.path === rel);
    if (!entry) throw new HttpError(404, 'not_found');
    const ext = (rel.split('/').pop().split('.').pop() || '').toLowerCase();
    if (!VIEW_EXT.has(ext)) throw new HttpError(415, 'not_text');
    const file = safeJoin(v.dir, rel.split('/'));
    if (!file || !isInside(file, v.dir)) throw new HttpError(400, 'bad_path');
    let st;
    try { st = fs.lstatSync(file); } catch { throw new HttpError(404, 'not_found'); }
    if (!st.isFile()) throw new HttpError(404, 'not_found');
    const fd = fs.openSync(file, 'r');
    let buf;
    try {
      buf = Buffer.alloc(Math.min(st.size, VIEW_MAX));
      fs.readSync(fd, buf, 0, buf.length, 0);
    } finally { fs.closeSync(fd); }
    sendJson(res, 200, { ok: true, path: rel, size: st.size, truncated: st.size > VIEW_MAX, text: buf.toString('utf8') });
  });

  // 掲載: only when the admin presses the button (confirm:true). Never automatic.
  r.post('/api/admin/versions/:vid/publish', async (req, res, u) => {
    const admin = auth.requireAdmin(req);
    const body = await readJson(req);
    if (body.confirm !== true) throw new HttpError(400, 'confirm_required');
    const cfg = ctx.cfg;
    if (!cfg.gamesDir) throw new HttpError(503, 'publish_disabled'); // YEIN_GAMES_DIR not set -> refuse
    const v = ctx.submissions.getVersion(u.params.vid);
    if (!v || v.deleted_at) throw new HttpError(404, 'not_found');
    const s = db.get('SELECT * FROM submissions WHERE id = ?', v.submission_id);
    if (!GAME_ID_RE.test(s.game_id)) throw new HttpError(400, 'bad_game_id');

    // Re-check the extracted files on disk right before copying.
    const check = checkDirectory(v.dir);
    if (!check.ok) {
      ctx.audit(admin, 'publish_blocked', `${s.game_id} v${v.version}`, { reasons: check.errors.map((e) => `${e.code}:${e.path || ''}`) });
      throw new HttpError(400, 'recheck_failed', { reasons: check.errors });
    }
    const result = publishDir(v.dir, s.game_id, cfg, now());
    db.run("UPDATE submissions SET status = 'published', updated_at = ? WHERE id = ?", now(), s.id);
    ctx.audit(admin, 'publish', `${s.game_id} v${v.version}`, { target: result.target, backup: result.backup });
    sendJson(res, 200, { ok: true, ...result });
  });

  // 掲載の取り消し: restore an earlier copy from backups/, or take the game out of YEIN_GAMES_DIR (moved to backups/).
  // Button + confirm only, like 掲載. A restore is re-checked like a publish.
  const gameIdParam = (u) => {
    const id = String(u.params.id || '');
    if (!GAME_ID_RE.test(id)) throw new HttpError(400, 'bad_game_id');
    return id;
  };
  const backupsOf = (id) => {
    const re = new RegExp(`^${id}-(\\d{8})-(\\d{6})(?:-\\d+)?$`);
    let names = [];
    try { names = fs.readdirSync(ctx.cfg.backupsDir, { withFileTypes: true }).filter((e) => e.isDirectory() && re.test(e.name)).map((e) => e.name); } catch {}
    return names.map((name) => {
      const [, d, t] = name.match(re);
      const files = (() => { try { return fs.readdirSync(path.join(ctx.cfg.backupsDir, name)).length; } catch { return 0; } })();
      let game = null;
      try { game = JSON.parse(fs.readFileSync(path.join(ctx.cfg.backupsDir, name, 'game.json'), 'utf8')); } catch {}
      return { name, at: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)} ${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4)}`, entries: files, gameName: game && typeof game.name === 'string' ? game.name : '' };
    }).sort((a, b) => (a.name < b.name ? 1 : -1));
  };
  r.get('/api/admin/games/:id/backups', async (req, res, u) => {
    auth.requireAdmin(req);
    const id = gameIdParam(u);
    const published = !!ctx.cfg.gamesDir && fs.existsSync(path.join(ctx.cfg.gamesDir, id));
    sendJson(res, 200, { ok: true, gameId: id, enabled: !!ctx.cfg.gamesDir, published, backups: backupsOf(id) });
  });
  r.post('/api/admin/games/:id/restore', async (req, res, u) => {
    const admin = auth.requireAdmin(req);
    const body = await readJson(req);
    if (body.confirm !== true) throw new HttpError(400, 'confirm_required');
    if (!ctx.cfg.gamesDir) throw new HttpError(503, 'publish_disabled');
    const id = gameIdParam(u);
    const name = String(body.backup || '');
    if (!backupsOf(id).some((b) => b.name === name)) throw new HttpError(404, 'not_found');
    const src = path.join(ctx.cfg.backupsDir, name);
    if (!isInside(src, ctx.cfg.backupsDir)) throw new HttpError(400, 'bad_path');
    const check = checkDirectory(src);
    if (!check.ok) {
      ctx.audit(admin, 'restore_blocked', id, { backup: name, reasons: check.errors.map((e) => `${e.code}:${e.path || ''}`) });
      throw new HttpError(400, 'recheck_failed', { reasons: check.errors });
    }
    const result = publishDir(src, id, ctx.cfg, now());
    ctx.audit(admin, 'restore', id, { from: name, target: result.target, backup: result.backup });
    sendJson(res, 200, { ok: true, ...result });
  });
  r.post('/api/admin/games/:id/unpublish', async (req, res, u) => {
    const admin = auth.requireAdmin(req);
    const body = await readJson(req);
    if (body.confirm !== true) throw new HttpError(400, 'confirm_required');
    if (!ctx.cfg.gamesDir) throw new HttpError(503, 'publish_disabled');
    const id = gameIdParam(u);
    const gamesDir = path.resolve(ctx.cfg.gamesDir);
    const target = path.join(gamesDir, id);
    if (!isInside(target, gamesDir) || !fs.existsSync(target)) throw new HttpError(404, 'not_found');
    fs.mkdirSync(ctx.cfg.backupsDir, { recursive: true });
    let bname = `${id}-${stamp(now())}`;
    for (let i = 2; fs.existsSync(path.join(ctx.cfg.backupsDir, bname)); i++) bname = `${id}-${stamp(now())}-${i}`;
    const backup = path.join(ctx.cfg.backupsDir, bname);
    moveDir(target, backup);
    ctx.audit(admin, 'unpublish', id, { backup });
    sendJson(res, 200, { ok: true, backup });
  });

  r.get('/api/admin/audit', async (req, res, u) => {
    auth.requireAdmin(req);
    const limit = Math.min(1000, Math.max(1, Number(u.query.get('limit')) || 200));
    const rows = db.all('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?', limit);
    sendJson(res, 200, {
      ok: true,
      log: rows.map((l) => ({ id: l.id, actor: l.actor_email, action: l.action, target: l.target, detail: l.detail, at: l.created_at })),
    });
  });

  ctx.admin = { router: r };
  ctx.devRoutes.push(r.handle);
}
