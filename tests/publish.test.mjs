import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startTestApp, loginAs, ADMIN } from './helpers.mjs';
import { goodZip, upload } from './fixtures.mjs';
import { buildConfig } from '../server/config.mjs';

async function setup(t, zipOpts) {
  const user = await loginAs(t, 'pub@example.com');
  const r = await upload(user, goodZip(zipOpts));
  assert.equal(r.status, 200, r.text);
  const admin = await loginAs(t, ADMIN);
  return { user, admin, sub: r.json.submission };
}

test('tests never point publishing at the real yein games folder', async () => {
  const t = await startTestApp();
  try {
    assert.ok(t.cfg.gamesDir.startsWith(os.tmpdir()), t.cfg.gamesDir);
    assert.ok(!/Documents[\\/]yein[\\/]games/i.test(t.cfg.gamesDir));
  } finally { await t.close(); }
  // Without YEIN_GAMES_DIR there is no default target at all.
  assert.equal(buildConfig({}).gamesDir, null);
});

test('publish: re-check -> copy to YEIN_GAMES_DIR/<id> -> status published -> logged', async () => {
  const t = await startTestApp();
  try {
    const { admin, sub, user } = await setup(t);
    const noConfirm = await admin.post(`/api/admin/versions/${sub.versionId}/publish`, {});
    assert.equal(noConfirm.status, 400);
    assert.equal(noConfirm.json.error, 'confirm_required');
    assert.equal(fs.existsSync(path.join(t.cfg.gamesDir, 'test-game')), false, 'nothing copied without confirmation');

    const r = await admin.post(`/api/admin/versions/${sub.versionId}/publish`, { confirm: true });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.target, path.join(t.cfg.gamesDir, 'test-game'));
    assert.equal(r.json.backup, null);
    assert.ok(fs.existsSync(path.join(t.cfg.gamesDir, 'test-game', 'index.html')));
    assert.ok(fs.existsSync(path.join(t.cfg.gamesDir, 'test-game', 'js', 'main.js')));
    assert.equal((await user.get('/api/submissions/mine')).json.submissions[0].status, 'published');
    const log = (await admin.get('/api/admin/audit')).json.log;
    assert.ok(log.some((l) => l.action === 'publish' && l.actor === ADMIN && l.target === 'test-game v1'));
    // no staging folders left behind
    assert.deepEqual(fs.readdirSync(t.cfg.backupsDir).filter((n) => n.startsWith('.staging')), []);
  } finally { await t.close(); }
});

test('publish over an existing game moves the old one to backups/<id>-<datetime>', async () => {
  const t = await startTestApp();
  try {
    const old = path.join(t.cfg.gamesDir, 'test-game');
    fs.mkdirSync(old, { recursive: true });
    fs.writeFileSync(path.join(old, 'old.txt'), 'old version');
    const { admin, sub } = await setup(t);
    const r = await admin.post(`/api/admin/versions/${sub.versionId}/publish`, { confirm: true });
    assert.equal(r.status, 200, r.text);
    assert.match(path.basename(r.json.backup), /^test-game-\d{8}-\d{6}$/);
    assert.equal(fs.readFileSync(path.join(r.json.backup, 'old.txt'), 'utf8'), 'old version');
    assert.equal(fs.existsSync(path.join(old, 'old.txt')), false);
    assert.ok(fs.existsSync(path.join(old, 'game.json')));
    // publishing again in the same second gets a unique backup name
    const r2 = await admin.post(`/api/admin/versions/${sub.versionId}/publish`, { confirm: true });
    assert.equal(r2.status, 200);
    assert.notEqual(r2.json.backup, r.json.backup);
  } finally { await t.close(); }
});

test('re-check stops publishing when forbidden files appear later', async () => {
  const t = await startTestApp();
  try {
    const { admin, sub } = await setup(t);
    const v = t.app.ctx.submissions.getVersion(sub.versionId);
    for (const [name, code] of [['server.mjs', 'server_script'], ['evil.exe', 'forbidden_ext']]) {
      fs.writeFileSync(path.join(v.dir, name), 'x');
      const r = await admin.post(`/api/admin/versions/${sub.versionId}/publish`, { confirm: true });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, 'recheck_failed');
      assert.ok(r.json.reasons.some((e) => e.code === code), JSON.stringify(r.json.reasons));
      assert.equal(fs.existsSync(path.join(t.cfg.gamesDir, 'test-game')), false);
      fs.rmSync(path.join(v.dir, name));
    }
    const log = (await admin.get('/api/admin/audit')).json.log;
    assert.ok(log.some((l) => l.action === 'publish_blocked'));
  } finally { await t.close(); }
});

test('publishing is refused when YEIN_GAMES_DIR is not configured', async () => {
  const t = await startTestApp({ gamesDir: null });
  try {
    const { admin, sub } = await setup(t);
    const r = await admin.post(`/api/admin/versions/${sub.versionId}/publish`, { confirm: true });
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'publish_disabled');
  } finally { await t.close(); }
});
