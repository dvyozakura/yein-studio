// yein Studio editor: Monaco loads from local node_modules, the SDK types give `Yein` completions,
// and a file created + edited + saved (Ctrl+S) in the UI is written to disk.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchStudio } from './studio-launch.e2e.mjs';

export default async function ({ pw, root, log }) {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-studio-proj-'));
  fs.writeFileSync(path.join(proj, 'game.json'), JSON.stringify({ name: 'テスト', minPlayers: 2, maxPlayers: 8 }, null, 2));
  fs.writeFileSync(path.join(proj, 'index.html'), '<!doctype html><script src="/yein-sdk.js"></script>\n');
  const s = await launchStudio(pw, root, { YEIN_STUDIO_OPEN: proj });
  const errors = [];
  s.win.on('pageerror', (e) => errors.push(e.message));
  try {
    const w = s.win;
    await w.waitForSelector('body[data-ready="1"]', { timeout: 30_000 });
    assert.equal(await w.evaluate(() => window.__studio.editor.kind), 'monaco', 'Monaco loaded (not the textarea fallback)');
    await w.waitForFunction(() => window.__studio.file === 'index.html', null, { timeout: 10_000 });
    const treeText = await w.locator('#tree').innerText();
    assert.match(treeText, /game\.json/);
    assert.match(treeText, /index\.html/);
    log('Monaco loaded; project tree shows game.json / index.html');

    // New file in a subfolder via the dialog.
    await w.click('#btn-newfile');
    await w.fill('#nf-path', 'js/main.js');
    await w.click('#nf-create');
    await w.waitForFunction(() => window.__studio.file === 'js/main.js', null, { timeout: 10_000 });
    assert.ok(fs.existsSync(path.join(proj, 'js', 'main.js')), 'file created on disk');
    assert.match(await w.locator('#tree').innerText(), /main\.js/);

    // Type into Monaco and save with Ctrl+S.
    await w.click('#editor .view-lines');
    await w.keyboard.type('const x = 42;');
    await w.waitForFunction(() => window.__studio.dirty === true);
    await w.keyboard.press('Control+s');
    await w.waitForFunction(() => window.__studio.dirty === false, null, { timeout: 10_000 });
    assert.equal(fs.readFileSync(path.join(proj, 'js', 'main.js'), 'utf8'), 'const x = 42;');
    log('created js/main.js, typed, Ctrl+S -> written to disk');

    // Edit an existing file through the save button.
    await w.click('#tree li[data-path="index.html"]');
    await w.waitForFunction(() => window.__studio.file === 'index.html');
    await w.evaluate(() => { const ed = window.__studio.editor.instance; ed.setValue(ed.getValue() + '<p>hi</p>\n'); });
    await w.click('#btn-save');
    await w.waitForFunction(() => window.__studio.dirty === false);
    assert.match(fs.readFileSync(path.join(proj, 'index.html'), 'utf8'), /<p>hi<\/p>/);
    log('edited index.html, 保存 button -> written to disk');

    // Rename (move) a file; unsaved edits are saved first and kept.
    await w.click('#tree li[data-path="js/main.js"]');
    await w.waitForFunction(() => window.__studio.file === 'js/main.js');
    await w.evaluate(() => { const ed = window.__studio.editor.instance; ed.setValue(ed.getValue() + '\n// renamed'); });
    await w.click('#btn-renfile');
    await w.fill('#rf-path', 'lib/game.js');
    await w.click('#rf-go');
    await w.waitForFunction(() => window.__studio.file === 'lib/game.js' && document.querySelector('#tree li[data-path="lib/game.js"]'), null, { timeout: 10_000 });
    assert.ok(!fs.existsSync(path.join(proj, 'js', 'main.js')), 'old path gone');
    assert.equal(fs.readFileSync(path.join(proj, 'lib', 'game.js'), 'utf8'), 'const x = 42;\n// renamed');
    assert.equal(await w.locator('#current-file').textContent(), 'lib/game.js');
    // renaming onto an existing file is refused
    await w.click('#btn-renfile');
    await w.fill('#rf-path', 'index.html');
    await w.click('#rf-go');
    await w.locator('#toast', { hasText: '同じ名前' }).waitFor();
    await w.keyboard.press('Escape');
    assert.ok(fs.existsSync(path.join(proj, 'lib', 'game.js')));
    log('renamed js/main.js -> lib/game.js (edits kept); clash refused');

    // Delete a file (with confirmation).
    await w.click('#btn-delfile');
    await w.click('#df-go');
    await w.waitForFunction(() => window.__studio.file === null && !document.querySelector('#tree li[data-path="lib/game.js"]'));
    assert.ok(!fs.existsSync(path.join(proj, 'lib', 'game.js')), 'file deleted on disk');
    assert.ok(fs.existsSync(path.join(proj, 'index.html')));
    assert.equal(await w.locator('#btn-delfile').isDisabled(), true);
    log('deleted lib/game.js via 🗑 + confirm');

    // SDK types: `Yein.` completes connect, `yein.` completes the room API.
    const libs = await w.evaluate(() => {
      const m = window.__studio.editor.monaco;
      const ts = (m.languages && m.languages.typescript) || m.typescript;
      return Object.keys(ts.javascriptDefaults.getExtraLibs());
    });
    assert.ok(libs.includes('file:///yein-sdk.d.ts'), 'yein-sdk.d.ts registered as extra lib');
    const names = await w.evaluate(async () => {
      const m = window.__studio.editor.monaco;
      const ts = (m.languages && m.languages.typescript) || m.typescript;
      const src = 'const yein = Yein.connect();\nYein.';
      const model = m.editor.createModel(src, 'javascript', m.Uri.parse('file:///probe.js'));
      try {
        const getWorker = await ts.getJavaScriptWorker();
        const client = await getWorker(model.uri);
        const r = await client.getCompletionsAtPosition(model.uri.toString(), src.length);
        return (r?.entries || []).map((e) => e.name);
      } finally { model.dispose(); }
    });
    assert.ok(names.includes('connect'), `Yein.connect completion (got: ${names.slice(0, 20).join(',')})`);
    log(`Yein. completions: ${names.slice(0, 8).join(', ')}`);
    assert.deepEqual(errors, []);
  } finally {
    await s.close();
    fs.rmSync(proj, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
