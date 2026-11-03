import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startStudioServer } from '../server/play/standalone.mjs';
import { ROOT } from '../server/config.mjs';
import { wsConnect, joinRoom } from './wsclient.mjs';
import { rawRequest } from './helpers.mjs';
import { INDEX_HTML } from './fixtures.mjs';

async function withServer(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-studio-srv-'));
  fs.writeFileSync(path.join(dir, 'game.json'), JSON.stringify({ name: 'プレビュー試験' }));
  fs.writeFileSync(path.join(dir, 'index.html'), INDEX_HTML);
  const srv = await startStudioServer({ projectDir: dir, playPublicDir: path.join(ROOT, 'play-public') });
  try { await fn(srv, dir); } finally {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('studio preview server: token-protected room page, project files, WS relay', async () => {
  await withServer(async (srv) => {
    const base = srv.origin;
    const { code, roomUrl } = srv.newRoom();
    const url = new URL(roomUrl(0, 'ホスト'));
    assert.equal(url.searchParams.get('k'), srv.token);
    assert.equal((await fetch(url)).status, 200);
    assert.equal((await fetch(`${base}/r/${code}`)).status, 403, 'room page needs the token');
    assert.equal((await fetch(`${base}/r/${code}?k=wrong`)).status, 403);

    const game = await fetch(`${base}/g/s/${srv.token}/index.html`);
    assert.equal(game.status, 200);
    assert.match(game.headers.get('content-security-policy'), /sandbox allow-scripts/);
    assert.equal((await fetch(`${base}/g/s/nottoken/index.html`)).status, 404);
    assert.equal((await fetch(`${base}/yein-sdk.js`)).status, 200);

    await assert.rejects(wsConnect(base, { path: '/ws' }), (e) => e.status === 403);
    const wsPath = `/ws?k=${srv.token}`;
    const a = await joinRoom(base, code, { name: 'A', path: wsPath });
    const b = await joinRoom(base, code, { name: 'B', path: wsPath });
    assert.equal(a.room.hostId, a.id);
    a.ws.send({ type: 'start' });
    const st = await b.ws.next((m) => m.type === 'room' && m.room.phase === 'playing');
    assert.equal(st.room.game.url, `/g/s/${srv.token}/index.html`);
    a.ws.send({ type: 'game', kind: 'state', state: { x: 1 } });
    assert.deepEqual((await b.ws.next((m) => m.type === 'game' && m.kind === 'state')).state, { x: 1 });
    // common API on the Studio server too
    const seed = await (await fetch(`${base}/api/common/seed`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-room-code': code, 'x-player-token': b.token }, body: '{}' })).json();
    assert.equal(seed.seed, st.room.seed);
    a.ws.close(); b.ws.close();
  });
});

test('studio preview server: DNS rebinding (foreign Host header) is refused', async () => {
  await withServer(async (srv) => {
    const r = await rawRequest(srv.origin, { path: '/yein-sdk.js', headers: { host: `evil.example:${srv.port}` } });
    assert.equal(r.status, 421);
  });
});

test('studio preview server: newRoom() replaces the previous room and re-reads game.json', async () => {
  await withServer(async (srv, dir) => {
    const first = srv.newRoom();
    fs.writeFileSync(path.join(dir, 'game.json'), JSON.stringify({ name: '改名後', entry: 'index.html' }));
    const second = srv.newRoom();
    assert.notEqual(first.code, second.code);
    assert.equal(srv.rooms.getRoom(first.code), undefined);
    assert.equal(srv.rooms.getRoom(second.code).game.name, '改名後');
  });
});
