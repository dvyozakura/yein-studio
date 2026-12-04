// プレビューの1席ぶん。本番の public/room.html と同じ役目をする:
// ゲーム（yein-sdk.js）からの頼みを Hub の部屋へ中継し、届いたものをゲームへ渡す。
// ゲームは sandbox の iframe の中（allow-same-origin なし）。やりとりは postMessage だけで、相手は e.source で確かめる。
const q = new URLSearchParams(location.search);
const project = q.get("p") || "", seat = Number(q.get("seat") || 0), seats = Number(q.get("seats") || 1), run = q.get("run") || "";
const NAMES = ["あなた", "たろう", "はなこ", "ぽち", "みけ", "じろう", "さくら", "ゆき"];
const AVATARS = ["🐱", "🐶", "🦊", "🐼", "🐸", "🐙", "🦄", "🐧"];
const playerId = `hub${seat}-${run}`.slice(0, 40);
const $ = (id) => document.getElementById(id);
const frame = $("game"), cover = $("cover");

let ws = null, wantOnline = true, retry = 0, retryTimer = null;
let room = null, me = null, seed = null, frameReady = false, pending = [], shownGen = -1, gen = 0;
const toHub = (m) => { try { window.parent.postMessage({ yeinHubSeat: true, seat, run, ...m }, location.origin); } catch {} };
const log = (level, text) => toHub({ type: "log", level, text });
const wsSend = (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
const toFrame = (m) => { if (frameReady && frame.contentWindow) frame.contentWindow.postMessage({ yein: true, ...m }, "*"); else if (m.type === "state") pending.push(m); };

// ---- ゲームの localStorage の代わり（席ごと・ゲームごとに Hub のブラウザへ残す）----
const GS_MAX = 256 * 1024;
const gsPrefix = (area) => `hubgs:${project}:${seat}:${area}:`;
const gsStore = (area) => { try { return area === "session" ? sessionStorage : localStorage; } catch { return null; } };
function storageSnapshot() {
  const out = { local: {}, session: {} };
  for (const area of ["local", "session"]) {
    const st = gsStore(area); if (!st) continue; const pre = gsPrefix(area);
    try { for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && k.startsWith(pre)) out[area][k.slice(pre.length)] = st.getItem(k); } } catch {}
  }
  return out;
}
function storageWrite(m) {
  const area = m.area === "session" ? "session" : "local";
  const st = gsStore(area); if (!st) return; const pre = gsPrefix(area);
  try {
    if (m.op === "clear") { const ks = []; for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && k.startsWith(pre)) ks.push(k); } ks.forEach((k) => st.removeItem(k)); return; }
    const key = String(m.key ?? "").slice(0, 200);
    if (m.op === "remove") return st.removeItem(pre + key);
    if (m.op === "set") {
      const value = String(m.value ?? "");
      let used = 0; for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && k.startsWith(pre) && k !== pre + key) used += k.length + (st.getItem(k) || "").length; }
      if (used + key.length + value.length > GS_MAX) return log("warn", "保存できる量（256KB）を超えたので、保存しませんでした");
      st.setItem(pre + key, value);
    }
  } catch {}
}

// ---- 表示 ----
let toastTimer = null;
function toast(text) { const t = $("toast"); t.textContent = text; t.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 2600); }
function showCover(title, text = "", results = null) {
  cover.hidden = false; $("coverTitle").textContent = title; $("coverText").textContent = text;
  const list = $("ranking"); list.textContent = ""; list.hidden = true;
  if (results && Array.isArray(results.ranking) && results.ranking.length) {
    list.hidden = false;
    results.ranking.slice(0, 16).forEach((r, i) => {
      const p = room?.players.find((x) => x.id === r.playerId);
      const li = document.createElement("li");
      const no = document.createElement("b"); no.textContent = String(i + 1);
      const av = document.createElement("span"); av.textContent = p?.avatar || "?";
      const nm = document.createElement("span"); nm.textContent = p?.name || "?";
      const lb = document.createElement("span"); lb.textContent = r.label == null ? "" : String(r.label);
      li.append(no, av, nm, lb); list.append(li);
    });
  }
  $("again").hidden = !(room && room.phase === "lobby" && room.hostId === me && results !== undefined && shownGen >= 0);
}
function report() {
  const p = room?.players.find((x) => x.id === me);
  toHub({ type: "status", online: !!(ws && ws.readyState === 1 && room), phase: room?.phase || null, isHost: !!room && room.hostId === me, name: p?.name || NAMES[seat], avatar: p?.avatar || AVATARS[seat], yoin: p?.yoin ?? null, code: room?.code || null });
}
function loadGame() {
  frameReady = false; pending = pending.filter((m) => m.type === "state").slice(-1);
  shownGen = gen;
  frame.src = `/games/${encodeURIComponent(project)}/?hubseat=${seat}&room=${room.code}&g=${gen}-${Date.now()}`;
  cover.hidden = true;
}
function unloadGame() { frameReady = false; pending = []; frame.src = "about:blank"; }
let lastResults;
function render() {
  if (!room) return;
  report();
  if (room.phase === "playing") { if (shownGen !== gen || cover.hidden === false) loadGame(); return; }
  // ロビー（始まる前・終わったあと）
  if (shownGen >= 0 && frame.src !== "about:blank") unloadGame();
  const n = room.players.filter((p) => p.connected).length;
  if (shownGen < 0) showCover("ほかの席を待っています", `${n} / ${seats} 人がつながりました`);
  else if (lastResults) showCover(lastResults.title || "ゲームが終わりました", lastResults.text || "", lastResults);
  else showCover("ゲームが終わりました", room.hostId === me ? "" : "ホストが始めるのを待っています", null);
}

// ---- 部屋とのやりとり ----
function connect() {
  clearTimeout(retryTimer);
  if (!wantOnline) return;
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws${q.get("t") ? "?t=" + encodeURIComponent(q.get("t")) : ""}`); // t = スマホで試すときの合言葉
  const sock = ws;
  sock.onopen = () => { retry = 0; wsSend({ type: "hubJoin", run, project, seat, seats, playerId, name: NAMES[seat], avatar: AVATARS[seat] }); };
  sock.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (sock === ws) onServer(m); };
  sock.onclose = () => {
    if (sock !== ws) return;
    report();
    if (!wantOnline) { showCover("接続を切っています", "「つなぐ」を押すと、同じ人として戻ります", undefined); unloadGame(); shownGen = -2; return; }
    retryTimer = setTimeout(connect, Math.min(4000, 400 * 2 ** retry++));
  };
}
function onServer(m) {
  switch (m.type) {
    case "joined": me = m.playerId; room = m.room; seed = m.seed; lastResults = m.lastResults || null; if (room.phase === "playing") gen++; render(); break;
    case "room": {
      const was = room?.phase; room = m.room;
      if (was !== "playing" && room.phase === "playing") gen++; // 新しく始まった → ゲームを読み込み直す
      toFrame({ type: "players", players: room.players, hostId: room.hostId });
      render(); break;
    }
    case "ended": lastResults = m.results || null; break; // このあと room が届いて画面が変わる
    case "game":
      if (m.kind === "state") toFrame({ type: "state", state: m.state });
      else if (m.kind === "action") toFrame({ type: "action", from: m.from, name: m.name, data: m.data });
      else if (m.kind === "event") toFrame({ type: "event", from: m.from, name: m.name, data: m.data });
      else if (m.kind === "to") toFrame({ type: "to", from: m.from, name: m.name, data: m.data });
      else if (m.kind === "stake") toFrame({ type: "stake", from: m.from, amount: m.amount, total: m.total, pot: m.pot });
      break;
    case "acctResult": toFrame({ type: "acctResult", id: m.id, value: m.value }); break;
    case "error": if (m.error !== "unknown_type") { log("error", m.message || m.error); if (m.error === "bad_join" || m.error === "playing") showCover("プレビューに入れませんでした", m.message || "", undefined); } break;
  }
}

// ---- ゲームからの頼み ----
window.addEventListener("message", (e) => {
  if (e.source === frame.contentWindow) {
    const m = e.data;
    if (!m || typeof m !== "object") return;
    if (m.yeinHubLog) return log(["log", "info", "warn", "error"].includes(m.level) ? m.level : "log", String(m.text || ""));
    if (!m.yein || !room) return;
    switch (m.type) {
      case "ready":
        frameReady = true;
        frame.contentWindow.postMessage({ yein: true, type: "init", me, players: room.players, hostId: room.hostId, isHost: room.hostId === me, seed: seed ?? 1, room: { code: room.code, gameId: room.gameId }, storage: storageSnapshot(), rush: null, online: { available: false, status: null } }, "*");
        wsSend({ type: "game", kind: "sync" }); // 今の state を取り寄せる（本番でページを読み込み直したときと同じように、ホストにも届く）
        for (const p of pending) toFrame(p); pending = [];
        break;
      case "state": wsSend({ type: "game", kind: "state", state: m.state }); break;
      case "patch": wsSend({ type: "game", kind: "patch", patch: m.patch }); break;
      case "action": wsSend({ type: "game", kind: "action", name: m.name, data: m.data }); break;
      case "event": wsSend({ type: "game", kind: "event", name: m.name, data: m.data }); break;
      case "to": wsSend({ type: "game", kind: "to", playerId: m.playerId, name: m.name, data: m.data }); break;
      case "end": if (room.hostId === me) wsSend({ type: "end", results: m.results || null }); break;
      case "toast": toast(String(m.text || "")); break;
      case "storage": storageWrite(m); break;
      case "acct": wsSend({ type: "acct", id: m.id, op: String(m.op || ""), value: m.value, path: m.path, n: m.n, map: m.map, bonus: m.bonus }); break;
      case "ad": toFrame({ type: "adResult", id: m.id, value: { ok: true, skipped: true, why: "preview" } }); break;
      case "api": toFrame({ type: "apiResult", id: m.id, value: { ok: false, error: "専用API（server.mjs）は、投稿するゲームでは使えません" } }); log("warn", "yein.api が呼ばれました。専用API（server.mjs）は投稿するゲームでは使えません"); break;
      case "online": if (Number.isInteger(m.id)) toFrame({ type: "onlineResult", id: m.id, value: { ok: false, error: "プレビューでは使えません", unavailable: true } }); break;
      case "motion": toFrame({ type: "motionState", ok: false }); break;
    }
    return;
  }
  // Hub の画面からの指示（同じ出どころだけ）
  if (e.source === window.parent && e.origin === location.origin && e.data && e.data.yeinHubCmd) {
    const c = e.data.cmd;
    if (c === "disconnect") { wantOnline = false; ws?.close(); }
    else if (c === "connect") { wantOnline = true; if (shownGen === -2) shownGen = 0; showCover("つないでいます", "", undefined); connect(); }
    else if (c === "reloadGame" && room?.phase === "playing") loadGame();
  }
});
$("again").onclick = () => wsSend({ type: "start" });

if (!project || !run) showCover("プレビューを始められませんでした", "Hub の画面から開いてください", undefined);
else connect();
