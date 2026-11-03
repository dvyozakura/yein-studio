// Core services: database, mailer, rate limiter, audit log.
import path from 'node:path';
import { openDb } from './lib/db.mjs';
import { createMailer } from './lib/mail.mjs';
import { createRateLimiter } from './lib/ratelimit.mjs';

export function setup(ctx) {
  const { cfg } = ctx;
  const db = openDb(path.join(cfg.dataDir, 'yein-dev.sqlite'));
  ctx.db = db;
  ctx.now = () => cfg.now();
  ctx.mail = createMailer(cfg, ctx.log);
  ctx.limits = createRateLimiter(db, ctx.now);
  ctx.audit = (actor, action, target = '', detail = '') => {
    db.run('INSERT INTO audit_log(actor_id, actor_email, action, target, detail, created_at) VALUES(?,?,?,?,?,?)',
      actor?.id ?? null, actor?.email ?? '', action, String(target), typeof detail === 'string' ? detail : JSON.stringify(detail), ctx.now());
  };
  ctx.onClose(() => db.close());
}
