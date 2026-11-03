import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestApp, loginAs, ADMIN, client, rawRequest } from './helpers.mjs';
import { goodZip, upload, zipWith } from './fixtures.mjs';
import { wsConnect, joinRoom, quiet } from './wsclient.mjs';
import { WS_LIMITS } from '../server/play/rooms.mjs';
import { qrMatrix, qrSvg, rsDivisor, rsRemainder } from '../shared/qr.mjs';

async function debugRoom(t, zip = goodZip()) {
  const user = await loginAs(t, `maker${Math.random().toString(36).slice(2, 8)}@example.com`);
  const r = await upload(user, zip);
  assert.equal(r.status, 200, r.text);
  const admin = await loginAs(t, ADMIN);
  const room = await admin.post(`/api/admin/versions/${r.json.submission.versionId}/debug-room`);
  assert.equal(room.status, 200, room.text);
  return { ...room.json, user, admin, versionId: r.json.submission.versionId };
}

const isRoom = (pred) => (m) => m.type === 'room' && pred(m.room);
const isGame = (kind, pred = () => true) => (m) => m.type === 'game' && m.kind === kind && pred(m);

test('debug room: URL + QR; players join; host starts; production protocol is relayed', async () => {
  const t = await startTestApp();
  try {
    const d = await debugRoom(t);
    assert.match(d.code, /^[A-Z2-9]{6}$/);
    assert.equal(d.url, `${t.play}/r/${d.code}`);
    assert.match(d.qrSvg, /^<svg[^>]+viewBox/);
    const page = await fetch(d.url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /room\.js/);
    const qr = await fetch(`${t.play}/qr/${d.code}`);
    assert.equal(qr.status, 200);
    assert.match(qr.headers.get('content-type'), /image\/svg\+xml/);
    assert.equal((await fetch(`${t.play}/qr/ZZZZZZ`)).status, 404);

    const host = await joinRoom(t.play, d.code, { name: 'ホスト' });
    const guest = await joinRoom(t.play, d.code.toLowerCase(), { name: 'ゲスト' });
    assert.equal(host.room.hostId, host.id);
    assert.equal(guest.room.hostId, host.id);
    assert.equal(host.room.game.id, 'test-game');
    assert.ok(host.token && host.token.length >= 32);
    assert.ok(!JSON.stringify(guest.room).includes(host.token), 'secret token never shared');
    const r2 = await host.ws.next(isRoom((r) => r.players.length === 2));
    assert.ok(!JSON.stringify(r2).includes(guest.token));

    // non-host cannot start; host can
    guest.ws.send({ type: 'start' });
    assert.ok(await quiet(guest.ws, isRoom((r) => r.phase === 'playing')));
    host.ws.send({ type: 'pickGame', gameId: 'test-game' });
    host.ws.send({ type: 'start' });
    const playing = await guest.ws.next(isRoom((r) => r.phase === 'playing'));
    assert.match(playing.room.game.url, /^\/g\/v\/[A-Za-z0-9_-]+\/index\.html$/);
    assert.ok(Number.isInteger(playing.room.seed));

    host.ws.send({ type: 'game', kind: 'state', state: { phase: 'play', n: 1 } });
    assert.deepEqual((await guest.ws.next(isGame('state'))).state, { phase: 'play', n: 1 });
    host.ws.send({ type: 'game', kind: 'patch', patch: { n: 2 } });
    assert.deepEqual((await guest.ws.next(isGame('state', (m) => m.state.n === 2))).state, { phase: 'play', n: 2 });
    guest.ws.send({ type: 'game', kind: 'action', name: 'pick', data: { n: 3 } });
    const a = await host.ws.next(isGame('action'));
    assert.deepEqual(a, { type: 'game', kind: 'action', from: guest.id, name: 'pick', data: { n: 3 } });
    host.ws.send({ type: 'game', kind: 'to', playerId: guest.id, name: 'secret', data: 'word' });
    assert.equal((await guest.ws.next(isGame('to'))).data, 'word');
    guest.ws.send({ type: 'game', kind: 'event', name: 'cheer', data: 1 });
    assert.equal((await host.ws.next(isGame('event'))).from, guest.id);
    // participants cannot write the state
    guest.ws.send({ type: 'game', kind: 'state', state: { hacked: true } });
    assert.ok(await quiet(host.ws, isGame('state', (m) => m.state?.hacked)));
    guest.ws.send({ type: 'game', kind: 'sync' });
    assert.deepEqual((await guest.ws.next(isGame('state'))).state, { phase: 'play', n: 2 });
    // nobody new can join during a game
    await assert.rejects(joinRoom(t.play, d.code, { name: 'late' }), /playing/);
    host.ws.send({ type: 'end', results: { title: 'おわり', ranking: [{ playerId: guest.id, label: '1位' }] } });
    assert.equal((await guest.ws.next('ended')).results.title, 'おわり');
    await guest.ws.next(isRoom((r) => r.phase === 'lobby'));

    // The game files are served from play-dev with CSP + nosniff.
    const g = await fetch(t.play + playing.room.game.url);
    assert.equal(g.status, 200);
    const csp = g.headers.get('content-security-policy');
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /script-src 'self' 'unsafe-inline'/);
    assert.match(csp, new RegExp(`frame-ancestors ${t.play.replace(/[.]/g, '\\.')}`));
    assert.match(csp, /connect-src 'self' ws:\/\/127\.0\.0\.1:\d+/);
    assert.match(csp, /sandbox allow-scripts/);
    assert.equal(g.headers.get('x-content-type-options'), 'nosniff');
    const js = await fetch(t.play + playing.room.game.url.replace('index.html', 'js/main.js'));
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
    // The SDK and the production room assets are served too.
    for (const f of ['/yein-sdk.js', '/game-base.css', '/app.js', '/room.js', '/style.css', '/icon.svg']) {
      assert.equal((await fetch(t.play + f)).status, 200, f);
    }
    host.ws.close(); guest.ws.close();
  } finally { await t.close(); }
});

test('rooms cannot be created over WebSocket', async () => {
  const t = await startTestApp();
  try {
    const ws = await wsConnect(t.play);
    ws.send({ type: 'create', name: 'x' });
    assert.equal((await ws.next('error')).error, 'create_not_allowed');
    ws.send({ type: 'join', code: 'ZZZZZZ', name: 'x' });
    assert.equal((await ws.next('error')).error, 'no_room');
    ws.send({ type: 'start' });
    assert.equal((await ws.next('error')).error, 'not_in_room');
    ws.close();
  } finally { await t.close(); }
});

test('public id alone cannot impersonate; secret token reconnects', async () => {
  const t = await startTestApp();
  try {
    const d = await debugRoom(t);
    const host = await joinRoom(t.play, d.code, { name: 'ホスト' });
    // Attacker knows the host's public id (it is in the player list) and tries it the production way
    // (playerId) and as a token.
    const ws1 = await wsConnect(t.play);
    ws1.send({ type: 'join', code: d.code, name: 'evil', playerId: host.id });
    const j1 = await ws1.next('joined');
    assert.notEqual(j1.playerId, host.id);
    const evil2 = await joinRoom(t.play, d.code, { name: 'evil', token: host.id });
    assert.notEqual(evil2.id, host.id);
    const evil3 = await joinRoom(t.play, d.code, { name: 'evil', token: host.id + 'x'.repeat(30) });
    assert.notEqual(evil3.id, host.id);
    ws1.send({ type: 'start' });
    ws1.send({ type: 'kick', playerId: host.id });
    assert.ok(await quiet(host.ws, (m) => m.type === 'kicked' || (m.type === 'room' && m.room.phase === 'playing')));
    // The host starts; in a game, unknown people cannot join, the real token can.
    host.ws.send({ type: 'start' });
    await host.ws.next(isRoom((r) => r.phase === 'playing'));
    host.ws.send({ type: 'game', kind: 'state', state: { s: 1 } });
    await assert.rejects(joinRoom(t.play, d.code, { name: 'evil', token: 'y'.repeat(40) }), /playing/);
    const ws4 = await wsConnect(t.play);
    ws4.send({ type: 'join', code: d.code, playerId: host.id });
    assert.equal((await ws4.next('error')).error, 'playing', 'public id is not a reconnect credential');
    host.ws.close();
    await new Promise((r) => setTimeout(r, 100));
    const again = await joinRoom(t.play, d.code, { token: host.token });
    assert.equal(again.id, host.id);
    assert.equal(again.room.hostId, host.id);
    assert.equal(again.token, host.token, 'no new token is issued on reconnect');
    assert.deepEqual((await again.ws.next(isGame('state'))).state, { s: 1 }, 'state restored on reconnect');
    for (const c of [ws1, evil2.ws, evil3.ws, ws4, again.ws]) c.close();
  } finally { await t.close(); }
});

test('WS limits: message size, rate, state size, players per room, room count', async () => {
  const t = await startTestApp();
  try {
    const d = await debugRoom(t);
    const host = await joinRoom(t.play, d.code, { name: 'H' });
    host.ws.send({ type: 'start' });
    await host.ws.next(isRoom((r) => r.phase === 'playing'));

    // state over 256KB is refused (message itself is under 300KB)
    host.ws.send({ type: 'game', kind: 'state', state: { big: 'x'.repeat(WS_LIMITS.stateBytes + 10) } });
    assert.equal((await host.ws.next('error')).error, 'state_too_big');
    host.ws.send({ type: 'game', kind: 'patch', patch: { big: 'x'.repeat(WS_LIMITS.stateBytes + 10) } });
    assert.equal((await host.ws.next('error')).error, 'state_too_big');

    // rate: more than 60 messages in a second -> the rest is dropped
    for (let i = 0; i < 100; i++) host.ws.send({ type: 'game', kind: 'sync' });
    await host.ws.next((m) => m.type === 'error' && m.error === 'rate');
    await new Promise((r) => setTimeout(r, 300));
    const answered = host.ws.messages.filter((m) => m.type === 'game' && m.kind === 'state').length;
    assert.ok(answered <= WS_LIMITS.msgBurst + 25, `some messages were dropped (answered ${answered})`);
    assert.ok(answered >= 50, `about 60 were answered (answered ${answered})`);
    host.ws.messages.length = 0;
    // after a pause, messages go through again
    await new Promise((r) => setTimeout(r, 1100));
    host.ws.send({ type: 'game', kind: 'sync' });
    await host.ws.next(isGame('state'));

    host.ws.send({ type: 'end' });
    await host.ws.next(isRoom((r) => r.phase === 'lobby'));

    // single message over 300KB closes the connection
    const big = await joinRoom(t.play, d.code, { name: 'B' });
    big.ws.send({ type: 'game', kind: 'event', name: 'x', data: 'y'.repeat(WS_LIMITS.messageBytes + 100) });
    assert.equal(await big.ws.waitClose(), 1009);

    // 16 players max
    const extra = [];
    for (let i = 1; i < WS_LIMITS.playersPerRoom; i++) extra.push(await joinRoom(t.play, d.code, { name: 'p' + i }));
    await assert.rejects(joinRoom(t.play, d.code, { name: 'late' }), /full/);
    for (const e of extra) e.ws.close();
    host.ws.close();

    // room count limit
    const rooms = t.app.ctx.play.rooms;
    while (rooms.rooms.size < WS_LIMITS.rooms) rooms.createRoom({ kind: 'debug', game: { name: 'x', url: '/' } });
    const r = await d.admin.post(`/api/admin/versions/${d.versionId}/debug-room`);
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'room_limit');
  } finally { await t.close(); }
});

test('a production-style game (tap-battle copied to a temp folder) is accepted and served as-is', async (tt) => {
  const src = 'C:\\Users\\izumi shota\\Documents\\yein\\games\\tap-battle';
  if (!fs.existsSync(src)) return tt.skip('production tap-battle not found');
  const t = await startTestApp();
  try {
    const copy = path.join(t.tmp, 'tap-battle');
    fs.cpSync(src, copy, { recursive: true }); // read-only use of production; work on the copy
    const { makeZip } = await import('../server/lib/zipwrite.mjs');
    const files = fs.readdirSync(copy).map((n) => ({ name: n, data: fs.readFileSync(path.join(copy, n)) }));
    const user = await loginAs(t, 'tap@example.com');
    const r = await upload(user, makeZip(files), { gameId: 'tap-battle' });
    assert.equal(r.status, 200, r.text);
    const admin = await loginAs(t, ADMIN);
    const room = await admin.post(`/api/admin/versions/${r.json.submission.versionId}/debug-room`);
    assert.equal(room.status, 200, room.text);
    const host = await joinRoom(t.play, room.json.code, { name: 'H' });
    const guest = await joinRoom(t.play, room.json.code, { name: 'G' });
    assert.equal(host.room.game.name, '連打バトル');
    assert.equal(host.room.game.minPlayers, 2);
    host.ws.send({ type: 'start' });
    const playing = await guest.ws.next(isRoom((x) => x.phase === 'playing'));
    const html = await (await fetch(t.play + playing.room.game.url)).text();
    assert.equal(html, fs.readFileSync(path.join(copy, 'index.html'), 'utf8'), 'served unchanged');
    assert.match(html, /src="\/yein-sdk\.js"/);
    // a game's tap action reaches the host the way the SDK sends it
    guest.ws.send({ type: 'game', kind: 'action', name: 'tap', data: { n: 1 } });
    assert.equal((await host.ws.next(isGame('action'))).name, 'tap');
    host.ws.close(); guest.ws.close();
  } finally { await t.close(); }
});

test('WebSocket from another origin is refused', async () => {
  const t = await startTestApp();
  try {
    await assert.rejects(wsConnect(t.play, { origin: 'https://evil.example' }), (e) => e.status === 403);
    await assert.rejects(wsConnect(t.play, { origin: t.dev }), (e) => e.status === 403, 'dev origin is a different origin');
  } finally { await t.close(); }
});

test('dev session cookie is not usable on play-dev (domain separation)', async () => {
  const t = await startTestApp();
  try {
    const user = await loginAs(t, 'cookie@example.com');
    const sc = user.jar.sid;
    // The cookie has no Domain attribute (checked in auth tests) -> browsers keep it on dev.yein.jp only.
    assert.notEqual(new URL(t.dev).origin, new URL(t.play).origin);
    // play-dev never sets cookies and does not serve dev APIs even if a cookie is sent.
    for (const p of ['/api/me', '/api/submissions/mine', '/admin/']) {
      const r = await rawRequest(t.play, { path: p, headers: { cookie: `sid=${sc}` } });
      assert.equal(r.status, 404, p);
      assert.equal(r.headers['set-cookie'], undefined);
    }
    const g = await rawRequest(t.play, { path: '/yein-sdk.js', headers: { cookie: `sid=${sc}` } });
    assert.equal(g.headers['set-cookie'], undefined);
  } finally { await t.close(); }
});

test('previews: unguessable URL, 3 per author, removed after 24h', async () => {
  const t = await startTestApp();
  try {
    const c = await loginAs(t, 'pv@example.com');
    const made = [];
    for (let i = 0; i < 3; i++) {
      const r = await upload(c, goodZip({ name: `作りかけ${i}` }), { path: '/api/previews', agree: false });
      assert.equal(r.status, 200, r.text);
      made.push(r.json.preview);
    }
    const tok = made[0].token;
    assert.ok(tok.length >= 32);
    assert.match(tok, /^[A-Za-z0-9_-]+$/);
    assert.equal(new Set(made.map((p) => p.token)).size, 3);
    assert.equal(made[0].url, `${t.play}/p/${tok}`);
    const r4 = await upload(c, goodZip(), { path: '/api/previews', agree: false });
    assert.equal(r4.status, 429);
    assert.equal(r4.json.error, 'preview_limit');

    // /p/<token> -> /r/<code>, and the game is served under /g/p/<token>/
    const p = await fetch(made[0].url, { redirect: 'manual' });
    assert.equal(p.status, 302);
    assert.equal(p.headers.get('location'), `/r/${made[0].roomCode}`);
    const g = await fetch(`${t.play}/g/p/${tok}/index.html`);
    assert.equal(g.status, 200);
    assert.match(g.headers.get('content-security-policy'), /default-src 'none'/);
    assert.equal((await fetch(`${t.play}/g/p/${'A'.repeat(43)}/index.html`)).status, 404);

    // Bad zips are refused for previews too.
    const bad = await upload(c, zipWith([{ name: 'server.mjs', data: 'x' }]), { path: '/api/previews', agree: false });
    assert.ok([400, 429].includes(bad.status));

    // Delete one -> room and files gone
    const del = await c.del(`/api/previews/${made[1].token}`);
    assert.equal(del.status, 200);
    assert.equal(fs.existsSync(path.join(t.cfg.previewsDir, made[1].token)), false);
    assert.equal(t.app.ctx.play.rooms.getRoom(made[1].roomCode), undefined);

    // 24 hours later the sweep removes the rest
    t.advance(24 * 3600_000 + 1000);
    assert.equal((await fetch(`${t.play}/g/p/${tok}/index.html`)).status, 404, 'expired previews are not served');
    const removed = t.app.ctx.previews.sweep();
    assert.equal(removed, 2);
    assert.equal(fs.existsSync(path.join(t.cfg.previewsDir, tok)), false);
    assert.equal(t.app.ctx.play.rooms.getRoom(made[0].roomCode), undefined);
    const gone = await fetch(made[0].url, { redirect: 'manual' });
    assert.equal(gone.status, 404);
    assert.equal((await c.get('/api/previews')).json.previews.length, 0);
  } finally { await t.close(); }
});

test('expired previews are also removed at startup', async () => {
  const t = await startTestApp();
  try {
    const c = await loginAs(t, 'pv2@example.com');
    const r = await upload(c, goodZip(), { path: '/api/previews', agree: false });
    const tok = r.json.preview.token;
    t.app.ctx.db.run('UPDATE previews SET expires_at = ? WHERE token = ?', Date.now() - 1, tok);
  } finally {
    await t.app.close();
  }
  // Restart on the same data folder
  const { createApp } = await import('../server/app.mjs');
  const app2 = await createApp({ ...t.cfg, appUrl: '', playUrl: '' });
  try {
    assert.equal(app2.ctx.db.get('SELECT COUNT(*) AS n FROM previews').n, 0);
    assert.deepEqual(fs.readdirSync(t.cfg.previewsDir), []);
  } finally {
    await app2.close();
    await fs.promises.rm(t.tmp, { recursive: true, force: true });
  }
});

test('QR encoder: Reed-Solomon matches the spec example; sizes are right', () => {
  // "HELLO WORLD" 1-M example data codewords -> known ECC codewords
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(rsRemainder(data, rsDivisor(10)), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  const m = qrMatrix('https://play-dev.yein.jp/r/ABCDEF');
  assert.equal(m.size, m.version * 4 + 17);
  assert.ok(m.version >= 2 && m.version <= 4);
  // finder pattern corners are dark
  assert.equal(m.modules[0][0], true);
  assert.equal(m.modules[0][m.size - 1], true);
  assert.equal(m.modules[m.size - 1][0], true);
  const svg = qrSvg('https://play-dev.yein.jp/p/' + 'x'.repeat(43));
  assert.match(svg, /<path fill="#000" d="M/);
});

test('game file paths cannot escape the version folder', async () => {
  const t = await startTestApp();
  try {
    const d = await debugRoom(t);
    const host = await joinRoom(t.play, d.code, { name: 'H' });
    const base = host.room.game.url.replace('index.html', '');
    for (const p of ['..%2f..%2fgame.json', '%2e%2e/%2e%2e/x', 'a%5cb.js', '%00.js']) {
      const r = await rawRequest(t.play, { path: base + p });
      assert.ok([400, 404].includes(r.status), `${p} -> ${r.status}`);
    }
    host.ws.close();
  } finally { await t.close(); }
});

test('anonymous users cannot create previews', async () => {
  const t = await startTestApp();
  try {
    const r = await upload(client(t.dev), goodZip(), { path: '/api/previews', agree: false });
    assert.equal(r.status, 401);
  } finally { await t.close(); }
});
