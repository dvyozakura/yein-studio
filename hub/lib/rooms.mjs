// プレビュー用の部屋（本番 yein の server.js の部屋の中継と同じ決まり）。
// ・ホストの画面がゲームを進め、ここは中継だけする。切れた人は playerId だけで同じ人として戻れる。
// ・ちがう所: 部屋は「プレビュー1回ぶん（run）」ごとに作り、席がそろったら自動でゲームを始める。
// ・yoin とセーブは、試すための仮のもの（メモリの中だけ。Hub を閉じると消える）。
import crypto from "node:crypto";

export const LIMITS = { maxStateBytes: 1024 * 1024, maxSeats: 8, msgPerSec: 60, msgBurst: 180, saveBytes: 64 * 1024, startYoin: 1000 };
const validId = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{6,40}$/.test(s);
const cleanName = (s) => String(s ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 16) || "ななし";
const cleanAvatar = (s) => [...String(s ?? "")].slice(0, 4).join("") || "🙂";
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function createRooms({ findGame, log = () => {} }) {
  const rooms = new Map(); // run -> room

  const send = (ws, msg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };
  const broadcast = (room, msg, except = null) => { for (const p of room.players.values()) { if (p.id === except) continue; for (const s of p.sockets) send(s, msg); } };
  const sendTo = (room, id, msg) => { const p = room.players.get(id); if (p) for (const s of p.sockets) send(s, msg); };
  const publicRoom = (room) => ({
    code: room.code, hostId: room.hostId, phase: room.phase, gameId: room.gameId, mode: "normal", rush: null,
    players: [...room.players.values()].sort((a, b) => a.seat - b.seat).map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, connected: p.sockets.size > 0, joinedAt: p.joinedAt, hasAccount: true, yoin: p.yoin, title: null })),
  });
  const pushRoom = (room) => broadcast(room, { type: "room", room: publicRoom(room) });
  const online = (room) => [...room.players.values()].filter((p) => p.sockets.size > 0);

  function startGame(room) {
    returnPot(room);
    room.phase = "playing"; room.gameState = null; room.seed = Math.floor(Math.random() * 2 ** 31); room.started++;
    log(room, { kind: "start", text: `ゲームを始めました（${online(room).length}人）` });
    pushRoom(room);
  }
  // 場に出したまま残った yoin は、出した人に返す
  function returnPot(room) {
    for (const [id, n] of Object.entries(room.stakes)) { const p = room.players.get(id); if (p) p.yoin += n; }
    room.stakes = {}; room.pot = 0;
  }

  function acct(room, p, isHost, msg) {
    if (room.phase !== "playing") return { ok: false, error: "ゲーム中だけ使えます" };
    switch (msg.op) {
      case "save.get": return { ok: true, value: structuredClone(p.save) };
      case "save.set": {
        if (!msg.value || typeof msg.value !== "object" || Array.isArray(msg.value)) return { ok: false, error: "セーブはオブジェクトで渡してね" };
        if (JSON.stringify(msg.value).length > LIMITS.saveBytes) return { ok: false, error: "セーブが大きすぎます（64KBまで）" };
        p.save = structuredClone(msg.value); return { ok: true };
      }
      case "save.add": {
        const key = String(msg.path ?? ""), n = Number(msg.n);
        if (!key || !Number.isFinite(n)) return { ok: false, error: "足す場所と数を渡してね" };
        const parts = key.split("."); let o = p.save;
        for (const k of parts.slice(0, -1)) { if (!o[k] || typeof o[k] !== "object") o[k] = {}; o = o[k]; }
        const last = parts.at(-1); o[last] = (Number(o[last]) || 0) + n;
        return { ok: true, value: o[last] };
      }
      case "yoin.balance": return { ok: true, balance: p.yoin };
      case "yoin.add":
        if (!(Number.isInteger(msg.n) && msg.n <= 0)) return { ok: false, error: "ゲームから yoin を増やすことはできません", balance: p.yoin };
        if (p.yoin + msg.n < 0) return { ok: false, error: "yoin が足りません", balance: p.yoin };
        p.yoin += msg.n; pushRoom(room); return { ok: true, balance: p.yoin };
      case "yoin.stake": {
        const n = msg.n;
        if (!Number.isInteger(n) || n <= 0) return { ok: false, error: "賭ける数が正しくありません" };
        if (p.yoin < n) return { ok: false, error: "yoin が足りません", balance: p.yoin };
        p.yoin -= n; room.stakes[p.id] = (room.stakes[p.id] || 0) + n; room.pot += n;
        sendTo(room, room.hostId, { type: "game", kind: "stake", from: p.id, amount: n, total: room.stakes[p.id], pot: room.pot });
        pushRoom(room);
        return { ok: true, balance: p.yoin, total: room.stakes[p.id], pot: room.pot };
      }
      case "yoin.pot": return { ok: true, pot: room.pot, total: Object.values(room.stakes).reduce((a, b) => a + b, 0), stakes: { ...room.stakes } };
      case "yoin.payout": {
        if (!isHost) return { ok: false, error: "配れるのはホストだけです" };
        const map = msg.map && typeof msg.map === "object" ? msg.map : null;
        if (!map) return { ok: false, error: "配り方が正しくありません" };
        let sum = 0;
        for (const [id, n] of Object.entries(map)) { if (!room.players.has(id) || !Number.isInteger(n) || n < 0) return { ok: false, error: "配り方が正しくありません" }; sum += n; }
        if (sum > room.pot) return { ok: false, error: "場にある分より多くは配れません", pot: room.pot };
        if (msg.bonus) return { ok: false, error: "ボーナスは、本番で許可されたゲームだけ使えます（プレビューでは試せません）" };
        for (const [id, n] of Object.entries(map)) room.players.get(id).yoin += n;
        room.pot -= sum; if (room.pot === 0) room.stakes = {};
        pushRoom(room);
        return { ok: true, paid: map, pot: room.pot };
      }
      case "yoin.refund":
        if (!isHost) return { ok: false, error: "返せるのはホストだけです" };
        returnPot(room); pushRoom(room); return { ok: true };
      default:
        if (String(msg.op).startsWith("ach.")) return { ok: false, error: "実績はプレビューでは試せません" };
        return { ok: false, error: "知らない頼みです" };
    }
  }

  function join(ws, msg) {
    const run = typeof msg.run === "string" && /^[A-Za-z0-9_-]{6,40}$/.test(msg.run) ? msg.run : null;
    const game = findGame(String(msg.project || ""));
    const seat = Number.isInteger(msg.seat) && msg.seat >= 0 && msg.seat < LIMITS.maxSeats ? msg.seat : null;
    if (!run || !game || seat == null || !validId(msg.playerId)) return send(ws, { type: "error", error: "bad_join", message: "プレビューを始められませんでした" });
    let room = rooms.get(run);
    if (!room) {
      let code = ""; for (let i = 0; i < 4; i++) code += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
      const seats = Math.max(1, Math.min(LIMITS.maxSeats, Number(msg.seats) || 1));
      room = { run, code, gameId: game.id, seats, hostId: null, phase: "lobby", gameState: null, seed: null, players: new Map(), started: 0, lastResults: null, stakes: {}, pot: 0, createdAt: Date.now() };
      rooms.set(run, room);
    }
    if (room.gameId !== game.id) return send(ws, { type: "error", error: "bad_join", message: "プレビューを始められませんでした" });
    let p = room.players.get(msg.playerId);
    const known = !!p;
    if (!p) {
      if (room.phase !== "lobby") return send(ws, { type: "error", error: "playing", message: "ゲーム中です" });
      p = { id: msg.playerId, seat, name: cleanName(msg.name), avatar: cleanAvatar(msg.avatar), sockets: new Set(), joinedAt: room.createdAt + seat, yoin: LIMITS.startYoin, save: {} };
      room.players.set(p.id, p);
    }
    p.sockets.add(ws);
    ws.ctx = { room, playerId: p.id };
    // ホストは 1番目の席（席0）。先にほかの席がつながっても、始まる前なら席0に渡す
    const first = [...room.players.values()].sort((a, b) => a.seat - b.seat)[0];
    if (!room.hostId || (room.phase === "lobby" && room.started === 0)) room.hostId = first.id;
    send(ws, { type: "joined", playerId: p.id, room: publicRoom(room), seed: room.seed, lastResults: room.lastResults });
    if (room.phase === "playing") {
      send(ws, { type: "game", kind: "state", state: room.gameState });
      broadcast(room, { type: "game", kind: "players", event: "reconnect", playerId: p.id }, p.id);
      if (known) log(room, { kind: "net", seat: p.seat, text: `${p.name} が戻ってきました` });
    }
    pushRoom(room);
    if (room.phase === "lobby" && room.started === 0 && room.players.size >= room.seats && online(room).length >= room.seats) startGame(room);
  }

  function handle(ws, msg) {
    if (msg.type === "hubJoin") return join(ws, msg);
    const room = ws.ctx?.room, me = ws.ctx?.playerId;
    if (!room || !me) return send(ws, { type: "error", error: "not_in_room" });
    const isHost = room.hostId === me;
    const p = room.players.get(me);
    switch (msg.type) {
      case "start":
        if (isHost && room.phase === "lobby") startGame(room);
        return;
      case "end":
        if (!isHost || room.phase !== "playing") return;
        returnPot(room);
        room.phase = "lobby"; room.gameState = null;
        room.lastResults = msg.results && typeof msg.results === "object" ? { gameId: room.gameId, at: Date.now(), ...msg.results } : null;
        log(room, { kind: "end", text: "ゲームが終わりました（yein.end）" });
        broadcast(room, { type: "ended", results: room.lastResults });
        pushRoom(room);
        return;
      case "acct": {
        let value;
        try { value = acct(room, p, isHost, msg); } catch (e) { console.error("[acct]", e); value = { ok: false, error: "うまくいきませんでした" }; }
        return send(ws, { type: "acctResult", id: msg.id, value });
      }
      case "game": {
        if (room.phase !== "playing") return;
        switch (msg.kind) {
          case "state":
          case "patch": {
            if (!isHost) return;
            const next = msg.kind === "state" ? (msg.state ?? null) : { ...(room.gameState || {}), ...(msg.patch || {}) };
            const size = JSON.stringify(next).length;
            if (size > LIMITS.maxStateBytes) { log(room, { kind: "error", seat: p.seat, text: `state が大きすぎます（${Math.round(size / 1024)}KB。上限は 1MB）` }); return send(ws, { type: "error", error: "state_too_big", message: "ゲームのデータが大きすぎます" }); }
            room.gameState = next;
            broadcast(room, { type: "game", kind: "state", state: next }, me);
            return;
          }
          case "action": return sendTo(room, room.hostId, { type: "game", kind: "action", from: me, name: msg.name, data: msg.data });
          case "event": return broadcast(room, { type: "game", kind: "event", from: me, name: msg.name, data: msg.data });
          case "to": return sendTo(room, msg.playerId, { type: "game", kind: "to", from: me, name: msg.name, data: msg.data });
          case "sync": return send(ws, { type: "game", kind: "state", state: room.gameState });
        }
        return;
      }
      default: send(ws, { type: "error", error: "unknown_type", message: String(msg.type) });
    }
  }

  function connection(ws, opts = {}) { // opts.guard: 入ってよい部屋・席かを確かめる（スマホからの入口で使う）
    ws.ctx = { room: null, playerId: null };
    ws.isAlive = true;
    let tokens = LIMITS.msgBurst, last = Date.now(), warned = false;
    ws.on("pong", () => { ws.isAlive = true; });
    ws.on("message", (text) => {
      const t = Date.now(); tokens = Math.min(LIMITS.msgBurst, tokens + ((t - last) / 1000) * LIMITS.msgPerSec); last = t;
      if (tokens < 1) { // 本番と同じ上限。超えた分は捨てて、ログで知らせる
        const room = ws.ctx.room;
        if (room && !warned) { warned = true; setTimeout(() => { warned = false; }, 3000); log(room, { kind: "error", seat: room.players.get(ws.ctx.playerId)?.seat, text: "送る回数が多すぎます（1秒に平均60回まで）。超えた分は本番でも捨てられます" }); }
        return;
      }
      tokens -= 1;
      let msg; try { msg = JSON.parse(text); } catch { return; }
      if (!msg || typeof msg !== "object") return;
      if (opts.guard && msg.type === "hubJoin" && !opts.guard(msg)) return send(ws, { type: "error", error: "bad_join", message: "この席には入れません" });
      try { handle(ws, msg); } catch (e) { console.error("[ws]", e); }
    });
    ws.on("close", () => {
      const { room, playerId } = ws.ctx;
      if (!room) return;
      const p = room.players.get(playerId);
      if (p) p.sockets.delete(ws);
      if (online(room).length === 0) { rooms.delete(room.run); return; }
      if (p && p.sockets.size === 0) {
        log(room, { kind: "net", seat: p.seat, text: `${p.name} の接続が切れました` });
        broadcast(room, { type: "game", kind: "players", event: "disconnect", playerId });
      }
      pushRoom(room);
    });
  }

  const timer = setInterval(() => { for (const [run, room] of rooms) if (online(room).length === 0 && Date.now() - room.createdAt > 60000) rooms.delete(run); }, 60000);
  timer.unref();
  return { connection, rooms, stop: () => clearInterval(timer) };
}
