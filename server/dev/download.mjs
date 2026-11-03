// /download: yein Studio installer, version, release notes. /download/update/: electron-updater feed.
// Files come from releases/ (latest.json + the .exe). Nothing there -> "準備中".
import fs from 'node:fs';
import path from 'node:path';
import { makeRouter } from '../lib/router.mjs';
import { sendHtml, sendText, serveFile, sendJson } from '../lib/http.mjs';
import { DEV_CSP } from './pages.mjs';

const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,120}\.(exe|blockmap)$/;
export const SMARTSCREEN_NOTE = 'このインストーラーは署名していないため、Windows の「WindowsによってPCが保護されました」が出ることがあります。「詳細情報」→「実行」で進めてください。';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function readRelease(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'latest.json'), 'utf8'));
    if (!j || typeof j.version !== 'string' || typeof j.file !== 'string' || !FILE_RE.test(j.file)) return null;
    const exe = path.join(dir, j.file);
    if (!fs.existsSync(exe)) return null;
    return { ...j, size: fs.statSync(exe).size };
  } catch {
    return null;
  }
}

/** electron-updater "generic" provider feed. */
export function latestYml(rel) {
  const date = rel.date || new Date().toISOString();
  return [
    `version: ${rel.version}`,
    'files:',
    `  - url: ${rel.file}`,
    `    sha512: ${rel.sha512}`,
    `    size: ${rel.size}`,
    `path: ${rel.file}`,
    `sha512: ${rel.sha512}`,
    `releaseDate: '${date}'`,
    '',
  ].join('\n');
}

export function setup(ctx) {
  const { cfg } = ctx;
  const r = makeRouter();

  const page = (body) => `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>yein Studio ダウンロード — yein dev</title><link rel="stylesheet" href="/style.css"></head>
<body><header class="top"><a class="logo" href="/">yein <span>dev</span></a><nav><a href="/">トップ</a><a href="/submit.html">投稿</a></nav></header>
<main><h1>yein Studio</h1>
<p>yein 用のゲームを作るための Windows アプリです。テンプレートから作り始めて、1 画面で複数人のプレビュー、スマホでの一時公開、提出までできます。</p>
${body}
</main></body></html>`;

  r.get('/download', async (req, res) => {
    const rel = readRelease(cfg.releasesDir);
    const headers = { 'Content-Security-Policy': DEV_CSP, 'X-Frame-Options': 'DENY' };
    if (!rel) {
      return sendHtml(res, 200, page('<div class="card"><h2>準備中</h2><p>インストーラーはまだ公開していません。もう少しお待ちください。</p></div>'), headers);
    }
    const history = Array.isArray(rel.history) ? rel.history : [];
    const notes = (n) => (Array.isArray(n) ? n : String(n || '').split('\n')).filter(Boolean).map((x) => `<li>${esc(x)}</li>`).join('');
    const body = `
<div class="card">
  <h2>最新版 ${esc(rel.version)}</h2>
  ${rel.date ? `<p class="muted">${esc(String(rel.date).slice(0, 10))}</p>` : ''}
  <p><a class="btn" href="/download/${encodeURIComponent(rel.file)}" download>インストーラーをダウンロード(${(rel.size / 1024 / 1024).toFixed(1)}MB)</a></p>
  <p class="muted">Windows 10 / 11(64bit)</p>
  <p class="msg" style="color:var(--warn)">${esc(SMARTSCREEN_NOTE)}</p>
  ${rel.sha512 ? `<details><summary>SHA-512</summary><pre>${esc(rel.sha512)}</pre></details>` : ''}
  <h3>更新内容</h3><ul class="list">${notes(rel.notes)}</ul>
</div>
${history.length ? `<div class="card"><h2>更新履歴</h2>${history.map((h) => `<h3>${esc(h.version)} ${h.date ? `<span class="muted">${esc(String(h.date).slice(0, 10))}</span>` : ''}</h3><ul class="list">${notes(h.notes)}</ul>`).join('')}</div>` : ''}
<p class="muted">インストール後は自動でアップデートを確認します(dev.yein.jp からのみ)。</p>`;
    sendHtml(res, 200, page(body), headers);
  });

  const serveRelease = (req, res, name) => {
    if (!FILE_RE.test(name)) return sendJson(res, 404, { ok: false, error: 'not_found' });
    const file = path.join(cfg.releasesDir, name);
    if (!serveFile(req, res, file, { 'Content-Disposition': `attachment; filename="${name.replace(/"/g, '')}"`, 'Cache-Control': 'no-cache' })) {
      sendJson(res, 404, { ok: false, error: 'not_found' });
    }
  };

  r.get('/download/update/latest.yml', async (req, res) => {
    const file = path.join(cfg.releasesDir, 'latest.yml');
    if (fs.existsSync(file)) {
      if (serveFile(req, res, file, { 'Content-Type': 'text/yaml; charset=utf-8', 'Cache-Control': 'no-cache' })) return;
    }
    const rel = readRelease(cfg.releasesDir);
    if (!rel || !rel.sha512) return sendJson(res, 404, { ok: false, error: 'not_found' });
    sendText(res, 200, latestYml(rel), { 'Content-Type': 'text/yaml; charset=utf-8', 'Cache-Control': 'no-cache' });
  });
  r.get('/download/update/:file', async (req, res, u) => serveRelease(req, res, u.params.file));
  r.get('/download/:file', async (req, res, u) => serveRelease(req, res, u.params.file));

  ctx.devRoutes.push(r.handle);
}
