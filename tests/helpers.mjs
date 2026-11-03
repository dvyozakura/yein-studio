// Test helpers: every test app lives in its own temp folder on random ports.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { buildConfig } from '../server/config.mjs';
import { createApp } from '../server/app.mjs';

export const ADMIN = 'admin@example.com';

export async function startTestApp(overrides = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-dev-test-'));
  const clock = { offset: 0 };
  const cfg = buildConfig({ ...process.env, DATA_DIR: path.join(tmp, 'data') }, {
    mailLog: path.join(tmp, 'mail.log'),
    logsDir: path.join(tmp, 'logs'),
    releasesDir: path.join(tmp, 'releases'),
    gamesDir: path.join(tmp, 'games'),
    dictPath: process.env.YOZAKURA_DICT || 'C:\\Users\\izumi shota\\source\\yein\\data\\dictionary.sqlite',
    adminEmail: ADMIN,
    devMail: true,
    portDev: 0,
    portPlay: 0,
    appUrl: '',
    playUrl: '',
    quiet: true,
    now: () => Date.now() + clock.offset,
    ...overrides,
  });
  const app = await createApp(cfg);
  await app.start();
  const t = {
    app, cfg, tmp,
    dev: cfg.appUrl,
    play: cfg.playUrl,
    /** Move the server clock forward (ms). */
    advance(ms) { clock.offset += ms; },
    async close() {
      await app.close();
      await fs.promises.rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
    },
  };
  return t;
}

/** Raw HTTP request (does not normalise the path, unlike fetch). */
export function rawRequest(base, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, method, path: p, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

/** Tiny cookie-jar fetch client for the dev server. */
export function client(base, { origin = base, ip } = {}) {
  const jar = {};
  const c = {
    jar,
    async req(method, p, body, headers = {}) {
      const h = { ...headers };
      const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
      if (cookie) h.cookie = cookie;
      if (origin && method !== 'GET' && !('origin' in h)) h.origin = origin;
      if (ip) h['cf-connecting-ip'] = ip;
      let payload = body;
      if (body !== undefined && !(body instanceof Uint8Array) && typeof body !== 'string') {
        payload = JSON.stringify(body);
        h['content-type'] ??= 'application/json';
      }
      const res = await fetch(base + p, { method, headers: h, body: payload, redirect: 'manual' });
      for (const sc of res.headers.getSetCookie()) {
        const [kv] = sc.split(';');
        const i = kv.indexOf('=');
        const k = kv.slice(0, i), v = kv.slice(i + 1);
        if (v === '' || /max-age=0/i.test(sc)) delete jar[k]; else jar[k] = v;
      }
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch {}
      return { status: res.status, headers: res.headers, text, json, setCookie: res.headers.getSetCookie() };
    },
    get: (p, h) => c.req('GET', p, undefined, h),
    post: (p, b, h) => c.req('POST', p, b ?? {}, h),
    del: (p, h) => c.req('DELETE', p, undefined, h),
  };
  return c;
}

/** Read mail.log entries for an address (DEV_MAIL=1). */
export function readMails(t, to) {
  let text = '';
  try { text = fs.readFileSync(t.cfg.mailLog, 'utf8'); } catch { return []; }
  return text.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((m) => !to || m.to === to);
}

export function lastMail(t, to) {
  const all = readMails(t, to);
  return all[all.length - 1];
}

export function tokenFromLink(link) {
  return new URL(link).hash.match(/t=([A-Za-z0-9_-]+)/)[1];
}

let ipSeq = 1;
/** Register (or log in) a user and return a logged-in client. */
export async function loginAs(t, email, name = email.split('@')[0]) {
  const c = client(t.dev, { ip: `10.0.${Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}` });
  const r = await c.post('/api/auth/register', { email, name });
  if (r.status !== 200) throw new Error('register failed ' + r.text);
  const m = lastMail(t, email.toLowerCase());
  const l = await c.post('/api/auth/link', { token: tokenFromLink(m.link) });
  if (l.status !== 200) throw new Error('link login failed ' + l.text);
  c.user = l.json.user;
  return c;
}
