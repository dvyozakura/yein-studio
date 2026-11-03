import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, loginAs, client, ADMIN } from './helpers.mjs';
import { goodZip, zipWith, upload, INDEX_HTML } from './fixtures.mjs';
import { joinRoom } from './wsclient.mjs';

test('non-admins get 403 on every admin page and API', async () => {
  const t = await startTestApp();
  try {
    const user = await loginAs(t, 'user@example.com');
    const anon = client(t.dev);
    const r = await upload(user, goodZip());
    const id = r.json.submission.id;
    const vid = r.json.submission.versionId;
    for (const c of [user, anon]) {
      for (const p of ['/admin/', '/admin/admin.js', '/api/admin/submissions', `/api/admin/submissions/${id}`, '/api/admin/audit', `/api/admin/versions/${vid}/file?path=index.html`]) {
        const res = await c.get(p);
        assert.ok([401, 403].includes(res.status), `${p} -> ${res.status}`);
      }
      for (const p of [`/api/admin/submissions/${id}/status`, `/api/admin/versions/${vid}/debug-room`, `/api/admin/versions/${vid}/publish`]) {
        const res = await c.post(p, { status: 'published', confirm: true });
        assert.ok([401, 403].includes(res.status), `${p} -> ${res.status}`);
      }
    }
    assert.equal((await user.get('/admin/')).status, 403);
  } finally { await t.close(); }
});

test('admin sees submissions, details, changes status; it is logged', async () => {
  const t = await startTestApp();
  try {
    const user = await loginAs(t, 'maker@example.com', 'メーカー');
    const r = await upload(user, goodZip());
    const id = r.json.submission.id;
    const admin = await loginAs(t, ADMIN, '管理者');
    const page = await admin.get('/admin/');
    assert.equal(page.status, 200);
    assert.match(page.text, /デバッグ部屋/);

    const list = await admin.get('/api/admin/submissions');
    assert.equal(list.json.submissions.length, 1);
    assert.equal(list.json.submissions[0].author.name, 'メーカー');
    assert.equal((await admin.get('/api/admin/submissions?status=debug')).json.submissions.length, 0);

    const d = await admin.get(`/api/admin/submissions/${id}`);
    assert.equal(d.json.versions[0].game.name, 'テストゲーム');
    assert.ok(d.json.versions[0].files.some((f) => f.path === 'index.html'));
    assert.ok(Array.isArray(d.json.versions[0].check.warnings));

    const s = await admin.post(`/api/admin/submissions/${id}/status`, { status: 'debug', note: '友達と試す' });
    assert.equal(s.status, 200);
    assert.equal((await admin.get('/api/admin/submissions?status=debug')).json.submissions.length, 1);
    assert.equal((await admin.post(`/api/admin/submissions/${id}/status`, { status: 'nope' })).status, 400);

    const mine = await user.get('/api/submissions/mine');
    assert.equal(mine.json.submissions[0].status, 'debug');
    assert.equal(mine.json.submissions[0].note, '友達と試す');

    const log = await admin.get('/api/admin/audit');
    const entry = log.json.log.find((l) => l.action === 'status');
    assert.ok(entry);
    assert.equal(entry.actor, ADMIN);
    assert.equal(entry.target, 'test-game');
    assert.match(entry.detail, /"to":"debug"/);
    assert.ok(log.json.log.some((l) => l.action === 'submit' && l.actor === 'maker@example.com'));
  } finally { await t.close(); }
});

test('admin rights follow ADMIN_EMAIL on every request', async () => {
  const t = await startTestApp();
  try {
    const admin = await loginAs(t, ADMIN);
    assert.equal((await admin.get('/api/admin/submissions')).status, 200);
    t.cfg.adminEmail = 'someone-else@example.com';
    assert.equal((await admin.get('/api/admin/submissions')).status, 403);
  } finally { await t.close(); }
});

test('admin file viewer: text as JSON only, listed files only, no traversal, binaries refused', async () => {
  const t = await startTestApp();
  try {
    const user = await loginAs(t, 'viewer@example.com');
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]);
    const r = await upload(user, zipWith([{ name: 'img/a.png', data: png }]));
    const vid = r.json.submission.versionId;
    const admin = await loginAs(t, ADMIN);
    const get = (p) => admin.get(`/api/admin/versions/${vid}/file?path=${encodeURIComponent(p)}`);

    const ok = await get('index.html');
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type'), /^application\/json/, 'never served as HTML on the dev origin');
    assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(ok.json.text, INDEX_HTML);
    assert.equal(ok.json.truncated, false);
    assert.equal((await get('js/main.js')).json.text, 'console.log("hello");'.repeat(10));

    assert.equal((await get('img/a.png')).status, 415, 'binary files are not shown');
    for (const bad of ['../../../data/yein-dev.sqlite', 'missing.js', '', 'js\\main.js', '/index.html', 'C:/Windows/win.ini']) {
      assert.equal((await get(bad)).status, 404, `${bad} refused`);
    }
    assert.equal((await admin.get(`/api/admin/versions/99999/file?path=index.html`)).status, 404);

    // Deleted versions are not viewable.
    const del = await user.del(`/api/submissions/${r.json.submission.id}/versions/1`);
    assert.equal(del.status, 200, del.text);
    assert.equal((await get('index.html')).status, 404);
  } finally { await t.close(); }
});

test('admin debug-room list + close: players are told, it is logged; 一時公開 rooms untouchable', async () => {
  const t = await startTestApp();
  try {
    const user = await loginAs(t, 'roomer@example.com');
    const up = await upload(user, goodZip());
    const admin = await loginAs(t, ADMIN);
    const d = (await admin.post(`/api/admin/versions/${up.json.submission.versionId}/debug-room`)).json;
    const preview = t.app.ctx.play.rooms.createRoom({ kind: 'preview', game: { name: 'p', url: '/' } });
    const p1 = await joinRoom(t.play, d.code, { name: 'A' });

    for (const c of [user, client(t.dev)]) {
      assert.ok([401, 403].includes((await c.get('/api/admin/rooms')).status));
      assert.ok([401, 403].includes((await c.post(`/api/admin/rooms/${d.code}/close`)).status));
    }
    assert.ok(t.app.ctx.play.rooms.getRoom(d.code), 'non-admin could not close it');

    const list = await admin.get('/api/admin/rooms');
    assert.equal(list.status, 200);
    assert.deepEqual(list.json.rooms.map((x) => x.code), [d.code], 'only debug rooms are listed');
    assert.equal(list.json.rooms[0].gameId, 'test-game');
    assert.equal(list.json.rooms[0].version, 1);
    assert.equal(list.json.rooms[0].online, 1);
    assert.equal(list.json.rooms[0].url, `${t.play}/r/${d.code}`);

    assert.equal((await admin.post(`/api/admin/rooms/${preview.code}/close`)).status, 404, 'previews are not closable here');
    assert.equal((await admin.post('/api/admin/rooms/NOPE99/close')).status, 404);

    const closed = p1.ws.next((m) => m.type === 'closed');
    assert.equal((await admin.post(`/api/admin/rooms/${d.code.toLowerCase()}/close`)).status, 200);
    assert.equal((await closed).reason, 'closed_by_admin');
    assert.equal(t.app.ctx.play.rooms.getRoom(d.code), undefined);
    assert.equal((await admin.get('/api/admin/rooms')).json.rooms.length, 0);
    assert.ok(t.app.ctx.play.rooms.getRoom(preview.code), 'preview room still there');
    const log = (await admin.get('/api/admin/audit')).json.log;
    assert.ok(log.some((l) => l.action === 'close_room' && l.target === 'test-game v1'));
  } finally { await t.close(); }
});
