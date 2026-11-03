import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startTestApp, rawRequest } from './helpers.mjs';
import { createApp } from '../server/app.mjs';
import { buildConfig } from '../server/config.mjs';

test('both servers answer /health on random ports', async () => {
  const t = await startTestApp();
  try {
    assert.notEqual(t.app.devPort, t.app.playPort);
    const d = await (await fetch(t.dev + '/health')).json();
    const p = await (await fetch(t.play + '/health')).json();
    assert.deepEqual(d, { ok: true, server: 'dev' });
    assert.deepEqual(p, { ok: true, server: 'play' });
  } finally { await t.close(); }
});

test('malformed URL (%zz) returns 400 instead of crashing', async () => {
  const t = await startTestApp();
  try {
    for (const base of [t.dev, t.play]) {
      const r = await rawRequest(base, { path: '/%zz' });
      assert.equal(r.status, 400);
      const r2 = await rawRequest(base, { path: '/api/%E0%A4%A' });
      assert.equal(r2.status, 400);
      const ok = await rawRequest(base, { path: '/health' });
      assert.equal(ok.status, 200, 'server still alive');
    }
  } finally { await t.close(); }
});

test('reserved ports are refused', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-dev-port-'));
  try {
    for (const port of [1001, 1002, 8789, 3000, 3001, 1111]) {
      for (const which of ['portDev', 'portPlay']) {
        const cfg = buildConfig({ DATA_DIR: path.join(tmp, 'data') }, { portDev: 0, portPlay: 0, [which]: port, quiet: true, mailLog: path.join(tmp, 'mail.log') });
        const app = await createApp(cfg);
        await assert.rejects(app.start(), /reserved|public/);
        await app.close();
      }
    }
  } finally { await fs.promises.rm(tmp, { recursive: true, force: true }); }
});

test('responses carry nosniff', async () => {
  const t = await startTestApp();
  try {
    const r = await fetch(t.dev + '/health');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  } finally { await t.close(); }
});
