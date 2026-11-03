// The end-to-end smoke flow used by Tools/smoke.mjs (and tests/smoke.test.mjs).
// register -> login -> submit -> admin debug room -> 2 players over WS -> start -> state relay
import assert from 'node:assert/strict';
import { client, lastMail, tokenFromLink, ADMIN } from './helpers.mjs';
import { goodZip, upload } from './fixtures.mjs';
import { joinRoom } from './wsclient.mjs';

export async function runSmoke(t, step = () => {}) {
  for (const [name, base] of [['dev', t.dev], ['play', t.play]]) {
    const r = await fetch(base + '/health');
    assert.equal(r.status, 200);
    assert.equal((await r.json()).server, name);
  }
  step('health (dev + play)');

  const author = client(t.dev, { ip: '10.9.0.1' });
  assert.equal((await author.post('/api/auth/register', { email: 'smoke@example.com', name: 'スモーク' })).status, 200);
  const mail = lastMail(t, 'smoke@example.com');
  assert.ok(mail && mail.link && mail.code, 'login mail written to mail.log');
  step('register (mail.log has link + code)');
  assert.equal((await author.post('/api/auth/link', { token: tokenFromLink(mail.link) })).status, 200);
  assert.equal((await author.get('/api/me')).json.user.email, 'smoke@example.com');
  step('login via link');

  const sub = await upload(author, goodZip({ id: 'smoke-game', name: 'スモークゲーム' }));
  assert.equal(sub.status, 200, sub.text);
  step(`submit (${sub.json.submission.gameId} v${sub.json.submission.version})`);

  const admin = client(t.dev, { ip: '10.9.0.2' });
  await admin.post('/api/auth/register', { email: ADMIN, name: '管理者' });
  const am = lastMail(t, ADMIN);
  // admin notification + login mail both go to ADMIN; take the one with a code
  assert.ok(am.code);
  assert.equal((await admin.post('/api/auth/code', { email: ADMIN, code: am.code })).status, 200);
  const list = await admin.get('/api/admin/submissions');
  assert.equal(list.status, 200);
  assert.equal(list.json.submissions[0].gameId, 'smoke-game');
  step('admin login (code) + submission list');

  const room = await admin.post(`/api/admin/versions/${sub.json.submission.versionId}/debug-room`);
  assert.equal(room.status, 200, room.text);
  step(`debug room ${room.json.code} (${room.json.url})`);

  const host = await joinRoom(t.play, room.json.code, { name: 'ホスト' });
  const guest = await joinRoom(t.play, room.json.code, { name: 'ゲスト' });
  step('2 players joined over WS');
  host.ws.send({ type: 'start' });
  const started = await guest.ws.next((m) => m.type === 'room' && m.room.phase === 'playing');
  step('host started the game');
  host.ws.send({ type: 'game', kind: 'state', state: { phase: 'play', round: 1 } });
  assert.deepEqual((await guest.ws.next((m) => m.type === 'game' && m.kind === 'state')).state, { phase: 'play', round: 1 });
  guest.ws.send({ type: 'game', kind: 'action', name: 'tap', data: { n: 1 } });
  assert.equal((await host.ws.next((m) => m.type === 'game' && m.kind === 'action')).from, guest.id);
  step('state relayed host -> guest, action guest -> host');
  const g = await fetch(t.play + started.room.game.url);
  assert.equal(g.status, 200);
  assert.match(g.headers.get('content-security-policy') || '', /default-src 'none'/);
  step('game served from play-dev with CSP');
  host.ws.close();
  guest.ws.close();
}
