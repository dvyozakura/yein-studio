// Tiny path router: add('POST', '/api/x/:id', fn). Matching uses decoded path segments.
export function makeRouter() {
  const routes = [];
  const add = (method, pattern, fn) => {
    routes.push({ method, parts: pattern.split('/'), fn });
  };
  async function handle(req, res, u) {
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    let pathMatched = false;
    for (const r of routes) {
      const params = match(r.parts, u.segments);
      if (!params) continue;
      pathMatched = true;
      if (r.method !== method && r.method !== '*') continue;
      await r.fn(req, res, { ...u, params });
      return true;
    }
    if (pathMatched) {
      res.writeHead(405, { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify({ ok: false, error: 'method_not_allowed' }));
      return true;
    }
    return false;
  }
  return { add, handle, get: (p, f) => add('GET', p, f), post: (p, f) => add('POST', p, f), del: (p, f) => add('DELETE', p, f) };
}

function match(parts, segs) {
  const params = {};
  const wildcard = parts[parts.length - 1] === '*';
  if (wildcard ? segs.length < parts.length - 1 : segs.length !== parts.length) return null;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p === '*') { params.rest = segs.slice(i); return params; }
    if (p.startsWith(':')) { if (segs[i] === '') return null; params[p.slice(1)] = segs[i]; continue; }
    if (p !== segs[i]) return null;
  }
  return params;
}
