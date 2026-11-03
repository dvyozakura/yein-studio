// Production games (tap-battle / number-pick / word-wolf), copied to a temp folder, run unchanged in the
// play server code (Studio preview server = same rooms / room page / SDK as play-dev) with 3 players.
// The production folder is only read (copied); nothing is written there.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startStudioServer } from '../server/play/standalone.mjs';

const PROD_GAMES = 'C:\\Users\\izumi shota\\Documents\\yein\\games';

export default async function ({ pw, root, log }) {
  if (!fs.existsSync(PROD_GAMES)) { log('production games folder not found -> skip'); return; }
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-e2e-prod-'));
  const browser = await pw.chromium.launch({ headless: true });
  try {
    for (const id of ['tap-battle', 'number-pick', 'word-wolf']) {
      const dir = path.join(base, id);
      fs.cpSync(path.join(PROD_GAMES, id), dir, { recursive: true });
      const srv = await startStudioServer({ projectDir: dir, playPublicDir: path.join(root, 'play-public') });
      const ctx = await browser.newContext({ viewport: { width: 375, height: 700 } });
      try {
        const room = srv.newRoom();
        const pages = [];
        const errors = [];
        for (let i = 0; i < 3; i++) {
          const p = await ctx.newPage();
          p.on('pageerror', (e) => errors.push(`${i}: ${e}`));
          await p.goto(room.roomUrl(i, ['ホスト', 'ゲストA', 'ゲストB'][i]));
          await p.waitForSelector('#lobby:not([hidden])');
          pages.push(p);
        }
        const [host, g1, g2] = pages;
        await host.waitForFunction(() => document.querySelectorAll('#players .chip').length === 3);
        assert.equal(await g1.isDisabled('#start'), true, 'guest cannot start');
        await host.click('#start');
        const hf = host.frameLocator('#frame');
        const f1 = g1.frameLocator('#frame');
        const f2 = g2.frameLocator('#frame');
        if (id === 'tap-battle') {
          await f1.locator('#s-wait.on #members .item').nth(2).waitFor();
          await hf.locator('#start').click();
          await f1.locator('#s-count.on, #s-play.on').first().waitFor();
          await f2.locator('#s-count.on, #s-play.on').first().waitFor();
        } else if (id === 'number-pick') {
          for (const f of [hf, f1, f2]) await f.locator('#s-pick.on').waitFor();
        } else {
          await hf.locator('#start:not([hidden])').click();
          await f1.locator('#s-word.on').waitFor();
          await f2.locator('#s-word.on').waitFor();
        }
        assert.deepEqual(errors, [], `${id}: page errors`);
        log(`${id}: production game runs unchanged (3 players, state relayed)`);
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
