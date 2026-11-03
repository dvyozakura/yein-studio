// Static pages for dev.yein.jp (public/). Loaded last so API routes win.
import path from 'node:path';
import { safeJoin, serveFile } from '../lib/http.mjs';

export const DEV_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

export function setup(ctx) {
  const root = path.join(ctx.cfg.root, 'public');
  ctx.devRoutes.push(async (req, res, u) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    let segs = u.segments.slice(1);
    if (segs.length === 0 || (segs.length === 1 && segs[0] === '')) segs = ['index.html'];
    if (segs[segs.length - 1] === '') segs = [...segs.slice(0, -1), 'index.html'];
    const file = safeJoin(root, segs);
    if (!file) return false;
    const headers = { 'Content-Security-Policy': DEV_CSP, 'X-Frame-Options': 'DENY' };
    if (serveFile(req, res, file, headers)) return true;
    if (!path.extname(file)) return serveFile(req, res, file + '.html', headers);
    return false;
  });
}
