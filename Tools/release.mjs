// node Tools/release.mjs [--no-build] [--notes "変更1|変更2"] [--out <dir>]
// Build the yein Studio installer (studio: npm run dist), then copy it into releases/ and update
// releases/latest.json (version, file, sha512, notes, date, history) and releases/latest.yml (electron-updater feed).
// dev.yein.jp serves these at /download and /download/update/. Nothing is uploaded anywhere.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function sha512File(file) {
  return crypto.createHash('sha512').update(fs.readFileSync(file)).digest('base64');
}

/**
 * Copy a built installer from distDir into outDir and update latest.json / latest.yml.
 * @returns {{version:string, file:string, sha512:string, size:number}}
 */
export async function publishRelease({ distDir, outDir, version, notes = [], now = () => new Date() }) {
  const file = `yein-Studio-Setup-${version}.exe`;
  const exe = path.join(distDir, file);
  if (!fs.existsSync(exe)) throw new Error(`インストーラーがありません: ${exe}`);
  fs.mkdirSync(outDir, { recursive: true });
  fs.copyFileSync(exe, path.join(outDir, file));
  if (fs.existsSync(exe + '.blockmap')) fs.copyFileSync(exe + '.blockmap', path.join(outDir, file + '.blockmap'));
  const sha512 = sha512File(path.join(outDir, file));

  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(path.join(outDir, 'latest.json'), 'utf8')); } catch {}
  const history = Array.isArray(prev?.history) ? prev.history.filter((h) => h.version !== version) : [];
  if (prev && prev.version && prev.version !== version) history.unshift({ version: prev.version, date: prev.date, notes: prev.notes || [] });
  const date = now().toISOString();
  const latest = { version, file, sha512, date, notes, history: history.slice(0, 30) };
  fs.writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(latest, null, 2) + '\n');

  const { latestYml } = await import(pathToFileURL(path.join(root, 'server', 'dev', 'download.mjs')).href);
  const size = fs.statSync(path.join(outDir, file)).size;
  fs.writeFileSync(path.join(outDir, 'latest.yml'), latestYml({ version, file, sha512, size, date }));
  return { version, file, sha512, size };
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const studio = path.join(root, 'studio');
  const version = JSON.parse(fs.readFileSync(path.join(studio, 'package.json'), 'utf8')).version;
  if (!process.argv.includes('--no-build')) {
    console.log('building: npm run dist (studio)');
    const r = spawnSync('npm', ['run', 'dist'], { cwd: studio, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) { console.error('build failed'); process.exit(1); }
  }
  const notes = (arg('--notes') || '').split('|').map((s) => s.trim()).filter(Boolean);
  const out = path.resolve(arg('--out') || path.join(root, 'releases'));
  const rel = await publishRelease({ distDir: path.join(studio, 'dist'), outDir: out, version, notes });
  console.log(`release ${rel.version}: ${path.join(out, rel.file)} (${(rel.size / 1024 / 1024).toFixed(1)}MB)`);
  console.log(`sha512 ${rel.sha512}`);
  console.log('updated latest.json / latest.yml');
}
