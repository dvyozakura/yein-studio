import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAccessLog, redactPath, maskIp } from '../server/lib/accesslog.mjs';
import { startTestApp, loginAs, lastMail, client } from './helpers.mjs';
import { goodZip, upload } from './fixtures.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yein-dev-accesslog-'));
const readLines = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

test('access log: paths lose query strings and token-like segments; IPs are masked', () => {
  assert.equal(redactPath('/api/me?token=abc'), '/api/me');
  assert.equal(redactPath('/p/Ab3_-xYz0123456789abcdefghijKLMNOP'), '/p/:tok');
  assert.equal(redactPath('/g/v/0123456789abcdef0123/index.html'), '/g/v/:tok/index.html');
  assert.equal(redactPath('/r/ABC234'), '/r/ABC234', 'room codes are short and kept');
  assert.equal(redactPath('/x#t=secret'), '/x');
  assert.equal(maskIp('203.0.113.77'), '203.0.113.0');
  assert.equal(maskIp('::ffff:198.51.100.9'), '198.51.100.0');
  assert.equal(maskIp('2001:db8:1234:5678::1'), '2001:db8:1234::');
  assert.equal(maskIp(''), '');
});

test('access log: one file per day, old files pruned (14 days), daily size cap', () => {
  const dir = tmp();
  try {
    let t = new Date('2026-11-04T10:00:00').getTime();
    fs.writeFileSync(path.join(dir, 'access-2026-10-01.log'), 'old\n');
    fs.writeFileSync(path.join(dir, 'access-2026-10-21.log'), '14 days old -> pruned\n');
    fs.writeFileSync(path.join(dir, 'access-2026-10-22.log'), 'kept\n');
    fs.writeFileSync(path.join(dir, 'mail.log'), 'not ours\n');
    const log = createAccessLog({ dir, now: () => t, maxBytesPerDay: 400 });
    log.write({ srv: 'dev', p: '/a' });
    const names = fs.readdirSync(dir).sort();
    assert.deepEqual(names, ['access-2026-10-22.log', 'access-2026-11-04.log', 'mail.log']);
    t += 24 * 3600_000; // next day -> new file
    log.write({ srv: 'dev', p: '/b' });
    assert.equal(readLines(path.join(dir, 'access-2026-11-05.log'))[0].p, '/b');
    for (let i = 0; i < 50; i++) log.write({ srv: 'dev', p: `/c${i}` });
    const day2 = readLines(path.join(dir, 'access-2026-11-05.log'));
    assert.ok(fs.statSync(path.join(dir, 'access-2026-11-05.log')).size <= 400 + 200);
    assert.match(day2[day2.length - 1].note, /daily limit/);
    assert.ok(day2.length < 10);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('access log on the real servers: dev + play requests logged, no secrets in the file', async () => {
  const t = await startTestApp();
  try {
    const user = await loginAs(t, 'logme@example.com'); // link token (POST body) + session cookie
    const r = await upload(user, goodZip(), { path: '/api/previews', agree: false });
    assert.equal(r.status, 200, r.text);
    const previewUrl = r.json.preview.url;
    await fetch(previewUrl + '?secret=querystring-value');
    await fetch(t.dev + '/api/me', { headers: { authorization: 'Bearer ys_supersecretbearertokenvalue000000000000000' } });
    await fetch(t.dev + '/%zz');
    const anon = client(t.dev, { ip: '203.0.113.77' });
    await anon.post('/api/auth/login', { email: 'logme@example.com' });
    const code = lastMail(t, 'logme@example.com').code;
    await anon.post('/api/auth/code', { email: 'logme@example.com', code });

    const file = t.app.ctx.accessLog.file;
    assert.ok(file.startsWith(t.cfg.logsDir), 'written under the (temp) Logs dir');
    await new Promise((res) => setTimeout(res, 50));
    const text = fs.readFileSync(file, 'utf8');
    const lines = readLines(file);
    assert.ok(lines.some((l) => l.srv === 'dev' && l.p === '/api/auth/link' && l.s === 200));
    assert.ok(lines.some((l) => l.srv === 'play' && l.p === '/p/:tok'));
    assert.ok(lines.some((l) => l.p === '/%zz' && l.s === 400));
    assert.ok(lines.some((l) => l.ip === '203.0.113.0'));
    const previewToken = new URL(previewUrl).pathname.split('/').pop();
    const sessionCookie = Object.values(user.jar)[0];
    for (const secret of [previewToken, sessionCookie, 'querystring-value', 'supersecretbearer', code, '203.0.113.77']) {
      assert.ok(secret && !text.includes(secret), `secret leaked into the access log: ${String(secret).slice(0, 6)}…`);
    }
    for (const l of lines) assert.deepEqual(Object.keys(l).sort(), ['ip', 'm', 'ms', 'p', 's', 'srv', 't']);
  } finally { await t.close(); }
});
