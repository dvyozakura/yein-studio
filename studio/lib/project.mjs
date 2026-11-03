// Project folder operations (main process). All paths are relative to the project root and checked.
import fs from 'node:fs';
import path from 'node:path';
import { TEMPLATES_DIR } from './paths.mjs';

const SKIP_DIRS = new Set(['node_modules', '.git', '.vscode', 'dist']);
const TEXT_EXT = new Set(['html', 'js', 'css', 'json', 'svg', 'txt', 'md']);
const MAX_ENTRIES = 3000;
export const MAX_EDIT_BYTES = 2 * 1024 * 1024;

export const TEMPLATES = [
  { id: 'tap-battle', name: '連打バトル型', description: '制限時間内にたくさん押した人の勝ち。state でカウントとタイマーを配る基本形' },
  { id: 'submit-wait', name: '提出待ち型', description: '全員が数字を出すまで待って、まとめて公開。action と締め切り判定の基本形' },
  { id: 'word-wolf', name: 'ワードウルフ型', description: 'お題を一人ずつに配り(to)、話し合って投票。個別配布 + 投票の基本形' },
];

/** Resolve a project-relative path; throws if it escapes the root or is malformed. */
export function resolveIn(root, rel) {
  if (typeof rel !== 'string' || !rel || rel.length > 300) throw new Error('bad path');
  const norm = rel.replace(/\\/g, '/');
  const segs = norm.split('/');
  if (norm.startsWith('/') || /^[a-zA-Z]:/.test(norm) || segs.some((s) => s === '' || s === '.' || s === '..')) throw new Error('bad path');
  const full = path.resolve(root, ...segs);
  const r = path.resolve(root);
  if (!full.startsWith(r + path.sep)) throw new Error('bad path');
  return full;
}

export function extOf(p) {
  const b = p.split('/').pop();
  const i = b.lastIndexOf('.');
  return i > 0 ? b.slice(i + 1).toLowerCase() : '';
}

/** List files (forward-slash relative paths), folders first. */
export function listTree(root) {
  const out = [];
  const walk = (abs, rel, depth) => {
    if (depth > 12 || out.length > MAX_ENTRIES) return;
    let entries;
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        out.push({ path: r, dir: true });
        walk(path.join(abs, e.name), r, depth + 1);
      } else if (e.isFile()) {
        const size = fs.statSync(path.join(abs, e.name)).size;
        out.push({ path: r, dir: false, size, text: TEXT_EXT.has(extOf(r)) });
      }
    }
  };
  walk(root, '', 0);
  return out;
}

export function readText(root, rel) {
  const f = resolveIn(root, rel);
  const st = fs.statSync(f);
  if (st.size > MAX_EDIT_BYTES) throw new Error('ファイルが大きすぎて開けません(2MB まで)');
  return fs.readFileSync(f, 'utf8');
}

export function writeText(root, rel, content) {
  const f = resolveIn(root, rel);
  if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_EDIT_BYTES) throw new Error('内容が大きすぎます');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content, 'utf8');
  return true;
}

export function createFile(root, rel, content = '') {
  const f = resolveIn(root, rel);
  if (fs.existsSync(f)) throw new Error('同じ名前のファイルがあります');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content, { encoding: 'utf8', flag: 'wx' });
  return true;
}

export function deleteFile(root, rel) {
  const f = resolveIn(root, rel);
  const st = fs.lstatSync(f);
  if (!st.isFile()) throw new Error('ファイルだけ削除できます');
  fs.unlinkSync(f);
  return true;
}

/** Rename / move a file inside the project. Both paths are checked; the destination must not exist. */
export function renameFile(root, from, to) {
  const src = resolveIn(root, from);
  const dest = resolveIn(root, to);
  const st = fs.lstatSync(src);
  if (!st.isFile()) throw new Error('ファイルだけ名前を変えられます');
  if (src.toLowerCase() !== dest.toLowerCase() && fs.existsSync(dest)) throw new Error('同じ名前のファイルがあります');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(src, dest);
  return true;
}

/** Copy a template into `dest` (must be empty or not exist). Sets game.json name/id. */
export function createFromTemplate(templateId, dest, { name, id } = {}) {
  if (!TEMPLATES.some((t) => t.id === templateId)) throw new Error('unknown template');
  if (fs.existsSync(dest) && fs.readdirSync(dest).length) throw new Error('空のフォルダを選んでください');
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(path.join(TEMPLATES_DIR, templateId), dest, { recursive: true });
  const gj = path.join(dest, 'game.json');
  const game = JSON.parse(fs.readFileSync(gj, 'utf8'));
  if (name) game.name = String(name).slice(0, 60);
  if (id && /^[a-z0-9-]{2,40}$/.test(id)) game.id = id;
  fs.writeFileSync(gj, JSON.stringify(game, null, 2) + '\n', 'utf8');
  return dest;
}

/** Files for checks / zipping: [{path, size, data:Buffer, text?}] (skips junk folders). */
export function collectFiles(root, { maxTotal = 60 * 1024 * 1024 } = {}) {
  const files = [];
  let total = 0;
  for (const e of listTree(root)) {
    if (e.dir) continue;
    const abs = resolveIn(root, e.path);
    total += e.size;
    if (total > maxTotal) throw new Error('プロジェクトが大きすぎます');
    const data = fs.readFileSync(abs);
    files.push({ path: e.path, size: data.length, data, text: e.text ? data.toString('utf8') : undefined });
  }
  return files;
}
