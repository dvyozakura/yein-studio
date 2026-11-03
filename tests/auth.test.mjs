import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, client, lastMail, readMails, tokenFromLink, loginAs, ADMIN } from './helpers.mjs';

test('register -> mail.log has link + code -> link login -> /api/me', async () => {
  const t = await startTestApp();
  try {
    const c = client(t.dev, { ip: '10.1.0.1' });
    const r = await c.post('/api/auth/register', { email: 'Alice@Example.com', name: 'アリス' });
    assert.equal(r.status, 200);
    const m = lastMail(t, 'alice@example.com');
    assert.ok(m.link.startsWith(t.dev + '/login.html#t='));
    assert.match(m.code, /^\d{6}$/);
    assert.equal((await c.get('/api/me')).status, 401);
    const l = await c.post('/api/auth/link', { token: tokenFromLink(m.link) });
    assert.equal(l.status, 200);
    const me = await c.get('/api/me');
    assert.equal(me.status, 200);
    assert.equal(me.json.user.email, 'alice@example.com');
    assert.equal(me.json.user.name, 'アリス');
    assert.equal(me.json.user.isAdmin, false);
  } finally { await t.close(); }
});

test('session cookie is HttpOnly, Secure, SameSite=Lax and has no Domain', async () => {
  const t = await startTestApp();
  try {
    const c = client(t.dev, { ip: '10.1.0.2' });
    await c.post('/api/auth/register', { email: 'b@example.com', name: 'B' });
    const l = await c.post('/api/auth/link', { token: tokenFromLink(lastMail(t, 'b@example.com').link) });
    const sc = l.setCookie.find((s) => s.startsWith('sid='));
    assert.ok(sc);
    assert.match(sc, /;\s*HttpOnly/i);
    assert.match(sc, /;\s*Secure/i);
    assert.match(sc, /;\s*SameSite=Lax/i);
    assert.doesNotMatch(sc, /domain=/i);
  } finally { await t.close(); }
});

test('login token and code are stored hashed', async () => {
  const t = await startTestApp();
  try {
    const c = client(t.dev, { ip: '10.1.0.3' });
    await c.post('/api/auth/register', { email: 'h@example.com', name: 'H' });
    const m = lastMail(t, 'h@example.com');
    const token = tokenFromLink(m.link);
    const rows = t.app.ctx.db.all('SELECT * FROM login_tokens');
    assert.equal(rows.length, 1);
    const dump = JSON.stringify(rows);
    assert.ok(!dump.includes(token), 'raw link token not in DB');
    assert.ok(!rows.some((r) => r.code_hash === m.code), 'raw code not in DB');
    assert.match(rows[0].link_hash, /^[0-9a-f]{64}$/);
    // Sessions too
    await c.post('/api/auth/link', { token });
    const sid = c.jar.sid;
    assert.ok(!JSON.stringify(t.app.ctx.db.all('SELECT * FROM sessions')).includes(sid));
  } finally { await t.close(); }
});

test('login link works only once', async () => {
  const t = await startTestApp();
  try {
    const c = client(t.dev, { ip: '10.1.0.4' });
    await c.post('/api/auth/register', { email: 'once@example.com', name: 'O' });
    const token = tokenFromLink(lastMail(t, 'once@example.com').link);
    assert.equal((await c.post('/api/auth/link', { token })).status, 200);
    const c2 = client(t.dev, { ip: '10.1.0.5' });
    const again = await c2.post('/api/auth/link', { token });
    assert.equal(again.status, 400);
    assert.equal(again.json.error, 'invalid_link');
  } finally { await t.close(); }
});

test('login link and code expire after 15 minutes', async () => {
  const t = await startTestApp();
  try {
    const c = client(t.dev, { ip: '10.1.0.6' });
    await c.post('/api/auth/register', { email: 'exp@example.com', name: 'E' });
    const m = lastMail(t, 'exp@example.com');
    t.advance(15 * 60_000 + 1000);
    assert.equal((await c.post('/api/auth/link', { token: tokenFromLink(m.link) })).status, 400);
    assert.equal((await c.post('/api/auth/code', { email: 'exp@example.com', code: m.code })).status, 400);
  } finally { await t.close(); }
});

test('6-digit code login works once; 5 wrong attempts invalidate it', async () => {
  const t = await startTestApp();
  try {
    const c = client(t.dev, { ip: '10.1.0.7' });
    await c.post('/api/auth/register', { email: 'code@example.com', name: 'C' });
    let m = lastMail(t, 'code@example.com');
    const ok = await c.post('/api/auth/code', { email: 'code@example.com', code: m.code });
    assert.equal(ok.status, 200);
    assert.equal((await c.get('/api/me')).status, 200);
    assert.equal((await client(t.dev, { ip: '10.1.0.8' }).post('/api/auth/code', { email: 'code@example.com', code: m.code })).status, 400, 'code is one-time');

    await c.post('/api/auth/login', { email: 'code@example.com' });
    m = lastMail(t, 'code@example.com');
    const wrong = m.code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const r = await c.post('/api/auth/code', { email: 'code@example.com', code: wrong });
      assert.equal(r.status, 400);
    }
    const late = await c.post('/api/auth/code', { email: 'code@example.com', code: m.code });
    assert.equal(late.status, 400, 'correct code rejected after 5 failures');
  } finally { await t.close(); }
});

test('a new login mail invalidates the previous code', async () => {
  const t = await startTestApp();
  try {
    const c = client(t.dev, { ip: '10.1.0.9' });
    await c.post('/api/auth/register', { email: 'n@example.com', name: 'N' });
    const first = lastMail(t, 'n@example.com');
    await c.post('/api/auth/login', { email: 'n@example.com' });
    const second = lastMail(t, 'n@example.com');
    if (first.code !== second.code) {
      assert.equal((await c.post('/api/auth/code', { email: 'n@example.com', code: first.code })).status, 400);
    }
    assert.equal((await c.post('/api/auth/link', { token: tokenFromLink(first.link) })).status, 400);
    assert.equal((await c.post('/api/auth/link', { token: tokenFromLink(second.link) })).status, 200);
  } finally { await t.close(); }
});

test('rate limit: 5 mails per address per hour', async () => {
  const t = await startTestApp();
  try {
    for (let i = 0; i < 5; i++) {
      const r = await client(t.dev, { ip: `10.2.0.${i + 1}` }).post('/api/auth/login', { email: 'rl@example.com' });
      assert.equal(r.status, 200);
    }
    const r = await client(t.dev, { ip: '10.2.0.99' }).post('/api/auth/login', { email: 'rl@example.com' });
    assert.equal(r.status, 429);
    t.advance(3600_000 + 1000);
    assert.equal((await client(t.dev, { ip: '10.2.0.100' }).post('/api/auth/login', { email: 'rl@example.com' })).status, 200);
  } finally { await t.close(); }
});

test('rate limit: 20 mail requests per IP per hour', async () => {
  const t = await startTestApp();
  try {
    const c = client(t.dev, { ip: '10.3.0.1' });
    for (let i = 0; i < 20; i++) {
      const r = await c.post('/api/auth/login', { email: `u${i}@example.com` });
      assert.equal(r.status, 200, `request ${i}`);
    }
    assert.equal((await c.post('/api/auth/login', { email: 'u99@example.com' })).status, 429);
    assert.equal((await client(t.dev, { ip: '10.3.0.2' }).post('/api/auth/login', { email: 'u99@example.com' })).status, 200);
  } finally { await t.close(); }
});

test('answers do not reveal whether an address is registered', async () => {
  const t = await startTestApp();
  try {
    await loginAs(t, 'known@example.com');
    const a = await client(t.dev, { ip: '10.4.0.1' }).post('/api/auth/login', { email: 'known@example.com' });
    const b = await client(t.dev, { ip: '10.4.0.2' }).post('/api/auth/login', { email: 'unknown@example.com' });
    assert.equal(a.status, b.status);
    assert.equal(a.text, b.text);
    assert.equal(readMails(t, 'unknown@example.com').length, 0, 'no mail to unknown address');
    // Registering an existing address answers the same as a new one
    const c = await client(t.dev, { ip: '10.4.0.3' }).post('/api/auth/register', { email: 'known@example.com', name: 'x' });
    const d = await client(t.dev, { ip: '10.4.0.4' }).post('/api/auth/register', { email: 'new@example.com', name: 'x' });
    assert.equal(c.text, d.text);
    // ...and does not rename a verified account
    const me = await (await loginAs(t, 'known@example.com')).get('/api/me');
    assert.equal(me.json.user.name, 'known');
  } finally { await t.close(); }
});

test('POST without a matching Origin is rejected (CSRF)', async () => {
  const t = await startTestApp();
  try {
    const noOrigin = client(t.dev, { origin: null, ip: '10.5.0.1' });
    assert.equal((await noOrigin.post('/api/auth/login', { email: 'x@example.com' })).status, 403);
    const evil = client(t.dev, { origin: 'https://evil.example', ip: '10.5.0.2' });
    assert.equal((await evil.post('/api/auth/login', { email: 'x@example.com' })).status, 403);
    // A logged-in session cannot be used cross-site either
    const c = await loginAs(t, 'csrf@example.com');
    const r = await c.req('POST', '/api/auth/logout', {}, { origin: 'https://evil.example' });
    assert.equal(r.status, 403);
    assert.equal((await c.get('/api/me')).status, 200, 'still logged in');
  } finally { await t.close(); }
});

test('logout ends the session; admin flag only for ADMIN_EMAIL', async () => {
  const t = await startTestApp();
  try {
    const admin = await loginAs(t, ADMIN);
    assert.equal((await admin.get('/api/me')).json.user.isAdmin, true);
    const sid = admin.jar.sid;
    await admin.post('/api/auth/logout');
    assert.equal((await admin.get('/api/me')).status, 401);
    const replay = client(t.dev);
    replay.jar.sid = sid;
    assert.equal((await replay.get('/api/me')).status, 401, 'old session id no longer works');
  } finally { await t.close(); }
});

test('bad input is rejected', async () => {
  const t = await startTestApp();
  try {
    const c = client(t.dev, { ip: '10.6.0.1' });
    assert.equal((await c.post('/api/auth/register', { email: 'not-an-email', name: 'x' })).status, 400);
    assert.equal((await c.post('/api/auth/register', { email: 'a@example.com', name: '' })).status, 400);
    assert.equal((await c.post('/api/auth/register', 'not json', { 'content-type': 'application/json' })).status, 400);
    assert.equal((await c.post('/api/auth/link', { token: 'x'.repeat(40) })).status, 400);
  } finally { await t.close(); }
});
