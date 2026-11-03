import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startStudioServer } from '../server/play/standalone.mjs';
import { ROOT } from '../server/config.mjs';
import { wsConnect } from './wsclient.mjs';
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
    const a = await wsConnect(base, { path: `/ws?k=${srv.token}` });
    const b = await wsConnect(base, { path: `/ws?k=${srv.token}` });
    a.send({ t: 'join', code, name: 'A' });
    const wa = await a.next('welcome');
    b.send({ t: 'join', code, name: 'B' });
    await b.next('welcome');
    assert.equal(wa.room.hostId, wa.you.id);
    a.send({ t: 'start' });
    const st = await b.next('started');
    assert.equal(st.game.url, `/g/s/${srv.token}/index.html`);
    a.send({ t: 'setState', state: { x: 1 } });
    assert.deepEqual((await b.next('state')).state, { x: 1 });
    a.close(); b.close();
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
