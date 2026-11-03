// Chromium can open the dev server.
import assert from 'node:assert/strict';
import { startTestApp } from '../tests/helpers.mjs';

export default async function ({ pw }) {
  const t = await startTestApp();
  const browser = await pw.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const r = await page.goto(t.dev + '/health');
    assert.equal(r.status(), 200);
  } finally {
    await browser.close();
    await t.close();
  }
}
