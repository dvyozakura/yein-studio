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
    for (const p of ['/api/admin/games/test-game/restore', '/api/admin/games/test-game/unpublish']) {
      assert.equal((await admin.post(p, { confirm: true, backup: 'x' })).status, 503, p);
    }
    assert.equal((await admin.get('/api/admin/games/test-game/backups')).json.enabled, false);
  } finally { await t.close(); }
});

test('掲載の取り消し: list backups, restore (re-checked, current kept in backups), unpublish; admin + confirm only', async () => {
  const t = await startTestApp();
  try {
    const user = await loginAs(t, 'undo@example.com');
    const v1 = (await upload(user, goodZip({ name: '一番目' }))).json.submission;
    const v2 = (await upload(user, goodZip({ name: '二番目' }))).json.submission;
    const admin = await loginAs(t, ADMIN);
    const target = path.join(t.cfg.gamesDir, 'test-game');
    const nameNow = () => JSON.parse(fs.readFileSync(path.join(target, 'game.json'), 'utf8')).name;
    assert.equal((await admin.post(`/api/admin/versions/${v1.versionId}/publish`, { confirm: true })).status, 200);
    t.advance(2000);
    const p2 = await admin.post(`/api/admin/versions/${v2.versionId}/publish`, { confirm: true });
    assert.equal(nameNow(), '二番目');

    const list = await admin.get('/api/admin/games/test-game/backups');
    assert.equal(list.status, 200);
    assert.equal(list.json.published, true);
    assert.deepEqual(list.json.backups.map((b) => b.name), [path.basename(p2.json.backup)]);
    assert.equal(list.json.backups[0].gameName, '一番目');

    // non-admins / no confirmation / unknown or crafted names do nothing
    for (const p of ['/api/admin/games/test-game/backups']) assert.equal((await user.get(p)).status, 403);
    assert.equal((await user.post('/api/admin/games/test-game/restore', { confirm: true, backup: list.json.backups[0].name })).status, 403);
    assert.equal((await user.post('/api/admin/games/test-game/unpublish', { confirm: true })).status, 403);
    assert.equal((await admin.post('/api/admin/games/test-game/restore', { backup: list.json.backups[0].name })).json.error, 'confirm_required');
    for (const bad of ['../data', 'other-game-20260101-000000', 'test-game-20260101-000000', '']) {
      assert.equal((await admin.post('/api/admin/games/test-game/restore', { confirm: true, backup: bad })).status, 404, bad);
    }
    assert.equal((await admin.get('/api/admin/games/..%2fx/backups')).status, 400);
    assert.equal(nameNow(), '二番目', 'nothing changed');

    // restore v1: the current (v2) goes to backups, the restored backup stays
    const r = await admin.post('/api/admin/games/test-game/restore', { confirm: true, backup: list.json.backups[0].name });
    assert.equal(r.status, 200, r.text);
    assert.equal(nameNow(), '一番目');
    assert.equal(JSON.parse(fs.readFileSync(path.join(r.json.backup, 'game.json'), 'utf8')).name, '二番目');
    assert.ok(fs.existsSync(p2.json.backup), 'restored backup is kept');
    assert.equal((await admin.get('/api/admin/games/test-game/backups')).json.backups.length, 2);

    // a backup with forbidden files is refused by the re-check
    fs.writeFileSync(path.join(r.json.backup, 'server.mjs'), 'export default 1');
    const blocked = await admin.post('/api/admin/games/test-game/restore', { confirm: true, backup: path.basename(r.json.backup) });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.json.error, 'recheck_failed');
    assert.ok(blocked.json.reasons.some((e) => e.code === 'server_script'));
    assert.equal(nameNow(), '一番目');

    // unpublish: moved out of the games folder into backups
    assert.equal((await admin.post('/api/admin/games/test-game/unpublish', {})).json.error, 'confirm_required');
    t.advance(2000);
    const u = await admin.post('/api/admin/games/test-game/unpublish', { confirm: true });
    assert.equal(u.status, 200, u.text);
    assert.equal(fs.existsSync(target), false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(u.json.backup, 'game.json'), 'utf8')).name, '一番目');
    assert.equal((await admin.post('/api/admin/games/test-game/unpublish', { confirm: true })).status, 404);
    const after = (await admin.get('/api/admin/games/test-game/backups')).json;
    assert.equal(after.published, false);
    assert.equal(after.backups.length, 3);

    const log = (await admin.get('/api/admin/audit')).json.log.map((l) => l.action);
    for (const a of ['restore', 'restore_blocked', 'unpublish']) assert.ok(log.includes(a), a);
  } finally { await t.close(); }
});
