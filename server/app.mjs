// Builds the dev + play servers. Used by server/main.mjs, tests and Tools/smoke.mjs.
import http from 'node:http';
import fs from 'node:fs';
import { guard, parseUrl, sendJson, clientIp } from './lib/http.mjs';
import { createAccessLog } from './lib/accesslog.mjs';
import { buildConfig } from './config.mjs';

export const FORBIDDEN_PORTS = [8789, 3000, 3001, 1111];
export const PUBLIC_PORTS = [1001, 1002];

function makeLogger(cfg) {
  return (level, msg) => {
    if (cfg.quiet && level !== 'error') return;
    const line = `${new Date().toISOString()} [${level}] ${msg}`;
    if (level === 'error') console.error(line); else if (!cfg.quiet) console.log(line);
  };
}

/**
 * @param {object} cfg  result of buildConfig() (or overrides merged onto it)
 */
export async function createApp(cfgIn = {}) {
  const cfg = cfgIn.root ? cfgIn : buildConfig(process.env, cfgIn);
  const log = cfg.log || makeLogger(cfg);
  for (const d of [cfg.dataDir, cfg.submissionsDir, cfg.previewsDir, cfg.backupsDir]) fs.mkdirSync(d, { recursive: true });

  const ctx = { cfg, log, modules: {} };
  const devRoutes = [];
  const playRoutes = [];
  const upgradeHandlers = [];
  const closers = [];
  ctx.devRoutes = devRoutes;
  ctx.playRoutes = playRoutes;
  ctx.onUpgrade = (fn) => upgradeHandlers.push(fn);
  ctx.onClose = (fn) => closers.push(fn);

  // Feature modules register their routes. Each route: (req, res, u) => true if handled.
  const mods = await loadModules();
  for (const m of mods) await m.setup(ctx);

  const notFound = (res) => sendJson(res, 404, { ok: false, error: 'not_found' });
  const access = cfg.accessLog === false ? null : createAccessLog({ dir: cfg.logsDir, now: cfg.now || Date.now });
  ctx.accessLog = access;
  const makeHandler = (routes, name) => guard(async (req, res) => {
    if (access) access.track(name, req, res, clientIp(req));
    const u = parseUrl(req);
    if (!u) return sendJson(res, 400, { ok: false, error: 'bad_url' });
    if (u.pathname === '/health') return sendJson(res, 200, { ok: true, server: name });
    for (const r of routes) {
      if (await r(req, res, u)) return;
    }
    notFound(res);
  }, log);

  const devServer = http.createServer(makeHandler(devRoutes, 'dev'));
  const playServer = http.createServer(makeHandler(playRoutes, 'play'));
  for (const s of [devServer, playServer]) {
    s.headersTimeout = 30_000;
    s.requestTimeout = 120_000;
    s.on('clientError', (err, socket) => { try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch {} });
  }
  playServer.on('upgrade', (req, socket, head) => {
    for (const h of upgradeHandlers) { if (h(req, socket, head)) return; }
    socket.destroy();
  });

  function checkPort(p) {
    if (FORBIDDEN_PORTS.includes(p)) throw new Error(`port ${p} is reserved and must not be used`);
    if (PUBLIC_PORTS.includes(p) && !cfg.allowPublicPorts) throw new Error(`port ${p} is public; only start.bat may use it`);
  }

  const listen = (srv, port) => new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(port, cfg.host, () => { srv.off('error', reject); resolve(srv.address().port); });
  });

  const app = {
    cfg, ctx, devServer, playServer,
    async start() {
      checkPort(cfg.portDev); checkPort(cfg.portPlay);
      app.devPort = await listen(devServer, cfg.portDev);
      app.playPort = await listen(playServer, cfg.portPlay);
      if (!cfg.appUrl) cfg.appUrl = `http://127.0.0.1:${app.devPort}`;
      if (!cfg.playUrl) cfg.playUrl = `http://127.0.0.1:${app.playPort}`;
      for (const m of mods) if (m.started) await m.started(ctx);
      log('info', `dev ${cfg.appUrl} (127.0.0.1:${app.devPort}) / play ${cfg.playUrl} (127.0.0.1:${app.playPort})`);
      return app;
    },
    async close() {
      for (const fn of [...closers].reverse()) { try { await fn(); } catch {} }
      await Promise.all([devServer, playServer].map((s) => new Promise((r) => {
        if (!s.listening) return r();
        s.close(() => r());
        s.closeAllConnections?.();
      })));
    },
  };
  return app;
}

async function loadModules() {
  // Order matters (db/mail first, then features); see server/modules.mjs.
  const m = await import('./modules.mjs');
  return m.default;
}
