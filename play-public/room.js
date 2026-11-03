// play-dev の部屋ページ(ロビー + ゲーム iframe)。
// 本番 yein の public/room.html の <script type="module"> のコピーを元にしている。yein-dev での変更点(Docs/PORTAL_PATCH.md):
//  - 部屋は作れない(create を送らない)。/r/<コード> で入るだけ。名前が未設定なら入力欄を出す
//  - 再接続は秘密の token(joined で受け取って localStorage に保存)。公開 ID は名乗らない
//  - 部屋で遊べるゲームは 1 つ(room.game)。ゲーム一覧(/api/games)は無い
//  - iframe は sandbox="allow-scripts" だけ。postMessage は e.source で相手を確かめる
//  - 共通API(yein.api.*): ゲームから postMessage で頼まれたら /api/common/... を token 付きで呼ぶ(token はゲームに渡さない)
//  - QR は play-dev の /qr/<コード>(自前 SVG)。外部の CDN は使わない
//  - yein Studio の並べプレビュー用: ?k=<鍵>(WS に付ける)、?slot=<n>(同じブラウザで別の人)、?name=<名前>、親ウィンドウへ状態を通知
import { profile, saveProfile, connect, roomToken, saveRoomToken } from "/app.js";
const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const slot = (params.get("slot") || "").replace(/[^0-9a-z]/gi, "").slice(0, 8);
const accessKey = (params.get("k") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 100);
const codeParam = (location.pathname.split("/")[2] || "").toUpperCase();
const pr = profile();
if (params.get("name")) pr.name = params.get("name").slice(0, 16);
let token = roomToken(codeParam, slot);
let ws = null;
let room = null;
let me = null;
let seed = null;
let stageKey = null;
let frameReady = false;
let pendingForFrame = [];
let stopped = false;

function toast(t) { const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 2200); }
const roomUrl = () => `${location.origin}/r/${room.code}`;
function show(id) { for (const s of ["joinBox", "msgBox", "lobby"]) $("#" + s).hidden = s !== id; }
function message(title, text = "") {
  stopped = true;
  closeStage();
  $("#msgTitle").textContent = title; $("#msgText").textContent = text;
  show("msgBox");
  try { ws && ws.close(); } catch {}
  notifyParent();
}
// yein Studio の並べプレビューでは、部屋ページが Studio の画面に iframe で入る。状態を Studio に知らせる
function notifyParent() {
  if (window.parent === window) return;
  window.parent.postMessage({ yeinRoom: 1, slot, code: codeParam, joined: !!me && !stopped, isHost: !!(room && room.hostId === me), phase: room ? room.phase : null, players: room ? room.players.length : 0 }, "*");
}

// ---- WebSocket ----
function start() {
  show(null);
  ws = connect(onMessage, (st) => {
    if (st === "open" && !stopped) ws.send({ type: "join", code: codeParam, name: pr.name, avatar: pr.avatar, token: token || undefined });
  }, { accessKey });
}

function onMessage(m) {
  handleMessage(m);
  if (["joined", "room", "ended"].includes(m.type)) notifyParent();
}

function handleMessage(m) {
  switch (m.type) {
    case "joined":
      me = m.playerId;
      if (m.token) { token = m.token; saveRoomToken(codeParam, slot, token); }
      room = m.room;
      seed = room.seed ?? m.seed;
      show("lobby");
      showResults(m.lastResults);
      render();
      if (room.phase === "playing") openStage();
      break;
    case "room":
      room = m.room;
      if (room.seed != null) seed = room.seed;
      render();
      if (room.phase === "playing") openStage(); else closeStage();
      if (frameReady) postToFrame({ type: "players", players: room.players, hostId: room.hostId });
      break;
    case "ended":
      showResults(m.results);
      closeStage();
      break;
    case "game": {
      if (m.kind === "players") break; // 接続変化は room メッセージで players として渡す
      const f = { ...m, type: m.kind }; // SDK 側は type: state | action | event | to
      if (m.kind === "state" && !frameReady) pendingForFrame.push(f);
      postToFrame(f);
      break;
    }
    case "kicked":
      saveRoomToken(codeParam, slot, null);
      message("ホストに退出させられました");
      break;
    case "left":
      saveRoomToken(codeParam, slot, null);
      message("部屋を出ました", "もう一度入るときは、部屋の URL を開き直してください。");
      break;
    case "closed":
      saveRoomToken(codeParam, slot, null);
      message("部屋が閉じられました", m.reason === "expired" ? "一時公開の期限(24 時間)が過ぎました。" : m.reason === "closed_by_admin" ? "管理者がデバッグ部屋を閉じました。" : "");
      break;
    case "error":
      if (m.error === "no_room") { saveRoomToken(codeParam, slot, null); message("部屋が見つかりません", "部屋コードを確かめてください。部屋は誰もいない状態が続くと消えます。"); }
      else if (m.error === "playing" || m.error === "full") message(m.message || m.error);
      else if (m.error === "rate") toast(m.message || "送信が多すぎます");
      else $("#err").textContent = m.message || m.error;
      break;
  }
}

// ---- ロビー描画 ----
function render() {
  if (!room) return;
  const isHost = room.hostId === me;
  const online = room.players.filter((p) => p.connected).length;
  $("#codeBadge").textContent = room.code;
  $("#codeText").textContent = room.code;
  $("#url").textContent = roomUrl();
  $("#count").textContent = `${online}人`;
  $("#stageCode").textContent = room.code;
  makeQR();

  const pl = $("#players");
  pl.innerHTML = "";
  for (const p of room.players) {
    const c = document.createElement("div");
    c.className = "chip" + (p.id === room.hostId ? " host" : "") + (p.connected ? "" : " off");
    c.innerHTML = `<span class="av">${esc(p.avatar)}</span>${p.id === room.hostId ? '<span class="crown">👑</span>' : ""}<span>${esc(p.name)}${p.id === me ? "（あなた）" : ""}</span>`;
    if (isHost && p.id !== me) {
      const h = document.createElement("button"); h.textContent = "👑"; h.title = "ホストを渡す";
      h.onclick = () => { if (confirm(`${p.name} にホストを渡す？`)) ws.send({ type: "setHost", playerId: p.id }); };
      const k = document.createElement("button"); k.textContent = "✕"; k.title = "退出させる";
      k.onclick = () => { if (confirm(`${p.name} を退出させる？`)) ws.send({ type: "kick", playerId: p.id }); };
      c.append(h, k);
    }
    pl.appendChild(c);
  }

  const g = room.game;
  const pb = $("#pickedBox");
  const fits = online >= g.minPlayers && online <= g.maxPlayers;
  pb.hidden = false;
  pb.innerHTML = `<div class="picked-head"><span class="picked-icon">${esc(g.icon)}</span><div class="grow"><div class="picked-name">${esc(g.name)}</div><div class="picked-meta ${fits ? "" : "bad"}">${g.minPlayers}〜${g.maxPlayers}人${g.minutes ? ` ・ 約${g.minutes}分` : ""}${fits ? "" : ` ・ 今は${online}人`}</div></div><span class="picked-tag">${room.kind === "preview" ? "一時公開" : room.kind === "studio" ? "プレビュー" : "デバッグ部屋"}</span></div><div class="picked-desc">${esc(g.description)}</div>`;

  const startBtn = $("#start");
  if (isHost) {
    $("#pickHint").textContent = "あなたがホストです";
    if (online < g.minPlayers) { startBtn.disabled = true; startBtn.textContent = `${g.name}は${g.minPlayers}人以上`; }
    else if (online > g.maxPlayers) { startBtn.disabled = true; startBtn.textContent = `${g.name}は${g.maxPlayers}人まで`; }
    else { startBtn.disabled = false; startBtn.textContent = `${g.icon} ${g.name} をはじめる`; }
  } else {
    $("#pickHint").textContent = "ホストが始めます";
    startBtn.disabled = true;
    startBtn.textContent = `${g.icon} ${g.name}（ホストの開始待ち）`;
  }
  $("#stageEnd").hidden = !isHost;
  $("#stageLeave").hidden = isHost;
}

function showResults(r) {
  const box = $("#results");
  if (!r) return (box.hidden = true);
  const g = room?.game;
  $("#resultsTitle").textContent = `${g ? g.icon + " " + g.name : ""} ${r.title || "結果"}`;
  const ol = $("#resultsList"); ol.innerHTML = "";
  for (const it of (Array.isArray(r.ranking) ? r.ranking : []).slice(0, 16)) {
    const li = document.createElement("li");
    const p = room?.players.find((x) => x.id === it.playerId);
    li.textContent = `${p ? p.avatar + " " + p.name : it.name || "?"}${it.label ? " … " + it.label : ""}`;
    ol.appendChild(li);
  }
  if (r.text) { const li = document.createElement("div"); li.className = "muted"; li.style.marginTop = "6px"; li.textContent = String(r.text); ol.appendChild(li); }
  box.hidden = false;
}

function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

// ---- 共有 ----
let qrMade = false;
function makeQR() {
  if (qrMade || !room) return;
  qrMade = true;
  if (accessKey) { $("#shareCard").hidden = true; return; } // Studio の内蔵サーバーは外から入れない
  const box = $("#qr"); box.innerHTML = "";
  const img = new Image(); img.alt = "部屋の QR"; img.src = `/qr/${room.code}`;
  img.onerror = () => { box.innerHTML = `<div class="muted" style="font-size:11px;padding:6px">QRを表示できないので、コードで入ってもらってください</div>`; };
  box.appendChild(img);
}
$("#copy").onclick = async () => { try { await navigator.clipboard.writeText(roomUrl()); toast("コピーしました"); } catch { prompt("コピーしてね", roomUrl()); } };
$("#codeBadge").onclick = () => room && $("#copy").onclick();
if (navigator.share) { $("#share").hidden = false; $("#share").onclick = () => navigator.share({ text: `yeinで遊ぼう！ 部屋コード ${room.code}\n${roomUrl()}` }).catch(() => {}); }

// ---- 操作 ----
$("#editMe").onclick = () => {
  const n = prompt("名前", pr.name);
  if (n == null) return;
  pr.name = n.trim() || pr.name; if (!slot) saveProfile(pr);
  ws.send({ type: "profile", name: pr.name });
};
$("#start").onclick = () => { $("#err").textContent = ""; ws.send({ type: "start", gameId: room.game.id }); };
$("#leave").onclick = () => { if (confirm("部屋を出る？")) ws.send({ type: "leave" }); };
$("#stageEnd").onclick = () => { if (confirm("ゲームを終了してロビーに戻る？")) ws.send({ type: "end" }); };
$("#stageLeave").onclick = () => { if (confirm("ゲームから抜けて部屋を出る？")) ws.send({ type: "leave" }); };

// ---- ゲーム iframe との橋渡し ----
const frame = $("#frame");
function openStage() {
  const g = room.game;
  const key = `${room.code}:${g.url}`;
  if (stageKey === key && $("#stage").classList.contains("on")) return;
  stageKey = key; frameReady = false; pendingForFrame = [];
  $("#stageIcon").textContent = g.icon; $("#stageName").textContent = g.name;
  document.title = `${g.name} - yein play-dev`;
  frame.src = `${g.url}${g.url.includes("?") ? "&" : "?"}room=${room.code}`;
  $("#stage").classList.add("on");
}
function closeStage() {
  if (!$("#stage").classList.contains("on")) return;
  $("#stage").classList.remove("on");
  frame.src = "about:blank";
  stageKey = null; frameReady = false;
  document.title = "yein play-dev - 部屋";
}
// ゲームは opaque origin なので宛先は "*"。受け取る側(SDK)は e.source が親かどうかを確かめる
function postToFrame(m) { if (frame.contentWindow && frameReady) frame.contentWindow.postMessage({ yein: true, ...m }, "*"); }

window.addEventListener("message", (e) => {
  if (e.source !== frame.contentWindow) return; // 自分のゲーム iframe 以外は無視
  const m = e.data;
  if (!m || !m.yein || typeof m.type !== "string" || !room) return;
  switch (m.type) {
    case "ready": {
      frameReady = true;
      const init = { type: "init", me, players: room.players, hostId: room.hostId, isHost: room.hostId === me, seed, room: { code: room.code, gameId: room.gameId }, storage: gameStorageSnapshot(room.gameId) };
      postToFrame(init);
      if (room.hostId !== me) ws.send({ type: "game", kind: "sync" }); // 参加者は最新 state を取り寄せる
      for (const q of pendingForFrame) postToFrame(q);
      pendingForFrame = [];
      break;
    }
    case "state": ws.send({ type: "game", kind: "state", state: m.state }); break;
    case "patch": ws.send({ type: "game", kind: "patch", patch: m.patch }); break;
    case "action": ws.send({ type: "game", kind: "action", name: m.name, data: m.data }); break;
    case "event": ws.send({ type: "game", kind: "event", name: m.name, data: m.data }); break;
    case "to": ws.send({ type: "game", kind: "to", playerId: m.playerId, name: m.name, data: m.data }); break;
    case "end": if (room.hostId === me) ws.send({ type: "end", results: m.results || null }); break;
    case "toast": toast(String(m.text || "").slice(0, 120)); break;
    case "storage": gameStorageWrite(room.gameId, m); break;
    case "api": callApi(m); break;
  }
});

// ---- 共通API(yein.api.*)----
async function callApi(m) {
  let result;
  try {
    const path = String(m.path || "").replace(/[^a-z/]/g, "").slice(0, 40);
    const r = await fetch(`/api/common/${path}${accessKey ? "?k=" + accessKey : ""}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Room-Code": room.code, "X-Player-Token": token || "" },
      body: JSON.stringify(m.params && typeof m.params === "object" ? m.params : {}),
    });
    result = await r.json();
  } catch {
    result = { ok: false, error: "network" };
  }
  postToFrame({ type: "apiResult", id: m.id, result });
}

// ---- ゲーム用の保存領域 ----
// sandbox の中のゲームは localStorage を直接使えないので、SDK が親画面に頼んで保存する。
// ゲームごとに分けて保存し、他のゲームや yein 本体のデータには触れさせない。
const GS_MAX = 256 * 1024;
const gsPrefix = (gameId, area) => `yein.gs.${area}.${gameId}.`;
function gsArea(area) { try { return area === "session" ? sessionStorage : localStorage; } catch { return null; } }
function gameStorageSnapshot(gameId) {
  const out = { local: {}, session: {} };
  for (const area of ["local", "session"]) {
    const st = gsArea(area); if (!st) continue;
    const pre = gsPrefix(gameId, area);
    try { for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && k.startsWith(pre)) out[area][k.slice(pre.length)] = st.getItem(k); } } catch {}
  }
  return out;
}
function gameStorageWrite(gameId, m) {
  const area = m.area === "session" ? "session" : "local";
  const st = gsArea(area); if (!st || !gameId) return;
  const pre = gsPrefix(gameId, area);
  try {
    if (m.op === "clear") { const ks = []; for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && k.startsWith(pre)) ks.push(k); } ks.forEach((k) => st.removeItem(k)); return; }
    const key = String(m.key ?? "").slice(0, 200);
    if (m.op === "remove") return st.removeItem(pre + key);
    if (m.op === "set") {
      const value = String(m.value ?? "");
      let used = 0; for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k && k.startsWith(pre) && k !== pre + key) used += k.length + (st.getItem(k) || "").length; }
      if (used + key.length + value.length > GS_MAX) return; // ゲームごとの上限
      st.setItem(pre + key, value);
    }
  } catch {}
}

// ---- はじめる ----
if (!/^[A-Z0-9]{4,8}$/.test(codeParam)) {
  message("部屋コードが正しくありません");
} else {
  $("#codeBadge").textContent = codeParam;
  if (token || pr.name) start();
  else {
    show("joinBox");
    $("#joinForm").addEventListener("submit", (ev) => {
      ev.preventDefault();
      pr.name = $("#name").value.trim().slice(0, 16) || "ゲスト";
      if (!slot) saveProfile(pr);
      start();
    });
  }
}
