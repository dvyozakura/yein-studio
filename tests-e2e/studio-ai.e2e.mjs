// yein Studio 「AI用に書き出す」: SKILL.md + every text file of the project goes to the clipboard as one text.
// The user's clipboard is saved before and restored after.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchStudio } from './studio-launch.e2e.mjs';
import { createFromTemplate } from '../studio/lib/project.mjs';

export default async function ({ pw, root, log }) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-studio-ai-'));
  const proj = path.join(base, 'ai-game');
  createFromTemplate('word-wolf', proj, { id: 'ai-game', name: 'AIテスト' });
  fs.mkdirSync(path.join(proj, 'js'));
  fs.writeFileSync(path.join(proj, 'js', 'util.js'), '// util marker 12345\n');
  fs.writeFileSync(path.join(proj, 'icon.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const s = await launchStudio(pw, root, { YEIN_STUDIO_OPEN: proj });
  const saved = await s.app.evaluate(({ clipboard }) => clipboard.readText()).catch(() => '');
  try {
    const w = s.win;
    await w.waitForSelector('body[data-ready="1"]', { timeout: 30_000 });
    await w.waitForFunction(() => !document.querySelector('#btn-ai').disabled);
    await w.click('#btn-ai');
    await w.waitForFunction(() => window.__studio.lastAiExport, null, { timeout: 10_000 });
    const text = await s.app.evaluate(({ clipboard }) => clipboard.readText());
    const skill = fs.readFileSync(path.join(root, 'shared', 'SKILL.md'), 'utf8');
    assert.ok(text.includes(skill.trim().slice(0, 500)), 'SKILL.md is included');
    for (const f of ['game.json', 'index.html', 'js/util.js']) assert.ok(text.includes(`----- ${f} -----`), `${f} included`);
    assert.ok(text.includes('// util marker 12345'));
    assert.ok(text.includes('icon.png'), 'binary listed by name');
    assert.ok(Buffer.byteLength(text) <= 200 * 1024);
    assert.match(await w.locator('#toast').textContent(), /クリップボードにコピーしました/);
    log(`clipboard: ${Math.round(Buffer.byteLength(text) / 1024)}KB, SKILL.md + 3 text files`);
  } finally {
    await s.app.evaluate(({ clipboard }, t) => clipboard.writeText(t), saved).catch(() => {});
    await s.close();
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
