// yein Studio 新規作成: each of the 3 templates is created through the UI, passes 提出前チェック,
// and in the side-by-side preview (3 players) the host's state reaches the dummies.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchStudio } from './studio-launch.e2e.mjs';

export default async function ({ pw, root, log }) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-studio-new-'));
  const s = await launchStudio(pw, root, { YEIN_STUDIO_PICK_DIR: parent });
  const errors = [];
  s.win.on('pageerror', (e) => errors.push(e.message));
  // Nested cross-origin frames: click through the DOM (see DECISIONS: hidden window).
  const press = (loc) => loc.evaluate((b) => b.click());
  try {
    const w = s.win;
    await w.waitForSelector('body[data-ready="1"]', { timeout: 30_000 });
    for (const tpl of ['tap-battle', 'submit-wait', 'word-wolf']) {
      const id = `t-${tpl}`;
      await w.click('#btn-new');
      await w.check(`input[name=tpl][value="${tpl}"]`);
      await w.fill('#np-id', id);
      await w.fill('#np-name', `テンプレ ${tpl}`);
      await w.click('#np-create');
      await w.waitForFunction((n) => window.__studio.project && window.__studio.project.name === n && window.__studio.file === 'index.html', id, { timeout: 15_000 });
      const gj = JSON.parse(fs.readFileSync(path.join(parent, id, 'game.json'), 'utf8'));
      assert.equal(gj.id, id);
      assert.equal(gj.name, `テンプレ ${tpl}`);

      await w.click('#btn-check');
      await w.locator('#check-summary .ok-text').waitFor({ timeout: 10_000 });
      assert.equal(await w.locator('#check-list li.error, #check-list li.block').count(), 0, `${tpl}: no blocking problems`);

      await w.selectOption('#players', '3');
      await w.click('#btn-preview');
      await w.waitForFunction(() => window.__studio.frames.length === 3 && window.__studio.frames.every((f) => f.joined), null, { timeout: 30_000 });
      const room = (slot) => w.frameLocator(`#preview-grid iframe[data-slot="${slot}"]`);
      await room('0').locator('#players .chip').nth(2).waitFor({ timeout: 10_000 });
      await room('0').locator('#start:not([disabled])').waitFor({ timeout: 10_000 });
      await press(room('0').locator('#start'));
      const game = (slot) => room(slot).frameLocator('#frame');
      if (tpl === 'tap-battle') {
        await press(game('0').locator('#start'));
        for (const sl of ['1', '2']) await game(sl).locator('#play:not([hidden])').waitFor({ timeout: 15_000 });
      } else if (tpl === 'submit-wait') {
        for (const sl of ['1', '2']) await game(sl).locator('#pick:not([hidden])').waitFor({ timeout: 15_000 });
      } else {
        await press(game('0').locator('#start'));
        for (const sl of ['1', '2']) await game(sl).locator('#word').filter({ hasNotText: '…' }).waitFor({ timeout: 15_000 });
      }
      log(`${tpl}: created from template, check OK, host state reached 2 dummies`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await s.close();
    fs.rmSync(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
