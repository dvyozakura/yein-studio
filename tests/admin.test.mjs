import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, loginAs, client, ADMIN } from './helpers.mjs';
import { goodZip, upload } from './fixtures.mjs';

test('non-admins get 403 on every admin page and API', async () => {
  const t = await startTestApp();
  try {
    const user = await loginAs(t, 'user@example.com');
    const anon = client(t.dev);
    const r = await upload(user, goodZip());
    const id = r.json.submission.id;
    const vid = r.json.submission.versionId;
    for (const c of [user, anon]) {
      for (const p of ['/admin/', '/admin/admin.js', '/api/admin/submissions', `/api/admin/submissions/${id}`, '/api/admin/audit']) {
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
