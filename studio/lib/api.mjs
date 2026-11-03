// dev.yein.jp API client (main process). The base URL must be https except for 127.0.0.1/localhost (tests).
export const DEFAULT_API = 'https://dev.yein.jp';

export function checkBase(base) {
  let u;
  try { u = new URL(base); } catch { throw new Error('接続先 URL が正しくありません'); }
  const local = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error('接続先は https のみです');
  return u.origin;
}

export function createApi(getBase, getToken) {
  async function call(method, path, { body, json, headers = {}, auth = true } = {}) {
    const base = checkBase(getBase());
    const h = { ...headers };
    if (auth) {
      const t = getToken();
      if (!t) return { ok: false, error: 'login_required', status: 401 };
      h.authorization = `Bearer ${t}`;
    }
    let payload = body;
    if (json !== undefined) { payload = JSON.stringify(json); h['content-type'] = 'application/json'; }
    let res;
    try {
      res = await fetch(base + path, { method, headers: h, body: payload, signal: AbortSignal.timeout(60000), redirect: 'error' });
    } catch {
      return { ok: false, error: 'network', status: 0 };
    }
    let j = {};
    try { j = await res.json(); } catch {}
    return { ...j, status: res.status };
  }
  return {
    requestCode: (email) => call('POST', '/api/studio/login', { json: { email }, auth: false }),
    exchangeCode: (email, code, name) => call('POST', '/api/studio/token', { json: { email, code, name }, auth: false }),
    me: () => call('GET', '/api/me'),
    submit: (zip, gameId) => call('POST', '/api/submissions', {
      body: zip,
      headers: { 'content-type': 'application/zip', 'x-agree-rules': '1', ...(gameId ? { 'x-game-id': gameId } : {}) },
    }),
    mine: () => call('GET', '/api/submissions/mine'),
    createPreview: (zip) => call('POST', '/api/previews', { body: zip, headers: { 'content-type': 'application/zip' } }),
    listPreviews: () => call('GET', '/api/previews'),
    deletePreview: (token) => call('DELETE', `/api/previews/${encodeURIComponent(token)}`),
  };
}
