// Small HTTP helpers shared by the dev and play servers (no dependencies).
import fs from 'node:fs';
import path from 'node:path';

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const MIME = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  yml: 'text/yaml; charset=utf-8',
  exe: 'application/octet-stream',
  blockmap: 'application/octet-stream',
};

export function mimeOf(file) {
  const ext = path.extname(file).slice(1).toLowerCase();
  return MIME[ext] || 'application/octet-stream';
}

/** Parse the request URL without throwing. Returns null on malformed input. */
export function parseUrl(req) {
  try {
    const u = new URL(req.url || '/', 'http://localhost');
    const segments = u.pathname.split('/').map((s) => decodeURIComponent(s));
    if (segments.some((s) => s.includes('\0'))) return null;
    return { url: u, pathname: u.pathname, segments, query: u.searchParams };
  } catch {
    return null;
  }
}

export function baseHeaders(extra = {}) {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    ...extra,
  };
}

export function sendJson(res, status, obj, headers = {}) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, baseHeaders({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...headers,
  }));
  res.end(body);
}

export function sendText(res, status, text, headers = {}) {
  const body = Buffer.from(String(text));
  res.writeHead(status, baseHeaders({
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    ...headers,
  }));
  res.end(body);
}

export function sendHtml(res, status, html, headers = {}) {
  const body = Buffer.from(String(html));
  res.writeHead(status, baseHeaders({
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...headers,
  }));
  res.end(body);
}

export function redirect(res, location, status = 302) {
  res.writeHead(status, baseHeaders({ Location: location, 'Content-Length': 0 }));
  res.end();
}

/** Read the whole request body, aborting once it exceeds `limit` bytes. */
export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      reject(new HttpError(413, 'too_large'));
      req.resume();
      return;
    }
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > limit) {
        done = true;
        reject(new HttpError(413, 'too_large'));
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
    req.on('error', (e) => { if (!done) { done = true; reject(e); } });
  });
}

export async function readJson(req, limit = 64 * 1024) {
  const buf = await readBody(req, limit);
  if (!buf.length) return {};
  try {
    const v = JSON.parse(buf.toString('utf8'));
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not object');
    return v;
  } catch {
    throw new HttpError(400, 'bad_json');
  }
}

export function parseCookies(req) {
  const out = {};
  const h = req.headers.cookie;
  if (!h) return out;
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k && !(k in out)) out[k] = v;
  }
  return out;
}

/**
 * Resolve `rel` (already-decoded path segments) under `root`. Returns null if it
 * escapes root or contains suspicious parts.
 */
export function safeJoin(root, segs) {
  for (const s of segs) {
    if (s === '' || s === '.' || s === '..' || s.includes('\\') || s.includes(':') || s.includes('\0')) return null;
  }
  const full = path.resolve(root, ...segs);
  const r = path.resolve(root);
  if (full !== r && !full.startsWith(r + path.sep)) return null;
  return full;
}

/** Serve a file if it exists (regular file only, no symlinks). Returns true if handled. */
export function serveFile(req, res, file, headers = {}) {
  let st;
  try { st = fs.lstatSync(file); } catch { return false; }
  if (!st.isFile()) return false;
  res.writeHead(200, baseHeaders({
    'Content-Type': mimeOf(file),
    'Content-Length': st.size,
    'Cache-Control': 'no-cache',
    ...headers,
  }));
  if (req.method === 'HEAD') { res.end(); return true; }
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  return true;
}

export function clientIp(req) {
  const remote = req.socket?.remoteAddress || '';
  const loop = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  // Behind Cloudflare Tunnel every request arrives from loopback; trust CF's header only then.
  if (loop) {
    const cf = req.headers['cf-connecting-ip'];
    if (typeof cf === 'string' && cf.length < 64) return cf.trim();
  }
  return remote;
}

/** Wrap a handler so that any exception becomes a JSON error instead of a crash. */
export function guard(handler, log = () => {}) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) log('error', `${req.method} ${String(req.url).split('?')[0]}: ${e?.stack || e}`);
      if (!res.headersSent) {
        sendJson(res, status, { ok: false, error: e instanceof HttpError ? e.message : 'server_error', ...(e?.extra || {}) });
      } else {
        try { res.end(); } catch {}
      }
    }
  };
}

export function originOf(u) {
  try { return new URL(u).origin; } catch { return null; }
}
