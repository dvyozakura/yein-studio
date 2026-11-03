// Where Studio finds the code it shares with the server.
// Development: the repository root (../). Packaged app: app-shared/ (copied by scripts/sync.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const STUDIO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(STUDIO_DIR, '..');
export const SHARED_ROOT = fs.existsSync(path.join(repoRoot, 'server', 'play', 'standalone.mjs'))
  ? repoRoot
  : path.join(STUDIO_DIR, 'app-shared');

export const TEMPLATES_DIR = path.join(STUDIO_DIR, 'templates');
export const PLAY_PUBLIC_DIR = path.join(SHARED_ROOT, 'play-public');

export function sharedPath(rel) {
  return path.join(SHARED_ROOT, rel);
}

export function importShared(rel) {
  return import(pathToFileURL(sharedPath(rel)).href);
}
