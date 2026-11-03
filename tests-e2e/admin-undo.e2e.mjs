// Admin screen (headless Chromium): 掲載 v1 -> 掲載 v2 -> 「この版に戻す」 restores v1 -> 「yein から外す」.
// YEIN_GAMES_DIR is a temp folder (startTestApp).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestApp, loginAs, ADMIN } from '../tests/helpers.mjs';
import { goodZip, upload } from '../tests/fixtures.mjs';

export default async function ({ pw, log }) {
  const t = await startTestApp({ quiet: true });
  const browser = await pw.chromium.launch({ headless: true });
  try {
    const user = await loginAs(t, 'undo-ui@example.com');
    const v1 = (await upload(user, goodZip({ name: '一番目' }))).json.submission;
    await upload(user, goodZip({ name: '二番目' }));
    const admin = await loginAs(t, ADMIN);
    assert.equal((await admin.post(`/api/admin/versions/${v1.versionId}/publish`, { confirm: true })).status, 200);
    t.advance(2000);

    const ctx = await browser.newContext();
    const u = new URL(t.dev);
    await ctx.addCookies(Object.entries(admin.jar).map(([name, value]) => ({ name, value, domain: u.hostname, path: '/', httpOnly: true, secure: true, sameSite: 'Lax' })));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    const target = path.join(t.cfg.gamesDir, 'test-game');
    const nameNow = () => JSON.parse(fs.readFileSync(path.join(target, 'game.json'), 'utf8')).name;

    await page.goto(t.dev + '/admin/');
    await page.click('#subs tr');
    await page.locator('#undo:not([hidden])').waitFor();
    assert.match(await page.textContent('#undo-state'), /games フォルダにあります/);
    assert.equal(await page.locator('#backups .restore').count(), 0);

    // publish v2 from the UI (newest version card is first) -> v1 goes to backups
    await page.locator('#versions .card').first().locator('text=この版を掲載する').click();
    await page.locator('#d-msg', { hasText: '掲載しました' }).waitFor();
    await page.locator('#backups .restore').first().waitFor();
    assert.equal(nameNow(), '二番目');

    await page.locator('#backups .restore').first().click();
    await page.locator('#undo-msg', { hasText: '戻しました' }).waitFor();
    assert.equal(nameNow(), '一番目');
    log('restored the previous version from backups');

    await page.click('#unpublish');
    await page.locator('#undo-msg', { hasText: '外しました' }).waitFor();
    assert.equal(fs.existsSync(target), false);
    await page.locator('#undo-state', { hasText: 'ありません' }).waitFor();
    assert.equal(await page.isHidden('#unpublish'), true);
    log('unpublished (moved to backups)');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await t.close();
  }
}
