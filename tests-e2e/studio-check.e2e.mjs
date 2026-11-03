// yein Studio 提出前チェック: each violation is shown with its reason and the 提出 button is disabled;
// a clean project re-enables it. Uses shared/submission-rules.mjs (same rules as the server).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchStudio } from './studio-launch.e2e.mjs';
import { createFromTemplate } from '../studio/lib/project.mjs';

export default async function ({ pw, root, log }) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-studio-check-'));
  const proj = path.join(base, 'check-me');
  createFromTemplate('tap-battle', proj, { id: 'check-me', name: 'チェック' });
  const cleanIndex = fs.readFileSync(path.join(proj, 'index.html'), 'utf8');
  const cleanGame = fs.readFileSync(path.join(proj, 'game.json'), 'utf8');
  const s = await launchStudio(pw, root, { YEIN_STUDIO_OPEN: proj });
  const w = s.win;
  const p = (rel) => path.join(proj, ...rel.split('/'));
  const reset = () => {
    for (const f of fs.readdirSync(proj)) if (!['index.html', 'game.json'].includes(f)) fs.rmSync(p(f), { recursive: true, force: true });
    fs.writeFileSync(p('index.html'), cleanIndex);
    fs.writeFileSync(p('game.json'), cleanGame);
  };
  async function check() {
    await w.evaluate(() => { window.__studio.lastCheck = null; });
    await w.click('#btn-check');
    await w.waitForFunction(() => window.__studio.lastCheck, null, { timeout: 15_000 });
    return w.evaluate(() => ({
      canSubmit: window.__studio.lastCheck.canSubmit,
      items: [...document.querySelectorAll('#check-list li')].map((li) => ({ cls: li.className, code: li.dataset.code, text: li.textContent })),
      submitDisabled: document.querySelector('#btn-submit').disabled,
      summary: document.querySelector('#check-summary').textContent,
    }));
  }
  const cases = [
    { name: 'server.mjs', code: 'server_script', setup: () => fs.writeFileSync(p('server.mjs'), 'export default {}') },
    { name: '実行ファイル (.exe)', code: 'forbidden_ext', setup: () => fs.writeFileSync(p('tool.exe'), 'MZ') },
    { name: 'バッチ (.bat)', code: 'forbidden_ext', setup: () => fs.writeFileSync(p('run.bat'), '@echo off') },
    { name: 'game.json の name なし', code: 'game_json_name', setup: () => fs.writeFileSync(p('game.json'), JSON.stringify({ id: 'check-me' })) },
    { name: 'game.json が壊れている', code: 'game_json_invalid', setup: () => fs.writeFileSync(p('game.json'), '{ name: ') },
    { name: 'game.json なし', code: 'missing_game_json', setup: () => fs.rmSync(p('game.json')) },
    { name: 'index.html なし', code: 'missing_index_html', setup: () => { fs.rmSync(p('index.html')); fs.writeFileSync(p('main.html'), cleanIndex); } },
    { name: '外部 URL への通信', code: 'external_url', block: true, setup: () => fs.writeFileSync(p('index.html'), cleanIndex.replace('</body>', '<script>fetch("https://evil.example.com/x")</script></body>')) },
    { name: 'SDK 未使用', code: 'no_sdk', block: true, setup: () => fs.writeFileSync(p('index.html'), cleanIndex.replace(/<script[^>]*yein-sdk\.js[^>]*><\/script>/, '')) },
    { name: 'zip 10MB 超', code: 'zip_too_large', setup: () => { fs.writeFileSync(p('a.png'), crypto.randomBytes(6 * 1024 * 1024)); fs.writeFileSync(p('b.png'), crypto.randomBytes(6 * 1024 * 1024)); } },
    { name: '1 ファイル 10MB 超', code: 'file_too_large', setup: () => fs.writeFileSync(p('big.png'), crypto.randomBytes(10 * 1024 * 1024 + 1)) },
  ];
  try {
    await w.waitForSelector('body[data-ready="1"]', { timeout: 30_000 });
    await w.waitForFunction(() => window.__studio.project);

    let r = await check();
    assert.equal(r.canSubmit, true, 'template is clean');
    assert.equal(r.submitDisabled, false);
    assert.match(r.summary, /提出できます/);

    for (const c of cases) {
      reset();
      c.setup();
      r = await check();
      const hit = r.items.find((it) => it.code === c.code);
      assert.ok(hit, `${c.name}: ${c.code} is listed (got ${r.items.map((i) => i.code).join(',')})`);
      assert.equal(hit.cls, c.block ? 'block' : 'error', `${c.name}: shown as ${c.block ? '要修正' : 'エラー'}`);
      assert.ok(hit.text.length > 6, `${c.name}: has a reason`);
      assert.equal(r.canSubmit, false, `${c.name}: cannot submit`);
      assert.equal(r.submitDisabled, true, `${c.name}: 提出 button disabled`);
      assert.match(r.summary, /提出できません/);
      log(`${c.name}: ${hit.text.trim().slice(0, 70)}`);
    }

    // Fixed -> check passes and 提出 is enabled again.
    reset();
    r = await check();
    assert.equal(r.canSubmit, true);
    assert.equal(r.submitDisabled, false);
    log('fixed project: 提出 enabled again');
  } finally {
    await s.close();
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
