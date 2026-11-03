// Access log: Logs/access-YYYY-MM-DD.log, one JSON line per request. Rotates daily, keeps `keepDays` days,
// stops at `maxBytesPerDay` per day. No secrets: no query strings, no headers/cookies, token-like path segments
// (preview tokens, serve keys, ...) are replaced with ":tok", IPs are masked.
import fs from 'node:fs';
import path from 'node:path';

const FILE_RE = /^access-(\d{4})-(\d{2})-(\d{2})\.log$/;
const TOKENISH = /^[A-Za-z0-9_-]{16,}$/;

export function redactPath(url) {
  let p = String(url || '').split('?')[0].split('#')[0];
  if (p.length > 300) p = p.slice(0, 300) + '…';
  return p.split('/').map((s) => (TOKENISH.test(s) ? ':tok' : s.replace(/[^\x21-\x7e]/g, '?'))).join('/');
}

export function maskIp(ip) {
  const s = String(ip || '').replace(/^::ffff:/, '');
  const v4 = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0`;
  if (s.includes(':')) return s.split(':').slice(0, 3).join(':') + '::';
  return s ? '?' : '';
}

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/**
 * @param {{dir:string, now?:()=>number, keepDays?:number, maxBytesPerDay?:number}} o
 */
export function createAccessLog({ dir, now = () => Date.now(), keepDays = 14, maxBytesPerDay = 50 * 1024 * 1024 }) {
  let day = null;
  let file = null;
  let bytes = 0;
  let full = false;

  function prune() {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return []; }
    const today = new Date(dayOf(now()) + 'T00:00:00');
    const removed = [];
    for (const n of names) {
      const m = n.match(FILE_RE);
      if (!m) continue;
      const age = (today - new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00`)) / 86_400_000;
      if (age >= keepDays) {
        try { fs.rmSync(path.join(dir, n), { force: true }); removed.push(n); } catch {}
      }
    }
    return removed;
  }

  function roll() {
    const d = dayOf(now());
    if (d === day) return;
    day = d;
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, `access-${d}.log`);
    try { bytes = fs.statSync(file).size; } catch { bytes = 0; }
    full = bytes >= maxBytesPerDay;
    prune();
  }

  function write(entry) {
    try {
      roll();
      if (full) return;
      let line = JSON.stringify({ t: new Date(now()).toISOString(), ...entry }) + '\n';
      if (bytes + Buffer.byteLength(line) > maxBytesPerDay) {
        full = true;
        line = JSON.stringify({ t: new Date(now()).toISOString(), note: 'daily limit reached; further requests today are not logged' }) + '\n';
      }
      fs.appendFileSync(file, line);
      bytes += Buffer.byteLength(line);
    } catch {} // logging must never break a request
  }

  /** Hook a request: logs when the response finishes. */
  function track(srv, req, res, ip) {
    const start = process.hrtime.bigint();
    res.once('finish', () => {
      write({ srv, m: String(req.method || '').slice(0, 10), p: redactPath(req.url), s: res.statusCode, ms: Number((process.hrtime.bigint() - start) / 1_000_000n), ip: maskIp(ip) });
    });
  }

  return { write, track, prune, get file() { roll(); return file; } };
}
