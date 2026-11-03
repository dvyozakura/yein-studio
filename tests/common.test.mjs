import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startTestApp } from './helpers.mjs';
import { joinRoom } from './wsclient.mjs';
import { createDictionary, storeSet, storeGet, STORE_LIMIT, DIFFICULTIES } from '../shared/common-api.mjs';

function makeRoom(t) {
  return t.app.ctx.play.rooms.createRoom({ kind: 'debug', game: { name: 'x', url: '/g/v/x/index.html' } });
}

function api(t, code, token, p, body) {
  return fetch(`${t.play}/api/common/${p}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-room-code': code, 'x-player-token': token || '' },
    body: JSON.stringify(body || {}),
  }).then(async (r) => ({ status: r.status, json: await r.json() }));
}

test('common API requires a room member token', async () => {
  const t = await startTestApp();
  try {
    const room = makeRoom(t);
    const a = await joinRoom(t.play, room.code, { name: 'A' });
    assert.equal((await api(t, room.code, '', 'seed')).status, 403);
    assert.equal((await api(t, room.code, a.id, 'seed')).status, 403, 'public id is not a credential');
    assert.equal((await api(t, 'NOPE00', a.token, 'seed')).status, 403);
    const ok = await api(t, room.code, a.token, 'seed');
    assert.equal(ok.status, 200);
    a.ws.close();
  } finally { await t.close(); }
});

test('seed: every player of a room gets the same seed (= the room seed)', async () => {
  const t = await startTestApp();
  try {
    const room = makeRoom(t);
    const a = await joinRoom(t.play, room.code, { name: 'A' });
    const b = await joinRoom(t.play, room.code, { name: 'B' });
    const sa = await api(t, room.code, a.token, 'seed');
    const sb = await api(t, room.code, b.token, 'seed');
    assert.equal(sa.json.seed, sb.json.seed);
    assert.equal(sa.json.seed, a.room.seed);
    // GET form works too
    const g = await (await fetch(`${t.play}/api/common/seed`, { headers: { 'x-room-code': room.code, 'x-player-token': a.token } })).json();
    assert.equal(g.seed, sa.json.seed);
    a.ws.close(); b.ws.close();
  } finally { await t.close(); }
});

test('store: per-room KV shared by players, 64KB limit, gone with the room', async () => {
  const t = await startTestApp();
  try {
    const room = makeRoom(t);
    const other = makeRoom(t);
    const a = await joinRoom(t.play, room.code, { name: 'A' });
    const b = await joinRoom(t.play, room.code, { name: 'B' });
    const c = await joinRoom(t.play, other.code, { name: 'C' });
    assert.deepEqual((await api(t, room.code, a.token, 'store/set', { key: 'score', value: { a: 1 } })).json, { ok: true });
    assert.deepEqual((await api(t, room.code, b.token, 'store/get', { key: 'score' })).json, { ok: true, value: { a: 1 } });
    assert.deepEqual((await api(t, other.code, c.token, 'store/get', { key: 'score' })).json, { ok: true, value: null }, 'rooms are isolated');
    const big = await api(t, room.code, a.token, 'store/set', { key: 'big', value: 'x'.repeat(STORE_LIMIT) });
    assert.equal(big.json.ok, false);
    assert.equal(big.json.error, 'store_full');
    // fill up with smaller values
    let i = 0;
    for (;; i++) {
      const r = await api(t, room.code, a.token, 'store/set', { key: 'k' + i, value: 'y'.repeat(8000) });
      if (!r.json.ok) { assert.equal(r.json.error, 'store_full'); break; }
      assert.ok(i < 20);
    }
    assert.ok(i >= 6 && i <= 8, `filled ${i} x 8KB`);
    // deleting frees space
    await api(t, room.code, a.token, 'store/set', { key: 'k0', value: null });
    assert.equal((await api(t, room.code, a.token, 'store/set', { key: 'again', value: 'y'.repeat(7000) })).json.ok, true);
    // room deleted -> data gone and API refuses
    t.app.ctx.play.rooms.deleteRoom(room.code);
    assert.equal((await api(t, room.code, a.token, 'store/get', { key: 'score' })).status, 403);
    for (const x of [a, b, c]) x.ws.close();
  } finally { await t.close(); }
});

test('store unit: overwrite accounting', () => {
  const room = {};
  assert.equal(storeSet(room, 'a', 'x'.repeat(1000)).ok, true);
  const before = room.kvBytes;
  assert.equal(storeSet(room, 'a', 'x'.repeat(10)).ok, true);
  assert.ok(room.kvBytes < before);
  assert.equal(storeGet(room, 'a').value, 'x'.repeat(10));
  assert.equal(storeSet(room, '', 1).ok, false);
  assert.equal(storeSet(room, 'k'.repeat(101), 1).ok, false);
});

// Same tables as production games/yozakura (words / prompts / metadata), with a tiny synthetic content.
function makeYozakuraDict(file) {
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE words (reading TEXT PRIMARY KEY, surface TEXT, length INTEGER);
    CREATE TABLE prompts (length INTEGER, position INTEGER, char TEXT, answer TEXT, candidates INTEGER);
    CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT);`);
  const ins = db.prepare('INSERT INTO words VALUES (?,?,?)');
  for (const [r, s] of [['りんご', '林檎'], ['ごりら', 'ゴリラ'], ['らっぱ', '喇叭'], ['さくら', '桜'], ['さかな', '魚']]) ins.run(r, s, r.length);
  // "3 letters, index 0 is さ": 40 candidates (more than MIN_ANSWERS); another prompt with too few candidates
  db.prepare('INSERT INTO prompts VALUES (?,?,?,?,?)').run(3, 0, 'さ', 'さくら', 40);
  db.prepare('INSERT INTO prompts VALUES (?,?,?,?,?)').run(3, 2, 'ぱ', 'らっぱ', 3);
  db.prepare("INSERT INTO metadata VALUES ('words', '5')").run();
  db.close();
}

test('dictionary: production Yozakura schema (has / question / check / info)', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-dict-'));
  const file = path.join(tmp, 'dictionary.sqlite');
  makeYozakuraDict(file);
  const d = createDictionary(file);
  try {
    assert.equal(await d.available(), true);
    assert.deepEqual(await d.info(), { ok: true, words: 5, difficulties: DIFFICULTIES, minAnswers: 30 });
    assert.deepEqual(await d.has('りんご'), { ok: true, has: true, word: 'りんご', surface: '林檎' });
    assert.equal((await d.has('リンゴ')).has, true, 'katakana is normalized to hiragana');
    assert.equal((await d.has('ﾘﾝｺﾞ')).has, true, 'half-width katakana too');
    assert.equal((await d.has('みかん')).has, false);
    assert.equal((await d.has('林檎')).has, false, 'lookup is by reading');
    const q = await d.question('EASY');
    assert.deepEqual(q, { ok: true, length: 3, position: 0, char: 'さ', candidates: 40, answer: 'さくら' });
    // the example answer skips used words
    assert.equal((await d.question('EASY', { used: 'さくら' })).answer, 'さかな');
    assert.equal((await d.question('ENDGAME')).ok, false, 'no 15-letter prompts');
    assert.deepEqual(await d.check({ word: 'さかな', length: 3, position: 0, char: 'さ' }), { ok: true, word: 'さかな', surface: '魚' });
    assert.equal((await d.check({ word: 'さかな', length: 3, position: 0, char: 'さ', used: ['さかな'] })).ok, false);
    assert.equal((await d.check({ word: 'りんご', length: 3, position: 0, char: 'さ' })).ok, false);
    assert.equal((await d.check({ word: 'さめ', length: 3, position: 0, char: 'さ' })).ok, false);
  } finally {
    d.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('dictionary through /api/common (play-dev) with YOZAKURA_DICT pointing at a temp file', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-dict-'));
  const file = path.join(tmp, 'dictionary.sqlite');
  makeYozakuraDict(file);
  const t = await startTestApp({ dictPath: file });
  try {
    const room = makeRoom(t);
    const a = await joinRoom(t.play, room.code, { name: 'A' });
    assert.equal((await api(t, room.code, a.token, 'dict/has', { word: 'ゴリラ' })).json.has, true);
    assert.equal((await api(t, room.code, a.token, 'dict/question', { difficulty: 'EASY' })).json.char, 'さ');
    assert.equal((await api(t, room.code, a.token, 'dict/check', { word: 'さくら', length: 3, position: 0, char: 'さ' })).json.ok, true);
    a.ws.close();
  } finally {
    await t.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('dictionary missing -> {ok:false}', async () => {
  const d = createDictionary(path.join(os.tmpdir(), 'definitely-missing-yein-dict.sqlite'));
  assert.deepEqual(await d.has('x'), { ok: false, error: 'no_dictionary' });
  assert.deepEqual(await d.question(1), { ok: false, error: 'no_dictionary' });
});

const REAL_DICT = process.env.YOZAKURA_DICT || 'C:\\Users\\izumi shota\\source\\yein\\data\\dictionary.sqlite';
test('real Yozakura dictionary (skipped when absent)', { skip: !fs.existsSync(REAL_DICT) && 'dictionary.sqlite not found' }, async () => {
  const d = createDictionary(REAL_DICT);
  try {
    assert.equal(await d.available(), true);
    assert.ok((await d.info()).words > 1000);
    const q = await d.question('NORMAL');
    assert.equal(q.ok, true, JSON.stringify(q));
    assert.equal((await d.has(q.answer)).has, true);
    assert.equal((await d.check({ word: q.answer, length: q.length, position: q.position, char: q.char })).ok, true);
  } finally { d.close(); }
});
