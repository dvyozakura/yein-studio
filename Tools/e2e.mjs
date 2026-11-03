// node Tools/e2e.mjs [--studio]
// Headless Playwright (Chromium) tests. Uses studio/node_modules/playwright when present;
// if Playwright or its browser is missing, prints "未インストール" and exits 0.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const studio = process.argv.includes('--studio');

function loadPlaywright() {
  for (const base of [path.join(root, 'studio', 'package.json'), path.join(root, 'package.json')]) {
    try { return createRequire(base)('playwright'); } catch {}
  }
  return null;
}

const pw = loadPlaywright();
if (!pw) {
  console.log('e2e: Playwright 未インストール (studio/node_modules に playwright がありません) -> skip');
  process.exit(0);
}
if (!studio) {
  let exe = '';
  try { exe = pw.chromium.executablePath(); } catch {}
  if (!exe || !fs.existsSync(exe)) {
    console.log('e2e: Chromium 未インストール (cd studio && npx playwright install chromium) -> skip');
    process.exit(0);
  }
}

const dir = path.join(root, 'tests-e2e');
const files = fs.readdirSync(dir).filter((f) => (studio ? /^studio-.*\.e2e\.mjs$/ : /^(?!studio-).*\.e2e\.mjs$/).test(f)).sort();
let failed = 0;
for (const f of files) {
  const mod = await import(pathToFileURL(path.join(dir, f)).href);
  try {
    await mod.default({ pw, root, log: (m) => console.log(`  ${m}`) });
    console.log(`ok   ${f}`);
  } catch (e) {
    failed++;
    console.error(`FAIL ${f}\n${e?.stack || e}`);
  }
}
console.log(`e2e${studio ? ' --studio' : ''}: ${files.length - failed}/${files.length} passed`);
process.exit(failed ? 1 : 0);
