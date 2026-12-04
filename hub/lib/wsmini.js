// 依存ゼロの最小 WebSocket サーバー（RFC 6455 のテキスト/ping/pong/close のみ）
// yein が使う範囲だけ。npm install 不要で動かすために同梱している。
import crypto from "node:crypto";
import { EventEmitter } from "node:events";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE = 2 * 1024 * 1024;

export class WebSocket extends EventEmitter {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  OPEN = 1;
  constructor(socket) {
    super();
    this.socket = socket;
    this.readyState = WebSocket.OPEN;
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
    this.emit("close");
  }
  _onData(d) {
    this._buf = this._buf.length ? Buffer.concat([this._buf, d]) : d;
    while (true) {
      const b = this._buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0, op = b[0] & 0x0f, masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      if (len > MAX_MESSAGE) return this.terminate(); // 2MB 上限（server.js 側でさらに 1MB に制限）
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
      if (this._frag.size > MAX_MESSAGE) { this._frag = null; return this.terminate(); } // 分割して送られても合計 2MB まで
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
    const p = Buffer.alloc(2); p.writeUInt16BE(code);
    this._write(0x8, p);
    setTimeout(() => this.terminate(), 500);
  }
  terminate() { try { this.socket.destroy(); } catch {} this._closed(); }
}

export class WebSocketServer extends EventEmitter {
  constructor({ server, path = "/ws" }) {
    super();
    this.clients = new Set();
    server.on("upgrade", (req, socket, head) => {
      let url = null;
      try { url = new URL(req.url, "http://x"); } catch {}
      if (!url || url.pathname !== path || String(req.headers.upgrade || "").toLowerCase() !== "websocket" || !req.headers["sec-websocket-key"]) {
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n"); socket.destroy(); return;
      }
      const accept = crypto.createHash("sha1").update(req.headers["sec-websocket-key"] + GUID).digest("base64");
      socket.write(["HTTP/1.1 101 Switching Protocols", "Upgrade: websocket", "Connection: Upgrade", `Sec-WebSocket-Accept: ${accept}`, "", ""].join("\r\n"));
      socket.setNoDelay(true);
      const ws = new WebSocket(socket);
      this.clients.add(ws);
      ws.on("close", () => this.clients.delete(ws));
      if (head && head.length) ws._onData(head);
      this.emit("connection", ws, req);
    });
  }
}
