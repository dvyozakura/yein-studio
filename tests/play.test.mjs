import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestApp, loginAs, ADMIN, client, rawRequest } from './helpers.mjs';
import { goodZip, upload, zipWith } from './fixtures.mjs';
import { wsConnect, joinRoom } from './wsclient.mjs';
import { WS_LIMITS } from '../server/play/rooms.mjs';
import { qrMatrix, qrSvg, rsDivisor, rsRemainder } from '../shared/qr.mjs';

async function debugRoom(t) {
  const user = await loginAs(t, `maker${Math.random().toString(36).slice(2, 8)}@example.com`);
  const r = await upload(user, goodZip());
  const admin = await loginAs(t, ADMIN);
  const room = await admin.post(`/api/admin/versions/${r.json.submission.versionId}/debug-room`);
  assert.equal(room.status, 200, room.text);
  return { ...room.json, user, admin, versionId: r.json.submission.versionId };
}

test('debug room: URL + QR; players join; host starts; state is relayed', async () => {
  const t = await startTestApp();
  try {
    const d = await debugRoom(t);
    assert.match(d.code, /^[A-Z2-9]{6}$/);
    assert.equal(d.url, `${t.play}/r/${d.code}`);
    assert.match(d.qrSvg, /^<svg[^>]+viewBox/);
    const page = await fetch(d.url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /room\.js/);

    const host = await joinRoom(t.play, d.code, { name: 'ホスト' });
    const guest = await joinRoom(t.play, d.code, { name: 'ゲスト' });
    assert.equal(host.room.hostId, host.id);
    assert.equal(guest.room.hostId, host.id);
    assert.ok(host.token && host.token.length >= 32);
    assert.ok(!JSON.stringify(guest.room).includes(host.token), 'secret token never shared');
    const pl = await host.ws.next((m) => m.t === 'players' && m.players.length === 2);
    assert.ok(!JSON.stringify(pl).includes(guest.token));

    host.ws.send({ t: 'start' });
    const st = await guest.ws.next('started');
    assert.match(st.game.url, /^\/g\/v\/[A-Za-z0-9_-]+\/index\.html$/);
    host.ws.send({ t: 'setState', state: { phase: 'play', n: 1 } });
    assert.deepEqual((await guest.ws.next('state')).state, { phase: 'play', n: 1 });
    host.ws.send({ t: 'patchState', patch: { n: 2 } });
    assert.deepEqual((await guest.ws.next((m) => m.t === 'state' && m.state.n === 2)).state, { phase: 'play', n: 2 });
    guest.ws.send({ t: 'action', name: 'pick', data: { n: 3 } });
    const a = await host.ws.next('action');
    assert.deepEqual(a, { t: 'action', from: guest.id, name: 'pick', data: { n: 3 } });
    host.ws.send({ t: 'to', target: guest.id, name: 'secret', data: 'word' });
    assert.equal((await guest.ws.next('to')).data, 'word');
    guest.ws.send({ t: 'setState', state: { hacked: true } });
    assert.equal((await guest.ws.next('error')).error, 'host_only');
    host.ws.send({ t: 'end', result: { title: 'おわり' } });
    assert.equal((await guest.ws.next('ended')).result.title, 'おわり');

    // The game files are served from play-dev with CSP + nosniff.
    const g = await fetch(t.play + st.game.url);
    assert.equal(g.status, 200);
    const csp = g.headers.get('content-security-policy');
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /script-src 'self' 'unsafe-inline'/);
    assert.match(csp, new RegExp(`frame-ancestors ${t.play.replace(/[.]/g, '\\.')}`));
    assert.match(csp, /connect-src 'self' ws:\/\/127\.0\.0\.1:\d+/);
    assert.match(csp, /sandbox allow-scripts/);
    assert.equal(g.headers.get('x-content-type-options'), 'nosniff');
    const js = await fetch(t.play + st.game.url.replace('index.html', 'js/main.js'));
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
    // The SDK is served too.
    assert.equal((await fetch(t.play + '/yein-sdk.js')).status, 200);
    host.ws.close(); guest.ws.close();
  } finally { await t.close(); }
});

test('rooms cannot be created over WebSocket', async () => {
  const t = await startTestApp();
  try {
    const ws = await wsConnect(t.play);
    ws.send({ t: 'create', game: 'x' });
    assert.equal((await ws.next('error')).error, 'create_not_allowed');
    ws.send({ t: 'join', code: 'ZZZZZZ', name: 'x' });
    assert.equal((await ws.next('error')).error, 'no_such_room');
    ws.close();
  } finally { await t.close(); }
});

test('public id alone cannot impersonate; secret token reconnects', async () => {
  const t = await startTestApp();
  try {
    const d = await debugRoom(t);
    const host = await joinRoom(t.play, d.code, { name: 'ホスト' });
    // Attacker knows the host's public id (it is in the player list) and tries it as a token / name.
    const evil1 = await joinRoom(t.play, d.code, { name: 'evil', token: host.id });
    assert.notEqual(evil1.id, host.id);
    const evil2 = await joinRoom(t.play, d.code, { name: 'evil', token: host.id + 'x'.repeat(30) });
    assert.notEqual(evil2.id, host.id);
    evil1.ws.send({ t: 'start' });
    assert.equal((await evil1.ws.next('error')).error, 'host_only');
    // Reconnect with the real secret: same identity, old socket is replaced.
    const again = await joinRoom(t.play, d.code, { token: host.token });
    assert.equal(again.id, host.id);
    assert.equal(again.room.hostId, host.id);
    await host.ws.next('replaced');
    again.ws.send({ t: 'start' });
    await again.ws.next('started');
    for (const c of [evil1, evil2, again]) c.ws.close();
  } finally { await t.close(); }
});

test('WS limits: message size, rate, state size, players per room, room count', async () => {
  const t = await startTestApp();
  try {
    const d = await debugRoom(t);
    const host = await joinRoom(t.play, d.code, { name: 'H' });
    host.ws.send({ t: 'start' });
    await host.ws.next('started');

    // state over 256KB is refused (message itself is under 300KB)
    host.ws.send({ t: 'setState', state: { big: 'x'.repeat(WS_LIMITS.stateBytes + 10) } });
    assert.equal((await host.ws.next('error')).error, 'state_too_large');

    // rate: more than 60 messages in a second -> rate_limited
    for (let i = 0; i < 100; i++) host.ws.send({ t: 'ping' });
    await host.ws.next((m) => m.t === 'error' && m.error === 'rate_limited');
    const pongs = host.ws.messages.filter((m) => m.t === 'pong').length;
    // (the 1-second window may roll over during the burst, so allow a little slack)
    assert.ok(pongs < 100, `some pings were dropped (pongs ${pongs})`);

    // single message over 300KB closes the connection
    const big = await joinRoom(t.play, d.code, { name: 'B' });
    big.ws.send({ t: 'event', name: 'x', data: 'y'.repeat(WS_LIMITS.messageBytes + 100) });
    assert.equal(await big.ws.waitClose(), 1009);

    // flooding far above the limit disconnects
    const flood = await joinRoom(t.play, d.code, { name: 'F' });
    for (let i = 0; i < 400; i++) flood.ws.send('{"t":"ping"}');
    assert.equal(await flood.ws.waitClose(), 1008);

    // 16 players max (host + B + F are already members)
    const extra = [];
    for (let i = 3; i < WS_LIMITS.playersPerRoom; i++) extra.push(await joinRoom(t.play, d.code, { name: 'p' + i }));
    await assert.rejects(joinRoom(t.play, d.code, { name: 'late' }), /room_full/);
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
    host.ws.send({ t: 'start' });
    const st = await host.ws.next('started');
    const base = st.game.url.replace('index.html', '');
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
