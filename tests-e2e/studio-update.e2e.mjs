// yein Studio 自動アップデートの表示: the bar follows the status events from the main process
// (sent here by hand, as electron-updater only runs in the installed app), and 「再起動して更新」 without a
// downloaded update is refused instead of quitting.
import assert from 'node:assert/strict';
import { launchStudio } from './studio-launch.e2e.mjs';

export default async function ({ pw, root, log }) {
  const s = await launchStudio(pw, root);
  try {
    const w = s.win;
    await w.waitForSelector('body[data-ready="1"]', { timeout: 30_000 });
    assert.equal(await w.isHidden('#update-bar'), true, 'no bar without an update');
    const send = (info) => s.app.evaluate(({ BrowserWindow }, i) => BrowserWindow.getAllWindows()[0].webContents.send('update:status', i), info);

    await send({ state: 'downloading', version: '0.2.0', percent: 42 });
    await w.locator('#update-text', { hasText: '0.2.0 をダウンロードしています… 42%' }).waitFor();
    assert.equal(await w.isHidden('#btn-update'), true);

    await send({ state: 'ready', version: '0.2.0', extra: '<img src=x onerror=alert(1)>' });
    await w.locator('#update-text', { hasText: '新しい版 0.2.0 の準備ができました' }).waitFor();
    assert.equal(await w.isVisible('#btn-update'), true);
    log('update bar: downloading 42% -> ready + 再起動して更新');

    // Not packaged -> no updater in main: the button reports it, the app keeps running.
    await w.click('#btn-update');
    await w.locator('#toast', { hasText: 'インストールできる更新はありません' }).waitFor();
    assert.equal(s.app.windows().length, 1);
    assert.deepEqual(await w.evaluate(() => window.__studio.update), { state: 'ready', version: '0.2.0', percent: 0 }, 'only plain fields reach the page');
    log('install refused when there is no downloaded update');
  } finally {
    await s.close();
  }
}
