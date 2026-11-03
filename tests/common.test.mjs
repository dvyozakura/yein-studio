import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startTestApp } from './helpers.mjs';
import { joinRoom } from './wsclient.mjs';
import { createDictionary, storeSet, storeGet, STORE_LIMIT } from '../shared/common-api.mjs';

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

test('dictionary: layout detection on a synthetic dictionary', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-dict-'));
  const file = path.join(tmp, 'dict.sqlite');
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE words (id INTEGER PRIMARY KEY, word TEXT, reading TEXT, difficulty INTEGER); INSERT INTO words(word, reading, difficulty) VALUES ('林檎','りんご',1),('ゴリラ','ごりら',1),('喇叭','らっぱ',3);");
  db.close();
  const d = createDictionary(file);
  try {
    assert.equal(await d.available(), true);
    assert.deepEqual(d.layout, { table: 'words', wordCol: 'word', readingCol: 'reading', difficultyCol: 'difficulty' });
    assert.deepEqual(await d.has('りんご'), { ok: true, has: true });
    assert.deepEqual(await d.has('リンゴ'), { ok: true, has: true }, 'katakana matches hiragana reading');
    assert.deepEqual(await d.has('林檎'), { ok: true, has: true });
    assert.deepEqual(await d.has('みかん'), { ok: true, has: false });
    const q = await d.question(3);
    assert.equal(q.word, '喇叭');
    assert.equal(q.reading, 'らっぱ');
  } finally {
    d.close();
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
    assert.equal(await d.available(), true, 'layout detected: ' + JSON.stringify(d.layout));
    const q = await d.question(1);
    assert.equal(q.ok, true);
    assert.equal((await d.has(q.reading || q.word)).has, true);
  } finally { d.close(); }
});
