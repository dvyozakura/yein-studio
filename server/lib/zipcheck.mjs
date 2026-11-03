// Safe zip reading/validation with Node built-ins only (zlib.inflateRawSync + own central directory parser).
// Sizes and counts are enforced *while* inflating: each entry is inflated with maxOutputLength so a
// zip bomb aborts as soon as it exceeds the remaining budget.
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { renameRetry } from './fsutil.mjs';
import {
  LIMITS, TEXT_EXT, checkEntryPath, checkFileName, isIgnoredPath, checkProject, extOf, issue,
} from '../../shared/submission-rules.mjs';

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;
const SIG_LOC = 0x04034b50;

function findEocd(buf) {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  return -1;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
let sjis = null;
try { sjis = new TextDecoder('shift_jis', { fatal: true }); } catch {}

function decodeName(b, flags) {
  try {
    if (flags & 0x800) return utf8.decode(b);
    if (b.every((x) => x < 0x80)) return b.toString('latin1');
    try { return utf8.decode(b); } catch {}
    if (sjis) return sjis.decode(b); // Windows Explorer zips (Japanese names, no UTF-8 flag)
  } catch {}
  return null;
}

/**
 * Read and validate a zip in memory. Nothing is written to disk.
 * @returns {{ok:boolean, errors:object[], warnings:object[], game:object|null, files:{path,size}[], totalSize:number, entries:{name:string,data:Buffer}[]}}
 */
export function checkZip(buf) {
  const errors = [];
  const fail = (code, message, p) => {
    errors.push(issue(code, message, p));
    return { ok: false, errors, warnings: [], game: null, files: [], totalSize: 0, entries: [] };
  };
  if (!Buffer.isBuffer(buf) || buf.length < 22) return fail('not_zip', 'zip ファイルとして読めません');
  if (buf.length > LIMITS.zipMax) return fail('zip_too_large', `zip は ${LIMITS.zipMax / 1024 / 1024}MB までです`);
  const eocd = findEocd(buf);
  if (eocd < 0) return fail('not_zip', 'zip ファイルとして読めません');
  const disk = buf.readUInt16LE(eocd + 4);
  const cdDisk = buf.readUInt16LE(eocd + 6);
  const countDisk = buf.readUInt16LE(eocd + 8);
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOff = buf.readUInt32LE(eocd + 16);
  if (disk !== 0 || cdDisk !== 0 || countDisk !== count) return fail('bad_zip', '分割 zip には対応していません');
  if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) return fail('zip64', 'ZIP64 形式には対応していません');
  if (count > LIMITS.filesMax * 2) return fail('too_many_files', `ファイル数が多すぎます(${LIMITS.filesMax} まで)`);
  if (cdOff + cdSize > eocd) return fail('bad_zip', 'zip が壊れています');

  const entries = [];
  let total = 0;
  let fileCount = 0;
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (p + 46 > eocd || buf.readUInt32LE(p) !== SIG_CEN) { errors.push(issue('bad_zip', 'zip が壊れています')); break; }
    const madeBy = buf.readUInt16LE(p + 4);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const extAttr = buf.readUInt32LE(p + 38);
    const lho = buf.readUInt32LE(p + 42);
    const nameBuf = buf.subarray(p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;

    const name = decodeName(nameBuf, flags);
    if (name === null) { errors.push(issue('bad_name_encoding', 'ファイル名の文字コードが読めません')); continue; }
    if (isIgnoredPath(name)) continue;
    const pe = checkEntryPath(name);
    if (pe) { errors.push(pe); continue; }
    const unixMode = (extAttr >>> 16) & 0xffff;
    const hostOs = madeBy >> 8;
    if ((unixMode & 0o170000) === 0o120000 || (hostOs !== 0 && (unixMode & 0o170000) !== 0 && (unixMode & 0o170000) !== 0o100000 && (unixMode & 0o170000) !== 0o040000)) {
      errors.push(issue('symlink', 'シンボリックリンクや特殊ファイルは使えません', name));
      continue;
    }
    if (name.endsWith('/') || (unixMode & 0o170000) === 0o040000 || (hostOs === 0 && (extAttr & 0x10) && usize === 0)) continue; // directory
    const fe = checkFileName(name);
    if (fe) { errors.push(fe); continue; }
    if (flags & 0x1) { errors.push(issue('encrypted', 'パスワード付き zip には対応していません', name)); continue; }
    if (method !== 0 && method !== 8) { errors.push(issue('bad_method', '対応していない圧縮方式です(通常の zip にしてください)', name)); continue; }
    fileCount++;
    if (fileCount > LIMITS.filesMax) { errors.push(issue('too_many_files', `ファイル数が多すぎます(${LIMITS.filesMax} まで)`)); break; }
    if (usize > LIMITS.fileMax) { errors.push(issue('file_too_large', `1 ファイル ${LIMITS.fileMax / 1024 / 1024}MB までです`, name)); continue; }
    if (total + usize > LIMITS.totalMax) { errors.push(issue('too_large_unpacked', `展開後の合計が ${LIMITS.totalMax / 1024 / 1024}MB を超えています`)); break; }

    if (lho + 30 > buf.length || buf.readUInt32LE(lho) !== SIG_LOC) { errors.push(issue('bad_zip', 'zip が壊れています', name)); continue; }
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    if (start + csize > buf.length) { errors.push(issue('bad_zip', 'zip が壊れています', name)); continue; }
    const raw = buf.subarray(start, start + csize);
    const budget = Math.min(LIMITS.fileMax, LIMITS.totalMax - total);
    let data;
    if (method === 0) {
      data = raw;
    } else {
      try {
        data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, budget) });
      } catch (e) {
        if (e instanceof RangeError || e?.code === 'ERR_BUFFER_TOO_LARGE') {
          if (budget < LIMITS.fileMax) { errors.push(issue('too_large_unpacked', `展開後の合計が ${LIMITS.totalMax / 1024 / 1024}MB を超えています`)); break; }
          errors.push(issue('file_too_large', `1 ファイル ${LIMITS.fileMax / 1024 / 1024}MB までです`, name));
          continue;
        }
        errors.push(issue('bad_zip', 'zip が壊れています(展開できません)', name));
        continue;
      }
    }
    if (data.length > budget) {
      if (budget < LIMITS.fileMax) { errors.push(issue('too_large_unpacked', `展開後の合計が ${LIMITS.totalMax / 1024 / 1024}MB を超えています`)); break; }
      errors.push(issue('file_too_large', `1 ファイル ${LIMITS.fileMax / 1024 / 1024}MB までです`, name));
      continue;
    }
    if (data.length !== usize || (zlib.crc32(data) >>> 0) !== crc) { errors.push(issue('bad_zip', 'zip が壊れています(サイズまたは CRC が一致しません)', name)); continue; }
    total += data.length;
    entries.push({ name, data });
  }

  // Allow zips that wrap everything in one top folder (e.g. "my-game/game.json").
  if (!entries.some((e) => e.name === 'game.json') && entries.length) {
    const first = entries[0].name.split('/')[0];
    const prefix = first + '/';
    if (entries.every((e) => e.name.startsWith(prefix)) && entries.some((e) => e.name === prefix + 'game.json')) {
      for (const e of entries) e.name = e.name.slice(prefix.length);
    }
  }

  const files = entries.map((e) => ({
    path: e.name,
    size: e.data.length,
    text: TEXT_EXT.includes(extOf(e.name)) ? e.data.toString('utf8') : undefined,
  }));
  const proj = checkProject(files);
  const allErrors = dedupe([...errors, ...proj.errors]);
  return {
    ok: allErrors.length === 0,
    errors: allErrors,
    warnings: proj.warnings,
    game: proj.game,
    files: proj.files,
    totalSize: total,
    entries,
  };
}

function dedupe(list) {
  const seen = new Set();
  return list.filter((x) => {
    const k = `${x.code}|${x.path || ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Write validated entries into a fresh directory (atomic rename at the end). */
export function extractTo(entries, dest) {
  if (fs.existsSync(dest)) throw new Error('destination exists');
  const tmp = `${dest}.part-${crypto.randomBytes(6).toString('hex')}`;
  fs.mkdirSync(tmp, { recursive: true });
  const root = path.resolve(tmp);
  try {
    for (const e of entries) {
      if (checkEntryPath(e.name) || checkFileName(e.name)) throw new Error('unsafe entry');
      const out = path.resolve(root, ...e.name.split('/'));
      if (!out.startsWith(root + path.sep)) throw new Error('unsafe entry');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, e.data, { flag: 'wx' });
    }
    renameRetry(tmp, dest);
  } catch (err) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw err;
  }
}

/**
 * Re-check an extracted directory from disk (used right before publishing).
 * Symlinks / junctions / special files are errors.
 */
export function checkDirectory(dir) {
  const errors = [];
  const files = [];
  let total = 0;
  let aborted = false;
  const walk = (abs, rel) => {
    if (aborted) return;
    let list;
    try { list = fs.readdirSync(abs, { withFileTypes: true }); } catch { errors.push(issue('bad_dir', 'フォルダが読めません', rel || '.')); return; }
    for (const d of list) {
      const r = rel ? `${rel}/${d.name}` : d.name;
      const a = path.join(abs, d.name);
      const st = fs.lstatSync(a);
      if (st.isSymbolicLink()) { errors.push(issue('symlink', 'シンボリックリンクは使えません', r)); continue; }
      if (st.isDirectory()) {
        const pe = checkEntryPath(r + '/');
        if (pe) { errors.push(pe); continue; }
        walk(a, r);
        continue;
      }
      if (!st.isFile()) { errors.push(issue('symlink', '特殊なファイルは使えません', r)); continue; }
      if (files.length >= LIMITS.filesMax) { errors.push(issue('too_many_files', `ファイル数が多すぎます(${LIMITS.filesMax} まで)`)); aborted = true; return; }
      total += st.size;
      if (total > LIMITS.totalMax) { errors.push(issue('too_large_unpacked', `合計が ${LIMITS.totalMax / 1024 / 1024}MB を超えています`)); aborted = true; return; }
      const isText = TEXT_EXT.includes(extOf(r)) && st.size <= LIMITS.fileMax;
      files.push({ path: r, size: st.size, text: isText ? fs.readFileSync(a, 'utf8') : undefined });
    }
  };
  walk(dir, '');
  const proj = checkProject(files);
  const all = dedupe([...errors, ...proj.errors]);
  return { ok: all.length === 0, errors: all, warnings: proj.warnings, game: proj.game, files: proj.files, totalSize: total };
}
