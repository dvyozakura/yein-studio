import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startTestApp, loginAs, lastMail, rawRequest } from './helpers.mjs';
import { goodZip } from './fixtures.mjs';
import { SMARTSCREEN_NOTE } from '../server/dev/download.mjs';

async function studioToken(t, email) {
  await loginAs(t, email); // registered + verified via the website
  const r1 = await fetch(t.dev + '/api/studio/login', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '10.7.0.1' }, body: JSON.stringify({ email }) });
  assert.equal(r1.status, 200);
  const code = lastMail(t, email).code;
  const r2 = await fetch(t.dev + '/api/studio/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code, name: 'テストPC' }) });
  const j = await r2.json();
  assert.equal(r2.status, 200, JSON.stringify(j));
  return j;
}

const bearer = (tok, extra = {}) => ({ authorization: `Bearer ${tok}`, ...extra });

test('6-digit code -> API token (stored hashed); Bearer works without cookies or Origin', async () => {
  const t = await startTestApp();
  try {
    const j = await studioToken(t, 'studio@example.com');
    assert.match(j.token, /^ys_[A-Za-z0-9_-]{40,}$/);
    const rows = t.app.ctx.db.all('SELECT * FROM api_tokens');
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].token_hash, j.token);
    assert.ok(!JSON.stringify(rows).includes(j.token));

    const me = await fetch(t.dev + '/api/me', { headers: bearer(j.token) });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).user.email, 'studio@example.com');

    // submit + list + preview with the token only
    const sub = await fetch(t.dev + '/api/submissions', { method: 'POST', headers: bearer(j.token, { 'content-type': 'application/zip', 'x-agree-rules': '1' }), body: goodZip() });
    assert.equal(sub.status, 200, await sub.clone().text());
    const mine = await (await fetch(t.dev + '/api/submissions/mine', { headers: bearer(j.token) })).json();
    assert.equal(mine.submissions.length, 1);
    const pv = await fetch(t.dev + '/api/previews', { method: 'POST', headers: bearer(j.token, { 'content-type': 'application/zip' }), body: goodZip() });
    assert.equal(pv.status, 200);
    const pj = await pv.json();
    assert.match(pj.qrSvg, /^<svg/);
    const del = await fetch(t.dev + `/api/previews/${pj.preview.token}`, { method: 'DELETE', headers: bearer(j.token) });
    assert.equal(del.status, 200);
  } finally { await t.close(); }
});

test('invalid, revoked and deleted tokens get 401', async () => {
  const t = await startTestApp();
  try {
    const j = await studioToken(t, 'rev@example.com');
    assert.equal((await fetch(t.dev + '/api/me', { headers: bearer('ys_' + 'x'.repeat(43)) })).status, 401);
    assert.equal((await fetch(t.dev + '/api/me', { headers: bearer('') })).status, 401);
    assert.equal((await fetch(t.dev + '/api/submissions/mine', { headers: bearer('garbage') })).status, 401);

    const list = await (await fetch(t.dev + '/api/tokens', { headers: bearer(j.token) })).json();
    assert.equal(list.tokens.length, 1);
    assert.equal(list.tokens[0].name, 'テストPC');
    assert.equal(list.tokens[0].current, true);

    const rv = await fetch(t.dev + `/api/tokens/${j.tokenId}/revoke`, { method: 'POST', headers: bearer(j.token) });
    assert.equal(rv.status, 200);
    assert.equal((await fetch(t.dev + '/api/me', { headers: bearer(j.token) })).status, 401);

    // The website session can list and delete it
    const web = await loginAs(t, 'rev@example.com');
    const l2 = await web.get('/api/tokens');
    assert.ok(l2.json.tokens[0].revokedAt);
    assert.equal((await web.del(`/api/tokens/${j.tokenId}`)).status, 200);
    assert.equal((await web.get('/api/tokens')).json.tokens.length, 0);
  } finally { await t.close(); }
});

test('a token cannot touch another user\'s tokens; wrong code gives no token', async () => {
  const t = await startTestApp();
  try {
    const a = await studioToken(t, 'ta@example.com');
    const b = await studioToken(t, 'tb@example.com');
    assert.equal((await fetch(t.dev + `/api/tokens/${a.tokenId}/revoke`, { method: 'POST', headers: bearer(b.token) })).status, 404);
    const bad = await fetch(t.dev + '/api/studio/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'ta@example.com', code: '000000' }) });
    assert.equal(bad.status, 400);
  } finally { await t.close(); }
});

test('/download shows 準備中 without a release', async () => {
  const t = await startTestApp();
  try {
    const r = await fetch(t.dev + '/download');
    assert.equal(r.status, 200);
    assert.match(await r.text(), /準備中/);
    assert.equal((await fetch(t.dev + '/download/update/latest.yml')).status, 404);
  } finally { await t.close(); }
});

test('/download with a (dummy) release: page, installer, latest.yml with sha512', async () => {
  const t = await startTestApp();
  try {
    fs.mkdirSync(t.cfg.releasesDir, { recursive: true });
    const exe = Buffer.from('MZ dummy installer for tests');
    const sha512 = crypto.createHash('sha512').update(exe).digest('base64');
    const file = 'yein-Studio-Setup-0.1.0.exe';
    fs.writeFileSync(path.join(t.cfg.releasesDir, file), exe);
    fs.writeFileSync(path.join(t.cfg.releasesDir, 'latest.json'), JSON.stringify({
      version: '0.1.0', file, sha512, date: '2026-11-04T00:00:00Z', notes: ['最初の版'],
      history: [{ version: '0.0.9', date: '2026-11-01', notes: ['テスト'] }],
    }));
    const page = await (await fetch(t.dev + '/download')).text();
    assert.match(page, /最新版 0\.1\.0/);
    assert.ok(page.includes(SMARTSCREEN_NOTE));
    assert.ok(page.includes('「詳細情報」→「実行」'));
    assert.match(page, /更新履歴/);
    const dl = await fetch(t.dev + `/download/${file}`);
    assert.equal(dl.status, 200);
    assert.deepEqual(Buffer.from(await dl.arrayBuffer()), exe);
    const yml = await (await fetch(t.dev + '/download/update/latest.yml')).text();
    assert.match(yml, /^version: 0\.1\.0$/m);
    assert.ok(yml.includes(`sha512: ${sha512}`));
    assert.match(yml, new RegExp(`size: ${exe.length}`));
    assert.equal((await fetch(t.dev + `/download/update/${file}`)).status, 200);
    for (const p of ['/download/..%2flatest.json', '/download/latest.json', '/download/update/..%5c..%5cx.exe']) {
      const r = await rawRequest(t.dev, { path: p });
      assert.ok([400, 404].includes(r.status), `${p} -> ${r.status}`);
    }
  } finally { await t.close(); }
});

test('Tools/release.mjs: copies the installer, writes latest.json (history) + latest.yml; /download serves it', async () => {
  const { publishRelease } = await import('../Tools/release.mjs');
  const t = await startTestApp();
  const dist = path.join(t.tmp, 'dist');
  try {
    fs.mkdirSync(dist, { recursive: true });
    fs.writeFileSync(path.join(dist, 'yein-Studio-Setup-0.1.0.exe'), 'MZ v1');
    fs.writeFileSync(path.join(dist, 'yein-Studio-Setup-0.1.0.exe.blockmap'), 'bm');
    await publishRelease({ distDir: dist, outDir: t.cfg.releasesDir, version: '0.1.0', notes: ['最初の版'] });
    fs.writeFileSync(path.join(dist, 'yein-Studio-Setup-0.2.0.exe'), 'MZ v2 bigger');
    const rel = await publishRelease({ distDir: dist, outDir: t.cfg.releasesDir, version: '0.2.0', notes: ['プレビューを改善'] });
    const j = JSON.parse(fs.readFileSync(path.join(t.cfg.releasesDir, 'latest.json'), 'utf8'));
    assert.equal(j.version, '0.2.0');
    assert.equal(j.sha512, crypto.createHash('sha512').update('MZ v2 bigger').digest('base64'));
    assert.deepEqual(j.history.map((h) => h.version), ['0.1.0']);
    assert.ok(fs.existsSync(path.join(t.cfg.releasesDir, 'yein-Studio-Setup-0.1.0.exe.blockmap')));
    const yml = fs.readFileSync(path.join(t.cfg.releasesDir, 'latest.yml'), 'utf8');
    assert.ok(yml.includes(`sha512: ${rel.sha512}`) && yml.includes('size: 12'));
    const page = await (await fetch(t.dev + '/download')).text();
    assert.match(page, /最新版 0\.2\.0/);
    assert.match(page, /プレビューを改善/);
    assert.match(page, /最初の版/);
    assert.equal(await (await fetch(t.dev + '/download/update/latest.yml')).text(), yml);
    assert.equal(await (await fetch(t.dev + '/download/update/yein-Studio-Setup-0.2.0.exe')).text(), 'MZ v2 bigger');
    await assert.rejects(publishRelease({ distDir: dist, outDir: t.cfg.releasesDir, version: '9.9.9' }), /インストーラーがありません/);
  } finally { await t.close(); }
});
