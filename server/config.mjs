// Configuration: .env loading + building a config object from environment variables.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Minimal .env parser (KEY=VALUE, # comments, optional quotes). Does not override existing env. */
export function loadEnvFile(file, env = process.env) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return false; }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!(key in env)) env[key] = val;
  }
  return true;
}

function int(v, def) {
  if (v === undefined || v === '') return def;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n < 65536 ? n : def;
}

/**
 * Build the runtime config. Everything that touches disk can be redirected with env vars
 * so tests run entirely inside a temp folder.
 */
export function buildConfig(env = process.env, overrides = {}) {
  const dataDir = path.resolve(env.DATA_DIR || path.join(ROOT, 'data'));
  const base = path.dirname(dataDir); // submissions/previews/backups live next to data/
  const portDev = int(env.PORT_DEV, 0);
  const portPlay = int(env.PORT_PLAY, 0);
  const cfg = {
    root: ROOT,
    dataDir,
    submissionsDir: path.resolve(env.SUBMISSIONS_DIR || path.join(base, 'submissions')),
    previewsDir: path.resolve(env.PREVIEWS_DIR || path.join(base, 'previews')),
    backupsDir: path.resolve(env.BACKUPS_DIR || path.join(base, 'backups')),
    releasesDir: path.resolve(env.RELEASES_DIR || path.join(ROOT, 'releases')),
    logsDir: path.resolve(env.LOGS_DIR || path.join(ROOT, 'Logs')),
    mailLog: path.resolve(env.MAIL_LOG || path.join(env.LOGS_DIR || path.join(ROOT, 'Logs'), 'mail.log')),
    // Publishing target. No default on purpose: unset = publishing refused.
    gamesDir: env.YEIN_GAMES_DIR ? path.resolve(env.YEIN_GAMES_DIR) : null,
    dictPath: env.YOZAKURA_DICT || 'C:\\Users\\izumi shota\\source\\yein\\data\\dictionary.sqlite',
    appUrl: (env.APP_URL || '').replace(/\/+$/, ''),
    playUrl: (env.PLAY_URL || '').replace(/\/+$/, ''),
    adminEmail: (env.ADMIN_EMAIL || '').trim().toLowerCase(),
    devMail: env.DEV_MAIL !== '0', // safest default: never send unless explicitly DEV_MAIL=0
    resendKey: env.RESEND_API_KEY || '',
    mailFrom: env.MAIL_FROM || 'yein dev <noreply@mail.yein.jp>',
    portDev,
    portPlay,
    host: '127.0.0.1',
    now: () => Date.now(),
    quiet: false,
    ...overrides,
  };
  return cfg;
}
