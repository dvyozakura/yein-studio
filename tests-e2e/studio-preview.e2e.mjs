// yein Studio side-by-side preview: the built-in server (same code as play-dev) starts on 127.0.0.1 with a
// random port + token, 4 iframes join as separate players (host + 3 dummies), and the host's state reaches all 3.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchStudio } from './studio-launch.e2e.mjs';
import { createFromTemplate } from '../studio/lib/project.mjs';

export default async function ({ pw, root, log }) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-studio-prev-'));
  const proj = path.join(base, 'tap-test');
  createFromTemplate('tap-battle', proj, { id: 'tap-test', name: '連打テスト' });
  const s = await launchStudio(pw, root, { YEIN_STUDIO_OPEN: proj });
  const errors = [];
  s.win.on('pageerror', (e) => errors.push(e.message));  try {
    const w = s.win;
    await w.waitForSelector('body[data-ready="1"]', { timeout: 30_000 });
    await w.waitForFunction(() => !document.querySelector('#btn-preview').disabled);
    await w.selectOption('#players', '4');
    await w.click('#btn-preview');
    await w.waitForFunction(() => window.__studio.frames.length === 4 && window.__studio.frames.every((f) => f.joined), null, { timeout: 30_000 });

    const info = await w.evaluate(() => ({ origin: window.__studio.preview.origin, urls: window.__studio.frames.map((f) => f.url) }));
    const u = new URL(info.origin);
    assert.equal(u.hostname, '127.0.0.1');
    assert.ok(![1001, 1002, 8789, 3000, 3001, 1111].includes(Number(u.port)), 'random port, not a reserved one');
    for (const url of info.urls) assert.match(new URL(url).searchParams.get('k') || '', /^[A-Za-z0-9_-]{24,}$/, 'room URL carries a random token');
    const bare = await fetch(`${info.origin}/r/${new URL(info.urls[0]).pathname.split('/').pop()}`);
    assert.equal(bare.status, 403, 'room page without the token is refused');
    log(`preview server ${info.origin}, 4 frames joined`);

    const room = (slot) => w.frameLocator(`#preview-grid iframe[data-slot="${slot}"]`);
    await w.locator('.frame-box[data-slot="0"] .role .host').waitFor({ timeout: 10_000 });
    await room('0').locator('#players .chip').nth(3).waitFor({ timeout: 10_000 });
    assert.equal(await room('0').locator('#players .chip').count(), 4, 'host sees 4 players');

    // Host starts the game in the room, then in the game; every dummy sees the play screen.
    // The room pages are cross-origin iframes (separate renderer processes). With the window hidden (tests),
    // synthesized mouse input does not reach them, so nested-frame buttons are clicked through the DOM.
    const press = (loc) => loc.evaluate((b) => b.click());
    await press(room('0').locator('#start'));
    await press(room('0').frameLocator('#frame').locator('#start'));
    for (const slot of ['1', '2', '3']) {
      await room(slot).frameLocator('#frame').locator('#play:not([hidden])').waitFor({ timeout: 15_000 });
    }
    log('host state reached dummies 1-3');

    // Each dummy can be operated independently.
    await press(room('2').frameLocator('#frame').locator('#tap'));
    await press(room('3').frameLocator('#frame').locator('#tap'));
    assert.deepEqual(errors, []);
  } finally {
    await s.close();
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
