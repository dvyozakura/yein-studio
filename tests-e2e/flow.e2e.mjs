// Browser flow (headless Chromium): register -> link login -> submit -> admin debug room ->
// 2 players in the room page -> host starts -> game iframe (sandboxed) -> state relayed.
// dev and play run on different hostnames (dev.localhost / play.localhost) to check cookie separation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startTestApp, lastMail, ADMIN } from '../tests/helpers.mjs';
import { makeZip } from '../server/lib/zipwrite.mjs';

const GAME_HTML = `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<script src="/yein-sdk.js"></script></head><body>
<p id="who"></p><p id="state">-</p><button id="go" hidden>go</button>
<script>
Yein.connect().then((y) => {
  document.getElementById('who').textContent = y.isHost ? 'host' : 'guest';
  const apply = (s) => { document.getElementById('state').textContent = s ? 'count=' + s.count : '-'; };
  y.on('state', apply);
  apply(y.state);
  if (y.isHost) {
    const b = document.getElementById('go');
    b.hidden = false;
    let n = 0;
    b.onclick = () => y.setState({ count: ++n });
    y.on('action', (a) => { if (a.name === 'bump') y.setState({ count: ++n }); });
  }
  // the game must not be able to read the portal's storage
  // (the SDK replaces the blocked localStorage with a per-game shim; the portal's keys are not visible)
  let leaked = 'isolated';
  try { for (let i = 0; i < localStorage.length; i++) if (!/^e2e/.test(localStorage.key(i))) leaked = 'leaked:' + localStorage.key(i); } catch (e) { leaked = 'blocked'; }
  document.body.dataset.storage = leaked;
});
</script></body></html>`;

export default async function ({ pw, log }) {
  const t = await startTestApp();
  const devUrl = `http://dev.localhost:${t.app.devPort}`;
  const playUrl = `http://play.localhost:${t.app.playPort}`;
  t.cfg.appUrl = devUrl;
  t.cfg.playUrl = playUrl;
  const browser = await pw.chromium.launch({ headless: true });
  try {
    // ---- author: register + link login (phone-sized viewport) ----
    const author = await browser.newContext({ viewport: { width: 375, height: 740 } });
    const page = await author.newPage();
    await page.goto(devUrl + '/');
    await page.fill('#reg-email', 'e2e@example.com');
    await page.fill('#reg-name', 'E2E作者');
    await page.click('#reg button[type=submit]');
    await page.waitForSelector('#reg-msg.ok');
    const noHScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    assert.ok(noHScroll, 'no horizontal scroll at 375px');
    const link = lastMail(t, 'e2e@example.com').link;
    await page.goto(link);
    await page.click('#link-btn');
    await page.waitForURL(/\/me\.html$/);
    await page.waitForSelector('#me-name');
    assert.equal(await page.textContent('#me-name'), 'E2E作者');
    log('register + link login');

    const cookies = await author.cookies(devUrl);
    const sid = cookies.find((c) => c.name === 'sid');
    assert.ok(sid && sid.httpOnly && sid.sameSite === 'Lax');
    assert.equal((await author.cookies(playUrl)).length, 0, 'dev cookie is not sent to play-dev');
    log('cookie stays on dev host');

    // ---- submit ----
    const zipPath = path.join(t.tmp, 'game.zip');
    fs.writeFileSync(zipPath, makeZip([
      { name: 'game.json', data: JSON.stringify({ name: 'E2Eゲーム', description: 'e2e', minPlayers: 1, maxPlayers: 4 }) },
      { name: 'index.html', data: GAME_HTML },
    ]));
    await page.goto(devUrl + '/submit.html');
    await page.waitForSelector('#form:not([hidden])');
    assert.ok((await page.textContent('#rules')).includes('yein ゲーム投稿ルール'));
    await page.fill('#game-id', 'e2e-game');
    await page.setInputFiles('#file', zipPath);
    assert.equal(await page.isDisabled('#send'), true, 'needs agreement');
    await page.check('#agree');
    await page.click('#send');
    await page.waitForSelector('#msg.ok');
    log('submit');

    // ---- admin: code login + debug room ----
    const adminCtx = await browser.newContext();
    const ap = await adminCtx.newPage();
    await ap.goto(devUrl + '/');
    await ap.fill('#reg-email', ADMIN);
    await ap.fill('#reg-name', '管理者');
    await ap.click('#reg button[type=submit]');
    await ap.waitForSelector('#reg-msg.ok');
    await ap.goto(devUrl + '/login.html');
    await ap.fill('#email', ADMIN);
    await ap.fill('#code', lastMail(t, ADMIN).code);
    await ap.click('#code-form button');
    await ap.waitForURL(/\/me\.html$/);
    await ap.goto(devUrl + '/admin/');
    await ap.click('#subs tr');
    // file viewer: index.html shown as plain text (not rendered)
    await ap.click('#versions details summary');
    await ap.click('#versions .view-file[data-path="index.html"]');
    await ap.locator('#versions .file-view-text', { hasText: '/yein-sdk.js' }).waitFor();
    assert.match(await ap.locator('#versions .file-view-text').textContent(), /<script/);
    log('admin file viewer shows index.html as text');
    await ap.click('text=デバッグ部屋を作る');
    await ap.waitForSelector('#room:not([hidden])');
    const code = (await ap.textContent('#room-code')).trim();
    assert.match(code, /^[A-Z2-9]{6}$/);
    assert.ok(await ap.$('#room-qr svg'));
    log(`admin debug room ${code}`);

    // ---- two players ----
    const hostCtx = await browser.newContext({ viewport: { width: 375, height: 740 } });
    const guestCtx = await browser.newContext({ viewport: { width: 375, height: 740 } });
    const hp = await hostCtx.newPage();
    const gp = await guestCtx.newPage();
    await hp.goto(`${playUrl}/r/${code}`);
    await hp.fill('#name', 'ホスト');
    await hp.click('#joinForm button');
    await hp.waitForSelector('#lobby:not([hidden])');
    assert.ok(await hp.$('#qr img'), 'room QR is shown');
    await gp.goto(`${playUrl}/r/${code}?name=ゲスト`);
    await gp.waitForSelector('#lobby:not([hidden])');
    await hp.waitForFunction(() => document.querySelectorAll('#players .chip').length === 2);
    assert.equal(await gp.isDisabled('#start'), true, 'guest cannot start');
    await hp.click('#start');
    const hf = hp.frameLocator('#frame');
    const gf = gp.frameLocator('#frame');
    await hf.locator('#who').filter({ hasText: 'host' }).waitFor();
    await gf.locator('#who').filter({ hasText: 'guest' }).waitFor();
    const sandbox = await hp.getAttribute('#frame', 'sandbox');
    assert.equal(sandbox, 'allow-scripts');
    await hf.locator('#go').click();
    await gf.locator('#state').filter({ hasText: 'count=1' }).waitFor();
    await hf.locator('#go').click();
    await gf.locator('#state').filter({ hasText: 'count=2' }).waitFor();
    const storage = await gf.locator('body').getAttribute('data-storage');
    assert.equal(storage, 'isolated', 'sandboxed game cannot see the portal storage');
    log('host state relayed to guest inside sandboxed iframes');

    // reload the guest: same identity comes back (secret token in localStorage)
    await gp.reload();
    await gf.locator('#state').filter({ hasText: 'count=2' }).waitFor({ timeout: 10000 });
    assert.equal(await hp.evaluate(() => document.querySelectorAll('#players .chip').length), 2, 'no duplicate player after reload');
    log('guest reload reconnects as the same player and restores state');

    // admin closes the debug room from the デバッグ部屋 tab -> players see it closed
    await ap.click('[data-tab="rooms"]');
    const row = ap.locator(`#rooms tr[data-code="${code}"]`);
    await row.waitFor();
    assert.match(await row.textContent(), /2 \/ 2/);
    ap.once('dialog', (dlg) => dlg.accept());
    await row.locator('.close-room').click();
    await ap.locator('#rooms-msg', { hasText: '閉じました' }).waitFor();
    await gp.locator('text=管理者がデバッグ部屋を閉じました').waitFor({ timeout: 10000 });
    assert.equal(await ap.locator(`#rooms tr[data-code="${code}"]`).count(), 0);
    log('admin closed the debug room; players were told');
  } finally {
    await browser.close();
    await t.close();
  }
}
