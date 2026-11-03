// 依存ゼロの最小 WebSocket サーバー（RFC 6455 のテキスト/ping/pong/close のみ）
// 本番 yein の lib/wsmini.js のコピー。yein-dev での変更点(Docs/PORTAL_PATCH.md):
//  - 1メッセージの上限を maxPayload で指定できる(既定 2MB。play-dev は 300KB)。超えたら close(1009)
//  - 断片化したメッセージの合計にも上限をかける
//  - 2ポートを1プロセスで扱うため、upgrade の受け付けを関数(acceptUpgrade)でも呼べるようにした
//  - 死んだ接続の掃除(本番 server.js の setInterval)を startHeartbeat() として切り出した
import crypto from "node:crypto";
import { EventEmitter } from "node:events";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export class WebSocket extends EventEmitter {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  OPEN = 1;
  constructor(socket, { maxPayload = 2 * 1024 * 1024 } = {}) {
    super();
    this.socket = socket;
    this.maxPayload = maxPayload;
    this.readyState = WebSocket.OPEN;
    this.closeCode = null;
    this._buf = Buffer.alloc(0);
    this._frag = null;
    socket.on("data", (d) => this._onData(d));
    socket.on("close", () => this._closed());
    socket.on("error", () => this._closed());
    socket.on("end", () => this._closed());
  }
  _closed() {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    this.emit("close", this.closeCode ?? 1006);
  }
  _onData(d) {
    if (this.readyState !== WebSocket.OPEN) return;
    this._buf = this._buf.length ? Buffer.concat([this._buf, d]) : d;
    while (this.readyState === WebSocket.OPEN) {
      const b = this._buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      const fragSize = this._frag ? this._frag.size : 0;
      if (op < 8 && len + fragSize > this.maxPayload) return this.close(1009); // 大きすぎるメッセージ
      const mlen = masked ? 4 : 0;
      if (b.length < off + mlen + len) return;
      let payload = b.subarray(off + mlen, off + mlen + len);
      if (masked) {
        const mask = b.subarray(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this._buf = b.subarray(off + mlen + len);
      this._onFrame(fin, op, payload);
    }
  }
  _onFrame(fin, op, payload) {
    if (op === 0x8) { this.close(); return; }
    if (op === 0x9) { this._write(0xa, payload); return; }
    if (op === 0xa) { this.emit("pong"); return; }
    if (op === 0x1 || op === 0x2 || op === 0x0) {
      if (op !== 0x0) this._frag = { op, parts: [payload], size: payload.length };
      else if (this._frag) { this._frag.parts.push(payload); this._frag.size += payload.length; }
      else return;
      if (fin) {
        const data = Buffer.concat(this._frag.parts); const kind = this._frag.op; this._frag = null;
        if (kind === 0x1) this.emit("message", data.toString("utf8")); else this.emit("message", data);
      }
    }
  }
  _write(op, payload = Buffer.alloc(0)) {
    if (this.readyState !== WebSocket.OPEN && op !== 0x8) return;
    const len = payload.length;
    let head;
    if (len < 126) head = Buffer.from([0x80 | op, len]);
    else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
    try { this.socket.write(Buffer.concat([head, payload])); } catch {}
  }
  send(text) { this._write(0x1, Buffer.from(String(text), "utf8")); }
  ping() { this._write(0x9); }
  close(code = 1000) {
    if (this.readyState >= WebSocket.CLOSING) return;
    this.readyState = WebSocket.CLOSING;
    this.closeCode = code;
    const p = Buffer.alloc(2); p.writeUInt16BE(code);
    this._write(0x8, p);
    try { this.socket.end(); } catch {}
    setTimeout(() => this.terminate(), 500).unref?.();
  }
  terminate() { try { this.socket.destroy(); } catch {} this._closed(); }
}

/** upgrade リクエストを受け付けて WebSocket を返す(不正なら 400 を返して null)。 */
export function acceptUpgrade(req, socket, head, opts = {}) {
  if (String(req.headers.upgrade || "").toLowerCase() !== "websocket" || !req.headers["sec-websocket-key"]) {
    try { socket.write("HTTP/1.1 400 Bad Request\r\n\r\n"); socket.destroy(); } catch {}
    return null;
  }
  const accept = crypto.createHash("sha1").update(req.headers["sec-websocket-key"] + GUID).digest("base64");
  socket.write(["HTTP/1.1 101 Switching Protocols", "Upgrade: websocket", "Connection: Upgrade", `Sec-WebSocket-Accept: ${accept}`, "", ""].join("\r\n"));
  socket.setNoDelay(true);
  const ws = new WebSocket(socket, opts);
  // upgrade と一緒に届いたバイトは、呼び出し側がリスナーを付けた後で読む
  if (head && head.length) setImmediate(() => ws._onData(head));
  return ws;
}

/** 本番 server.js の「死んだ接続の掃除」と同じ処理を関数にしたもの。止める関数を返す。 */
export function startHeartbeat(getClients, ms = 30_000) {
  const t = setInterval(() => {
    for (const ws of getClients()) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, ms);
  t.unref?.();
  return () => clearInterval(t);
}

export function rejectUpgrade(socket, status = 403, text = "Forbidden") {
  try { socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch {}
}

export class WebSocketServer extends EventEmitter {
  constructor({ server, path = "/ws", maxPayload } = {}) {
    super();
    this.clients = new Set();
    this.maxPayload = maxPayload;
    if (server) {
      server.on("upgrade", (req, socket, head) => {
        const url = new URL(req.url, "http://x");
        if (url.pathname !== path) { socket.write("HTTP/1.1 400 Bad Request\r\n\r\n"); socket.destroy(); return; }
        this.handleUpgrade(req, socket, head);
      });
    }
  }
  handleUpgrade(req, socket, head) {
    const ws = acceptUpgrade(req, socket, head, { maxPayload: this.maxPayload });
    if (!ws) return null;
    this.clients.add(ws);
    ws.on("close", () => this.clients.delete(ws));
    this.emit("connection", ws, req);
    return ws;
  }
}
