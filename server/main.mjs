// Entry point: node server/main.mjs  (start.bat runs this with PORT_DEV=1001 PORT_PLAY=1002)
import path from 'node:path';
import { ROOT, loadEnvFile, buildConfig } from './config.mjs';
import { createApp } from './app.mjs';

loadEnvFile(path.join(ROOT, '.env'));
const cfg = buildConfig(process.env, { allowPublicPorts: process.env.YEIN_START_BAT === '1' });
const app = await createApp(cfg);
await app.start();

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  await app.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('uncaughtException', (e) => console.error('[uncaught]', e?.stack || e));
process.on('unhandledRejection', (e) => console.error('[unhandled]', e?.stack || e));
