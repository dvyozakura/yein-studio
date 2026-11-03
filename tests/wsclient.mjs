// Tiny WebSocket client for tests (masks frames as a browser would; can send raw/oversized frames).
import http from 'node:http';
import crypto from 'node:crypto';

export function wsConnect(base, { origin, path = '/ws' } = {}) {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const headers = {
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Key': key,
      'Sec-WebSocket-Version': '13',
    };
    if (origin !== null) headers.Origin = origin ?? u.origin;
    const req = http.request({ host: u.hostname, port: u.port, path, headers });
    req.on('response', (res) => reject(Object.assign(new Error(`upgrade refused ${res.statusCode}`), { status: res.statusCode })));
    req.on('error', reject);
    req.on('upgrade', (res, socket, head) => {
      const c = new Client(socket);
      if (head.length) c._data(head);
      resolve(c);
    });
    req.end();
  });
}

class Client {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.messages = [];
    this.waiters = [];
    this.closed = false;
    this.closeCode = null;
    socket.on('data', (d) => this._data(d));
    socket.on('close', () => { this.closed = true; this._wake(); });
    socket.on('error', () => {});
  }
  _data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const op = b[0] & 0x0f;
      let len = b[1] & 0x7f;
      let off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = b.readUInt32BE(6); off = 10; }
      if (b.length < off + len) return;
      const payload = b.subarray(off, off + len);
      this.buf = b.subarray(off + len);
      if (op === 1) {
        let m;
        try { m = JSON.parse(payload.toString('utf8')); } catch { m = payload.toString('utf8'); }
        this.messages.push(m);
      } else if (op === 8) {
        this.closeCode = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
        this.closed = true;
        this.socket.end();
      } else if (op === 9) {
        this._frame(0xA, payload);
      }
      this._wake();
    }
  }
  _wake() {
    for (const w of this.waiters.slice()) w();
  }
  _frame(op, payload, { fin = true } = {}) {
    const mask = crypto.randomBytes(4);
    const len = payload.length;
    let h;
    if (len < 126) h = Buffer.from([(fin ? 0x80 : 0) | op, 0x80 | len]);
    else if (len < 65536) { h = Buffer.alloc(4); h[0] = (fin ? 0x80 : 0) | op; h[1] = 0x80 | 126; h.writeUInt16BE(len, 2); }
    else { h = Buffer.alloc(10); h[0] = (fin ? 0x80 : 0) | op; h[1] = 0x80 | 127; h.writeUInt32BE(0, 2); h.writeUInt32BE(len, 6); }
    const p = Buffer.from(payload);
    for (let i = 0; i < p.length; i++) p[i] ^= mask[i & 3];
    try { this.socket.write(Buffer.concat([h, mask, p])); } catch {}
  }
  send(obj) {
    this._frame(1, Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj)));
  }
  /** Wait for the next message matching pred (searching already-received ones first, consuming it). */
  next(pred = () => true, timeout = 3000) {
    const p = typeof pred === 'string' ? (m) => m && m.type === pred : pred;
    return new Promise((resolve, reject) => {
      const check = () => {
        const i = this.messages.findIndex(p);
        if (i >= 0) {
          const [m] = this.messages.splice(i, 1);
          done();
          resolve(m);
          return true;
        }
        if (this.closed) { done(); reject(new Error(`closed while waiting (code ${this.closeCode})`)); return true; }
        return false;
      };
      const done = () => { clearTimeout(timer); this.waiters = this.waiters.filter((w) => w !== check); };
      const timer = setTimeout(() => { done(); reject(new Error('timeout waiting for message')); }, timeout);
      if (!check()) this.waiters.push(check);
    });
  }
  waitClose(timeout = 3000) {
    return new Promise((resolve, reject) => {
      if (this.closed) return resolve(this.closeCode);
      const check = () => { if (this.closed) { clearTimeout(timer); resolve(this.closeCode); } };
      const timer = setTimeout(() => reject(new Error('timeout waiting for close')), timeout);
      this.waiters.push(check);
    });
  }
  close() { try { this._frame(8, Buffer.from([0x03, 0xe8])); this.socket.end(); } catch {} }
}

/** Join a room (production protocol); returns {ws, id, token, room, seed}. */
export async function joinRoom(base, code, { name = 'P', token, origin, path } = {}) {
  const ws = await wsConnect(base, { origin, path });
  ws.send({ type: 'join', code, name, token });
  const m = await ws.next((x) => x.type === 'joined' || x.type === 'error');
  if (m.type === 'error') { ws.close(); const e = new Error(m.error); e.code = m.error; throw e; }
  return { ws, id: m.playerId, token: m.token || token, room: m.room, seed: m.seed };
}

/** Wait until nothing matching pred arrives for ms (returns true if nothing came). */
export async function quiet(ws, pred, ms = 300) {
  try { await ws.next(pred, ms); return false; } catch { return true; }
}
