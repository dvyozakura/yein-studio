// yein Studio (Electron) launches via Playwright's _electron, shows its window title, and keeps the
// renderer locked down (contextIsolation / sandbox / no Node / no new windows / no navigation away).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

export async function launchStudio(pw, root, env = {}) {
  const studioDir = path.join(root, 'studio');
  const electronPath = createRequire(path.join(studioDir, 'package.json'))('electron');
  if (typeof electronPath !== 'string' || !fs.existsSync(electronPath)) throw new Error('electron binary missing (node studio/node_modules/electron/install.js)');
  const userData = env.YEIN_STUDIO_USERDATA || fs.mkdtempSync(path.join(os.tmpdir(), 'yein-studio-ud-'));
  const app = await pw._electron.launch({
    executablePath: electronPath,
    args: [studioDir],
    env: { ...process.env, YEIN_STUDIO_USERDATA: userData, YEIN_STUDIO_NO_UPDATE: '1', YEIN_STUDIO_HIDDEN: '1', ...env },
    timeout: 60_000,
  });
  const win = await app.firstWindow();
  return {
    app, win, userData,
    async close() {
      await app.close().catch(() => {});
      fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

export default async function ({ pw, root, log }) {
  const s = await launchStudio(pw, root);
  try {
    await s.win.waitForLoadState('domcontentloaded');
    const title = await s.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
    assert.match(title, /yein Studio/);
    log(`window title: ${title}`);

    const prefs = await s.app.evaluate(({ BrowserWindow }) => {
      const p = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
      return { contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration, sandbox: p.sandbox };
    });
    assert.deepEqual(prefs, { contextIsolation: true, nodeIntegration: false, sandbox: true });

    // (window.require, if present, is Monaco's AMD loader — not Node's require)
    const page = await s.win.evaluate(() => ({
      nodeRequire: typeof window.require === 'function' && typeof window.require.config !== 'function',
      process: typeof window.process, buffer: typeof window.Buffer, module: typeof window.module, studio: typeof window.studio,
      opened: window.open('https://example.com/') === null,
    }));
    assert.deepEqual(page, { nodeRequire: false, process: 'undefined', buffer: 'undefined', module: 'undefined', studio: 'object', opened: true });
    const before = s.win.url();
    await s.win.evaluate(() => { location.href = 'https://example.com/'; }).catch(() => {});
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(s.win.url(), before, 'navigation away from the bundled page is blocked');
    assert.equal(s.app.windows().length, 1, 'no new windows');
    log('renderer is sandboxed; window.open and navigation are blocked');
  } finally {
    await s.close();
  }
}
