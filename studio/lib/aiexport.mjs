// 「AI用の説明を書き出す」: SKILL.md + the project's text files in one text (max 200KB).
import fs from 'node:fs';
import { sharedPath } from './paths.mjs';
import { listTree, resolveIn } from './project.mjs';

export const AI_LIMIT = 200 * 1024;

export function buildAiText(root, { limit = AI_LIMIT } = {}) {
  let skill = '';
  try { skill = fs.readFileSync(sharedPath('shared/SKILL.md'), 'utf8'); } catch { skill = '(SKILL.md が見つかりません)'; }
  const head = [
    '# yein ゲーム制作の依頼用資料',
    '以下は yein(部屋を作ってみんなのスマホで同じゲームを遊ぶポータル)用ゲームの作り方と、今作っているゲームのファイル一式です。',
    'このルールに沿って、ファイル一式を直したり作ったりしてください。投稿ゲームでは server.mjs は使えません(共通API yein.api を使う)。',
    '',
    '=== SKILL.md ===',
    skill.trim(),
    '',
    '=== 現在のファイル一式 ===',
  ].join('\n');
  let out = head + '\n';
  const included = [];
  const skipped = [];
  const binaries = [];
  for (const e of listTree(root)) {
    if (e.dir) continue;
    if (!e.text) { binaries.push(`${e.path} (${e.size} bytes)`); continue; }
    const body = fs.readFileSync(resolveIn(root, e.path), 'utf8');
    const block = `\n----- ${e.path} -----\n${body}${body.endsWith('\n') ? '' : '\n'}`;
    if (Buffer.byteLength(out + block) > limit - 2048) { skipped.push(e.path); continue; }
    out += block;
    included.push(e.path);
  }
  if (binaries.length) out += `\n----- 画像・音などのファイル(中身は省略) -----\n${binaries.join('\n')}\n`;
  if (skipped.length) out += `\n----- 大きすぎて省略したファイル -----\n${skipped.join('\n')}\n`;
  return { text: out, included, skipped, binaries, bytes: Buffer.byteLength(out) };
}
