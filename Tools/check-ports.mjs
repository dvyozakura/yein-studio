// node Tools/check-ports.mjs
// Fails if a process started from THIS repository listens on 1001/1002/8789/3000/3001/1111.
// (Other owners, e.g. production yein on 8789, are reported but do not fail.)
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..').toLowerCase();
const PORTS = [1001, 1002, 8789, 3000, 3001, 1111];

function listeners() {
  const out = new Map(); // port -> Set(pid)
  if (process.platform === 'win32') {
    const r = spawnSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' });
    const r6 = spawnSync('netstat', ['-ano', '-p', 'TCPv6'], { encoding: 'utf8' });
    for (const line of `${r.stdout || ''}\n${r6.stdout || ''}`.split(/\r?\n/)) {
      const m = line.trim().split(/\s+/);
      if (m.length < 5 || !/LISTEN/i.test(m[3])) continue;
      const port = Number(m[1].split(':').pop());
      if (PORTS.includes(port)) {
        if (!out.has(port)) out.set(port, new Set());
        out.get(port).add(Number(m[4]));
      }
    }
  } else {
    const r = spawnSync('sh', ['-c', 'ss -ltnp 2>/dev/null || netstat -ltnp 2>/dev/null'], { encoding: 'utf8' });
    for (const line of (r.stdout || '').split('\n')) {
      for (const port of PORTS) {
        if (new RegExp(`:${port}\\s`).test(line)) {
          const pid = Number((line.match(/pid=(\d+)/) || line.match(/(\d+)\//) || [])[1]);
          if (!out.has(port)) out.set(port, new Set());
          out.get(port).add(pid || -1);
        }
      }
    }
  }
  return out;
}

function commandLine(pid) {
  if (process.platform !== 'win32') return '';
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
    `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`], { encoding: 'utf8', timeout: 20000 });
  return (r.stdout || '').trim();
}

let fail = 0;
const found = listeners();
for (const port of PORTS) {
  const pids = found.get(port);
  if (!pids) { console.log(`port ${port}: free`); continue; }
  for (const pid of pids) {
    const cmd = commandLine(pid);
    const ours = pid === process.pid || cmd.toLowerCase().includes(root) || cmd.toLowerCase().includes('yein-dev');
    if (ours) { fail++; console.error(`port ${port}: LISTENING by pid ${pid} from this repo -> FAIL (${cmd.slice(0, 120)})`); }
    else console.log(`port ${port}: in use by pid ${pid} (not this repo; ok)`);
  }
}
console.log(fail ? 'check-ports: FAIL' : 'check-ports: ok');
process.exit(fail ? 1 : 0);
