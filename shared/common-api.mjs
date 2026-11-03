// Common API for submitted games (replaces per-game server.mjs, which submissions may not contain).
// Used by play-dev and by yein Studio's built-in server. Entry: /api/common/<path>
//   dict/has       {word}                     -> {ok, has, surface}
//   dict/question  {difficulty, used?, prev?} -> {ok, length, position, char, candidates, answer}
//   dict/check     {word, length, position, char, used?} -> {ok, word, surface} | {ok:false, error}
//   dict/info      {}                         -> {ok, words, difficulties}
//   seed           {}            -> {ok, seed}           (the room's shared seed)
//   store/get      {key}         -> {ok, value}          (per-room KV, gone with the room)
//   store/set      {key, value}  -> {ok}                 (64KB per room; value null deletes)
import fs from 'node:fs';

export const STORE_LIMIT = 64 * 1024;
export const KEY_MAX = 100;

// ---- 辞書(夜桜の dictionary.sqlite)----
// 本番 games/yozakura/server.mjs と同じテーブル構造を読む:
//   words(reading, surface, length)                      読み(ひらがな)→ 表記
//   prompts(length, position, char, answer, candidates)  お題(position 文字目(0 始まり)が char の length 文字の言葉)
//   metadata(key, value)                                 key='words' に語数
export const DIFFICULTIES = Object.freeze({ EASY: [3, 6], NORMAL: [5, 8], HARD: [6, 10], EXTRA: [6, 13], MISERABLE: [7, 15], ENDGAME: [15, 15] });
export const MIN_ANSWERS = 30;

export function normalizeWord(v) {
  return toHiragana(String(v ?? '').normalize('NFKC').trim());
}
const parseUsed = (u) => new Set((Array.isArray(u) ? u : String(u ?? '').split(',')).map((w) => normalizeWord(w)).filter(Boolean).slice(0, 2000));

/** 夜桜の辞書を必要になったときに読み取り専用で開く。無ければ各関数が {ok:false, error:'no_dictionary'} を返す。 */
export function createDictionary(dictPath, { minAnswers = MIN_ANSWERS } = {}) {
  let db = null, lookupStmt = null, exampleStmt = null, pools = null, wordCount = 0, failed = false;

  async function open() {
    if (db || failed) return db;
    try {
      if (!dictPath || !fs.existsSync(dictPath)) { failed = true; return null; }
      const { DatabaseSync } = await import('node:sqlite');
      db = new DatabaseSync(dictPath, { readOnly: true });
      wordCount = Number(db.prepare("SELECT value FROM metadata WHERE key='words'").get()?.value || 0);
      lookupStmt = db.prepare('SELECT surface FROM words WHERE reading=?');
      exampleStmt = db.prepare('SELECT reading FROM words WHERE length=? AND substr(reading,?,1)=? LIMIT 200');
      const prompts = db.prepare('SELECT length,position,char,answer,candidates FROM prompts WHERE candidates>=?').all(minAnswers);
      pools = Object.fromEntries(Object.entries(DIFFICULTIES).map(([k, [min, max]]) => [k, prompts.filter((q) => q.length >= min && q.length <= max)]));
    } catch {
      try { db && db.close(); } catch {}
      db = null; failed = true;
    }
    return db;
  }
  const lookup = (reading) => (lookupStmt ? lookupStmt.get(reading) : null);
  const NO = { ok: false, error: 'no_dictionary' };

  return {
    async available() { return !!(await open()); },
    async info() {
      if (!(await open())) return NO;
      return { ok: true, words: wordCount, difficulties: DIFFICULTIES, minAnswers };
    },
    /** その言葉(読み)が辞書にあるか。カタカナはひらがなに直して調べる。 */
    async has(word) {
      if (!(await open())) return NO;
      const w = normalizeWord(word);
      if (!/^[ぁ-ゖー]{1,100}$/u.test(w)) return { ok: true, has: false, word: w };
      const row = lookup(w);
      return row ? { ok: true, has: true, word: w, surface: row.surface || null } : { ok: true, has: false, word: w };
    },
    /** お題を 1 つ。used(使用済みの読み)を除いても minAnswers 語以上残るものだけ。prev="len:pos:char" と同じものは避ける。 */
    async question(difficulty, { used, prev } = {}) {
      if (!(await open())) return NO;
      const pool = pools[String(difficulty || '').toUpperCase()] || pools.NORMAL;
      if (!pool?.length) return { ok: false, error: 'no_question' };
      const u = parseUsed(used);
      const eligible = pool.filter((q) => {
        let n = q.candidates;
        for (const w of u) if (w.length === q.length && w[q.position] === q.char) n--;
        return n >= minAnswers;
      });
      if (!eligible.length) return { ok: false, error: 'no_question' };
      let q = eligible[Math.floor(Math.random() * eligible.length)];
      if (prev && eligible.length > 1 && `${q.length}:${q.position}:${q.char}` === String(prev)) q = eligible[(eligible.indexOf(q) + 1) % eligible.length];
      let answer = q.answer && !u.has(q.answer) && lookup(q.answer) ? q.answer : null;
      if (!answer) for (const row of exampleStmt.all(q.length, q.position + 1, q.char)) if (!u.has(row.reading)) { answer = row.reading; break; }
      return { ok: true, length: q.length, position: q.position, char: q.char, candidates: q.candidates, answer: answer || q.answer || null };
    },
    /** 夜桜の /check と同じ判定。 */
    async check({ word, length, position, char, used } = {}) {
      if (!(await open())) return NO;
      const w = normalizeWord(word);
      if (!/^[ぁ-ゖー]{1,100}$/u.test(w)) return { ok: false, error: 'ひらがなで入力してください。' };
      if (w.length !== Number(length) || w[Number(position)] !== String(char ?? '')) return { ok: false, error: '文字数か、ヒントの位置が違います。' };
      const row = lookup(w);
      if (!row) return { ok: false, error: '辞書に見つかりませんでした。' };
      if (parseUsed(used).has(w)) return { ok: false, error: 'その単語は、この対戦ですでに使われています。' };
      return { ok: true, word: w, surface: row.surface || null };
    },
    close() { try { db && db.close(); } catch {} db = null; },
  };
}

export function toHiragana(s) {
  return String(s).replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}
export function toKatakana(s) {
  return String(s).replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

/** Per-room KV with a byte budget. `room.kv` (Map) and `room.kvBytes` live on the room object. */
export function storeGet(room, key) {
  const k = String(key ?? '');
  if (!k || k.length > KEY_MAX) return { ok: false, error: 'bad_key' };
  if (!room.kv) room.kv = new Map();
  return { ok: true, value: room.kv.has(k) ? JSON.parse(room.kv.get(k)) : null };
}

export function storeSet(room, key, value) {
  const k = String(key ?? '');
  if (!k || k.length > KEY_MAX) return { ok: false, error: 'bad_key' };
  if (!room.kv) { room.kv = new Map(); room.kvBytes = 0; }
  const old = room.kv.get(k);
  const oldBytes = old === undefined ? 0 : Buffer.byteLength(k) + Buffer.byteLength(old);
  if (value === null || value === undefined) {
    if (old !== undefined) { room.kv.delete(k); room.kvBytes -= oldBytes; }
    return { ok: true };
  }
  let json;
  try { json = JSON.stringify(value); } catch { return { ok: false, error: 'bad_value' }; }
  if (json === undefined) return { ok: false, error: 'bad_value' };
  const newBytes = Buffer.byteLength(k) + Buffer.byteLength(json);
  if ((room.kvBytes || 0) - oldBytes + newBytes > STORE_LIMIT) return { ok: false, error: 'store_full', limit: STORE_LIMIT };
  room.kv.set(k, json);
  room.kvBytes = (room.kvBytes || 0) - oldBytes + newBytes;
  return { ok: true };
}

/**
 * Create the request dispatcher.
 * @param {{dictPath?:string}} opts
 * @returns {{call(path:string, params:object, room:object): Promise<object>, dict:object}}
 */
export function createCommonApi({ dictPath } = {}) {
  const dict = createDictionary(dictPath);
  async function call(path, params, room) {
    const p = params && typeof params === 'object' ? params : {};
    switch (path) {
      case 'dict/has': return dict.has(p.word);
      case 'dict/question': return dict.question(p.difficulty, { used: p.used, prev: p.prev });
      case 'dict/check': return dict.check(p);
      case 'dict/info': return dict.info();
      case 'seed': return { ok: true, seed: room.seed };
      case 'store/get': return storeGet(room, p.key);
      case 'store/set': return storeSet(room, p.key, p.value);
      default: return { ok: false, error: 'unknown_api' };
    }
  }
  return { call, dict, close: () => dict.close() };
}
