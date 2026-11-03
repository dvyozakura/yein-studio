// yein 共通クライアント: プロフィール保存と WebSocket 接続
// 本番 yein の public/app.js のコピー。yein-dev での変更点(Docs/PORTAL_PATCH.md):
//  - playerId(公開 ID)は端末に作らない。サーバーが join のときに配る
//  - 再接続用の秘密 token を部屋ごとに保存する(roomToken / saveRoomToken)
//  - connect() に ?k=<アクセスキー> を付けられる(yein Studio の内蔵サーバー用)
export const AVATARS = ["🐱", "🐶", "🦊", "🐼", "🐸", "🐙", "🦄", "🐧", "🍙", "🍣", "🍩", "🌵", "👻", "🤖", "🎃", "🦖"];

export function profile() {
  let p = { name: "", avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)] };
  try {
    const s = JSON.parse(localStorage.getItem("yein.profile") || "null");
    if (s && typeof s === "object") p = { ...p, name: String(s.name || ""), avatar: String(s.avatar || p.avatar) };
  } catch {}
  return p;
}
export function saveProfile(p) {
  try { localStorage.setItem("yein.profile", JSON.stringify({ name: p.name, avatar: p.avatar })); } catch {}
}

// 再接続用の秘密 token(部屋ごと。slot は Studio の並べプレビューで同じブラウザに複数人いるとき用)
const tokenKey = (code, slot) => `yein.tok.${code}${slot ? "." + slot : ""}`;
export function roomToken(code, slot) {
  try { return localStorage.getItem(tokenKey(code, slot)) || null; } catch { return null; }
}
export function saveRoomToken(code, slot, token) {
  try { if (token) localStorage.setItem(tokenKey(code, slot), token); else localStorage.removeItem(tokenKey(code, slot)); } catch {}
}

// 自動再接続つき WebSocket
export function connect(onMessage, onStatus = () => {}, { accessKey = "" } = {}) {
  const url = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws" + (accessKey ? "?k=" + encodeURIComponent(accessKey) : "");
  let ws = null, closedByUser = false, retry = 0, queue = [];
  function open() {
    ws = new WebSocket(url);
    ws.onopen = () => { retry = 0; onStatus("open"); for (const m of queue) ws.send(m); queue = []; };
    ws.onmessage = (e) => { try { onMessage(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    ws.onclose = () => {
      onStatus("closed");
      if (closedByUser) return;
      const wait = Math.min(8000, 500 * 2 ** retry++);
      setTimeout(open, wait);
    };
    ws.onerror = () => {};
  }
  open();
  return {
    send(msg) {
      const s = JSON.stringify(msg);
      if (ws && ws.readyState === 1) ws.send(s); else queue.push(s);
    },
    close() { closedByUser = true; ws?.close(); },
    get isOpen() { return ws?.readyState === 1; },
  };
}
