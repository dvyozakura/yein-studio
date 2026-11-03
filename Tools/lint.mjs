// node Tools/lint.mjs : node --check on every .mjs/.js, JSON.parse on every .json.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['node_modules', '.git', 'dist', 'data', 'submissions', 'previews', 'backups', 'Logs', 'releases', 'test-results', 'app-shared']);
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(mjs|js|cjs|json)$/.test(e.name)) files.push(p);
  }
})(root);

let bad = 0;
for (const f of files) {
  const rel = path.relative(root, f);
  if (f.endsWith('.json')) {
    try { JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch (e) { bad++; console.error(`JSON  ${rel}: ${e.message}`); }
    continue;
  }
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { bad++; console.error(`CHECK ${rel}\n${r.stderr}`); }
}
console.log(`lint: ${files.length} files, ${bad} problem(s)`);
process.exit(bad ? 1 : 0);
