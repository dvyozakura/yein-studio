// Submission rules shared by the dev server and yein Studio.
// Pure functions only (no Node APIs) so the Studio renderer can import this file too.

export const MB = 1024 * 1024;

export const LIMITS = Object.freeze({
  zipMax: 10 * MB, // compressed upload
  totalMax: 50 * MB, // sum of unpacked files
  filesMax: 500,
  fileMax: 10 * MB,
  pathMax: 200,
  depthMax: 10,
  dailySubmissions: 20, // per user per rolling 24h
  storagePerUser: 300 * MB, // sum of unpacked size of all kept versions
  previewsPerUser: 3,
  previewHours: 24,
});

export const ALLOWED_EXT = Object.freeze([
  'html', 'js', 'css', 'json', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg',
  'mp3', 'ogg', 'wav', 'woff2', 'woff', 'ttf', 'txt', 'md',
]);

export const TEXT_EXT = Object.freeze(['html', 'js', 'css', 'json', 'svg', 'txt', 'md']);

export const GAME_ID_RE = /^[a-z0-9-]{2,40}$/;

const RESERVED_WIN = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;

export const RULES_TEXT = `yein ゲーム投稿ルール
投稿されたゲームは、管理者が確認したうえで yein.jp に掲載するかどうかを決めます。
1. 自分で作ったもの、または使ってよいと許可されている素材だけを使ってください。他人のキャラクター・音楽・画像・フォントを無断で使わないでください
2. 性的な表現、過度な暴力、差別や特定の人への攻撃を含むものは掲載しません
3. 個人情報を集めたり、外部のサイトへ勝手に通信したり、広告や追跡を入れたりしないでください
4. 遊ぶ人の端末や yein に害を与えるプログラムを入れないでください
5. 1投稿 10MB まで。ゲームの著作権は作者に残ります。投稿すると、yein で公開・表示するために必要な範囲(縮小・説明文の調整など)の利用を許可したことになります
6. 管理者は理由を示さずに掲載を見送ったり、掲載後に取り下げたりすることがあります。作者からの取り下げ依頼にも応じます`;

export const RULES_SHORT = '自作または許可を得た素材のみ、成人向け・差別・個人情報の収集・有害なプログラムは禁止。掲載は管理者が判断します。';

export function issue(code, message, path) {
  return path ? { code, message, path } : { code, message };
}

export function extOf(p) {
  const base = p.split('/').pop();
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i + 1).toLowerCase() : '';
}

/** Junk files that are silently skipped (macOS / Windows metadata). */
export function isIgnoredPath(p) {
  const segs = p.split('/');
  const base = segs[segs.length - 1];
  return segs[0] === '__MACOSX' || base === '.DS_Store' || base === 'Thumbs.db' || base === 'desktop.ini';
}

/**
 * Validate one archive entry name (forward-slash path relative to the game root).
 * Returns an issue or null. Directory names may end with '/'.
 */
export function checkEntryPath(name) {
  if (typeof name !== 'string' || name === '') return issue('bad_path', '空のファイル名があります', String(name));
  if (name.includes('\\')) return issue('backslash', 'パスにバックスラッシュ(\\)は使えません', name);
  if (name.startsWith('/')) return issue('absolute_path', '絶対パスは使えません', name);
  if (/^[a-zA-Z]:/.test(name) || name.includes(':')) return issue('drive_letter', 'ドライブ文字やコロン(:)を含むパスは使えません', name);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) return issue('bad_path', '制御文字を含むファイル名は使えません', name);
  if (name.length > LIMITS.pathMax) return issue('path_too_long', `パスが長すぎます(${LIMITS.pathMax} 文字まで)`, name);
  const trimmed = name.endsWith('/') ? name.slice(0, -1) : name;
  const segs = trimmed.split('/');
  if (segs.length > LIMITS.depthMax) return issue('path_too_deep', 'フォルダが深すぎます', name);
  for (const s of segs) {
    if (s === '..') return issue('path_traversal', '「..」を含むパスは使えません', name);
    if (s === '' || s === '.') return issue('bad_path', '不正なパスです', name);
    if (/[<>"|?*]/.test(s) || /[. ]$/.test(s) || RESERVED_WIN.test(s)) return issue('bad_path', 'Windows で使えないファイル名です', name);
  }
  return null;
}

/** Extension / name rules for a file (not a directory). */
export function checkFileName(p) {
  const base = p.split('/').pop().toLowerCase();
  if (base === 'server.mjs' || base === 'server.js') return issue('server_script', 'server.mjs / server.js は投稿できません(共通APIを使ってください)', p);
  const ext = extOf(p);
  if (!ext) return issue('no_extension', '拡張子のないファイルは投稿できません', p);
  if (ext === 'mjs') return issue('forbidden_ext', '.mjs ファイルは投稿できません', p);
  if (!ALLOWED_EXT.includes(ext)) return issue('forbidden_ext', `.${ext} ファイルは投稿できません(使える形式: ${ALLOWED_EXT.join(', ')})`, p);
  return null;
}

/** Parse and validate game.json text. */
export function checkGameJson(text) {
  const errors = [];
  const warnings = [];
  let game = null;
  try {
    game = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch {
    errors.push(issue('game_json_invalid', 'game.json が JSON として読めません', 'game.json'));
    return { errors, warnings, game: null };
  }
  if (!game || typeof game !== 'object' || Array.isArray(game)) {
    errors.push(issue('game_json_invalid', 'game.json はオブジェクト({ ... })にしてください', 'game.json'));
    return { errors, warnings, game: null };
  }
  if (typeof game.name !== 'string' || !game.name.trim()) errors.push(issue('game_json_name', 'game.json に name(ゲーム名)が必要です', 'game.json'));
  else if (game.name.length > 60) errors.push(issue('game_json_name', 'name は 60 文字までです', 'game.json'));
  if (game.id !== undefined && (typeof game.id !== 'string' || !GAME_ID_RE.test(game.id))) {
    errors.push(issue('bad_game_id', 'game.json の id は英小文字・数字・ハイフンで 2〜40 文字です', 'game.json'));
  }
  if (game.entry !== undefined && (typeof game.entry !== 'string' || checkEntryPath(game.entry) || extOf(game.entry) !== 'html')) {
    errors.push(issue('game_json_entry', 'game.json の entry は .html ファイルのパスにしてください', 'game.json'));
  }
  for (const k of ['minPlayers', 'maxPlayers', 'minutes']) {
    if (game[k] !== undefined && !(Number.isInteger(game[k]) && game[k] >= 1 && game[k] <= 99)) {
      warnings.push(issue('game_json_number', `game.json の ${k} は 1〜99 の整数にしてください`, 'game.json'));
    }
  }
  if (Number.isInteger(game.minPlayers) && Number.isInteger(game.maxPlayers) && game.minPlayers > game.maxPlayers) {
    warnings.push(issue('game_json_number', 'minPlayers が maxPlayers より大きいです', 'game.json'));
  }
  if (game.description !== undefined && typeof game.description !== 'string') warnings.push(issue('game_json_description', 'description は文字列にしてください', 'game.json'));
  if (!game.description) warnings.push(issue('game_json_description', 'description(1行説明)があるとロビーで分かりやすくなります', 'game.json'));
  return { errors, warnings, game };
}

/**
 * Whole-archive checks on the final file list.
 * @param {{path:string,size:number}[]} files
 */
export function checkFileList(files) {
  const errors = [];
  if (files.length > LIMITS.filesMax) errors.push(issue('too_many_files', `ファイル数が多すぎます(${LIMITS.filesMax} まで)`));
  let total = 0;
  const seen = new Set();
  for (const f of files) {
    total += f.size;
    if (f.size > LIMITS.fileMax) errors.push(issue('file_too_large', `1 ファイル ${LIMITS.fileMax / MB}MB までです`, f.path));
    const key = f.path.toLowerCase();
    if (seen.has(key)) errors.push(issue('duplicate', '同じ名前のファイルが重複しています(大文字小文字の違いも不可)', f.path));
    seen.add(key);
  }
  if (total > LIMITS.totalMax) errors.push(issue('too_large_unpacked', `展開後の合計が ${LIMITS.totalMax / MB}MB を超えています`));
  const names = new Set(files.map((f) => f.path));
  if (!names.has('game.json')) errors.push(issue('missing_game_json', 'game.json が(zip のいちばん上に)必要です'));
  if (!names.has('index.html')) errors.push(issue('missing_index_html', 'index.html が(zip のいちばん上に)必要です'));
  return { errors, total };
}

const EXTERNAL_PATTERNS = [
  { re: /\bfetch\s*\(\s*[`'"]\s*(https?:)?\/\//i, what: 'fetch で外部 URL' },
  { re: /new\s+WebSocket\s*\(\s*[`'"]\s*wss?:\/\//i, what: 'WebSocket で外部' },
  { re: /\bXMLHttpRequest\b/, what: 'XMLHttpRequest' },
  { re: /navigator\.sendBeacon/, what: 'sendBeacon' },
  { re: /<(script|link|img|iframe|audio|video|source)\b[^>]*\b(src|href)\s*=\s*["']?\s*(https?:)?\/\//i, what: '外部 URL の読み込み' },
  { re: /@import\s+(url\()?\s*["']?(https?:)?\/\//i, what: 'CSS で外部 URL の読み込み' },
  { re: /url\(\s*["']?(https?:)?\/\//i, what: 'CSS url() で外部 URL' },
  { re: /\bhttps?:\/\/[a-z0-9.-]+/i, what: '外部 URL の文字列' },
];

/**
 * Text scan of a source file. Returns warnings (not errors) about possible external network access.
 */
export function scanSource(path, text) {
  const warnings = [];
  const ext = extOf(path);
  if (!['html', 'js', 'css', 'svg'].includes(ext)) return warnings;
  // XML namespace URIs (http://www.w3.org/2000/svg ...) are not network access.
  const s = String(text).replace(/https?:\/\/www\.w3\.org\/[^\s"'<>)]*/g, '');
  for (const p of EXTERNAL_PATTERNS) {
    const m = s.match(p.re);
    if (!m) continue;
    warnings.push(issue('external_url', `外部への通信の可能性: ${p.what}(${m[0].slice(0, 60)})`, path));
    break;
  }
  // The game iframe is sandbox="allow-scripts" only: alert / confirm / prompt do nothing there.
  if (ext === 'html' || ext === 'js') {
    const d = s.match(/(?<![\w$.])(?:window\.)?(alert|confirm|prompt)\s*\(/);
    if (d) warnings.push(issue('modal_dialog', `${d[1]}() はゲームの画面では使えません(何も表示されません)。画面の中にボタンやメッセージを作ってください`, path));
  }
  return warnings;
}

export function usesSdk(htmlText) {
  return /<script\b[^>]*\bsrc\s*=\s*["']?\/yein-sdk\.js/i.test(String(htmlText));
}

/**
 * Full check over a set of files with contents (used by Studio and by the server after unzip).
 * @param {{path:string,size:number,text?:string}[]} files  text given for text files
 */
export function checkProject(files) {
  const errors = [];
  const warnings = [];
  const list = [];
  for (const f of files) {
    const pe = checkEntryPath(f.path);
    if (pe) { errors.push(pe); continue; }
    const fe = checkFileName(f.path);
    if (fe) { errors.push(fe); continue; }
    list.push(f);
  }
  const fl = checkFileList(list);
  errors.push(...fl.errors);
  let game = null;
  const gj = list.find((f) => f.path === 'game.json');
  if (gj && gj.text !== undefined) {
    const g = checkGameJson(gj.text);
    errors.push(...g.errors);
    warnings.push(...g.warnings);
    game = g.game;
  }
  const entry = game && typeof game.entry === 'string' ? game.entry : 'index.html';
  if (game && game.entry && !list.some((f) => f.path === entry)) errors.push(issue('game_json_entry', `entry のファイル ${entry} がありません`, 'game.json'));
  const entryFile = list.find((f) => f.path === entry);
  if (entryFile && entryFile.text !== undefined && !usesSdk(entryFile.text)) {
    warnings.push(issue('no_sdk', `${entry} が /yein-sdk.js を読み込んでいません(<script src="/yein-sdk.js"></script>)`, entry));
  }
  for (const f of list) {
    if (f.text !== undefined) warnings.push(...scanSource(f.path, f.text));
  }
  return { ok: errors.length === 0, errors, warnings, game, totalSize: fl.total, files: list.map((f) => ({ path: f.path, size: f.size })) };
}
