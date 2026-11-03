// yein Studio ⇄ dev server integration: the session-1 server (DEV_MAIL=1, random ports, temp folder) and
// Studio pointed at it. Email + 6-digit code login -> token kept with safeStorage -> 一時公開 (QR) -> 提出.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchStudio } from './studio-launch.e2e.mjs';
import { createFromTemplate } from '../studio/lib/project.mjs';
import { startTestApp, loginAs, readMails } from '../tests/helpers.mjs';

export default async function ({ pw, root, log }) {
  const t = await startTestApp({ quiet: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-studio-acct-'));
  const proj = path.join(base, 'studio-int');
  createFromTemplate('tap-battle', proj, { id: 'studio-int', name: '結合テスト' });
  const email = 'studio-user@example.com';
  const web = await loginAs(t, email, 'スタジオ'); // registered on the web first
  let s = await launchStudio(pw, root, { YEIN_STUDIO_OPEN: proj, YEIN_STUDIO_API: t.dev });
  const errors = [];
  try {
    let w = s.win;
    w.on('pageerror', (e) => errors.push(e.message));
    await w.waitForSelector('body[data-ready="1"]', { timeout: 30_000 });
    assert.equal(await w.locator('#btn-login').textContent(), 'ログイン');

    // ---- login: email -> code from mail.log -> token ----
    await w.click('#btn-login');
    await w.fill('#login-email', email);
    const before = readMails(t, email).length;
    await w.click('#login-send');
    await w.locator('#code-step:not([hidden])').waitFor();
    const mail = readMails(t, email).slice(before).pop();
    assert.ok(mail && /^\d{6}$/.test(mail.code), 'code mailed (DEV_MAIL=1 -> mail.log)');
    await w.fill('#login-code', '000000' === mail.code ? '111111' : '000000');
    await w.click('#login-go');
    await w.locator('#login-msg', { hasText: 'コードが違う' }).waitFor();
    await w.fill('#login-code', mail.code);
    await w.click('#login-go');
    await w.locator('#btn-login', { hasText: 'ログアウト' }).waitFor({ timeout: 10_000 });
    assert.match(await w.locator('#account').textContent(), /studio-user@example\.com/);
    const tokenFile = path.join(s.userData, 'token.bin');
    const raw = fs.readFileSync(tokenFile);
    assert.ok(raw.length > 0 && !raw.toString('latin1').includes('ys_'), 'token stored encrypted (safeStorage), not in plain text');
    const toks = await web.get('/api/tokens');
    assert.equal(toks.status, 200);
    assert.equal(toks.json.tokens.length, 1, 'one API token issued');
    log('logged in with the 6-digit code; token encrypted on disk');

    // ---- スマホで試す (一時公開) ----
    await w.click('#btn-phone');
    await w.locator('#modal-body .qr svg').waitFor({ timeout: 15_000 });
    const url = (await w.locator('#modal-body code').textContent()).trim();
    assert.ok(url.startsWith(t.play + '/p/'), `preview URL on play-dev (${url})`);
    assert.ok(url.split('/p/')[1].length >= 32, 'unguessable preview token');
    const page = await fetch(url);
    assert.equal(page.status, 200, 'preview room page is served by play-dev');
    await w.click('#modal-actions button');
    log(`一時公開: ${url.replace(/\/p\/.*/, '/p/…')} + QR`);

    // ---- 提出: rules + agree + submit ----
    await w.click('#btn-submit');
    await w.locator('#submit-rules').waitFor();
    assert.match(await w.locator('#submit-rules').textContent(), /yein ゲーム投稿ルール/);
    assert.equal(await w.locator('#submit-go').isDisabled(), true, 'submit disabled until agreed');
    await w.check('#submit-agree');
    await w.click('#submit-go');
    await w.locator('#modal').waitFor({ state: 'hidden', timeout: 15_000 });
    const mine = await web.get('/api/submissions/mine');
    const sub = mine.json.submissions.find((x) => x.gameId === 'studio-int');
    assert.ok(sub, 'submission visible on the web account');
    log(`提出: ${sub.gameId}`);
    assert.ok(readMails(t, 'admin@example.com').length >= 1, 'admin notified');

    // ---- token survives a restart (safeStorage) ----
    await s.app.close();
    const ud = s.userData;
    s = await launchStudio(pw, root, { YEIN_STUDIO_OPEN: proj, YEIN_STUDIO_API: t.dev, YEIN_STUDIO_USERDATA: ud });
    w = s.win;
    await w.waitForSelector('body[data-ready="1"]', { timeout: 30_000 });
    await w.locator('#btn-login', { hasText: 'ログアウト' }).waitFor({ timeout: 10_000 });
    log('still logged in after restart');

    // ---- revoked on the web -> Studio is logged out ----
    await web.del(`/api/tokens/${toks.json.tokens[0].id}`);
    await w.reload();
    await w.waitForSelector('body[data-ready="1"]', { timeout: 30_000 });
    await w.locator('#btn-login', { hasText: 'ログイン' }).waitFor({ timeout: 10_000 });
    log('token revoked on the web -> Studio shows ログイン');
    assert.deepEqual(errors, []);
  } finally {
    await s.close();
    await t.close();
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
