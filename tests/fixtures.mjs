// Test zips built in memory.
import { makeZip } from '../server/lib/zipwrite.mjs';

export const INDEX_HTML = `<!doctype html><html><head><meta charset="utf-8"><script src="/yein-sdk.js"></script></head>
<body><h1 id="t">test</h1><script>Yein.connect().then((y) => { window.y = y; });</script></body></html>`;

export function gameFiles({ id = 'test-game', name = 'テストゲーム', extra = [] } = {}) {
  return [
    { name: 'game.json', data: JSON.stringify({ id, name, description: 'テスト用', minPlayers: 1, maxPlayers: 8 }) },
    { name: 'index.html', data: INDEX_HTML },
    { name: 'js/main.js', data: 'console.log("hello");'.repeat(10) },
    ...extra,
  ];
}

export function goodZip(opts) {
  return makeZip(gameFiles(opts));
}

export function zipWith(extra, opts = {}) {
  return makeZip(gameFiles({ ...opts, extra }));
}

export { makeZip };

/** POST a zip to /api/submissions with the test client. */
export function upload(c, zip, { gameId, agree = true, headers = {}, path = '/api/submissions' } = {}) {
  const h = { 'content-type': 'application/zip', ...headers };
  if (agree) h['x-agree-rules'] = '1';
  if (gameId) h['x-game-id'] = gameId;
  return c.req('POST', path, zip, h);
}
