// Stand-alone play server for yein Studio's preview (same rooms / SDK / room page / common API as play-dev).
// - listens on 127.0.0.1, random port
// - every private URL carries a random token (?k= for the room page and WS, /g/s/<token>/ for project files)
// - Host header must be 127.0.0.1:<port> (DNS rebinding protection)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { parseUrl, sendJson, sendHtml, serveFile, safeJoin, readJson, guard } from '../lib/http.mjs';
import { randomToken, safeEqual } from '../lib/crypto.mjs';
import { acceptUpgrade, rejectUpgrade, startHeartbeat } from '../lib/wsmini.js';
import { createRoomManager, WS_LIMITS } from './rooms.mjs';
import { createCommonApi } from '../../shared/common-api.mjs';

import { PUBLIC_FILES } from './public-files.mjs';

/**
 * @param {{projectDir:string, playPublicDir:string, dictPath?:string, log?:Function}} opts
 */
export async function startStudioServer({ projectDir, playPublicDir, dictPath, log = () => {} }) {
  const token = randomToken(24);
  let dir = projectDir;
  let port = 0;
  const conns = new Set();
  const rooms = createRoomManager({ log });
  const api = createCommonApi({ dictPath });
  const origin = () => `http://127.0.0.1:${port}`;

  const gameCsp = () => [
    "default-src 'none'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "media-src 'self' blob:", "font-src 'self'",
    // frame-ancestors is checked against every ancestor: room page (127.0.0.1) and the Studio window itself (file://).
    `connect-src 'self' ws://127.0.0.1:${port}`, `frame-ancestors ${origin()} file:`, "base-uri 'none'", "form-action 'none'",
  ].join('; ');
  // The room page is framed by the Studio window (file://), so frame-ancestors is open; the URL needs the token.
  const roomCsp = () => `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws://127.0.0.1:${port}; frame-src 'self'; base-uri 'none'; form-action 'none'`;

  const okHost = (req) => req.headers.host === `127.0.0.1:${port}` || req.headers.host === `localhost:${port}`;
  const okToken = (k) => typeof k === 'string' && safeEqual(k, token);

  const server = http.createServer(guard(async (req, res) => {
    if (!okHost(req)) return sendJson(res, 421, { ok: false, error: 'bad_host' });
    const u = parseUrl(req);
    if (!u) return sendJson(res, 400, { ok: false, error: 'bad_url' });
    const s = u.segments;
    if (u.pathname === '/health') return sendJson(res, 200, { ok: true, server: 'studio' });
    if (req.method === 'GET' && s.length === 2 && PUBLIC_FILES.has(s[1])) {
      serveFile(req, res, path.join(playPublicDir, s[1]), { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
      return;
    }
    if (req.method === 'GET' && s.length === 3 && s[1] === 'r') {
      if (!okToken(u.query.get('k'))) return sendJson(res, 403, { ok: false, error: 'bad_token' });
      serveFile(req, res, path.join(playPublicDir, 'room.html'), { 'Content-Security-Policy': roomCsp(), 'Cache-Control': 'no-store' });
      return;
    }
    if (req.method === 'GET' && s.length >= 4 && s[1] === 'g' && s[2] === 's') {
      if (!okToken(s[3])) return sendJson(res, 404, { ok: false, error: 'not_found' });
      const rest = s.slice(4);
      const segs = rest.length && rest[rest.length - 1] !== '' ? rest : [...rest.filter(Boolean), 'index.html'];
      const file = safeJoin(dir, segs);
      if (!file) return sendJson(res, 400, { ok: false, error: 'bad_path' });
      const isHtml = /\.html?$/i.test(file);
      if (!serveFile(req, res, file, {
        'Content-Security-Policy': gameCsp() + (isHtml ? '; sandbox allow-scripts' : ''),
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      })) sendJson(res, 404, { ok: false, error: 'not_found' });
      return;
    }
    if (s[1] === 'api' && s[2] === 'common' && (req.method === 'POST' || req.method === 'GET')) {
      const who = rooms.authPlayer(req.headers['x-room-code'], req.headers['x-player-token']);
      if (!who) return sendJson(res, 403, { ok: false, error: 'not_in_room' });
      const params = req.method === 'POST' ? await readJson(req, 70 * 1024) : Object.fromEntries(u.query.entries());
      return sendJson(res, 200, await api.call(s.slice(3).join('/'), params, who.room));
    }
    if (u.pathname === '/') return sendHtml(res, 200, '<!doctype html><meta charset="utf-8"><p>yein Studio preview server</p>');
    sendJson(res, 404, { ok: false, error: 'not_found' });
  }, log));

  server.on('upgrade', (req, socket, head) => {
    let k = '';
    try { k = new URL(req.url, 'http://x').searchParams.get('k') || ''; } catch {}
    const p = String(req.url || '').split('?')[0];
    if (p !== '/ws' || !okHost(req) || !okToken(k)) { rejectUpgrade(socket); return; }
    const o = req.headers.origin;
    if (o && o !== origin() && o !== `http://localhost:${port}`) { rejectUpgrade(socket); return; }
    const ws = acceptUpgrade(req, socket, head, { maxPayload: WS_LIMITS.messageBytes });
    if (!ws) return;
    conns.add(ws);
    ws.on('close', () => conns.delete(ws));
    rooms.handleConnection(ws);
  });
  const stopHb = startHeartbeat(() => conns, 30_000);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { port = server.address().port; resolve(); });
  });

  function readGame() {
    try { return JSON.parse(fs.readFileSync(path.join(dir, 'game.json'), 'utf8')); } catch { return {}; }
  }

  let current = null;
  return {
    get port() { return port; },
    get token() { return token; },
    get origin() { return origin(); },
    rooms,
    setProjectDir(d) { dir = d; },
    /** Close the previous preview room and open a fresh one for the current project. */
    newRoom() {
      if (current) rooms.deleteRoom(current.code, 'restart');
      const game = readGame();
      const entry = typeof game.entry === 'string' ? game.entry : 'index.html';
      current = rooms.createRoom({
        kind: 'studio',
        game: {
          name: String(game.name || 'プレビュー'),
          icon: typeof game.icon === 'string' ? game.icon : '',
          minPlayers: Number.isInteger(game.minPlayers) ? game.minPlayers : 1,
          maxPlayers: Number.isInteger(game.maxPlayers) ? game.maxPlayers : 16,
          url: `/g/s/${token}/${entry.split('/').map(encodeURIComponent).join('/')}`,
        },
      });
      return { code: current.code, roomUrl: (slot, name) => `${origin()}/r/${current.code}?k=${token}&slot=${slot}&name=${encodeURIComponent(name)}` };
    },
    async close() {
      stopHb();
      for (const ws of conns) { ws.close(1001); ws.terminate(); }
      api.close();
      await new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); });
    },
  };
}
