// 依存ゼロの小さな zip（倉庫が投稿を開く・配る zip を作る）。作るのは「ふつうの zip」（deflate・UTF-8 の名前）。
// 読むのは、Hub が作った zip と、同じ形のもの。名前と大きさを確かめながら開く（外へ出る名前・大きすぎるものは断る）。
import zlib from "node:zlib";

const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(buf) { if (typeof zlib.crc32 === "function") return zlib.crc32(buf) >>> 0; let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function safeName(name) {
  if (typeof name !== "string" || !name || name.length > 300 || name.includes("\\") || name.includes("\0") || name.startsWith("/") || /^[A-Za-z]:/.test(name)) return false;
  return name.split("/").every((p) => p !== "" && p !== "." && p !== "..");
}
const dosTime = (d) => ({ time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() });

// entries: [{ name: "a/b.txt", data: Buffer, mtime?: ms, mode?: 0o755 }]
export function zipFiles(entries) {
  const parts = [], central = [];
  let offset = 0;
  for (const e of entries) {
    if (!safeName(e.name)) throw new Error("zip に入れられない名前です: " + e.name);
    const name = Buffer.from(e.name, "utf8");
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
    const def = raw.length ? zlib.deflateRawSync(raw, { level: 6 }) : raw;
    const store = def.length >= raw.length;
    const body = store ? raw : def;
    const crc = crc32(raw), { time, date } = dosTime(new Date(e.mtime || Date.now()));
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(store ? 0 : 8, 8);
    head.writeUInt16LE(time, 10); head.writeUInt16LE(date, 12); head.writeUInt32LE(crc, 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(name.length, 26);
    parts.push(head, name, body);
    const c = Buffer.alloc(46);
    // mode があれば Unix の印を付ける（Mac でひらいたとき、実行できるように）
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(e.mode ? (3 << 8) | 20 : 20, 4); if (e.mode) c.writeUInt32LE(((0o100000 | (e.mode & 0o777)) << 16) >>> 0, 38);
     c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(store ? 0 : 8, 10);
    c.writeUInt16LE(time, 12); c.writeUInt16LE(date, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

// 開く。maxFiles・maxBytes を超えたら止める
export function unzip(buf, { maxFiles = 5000, maxBytes = 1100 * 1024 * 1024 } = {}) {
  let at = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { at = i; break; }
  if (at < 0) throw new Error("zip として読めません");
  const count = buf.readUInt16LE(at + 10), cdSize = buf.readUInt32LE(at + 12), cdOff = buf.readUInt32LE(at + 16);
  if (count > maxFiles) throw new Error("ファイルの数が多すぎます");
  if (cdOff + cdSize > buf.length) throw new Error("zip がこわれています");
  const out = []; let p = cdOff, total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error("zip がこわれています");
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), attrs = buf.readUInt32LE(p + 38), lho = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + xlen + clen;
    if (name.endsWith("/")) continue; // フォルダだけの行
    if (!safeName(name)) throw new Error("zip の中に、使えない名前があります: " + name.slice(0, 80));
    if (((attrs >>> 16) & 0xf000) === 0xa000) throw new Error("zip の中に、リンクがあります: " + name.slice(0, 80));
    total += usize; if (total > maxBytes) throw new Error("開いたあとの大きさが上限を超えます");
    if (lho + 30 > buf.length || buf.readUInt32LE(lho) !== 0x04034b50) throw new Error("zip がこわれています");
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    if (start + csize > buf.length) throw new Error("zip がこわれています");
    const body = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = Buffer.from(body);
    else if (method === 8) data = zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, usize) });
    else throw new Error("この zip のちぢめ方には対応していません");
    if (data.length !== usize || crc32(data) !== crc) throw new Error("zip の中身がこわれています: " + name.slice(0, 80));
    out.push({ name, data });
  }
  return out;
}
