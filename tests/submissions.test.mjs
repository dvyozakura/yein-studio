import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startTestApp, loginAs, readMails, ADMIN, client } from './helpers.mjs';
import { goodZip, zipWith, upload } from './fixtures.mjs';
import { RULES_TEXT } from '../shared/submission-rules.mjs';

test('normal submission: extracted, versioned, admin notified', async () => {
  const t = await startTestApp();
  try {
    const c = await loginAs(t, 'author@example.com', '作者');
    const r1 = await upload(c, goodZip());
    assert.equal(r1.status, 200, r1.text);
    assert.equal(r1.json.submission.gameId, 'test-game');
    assert.equal(r1.json.submission.version, 1);
    assert.equal(r1.json.submission.status, 'review');
    const dir = path.join(t.cfg.submissionsDir, String(c.user.id), 'test-game', 'v1');
    assert.ok(fs.existsSync(path.join(dir, 'index.html')));

    const r2 = await upload(c, goodZip({ name: '新しい名前' }));
    assert.equal(r2.json.submission.version, 2);
    assert.ok(fs.existsSync(path.join(t.cfg.submissionsDir, String(c.user.id), 'test-game', 'v1')), 'old version kept');

    const mine = await c.get('/api/submissions/mine');
    assert.equal(mine.json.submissions.length, 1);
    assert.equal(mine.json.submissions[0].versions.length, 2);
    assert.equal(mine.json.submissions[0].name, '新しい名前');
    assert.equal(mine.json.usage.today, 2);

    const mails = readMails(t, ADMIN);
    assert.equal(mails.filter((m) => m.subject.includes('新しい投稿')).length, 2);
  } finally { await t.close(); }
});

test('submission requires login and rule agreement', async () => {
  const t = await startTestApp();
  try {
    const anon = client(t.dev);
    assert.equal((await upload(anon, goodZip())).status, 401);
    const c = await loginAs(t, 'a2@example.com');
    const r = await upload(c, goodZip(), { agree: false });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'must_agree');
  } finally { await t.close(); }
});

test('hostile zips are rejected with reasons and nothing is written', async () => {
  const t = await startTestApp();
  try {
    const c = await loginAs(t, 'a3@example.com');
    for (const [name, code] of [['../x.js', 'path_traversal'], ['/abs.js', 'absolute_path'], ['C:/x.js', 'drive_letter'], ['a\\b.js', 'backslash'], ['server.mjs', 'server_script'], ['evil.exe', 'forbidden_ext']]) {
      const r = await upload(c, zipWith([{ name, data: 'x' }]));
      assert.equal(r.status, 400, name);
      assert.equal(r.json.error, 'invalid_zip');
      assert.ok(r.json.reasons.some((e) => e.code === code), `${name}: ${JSON.stringify(r.json.reasons)}`);
    }
    const bomb = zipWith(Array.from({ length: 6 }, (_, i) => ({ name: `z${i}.txt`, data: Buffer.alloc(Math.floor(9.9 * 1024 * 1024)), method: 8 })));
    const rb = await upload(c, bomb);
    assert.equal(rb.status, 400);
    assert.ok(rb.json.reasons.some((e) => e.code === 'too_large_unpacked'));
    const many = zipWith(Array.from({ length: 501 }, (_, i) => ({ name: `m/${i}.txt`, data: 'x', method: 0 })));
    const rm = await upload(c, many);
    assert.ok(rm.json.reasons.some((e) => e.code === 'too_many_files'));
    assert.equal(fs.existsSync(path.join(t.cfg.submissionsDir, String(c.user.id))), false, 'nothing extracted');
  } finally { await t.close(); }
});

test('uploads over 10MB are refused (413)', async () => {
  const t = await startTestApp();
  try {
    const c = await loginAs(t, 'a4@example.com');
    const r = await upload(c, crypto.randomBytes(10 * 1024 * 1024 + 10));
    assert.equal(r.status, 413);
  } finally { await t.close(); }
});

test('bad game id is refused', async () => {
  const t = await startTestApp();
  try {
    const c = await loginAs(t, 'a5@example.com');
    const r = await upload(c, goodZip(), { gameId: 'Bad_ID!' });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'bad_game_id');
  } finally { await t.close(); }
});

test('daily limit: 20 submissions per 24h', async () => {
  const t = await startTestApp();
  try {
    const c = await loginAs(t, 'a6@example.com');
    const zip = goodZip();
    for (let i = 0; i < 20; i++) {
      const r = await upload(c, zip);
      assert.equal(r.status, 200, `upload ${i}: ${r.text}`);
    }
    const r = await upload(c, zip);
    assert.equal(r.status, 429);
    assert.equal(r.json.error, 'daily_limit');
    t.advance(24 * 3600_000 + 1000);
    assert.equal((await upload(c, zip)).status, 200);
  } finally { await t.close(); }
});

test('storage limit: 300MB per user', async () => {
  const t = await startTestApp();
  try {
    const c = await loginAs(t, 'a7@example.com');
    const r1 = await upload(c, goodZip());
    assert.equal(r1.status, 200);
    t.app.ctx.db.run('UPDATE submission_versions SET unpacked_size = ? WHERE id = ?', 300 * 1024 * 1024 - 10, r1.json.submission.versionId);
    const r2 = await upload(c, goodZip());
    assert.equal(r2.status, 400);
    assert.equal(r2.json.error, 'storage_limit');
    // Deleting the old version frees the space.
    const d = await c.del(`/api/submissions/${r1.json.submission.id}/versions/1`);
    assert.equal(d.status, 200);
    assert.equal((await upload(c, goodZip())).status, 200);
  } finally { await t.close(); }
});

test('withdraw and version delete are owner-only', async () => {
  const t = await startTestApp();
  try {
    const a = await loginAs(t, 'owner@example.com');
    const b = await loginAs(t, 'other@example.com');
    const r = await upload(a, goodZip());
    const id = r.json.submission.id;
    assert.equal((await b.post(`/api/submissions/${id}/withdraw`)).status, 404);
    assert.equal((await b.del(`/api/submissions/${id}/versions/1`)).status, 404);
    assert.equal((await a.post(`/api/submissions/${id}/withdraw`)).status, 200);
    assert.equal((await a.get('/api/submissions/mine')).json.submissions[0].status, 'withdrawn');
    // Re-submitting brings it back to review
    const again = await upload(a, goodZip());
    assert.equal(again.json.submission.status, 'review');
  } finally { await t.close(); }
});

test('submit page shows the §6 rules verbatim with an agreement checkbox', async () => {
  const t = await startTestApp();
  try {
    const html = (await (await fetch(t.dev + '/submit.html')).text()).replace(/\r\n/g, '\n');
    assert.ok(html.includes(RULES_TEXT), 'rules text is verbatim');
    assert.match(html, /type="checkbox" id="agree"/);
  } finally { await t.close(); }
});
