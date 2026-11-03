import fs from 'node:fs';
import path from 'node:path';

export function isInside(child, parent) {
  const c = path.resolve(child);
  const p = path.resolve(parent);
  return c.startsWith(p + path.sep);
}

/** Remove a directory only if it lives strictly inside `root` (server-owned data folders). */
export function removeInside(dir, root) {
  if (!dir || !isInside(dir, root)) throw new Error('refusing to remove outside data root');
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}

/** Recursively copy a directory (regular files and folders only). */
export function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const d of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, d.name);
    const t = path.join(dest, d.name);
    const st = fs.lstatSync(s);
    if (st.isDirectory()) copyDir(s, t);
    else if (st.isFile()) fs.copyFileSync(s, t, fs.constants.COPYFILE_EXCL);
    else throw new Error(`refusing to copy special file ${d.name}`);
  }
}

/**
 * fs.renameSync with retries: on Windows, antivirus / indexers briefly lock freshly written files,
 * which makes renaming their folder fail with EPERM / EBUSY / EACCES.
 */
export function renameRetry(from, to, tries = 8) {
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      if (i >= tries - 1 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      const until = Date.now() + 60 * (i + 1);
      while (Date.now() < until) { /* short synchronous back-off */ }
    }
  }
}

export function dirSize(dir) {
  let n = 0;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) n += dirSize(p); else if (d.isFile()) n += fs.statSync(p).size;
  }
  return n;
}
