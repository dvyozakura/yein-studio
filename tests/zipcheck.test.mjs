import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkZip, extractTo, checkDirectory } from '../server/lib/zipcheck.mjs';
import { checkEntryPath, checkFileName, checkProject, scanSource, RULES_TEXT, LIMITS } from '../shared/submission-rules.mjs';
import { goodZip, zipWith, makeZip, gameFiles } from './fixtures.mjs';

const codes = (r) => r.errors.map((e) => e.code);
const MB = 1024 * 1024;

test('a normal game zip passes and extracts', async () => {
  const r = checkZip(goodZip());
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.game.name, 'テストゲーム');
  assert.deepEqual(r.files.map((f) => f.path).sort(), ['game.json', 'index.html', 'js/main.js']);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-zip-'));
  try {
    const dest = path.join(tmp, 'v1');
    extractTo(r.entries, dest);
    assert.ok(fs.existsSync(path.join(dest, 'js', 'main.js')));
    assert.equal(checkDirectory(dest).ok, true);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('zip with a single top folder is accepted (folder stripped)', () => {
  const files = gameFiles().map((f) => ({ ...f, name: 'my-game/' + f.name }));
  const r = checkZip(makeZip([{ name: 'my-game/', data: '' }, ...files]));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.ok(r.files.some((f) => f.path === 'game.json'));
});

test('zip slip: ../, absolute, drive letter, backslash are rejected', () => {
  const cases = [
    ['../evil.js', 'path_traversal'],
    ['js/../../evil.js', 'path_traversal'],
    ['/etc/evil.js', 'absolute_path'],
    ['C:/Windows/evil.js', 'drive_letter'],
    ['C:\\evil.js', 'backslash'],
    ['js\\evil.js', 'backslash'],
  ];
  for (const [name, code] of cases) {
    const r = checkZip(zipWith([{ name, data: 'x' }]));
    assert.equal(r.ok, false, name);
    assert.ok(codes(r).includes(code), `${name} -> ${codes(r)}`);
  }
});

test('symlink entries are rejected', () => {
  const r = checkZip(zipWith([{ name: 'link.js', data: '/etc/passwd', extAttr: (0o120777 << 16) >>> 0 }]));
  assert.equal(r.ok, false);
  assert.ok(codes(r).includes('symlink'));
});

test('zip bomb: unpacked total over 50MB is stopped', () => {
  const big = Buffer.alloc(Math.floor(9.9 * MB));
  const extra = Array.from({ length: 6 }, (_, i) => ({ name: `a${i}.txt`, data: big, method: 8 }));
  const zip = zipWith(extra);
  assert.ok(zip.length < LIMITS.zipMax, 'compressed is small');
  const r = checkZip(zip);
  assert.equal(r.ok, false);
  assert.ok(codes(r).includes('too_large_unpacked'), codes(r).join());
});

test('zip bomb: an entry lying about its size is cut off while inflating', () => {
  const r = checkZip(zipWith([{ name: 'liar.txt', data: Buffer.alloc(11 * MB), method: 8, usize: 100 }]));
  assert.equal(r.ok, false);
  assert.ok(codes(r).includes('file_too_large'), codes(r).join());
});

test('one file over 10MB is rejected', () => {
  const r = checkZip(zipWith([{ name: 'big.txt', data: Buffer.alloc(10 * MB + 1), method: 8 }]));
  assert.equal(r.ok, false);
  assert.ok(codes(r).includes('file_too_large'));
});

test('more than 500 files is rejected', () => {
  const extra = Array.from({ length: 501 }, (_, i) => ({ name: `f/${i}.txt`, data: 'x', method: 0 }));
  const r = checkZip(zipWith(extra));
  assert.equal(r.ok, false);
  assert.ok(codes(r).includes('too_many_files'));
});

test('forbidden extensions and server.mjs are rejected', () => {
  for (const name of ['server.mjs', 'lib/util.mjs', 'evil.exe', 'run.bat', 'run.cmd', 'x.ps1', 'a.dll', '.htaccess', 'Makefile', 'x.php', 'server.js']) {
    const r = checkZip(zipWith([{ name, data: 'x' }]));
    assert.equal(r.ok, false, name);
    assert.ok(codes(r).some((c) => ['forbidden_ext', 'server_script', 'no_extension'].includes(c)), `${name}: ${codes(r)}`);
  }
  for (const name of ['a.png', 'b.woff2', 'c.md', 'd.svg', 'e.ogg']) {
    assert.equal(checkFileName(name), null, name);
  }
});

test('game.json name and index.html are required', () => {
  let r = checkZip(makeZip([{ name: 'index.html', data: '<script src="/yein-sdk.js"></script>' }]));
  assert.ok(codes(r).includes('missing_game_json'));
  r = checkZip(makeZip([{ name: 'game.json', data: '{"name":"x"}' }]));
  assert.ok(codes(r).includes('missing_index_html'));
  r = checkZip(makeZip([{ name: 'game.json', data: '{"description":"no name"}' }, { name: 'index.html', data: 'x' }]));
  assert.ok(codes(r).includes('game_json_name'));
  r = checkZip(makeZip([{ name: 'game.json', data: '{oops' }, { name: 'index.html', data: 'x' }]));
  assert.ok(codes(r).includes('game_json_invalid'));
});

test('encrypted / non-zip / oversized input is rejected', () => {
  assert.ok(codes(checkZip(Buffer.from('hello world, not a zip at all'))).includes('not_zip'));
  assert.ok(codes(checkZip(Buffer.alloc(LIMITS.zipMax + 1))).includes('zip_too_large'));
});

test('warnings: external URL and missing SDK', () => {
  const r = checkProject([
    { path: 'game.json', size: 20, text: '{"name":"x","description":"d"}' },
    { path: 'index.html', size: 20, text: '<html><script>fetch("https://evil.example/x")</script></html>' },
  ]);
  assert.equal(r.ok, true);
  const w = r.warnings.map((x) => x.code);
  assert.ok(w.includes('no_sdk'));
  assert.ok(w.includes('external_url'));
  assert.deepEqual(scanSource('a.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>'), []);
});

test('warning: alert/confirm/prompt do nothing in the sandboxed game frame (warning only)', () => {
  const codes = (p, t) => scanSource(p, t).map((x) => x.code);
  assert.deepEqual(codes('main.js', 'if (confirm("やめる?")) end();'), ['modal_dialog']);
  assert.deepEqual(codes('index.html', '<script>window.alert("x")</script>'), ['modal_dialog']);
  assert.deepEqual(codes('a.js', 'const n = prompt ("name")'), ['modal_dialog']);
  for (const ok of ['yein.confirm(x)', 'dialog.prompt(1)', 'myalert(1)', 'const confirmed = true;', 'function showAlert(){}']) {
    assert.deepEqual(codes('a.js', ok), [], ok);
  }
  assert.deepEqual(codes('style.css', 'a{} /* alert( */'), [], 'css not scanned');
  const r = checkProject([
    { path: 'game.json', size: 20, text: '{"name":"x","description":"d"}' },
    { path: 'index.html', size: 50, text: '<script src="/yein-sdk.js"></script><script>alert(1)</script>' },
  ]);
  assert.equal(r.ok, true, 'not an error');
  assert.ok(r.warnings.some((x) => x.code === 'modal_dialog' && x.path === 'index.html'));
});

test('path rules unit', () => {
  assert.equal(checkEntryPath('assets/img/a.png'), null);
  assert.equal(checkEntryPath('assets/'), null);
  assert.ok(checkEntryPath('a/./b.png'));
  assert.ok(checkEntryPath('CON.txt'));
  assert.ok(checkEntryPath('a:b.png'));
  assert.ok(checkEntryPath(''));
});

test('re-check of an extracted folder catches files added later', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-zip-'));
  try {
    const dest = path.join(tmp, 'v1');
    extractTo(checkZip(goodZip()).entries, dest);
    fs.writeFileSync(path.join(dest, 'server.mjs'), 'export default 1');
    const r = checkDirectory(dest);
    assert.equal(r.ok, false);
    assert.ok(codes(r).includes('server_script'));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('rules text is the official §6 wording', () => {
  assert.ok(RULES_TEXT.startsWith('yein ゲーム投稿ルール\n'));
  assert.equal(RULES_TEXT.split('\n').length, 8);
});
