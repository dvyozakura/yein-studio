// 提出前チェック: shared/submission-rules.mjs (same rules as the server) + zip size.
// In Studio warnings (external URL, missing SDK) also block submission.
import { importShared } from './paths.mjs';
import { collectFiles } from './project.mjs';

export async function buildZip(root) {
  const { makeZip } = await importShared('server/lib/zipwrite.mjs');
  const files = collectFiles(root).filter((f) => !isJunk(f.path));
  return makeZip(files.map((f) => ({ name: f.path, data: f.data })));
}

function isJunk(p) {
  const base = p.split('/').pop();
  return p.startsWith('__MACOSX/') || base === '.DS_Store' || base === 'Thumbs.db' || base === 'desktop.ini';
}

/**
 * @returns {Promise<{ok:boolean, canSubmit:boolean, canPreview:boolean, errors:object[], warnings:object[], zipSize:number, game:object|null}>}
 */
export async function runCheck(root) {
  const rules = await importShared('shared/submission-rules.mjs');
  let files;
  try {
    files = collectFiles(root).filter((f) => !isJunk(f.path));
  } catch (e) {
    return { ok: false, canSubmit: false, canPreview: false, errors: [{ code: 'too_large', message: e.message }], warnings: [], zipSize: 0, game: null };
  }
  const res = rules.checkProject(files.map((f) => ({ path: f.path, size: f.size, text: f.text })));
  const errors = [...res.errors];
  let zipSize = 0;
  if (!errors.some((e) => e.code === 'too_large_unpacked')) {
    const { makeZip } = await importShared('server/lib/zipwrite.mjs');
    zipSize = makeZip(files.map((f) => ({ name: f.path, data: f.data }))).length;
    if (zipSize > rules.LIMITS.zipMax) errors.push({ code: 'zip_too_large', message: `zip にすると ${(zipSize / 1024 / 1024).toFixed(1)}MB です(10MB まで)` });
  }
  const gameId = res.game && typeof res.game.id === 'string' ? res.game.id : '';
  const warnings = [...res.warnings];
  if (!gameId) warnings.push({ code: 'no_game_id', message: 'game.json に id(英小文字・数字・ハイフン)を入れると、提出時の入力を省けます', path: 'game.json' });
  // Blocking in Studio: every error + external URL + missing SDK.
  const blocking = warnings.filter((w) => w.code === 'external_url' || w.code === 'no_sdk');
  return {
    ok: errors.length === 0 && blocking.length === 0,
    canSubmit: errors.length === 0 && blocking.length === 0,
    canPreview: errors.length === 0,
    errors,
    warnings,
    blocking,
    zipSize,
    game: res.game,
    gameId,
  };
}
