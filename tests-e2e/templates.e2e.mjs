// The 3 Studio templates run in the Studio preview server (same code as play-dev) with 2 players
// in headless Chromium, and the host's state reaches the guest.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startStudioServer } from '../server/play/standalone.mjs';
import { createFromTemplate } from '../studio/lib/project.mjs';

export default async function ({ pw, root, log }) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-e2e-tpl-'));
  const browser = await pw.chromium.launch({ headless: true });
  try {
    for (const id of ['tap-battle', 'submit-wait', 'word-wolf']) {
      const dir = path.join(base, id);
      createFromTemplate(id, dir);
      const srv = await startStudioServer({ projectDir: dir, playPublicDir: path.join(root, 'play-public') });
      const ctx = await browser.newContext({ viewport: { width: 375, height: 700 } });
      try {
        const room = srv.newRoom();
        const host = await ctx.newPage();
        const guest = await ctx.newPage();
        const errors = [];
        for (const p of [host, guest]) p.on('pageerror', (e) => errors.push(String(e)));
        await host.goto(room.roomUrl(0, 'ホスト'));
        await host.waitForSelector('#lobby:not([hidden])');
        await guest.goto(room.roomUrl(1, 'ゲスト'));
        await guest.waitForSelector('#lobby:not([hidden])');
        let n = 2;
        if (id === 'word-wolf') { // 3 players minimum (the room enforces minPlayers like production)
          const third = await ctx.newPage();
          third.on('pageerror', (e) => errors.push(String(e)));
          await third.goto(room.roomUrl(2, 'ゲスト2'));
          await third.waitForSelector('#lobby:not([hidden])');
          n = 3;
        }
        await host.waitForFunction((k) => document.querySelectorAll('#players .chip').length === k, n);
        await host.click('#start');
        const hf = host.frameLocator('#frame');
        const gf = guest.frameLocator('#frame');
        if (id === 'tap-battle') {
          await hf.locator('#start').click();
          await gf.locator('#play:not([hidden])').waitFor();
          await gf.locator('#tap').click();
        } else if (id === 'submit-wait') {
          await gf.locator('#pick:not([hidden])').waitFor();
          await gf.locator('#pad button', { hasText: '5' }).first().click();
          await gf.locator('#send').click();
          await hf.locator('#status', { hasText: '1 / 2' }).waitFor();
          await hf.locator('#pad button', { hasText: '7' }).first().click();
          await hf.locator('#send').click();
          await gf.locator('#result:not([hidden])').waitFor();
        } else {
          await hf.locator('#start').click();
          await gf.locator('#talk:not([hidden])').waitFor();
          await gf.locator('#word').filter({ hasNotText: '…' }).waitFor();
          const hw = await hf.locator('#word').textContent();
          const gw = await gf.locator('#word').textContent();
          assert.ok(hw && gw && hw !== '…' && gw !== '…');
        }
        assert.deepEqual(errors, [], `${id}: page errors`);
        log(`${id}: host state reached the guest`);
      } finally {
        await ctx.close();
        await srv.close();
      }
    }
  } finally {
    await browser.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
}
