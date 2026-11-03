// /api/common/... on play-dev. Callers identify themselves with the room code + their secret player token
// (the room page adds X-Room-Code / X-Player-Token; the sandboxed game never sees the token).
import { makeRouter } from '../lib/router.mjs';
import { readJson, sendJson } from '../lib/http.mjs';
import { createCommonApi } from '../../shared/common-api.mjs';

const PER_SEC = 20;

export function setup(ctx) {
  const api = createCommonApi({ dictPath: ctx.cfg.dictPath });
  ctx.commonApi = api;
  ctx.onClose(() => api.close());
  const r = makeRouter();
  const counters = new Map();

  const handler = async (req, res, u) => {
    const who = ctx.play.rooms.authPlayer(req.headers['x-room-code'], req.headers['x-player-token']);
    if (!who) return sendJson(res, 403, { ok: false, error: 'not_in_room' });
    const key = `${who.room.code}:${who.player.id}`;
    const t = ctx.now();
    const c = counters.get(key);
    if (!c || t - c.start >= 1000) counters.set(key, { start: t, n: 1 });
    else if (++c.n > PER_SEC) return sendJson(res, 429, { ok: false, error: 'rate_limited' });
    if (counters.size > 5000) counters.clear();
    let params;
    if (req.method === 'POST') params = await readJson(req, 70 * 1024);
    else params = Object.fromEntries(u.query.entries());
    const path = u.params.rest.join('/');
    const result = await api.call(path, params, who.room);
    sendJson(res, 200, result);
  };
  r.add('GET', '/api/common/*', handler);
  r.add('POST', '/api/common/*', handler);
  ctx.playRoutes.unshift(r.handle);
}
