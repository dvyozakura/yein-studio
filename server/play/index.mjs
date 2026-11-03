// play-dev server: rooms (WS relay), room page, SDK, game file serving with CSP.
import fs from 'node:fs';
import path from 'node:path';
import { makeRouter } from '../lib/router.mjs';
import { qrSvg } from '../../shared/qr.mjs';
import { sendHtml, serveFile, safeJoin, redirect, originOf, sendJson } from '../lib/http.mjs';
import { acceptUpgrade, rejectUpgrade, startHeartbeat } from '../lib/wsmini.js';
import { createRoomManager, WS_LIMITS } from './rooms.mjs';

export function gameCsp(cfg) {
  const play = originOf(cfg.playUrl) || "'self'";
  const ws = play.replace(/^http/, 'ws');
  return [
    "default-src 'none'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    `connect-src 'self' ${ws}`,
    `frame-ancestors ${play}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

export function roomCsp(cfg) {
  const play = originOf(cfg.playUrl) || "'self'";
  const ws = play.replace(/^http/, 'ws');
  return `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ${ws}; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`;
}

// play-public/ に置く公開ファイル(本番 public/ のコピー + room.js)。ゲームの iframe(opaque origin)からも読むので CORS を許可する
export const PUBLIC_FILES = new Set(['yein-sdk.js', 'game-base.css', 'room.js', 'app.js', 'style.css', 'icon.svg']);

export function setup(ctx) {
  const { cfg } = ctx;
  const pubRoot = path.join(cfg.root, 'play-public');
  const conns = new Set();
  const rooms = createRoomManager({
    now: ctx.now,
    log: ctx.log,
    onRoomDeleted: (room) => { for (const fn of ctx.play.roomDeletedHooks) fn(room); },
  });

  ctx.play = {
    rooms,
    roomDeletedHooks: [],
    roomUrl: (code) => `${cfg.playUrl}/r/${code}`,
    gameFromJson(game, base, id) {
      const entry = game && typeof game.entry === 'string' ? game.entry : 'index.html';
      return {
        id: String(id || game?.id || 'game'),
        description: typeof game?.description === 'string' ? game.description.slice(0, 300) : '',
        minutes: Number.isFinite(game?.minutes) ? game.minutes : null,
        name: String(game?.name || ''),
        icon: typeof game?.icon === 'string' ? game.icon.slice(0, 4) : '',
        minPlayers: Number.isInteger(game?.minPlayers) ? game.minPlayers : 1,
        maxPlayers: Number.isInteger(game?.maxPlayers) ? game.maxPlayers : WS_LIMITS.playersPerRoom,
        url: `${base}/${entry.split('/').map(encodeURIComponent).join('/')}`,
      };
    },
  };

  // --- WebSocket ---
  ctx.onUpgrade((req, socket, head) => {
    const p = String(req.url || '').split('?')[0];
    if (p !== '/ws') return false;
    const origin = req.headers.origin;
    // Browsers always send Origin; refuse other sites (cross-site WebSocket hijacking).
    if (origin && origin !== originOf(cfg.playUrl)) { rejectUpgrade(socket); return true; }
    const ws = acceptUpgrade(req, socket, head, { maxPayload: WS_LIMITS.messageBytes });
    if (!ws) return true;
    conns.add(ws);
    ws.on('close', () => conns.delete(ws));
    rooms.handleConnection(ws);
    return true;
  });
  const stopHb = startHeartbeat(() => conns, 30_000);
  const sweepTimer = setInterval(() => rooms.sweep(), 15_000);
  sweepTimer.unref();
  ctx.onClose(() => {
    stopHb();
    clearInterval(sweepTimer);
    for (const ws of conns) { ws.close(1001); ws.terminate(); }
  });

  // --- HTTP ---
  const r = makeRouter();
  const roomPage = path.join(pubRoot, 'room.html');
  r.get('/', async (req, res) => {
    sendHtml(res, 200, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>yein play-dev</title><body style="font-family:sans-serif;background:#0f1020;color:#eef0ff;padding:24px"><h1>yein play-dev</h1><p>部屋の URL(/r/コード)を開いてください。</p></body>');
  });
  r.get('/r/:code', async (req, res) => {
    if (!serveFile(req, res, roomPage, { 'Content-Security-Policy': roomCsp(cfg), 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' })) {
      sendJson(res, 404, { ok: false, error: 'not_found' });
    }
  });
  // 部屋の QR(自前 SVG。外部サービスを使わない)
  r.get('/qr/:code', async (req, res, u) => {
    const code = String(u.params.code).replace(/.svg$/, '').toUpperCase();
    if (!rooms.getRoom(code)) return sendJson(res, 404, { ok: false, error: 'not_found' });
    const body = Buffer.from(qrSvg(ctx.play.roomUrl(code)));
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(body);
  });
  r.get('/:file', async (req, res, u) => {
    if (!PUBLIC_FILES.has(u.params.file) || !serveFile(req, res, path.join(pubRoot, u.params.file), { 'Access-Control-Allow-Origin': '*' })) {
      sendJson(res, 404, { ok: false, error: 'not_found' });
    }
  });

  /** Serve a file from a game directory with the game CSP. */
  ctx.play.serveGameFile = (req, res, dir, rest) => {
    if (!rest.length) return redirect(res, String(req.url).split('?')[0] + '/');
    const segs = rest.length && rest[rest.length - 1] !== '' ? rest : [...rest.filter(Boolean), 'index.html'];
    const file = safeJoin(dir, segs);
    if (!file) return sendJson(res, 400, { ok: false, error: 'bad_path' });
    const isHtml = /\.html?$/i.test(file);
    const headers = {
      'Content-Security-Policy': gameCsp(cfg) + (isHtml ? '; sandbox allow-scripts' : ''),
      'Access-Control-Allow-Origin': '*', // the sandboxed game has an opaque origin
      'Cross-Origin-Resource-Policy': 'cross-origin',
    };
    if (!serveFile(req, res, file, headers)) sendJson(res, 404, { ok: false, error: 'not_found' });
  };

  r.get('/g/v/:key/*', async (req, res, u) => {
    const v = ctx.submissions.getVersionByKey(u.params.key);
    if (!v || !fs.existsSync(v.dir)) return sendJson(res, 404, { ok: false, error: 'not_found' });
    ctx.play.serveGameFile(req, res, v.dir, u.params.rest);
  });

  ctx.play.router = r;
  ctx.playRoutes.push(r.handle);
  ctx.play.redirect = redirect;
}
