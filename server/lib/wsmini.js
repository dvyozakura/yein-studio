// Minimal WebSocket server (RFC 6455), dependency-free. Text frames only.
// Written from scratch for yein-dev (production lib/wsmini.js could not be read; see Docs/BLOCKERS.md).
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export class WsConnection extends EventEmitter {
  constructor(socket, { maxPayload = 300 * 1024 } = {}) {
    super();
    this.socket = socket;
    this.maxPayload = maxPayload;
    this.buf = Buffer.alloc(0);
    this.fragments = [];
    this.fragSize = 0;
    this.closed = false;
    this.alive = true;
    socket.setNoDelay(true);
    socket.on('data', (d) => this._onData(d));
    socket.on('close', () => this._finish(this._closeCode ?? 1006));
    socket.on('error', () => this._finish(this._closeCode ?? 1006));
  }

  _finish(code, reason = '') {
    if (this.closed) return;
    this.closed = true;
    try { this.socket.destroy(); } catch {}
    this.emit('close', code, reason);
  }

  _onData(d) {
    if (this.closed || this._closeCode !== undefined) return;
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    try {
      while (this._closeCode === undefined && this._parse()) { /* keep parsing */ }
    } catch {
      this.close(1002, 'protocol error');
    }
  }

  _parse() {
    const b = this.buf;
    if (b.length < 2) return false;
    const fin = (b[0] & 0x80) !== 0;
    const rsv = b[0] & 0x70;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let off = 2;
    if (rsv) { this.close(1002, 'rsv'); return false; }
    if (!masked) { this.close(1002, 'unmasked'); return false; }
    if (len === 126) {
      if (b.length < 4) return false;
      len = b.readUInt16BE(2);
      off = 4;
    } else if (len === 127) {
      if (b.length < 10) return false;
      const hi = b.readUInt32BE(2);
      const lo = b.readUInt32BE(6);
      if (hi !== 0) { this.close(1009, 'too big'); return false; }
      len = lo;
      off = 10;
    }
    if (opcode < 8 && this.fragSize + len > this.maxPayload) { this.close(1009, 'message too big'); return false; }
    if (opcode >= 8 && (len > 125 || !fin)) { this.close(1002, 'bad control frame'); return false; }
    if (b.length < off + 4 + len) return false;
    const mask = b.subarray(off, off + 4);
    const payload = Buffer.from(b.subarray(off + 4, off + 4 + len));
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    this.buf = b.subarray(off + 4 + len);

    switch (opcode) {
      case 0x0: // continuation
        if (!this.fragments.length) { this.close(1002, 'unexpected continuation'); return false; }
        this.fragments.push(payload);
        this.fragSize += payload.length;
        if (fin) this._deliver();
        break;
      case 0x1: // text
      case 0x2: // binary
        if (this.fragments.length) { this.close(1002, 'expected continuation'); return false; }
        this.fragOpcode = opcode;
        this.fragments.push(payload);
        this.fragSize = payload.length;
        if (fin) this._deliver();
        break;
      case 0x8: { // close
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
        this.close(code === 1005 ? 1000 : code);
        return false;
      }
      case 0x9: // ping
        this._sendFrame(0xA, payload);
        break;
      case 0xA: // pong
        this.alive = true;
        break;
      default:
        this.close(1002, 'bad opcode');
        return false;
    }
    return !this.closed;
  }

  _deliver() {
    const data = Buffer.concat(this.fragments);
    const op = this.fragOpcode;
    this.fragments = [];
    this.fragSize = 0;
    if (op !== 0x1) { this.close(1003, 'text only'); return; }
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { this.close(1007, 'bad utf-8'); return; }
    this.emit('message', text);
  }

  _sendFrame(opcode, payload) {
    if (this.closed) return;
    if (this._closeCode !== undefined && opcode !== 0x8) return; // closing: nothing but the close frame
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.from([0x80 | opcode, len]);
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode; header[1] = 126; header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode; header[1] = 127; header.writeUInt32BE(0, 2); header.writeUInt32BE(len, 6);
    }
    try { this.socket.write(Buffer.concat([header, payload])); } catch { this._finish(1006); }
  }

  send(text) {
    this._sendFrame(0x1, Buffer.from(String(text), 'utf8'));
  }

  close(code = 1000, reason = '') {
    if (this.closed || this._closeCode !== undefined) return;
    this._closeCode = code;
    const r = Buffer.from(String(reason).slice(0, 100));
    const p = Buffer.alloc(2 + r.length);
    p.writeUInt16BE(code, 0);
    r.copy(p, 2);
    this._sendFrame(0x8, p);
    try { this.socket.end(); } catch {}
    // Give the peer time to read the close frame and hang up (destroying early can reset the
    // connection on Windows before the close frame is read).
    setTimeout(() => this._finish(code, reason), 2000).unref();
  }

  ping() {
    this._sendFrame(0x9, Buffer.alloc(0));
  }
}

/**
 * Complete a WebSocket handshake. Returns a WsConnection or null (socket destroyed).
 */
export function acceptUpgrade(req, socket, head, opts = {}) {
  const key = req.headers['sec-websocket-key'];
  const upgrade = String(req.headers.upgrade || '').toLowerCase();
  if (upgrade !== 'websocket' || typeof key !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(key) || req.headers['sec-websocket-version'] !== '13') {
    try { socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); } catch {}
    return null;
  }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const ws = new WsConnection(socket, opts);
  // Bytes that arrived with the upgrade request are parsed after the caller attached its listeners.
  if (head && head.length) setImmediate(() => ws._onData(head));
  return ws;
}

export function rejectUpgrade(socket, status = 403, text = 'Forbidden') {
  try { socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch {}
}

/** Heartbeat: ping every interval, drop connections that did not pong. */
export function startHeartbeat(getConnections, intervalMs = 30_000) {
  const t = setInterval(() => {
    for (const ws of getConnections()) {
      if (!ws.alive) { ws._finish(1006, 'timeout'); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, intervalMs);
  t.unref();
  return () => clearInterval(t);
}
