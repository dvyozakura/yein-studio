// node Tools/test.mjs [extra node --test args]
// Runs node --test over tests/ with every data path pointed at a temp folder and random ports.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yein-dev-run-'));
const env = {
  ...process.env,
  DATA_DIR: path.join(tmp, 'data'),
  YEIN_GAMES_DIR: path.join(tmp, 'games'),
  MAIL_LOG: path.join(tmp, 'mail.log'),
  LOGS_DIR: path.join(tmp, 'logs'),
  RELEASES_DIR: path.join(tmp, 'releases'),
  DEV_MAIL: '1',
  PORT_DEV: '0',
  PORT_PLAY: '0',
  APP_URL: '',
  PLAY_URL: '',
  RESEND_API_KEY: '',
};
const files = fs.readdirSync(path.join(root, 'tests'))
  .filter((f) => f.endsWith('.test.mjs'))
  .map((f) => path.join('tests', f));
const extra = process.argv.slice(2);
const r = spawnSync(process.execPath, ['--test', '--test-concurrency=4', ...extra, ...files], { cwd: root, env, stdio: 'inherit' });
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
process.exit(r.status ?? 1);
