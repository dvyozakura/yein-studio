// Common API for submitted games (replaces per-game server.mjs, which submissions may not contain).
// Used by play-dev and by yein Studio's built-in server. Entry: /api/common/<path>
//   dict/has       {word}        -> {ok, has}
//   dict/question  {difficulty}  -> {ok, word, reading?}
//   seed           {}            -> {ok, seed}           (the room's shared seed)
//   store/get      {key}         -> {ok, value}          (per-room KV, gone with the room)
//   store/set      {key, value}  -> {ok}                 (64KB per room; value null deletes)
import fs from 'node:fs';

export const STORE_LIMIT = 64 * 1024;
export const KEY_MAX = 100;

/**
 * Open the Yozakura dictionary lazily and detect its layout (table / word column / reading / difficulty).
 * The production schema could not be inspected while writing this (Docs/BLOCKERS.md), so the layout is
 * detected from column names. Override with explicit {table, wordCol, readingCol, difficultyCol}.
 */
export function createDictionary(dictPath, override = {}) {
  let db = null;
  let layout = null;
  let failed = false;

  async function open() {
    if (db || failed) return db;
    try {
      if (!dictPath || !fs.existsSync(dictPath)) { failed = true; return null; }
      const { DatabaseSync } = await import('node:sqlite');
      db = new DatabaseSync(dictPath, { readOnly: true });
      layout = detect(db, override);
      if (!layout) { db.close(); db = null; failed = true; }
    } catch {
      failed = true;
      db = null;
    }
    return db;
  }

  const q = (name) => `"${String(name).replace(/"/g, '""')}"`;

  return {
    async available() { return !!(await open()); },
    get layout() { return layout; },
    async has(word) {
      if (!(await open())) return { ok: false, error: 'no_dictionary' };
      const w = String(word ?? '').normalize('NFKC').trim();
      if (!w || w.length > 50) return { ok: true, has: false };
      const candidates = [...new Set([w, toHiragana(w), toKatakana(w)])];
      const cols = [layout.wordCol, layout.readingCol].filter(Boolean);
      for (const col of cols) {
        const stmt = db.prepare(`SELECT 1 AS x FROM ${q(layout.table)} WHERE ${q(col)} = ? LIMIT 1`);
        for (const c of candidates) if (stmt.get(c)) return { ok: true, has: true };
      }
      return { ok: true, has: false };
    },
    async question(difficulty) {
      if (!(await open())) return { ok: false, error: 'no_dictionary' };
      const cols = [layout.wordCol, layout.readingCol].filter(Boolean).map(q).join(', ');
      let row;
      if (layout.difficultyCol && difficulty !== undefined && difficulty !== null && difficulty !== '') {
        row = db.prepare(`SELECT ${cols} FROM ${q(layout.table)} WHERE ${q(layout.difficultyCol)} = ? ORDER BY random() LIMIT 1`).get(difficulty);
      }
      if (!row) row = db.prepare(`SELECT ${cols} FROM ${q(layout.table)} ORDER BY random() LIMIT 1`).get();
      if (!row) return { ok: false, error: 'empty_dictionary' };
      const out = { ok: true, word: row[layout.wordCol] };
      if (layout.readingCol) out.reading = row[layout.readingCol];
      return out;
    },
    close() { try { db && db.close(); } catch {} db = null; },
  };
}

function detect(db, override) {
  if (override.table && override.wordCol) return { readingCol: null, difficultyCol: null, ...override };
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
  const WORD = ['word', 'surface', 'text', 'headword', 'entry', 'term', 'name', 'kanji'];
  const READING = ['reading', 'yomi', 'kana', 'hiragana', 'pron', 'ruby'];
  const DIFF = ['difficulty', 'level', 'rank', 'grade', 'lv'];
  let best = null;
  for (const t of tables) {
    let cols;
    try { cols = db.prepare(`PRAGMA table_info("${t.replace(/"/g, '""')}")`).all(); } catch { continue; }
    const names = cols.map((c) => c.name);
    const find = (list) => names.find((n) => list.includes(n.toLowerCase())) || names.find((n) => list.some((k) => n.toLowerCase().includes(k)));
    const wordCol = find(WORD) || find(READING);
    if (!wordCol) continue;
    const readingCol = find(READING);
    const score = (/word|dict|entr/i.test(t) ? 2 : 0) + (readingCol ? 1 : 0);
    const cand = { table: t, wordCol, readingCol: readingCol && readingCol !== wordCol ? readingCol : null, difficultyCol: find(DIFF) || null, score };
    if (!best || cand.score > best.score) best = cand;
  }
  if (!best) return null;
  delete best.score;
  return { ...best, ...override };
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
      case 'dict/question': return dict.question(p.difficulty);
      case 'seed': return { ok: true, seed: room.seed };
      case 'store/get': return storeGet(room, p.key);
      case 'store/set': return storeSet(room, p.key, p.value);
      default: return { ok: false, error: 'unknown_api' };
    }
  }
  return { call, dict, close: () => dict.close() };
}
