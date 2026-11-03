// Copy the shared server/play code that Studio embeds into studio/app-shared/ (needed for packaging).
// In development Studio imports straight from the repository (see lib/paths.mjs), so this is only for builds.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const studio = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(studio, '..');
const out = path.join(studio, 'app-shared');

const items = [
  ['server/lib/http.mjs'],
  ['server/lib/crypto.mjs'],
  ['server/lib/wsmini.js'],
  ['server/lib/zipwrite.mjs'],
  ['server/play/rooms.mjs'],
  ['server/play/standalone.mjs'],
  ['server/play/public-files.mjs'],
  ['shared', true],
  ['play-public', true],
];

fs.rmSync(out, { recursive: true, force: true });
for (const [rel, isDir] of items) {
  const src = path.join(repo, rel);
  const dest = path.join(out, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (isDir) fs.cpSync(src, dest, { recursive: true });
  else fs.copyFileSync(src, dest);
}
// ESM marker so .js files (wsmini.js) load as modules inside the packaged app
fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify({ type: 'module' }) + '\n');
console.log(`synced shared code -> ${path.relative(repo, out)}`);
