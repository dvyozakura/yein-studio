import { test } from 'node:test';
import { startTestApp } from './helpers.mjs';
import { runSmoke } from './smoke-flow.mjs';

test('smoke flow', async () => {
  const t = await startTestApp();
  try { await runSmoke(t); } finally { await t.close(); }
});
