// The packaged app (studio/dist/win-unpacked, built by `npm run dist --prefix studio`) starts, loads Monaco and
// the shared code from app.asar, and its built-in preview server works. Skipped when no build exists.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFromTemplate } from '../studio/lib/project.mjs';

export default async function ({ pw, root, log }) {
  const exe = path.join(root, 'studio', 'dist', 'win-unpacked', 'yein Studio.exe');
  if (!fs.existsSync(exe)) { log('skip: no packaged build (npm run dist --prefix studio)'); return; }
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-studio-pkg-'));
  const proj = path.join(base, 'pkg-test');
  createFromTemplate('tap-battle', proj, { id: 'pkg-test', name: 'パッケージ' });
  const userData = path.join(base, 'ud');
  const app = await pw._electron.launch({
    executablePath: exe,
    env: { ...process.env, YEIN_STUDIO_USERDATA: userData, YEIN_STUDIO_NO_UPDATE: '1', YEIN_STUDIO_HIDDEN: '1', YEIN_STUDIO_OPEN: proj },
    timeout: 60_000,
  });
  try {
    const w = await app.firstWindow();
    const errors = [];
    w.on('pageerror', (e) => errors.push(e.message));
    await w.waitForSelector('body[data-ready="1"]', { timeout: 30_000 });
    const info = await app.evaluate(({ app: a }) => ({ packaged: a.isPackaged, version: a.getVersion(), path: a.getAppPath() }));
    assert.equal(info.packaged, true);
    assert.match(info.path, /app\.asar$/);
    assert.equal(await w.evaluate(() => window.__studio.editor.kind), 'monaco', 'Monaco loads from app.asar');
    await w.selectOption('#players', '2');
    await w.click('#btn-preview');
    await w.waitForFunction(() => window.__studio.frames.length === 2 && window.__studio.frames.every((f) => f.joined), null, { timeout: 30_000 });
    const room = (slot) => w.frameLocator(`#preview-grid iframe[data-slot="${slot}"]`);
    await room('0').locator('#start:not([disabled])').waitFor({ timeout: 10_000 });
    await room('0').locator('#start').evaluate((b) => b.click());
    await room('0').frameLocator('#frame').locator('#start').evaluate((b) => b.click());
    await room('1').frameLocator('#frame').locator('#play:not([hidden])').waitFor({ timeout: 15_000 });
    await w.click('#btn-check');
    await w.locator('#check-summary .ok-text').waitFor({ timeout: 10_000 });
    assert.deepEqual(errors, []);
    log(`packaged v${info.version}: Monaco, preview (2 players), check OK`);
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
