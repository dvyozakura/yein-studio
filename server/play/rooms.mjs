// Rooms: WS relay between the host (who runs the game) and the other players. No game logic here.
// Differences from production yein (see Docs/PORTAL_PATCH.md):
//  - rooms are created only by server code (admin debug rooms / author previews); WS "create" is refused
//  - every player has a public id (shared with everyone) and a secret reconnect token (only that player knows it)
//  - limits: messages/sec, state size, message size, room count, players per room
import crypto from 'node:crypto';
import { randomToken, sha256, roomCode } from '../lib/crypto.mjs';

export const WS_LIMITS = Object.freeze({
  msgsPerSec: 60,
  hardMsgsPerSec: 180, // disconnect above this
  stateBytes: 256 * 1024,
  messageBytes: 300 * 1024,
  rooms: 200,
  playersPerRoom: 16,
  nameChars: 20,
  hostGraceMs: 2 * 60_000, // host disconnected this long -> hand over to a connected player
  idleRoomMs: 60 * 60_000, // nobody connected this long -> room removed
});

function publicId() {
  return 'p' + crypto.randomBytes(6).toString('base64url');
}

function cleanName(v) {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  // eslint-disable-next-line no-control-regex
  const n = [...s.replace(/[\u0000-\u001f\u007f]/g, '')].slice(0, WS_LIMITS.nameChars).join('');
  return n || 'ゲスト';
}

function cleanAvatar(v) {
  return typeof v === 'string' ? [...v].slice(0, 4).join('') : '';
}

export function createRoomManager({ now = () => Date.now(), log = () => {}, onRoomDeleted = () => {} } = {}) {
  const rooms = new Map();

  function snapshotPlayers(room) {
    return [...room.players.values()].map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, connected: !!p.ws }));
  }
  function snapshot(room) {
    return {
      code: room.code,
      kind: room.kind,
      hostId: room.hostId,
      players: snapshotPlayers(room),
      phase: room.phase,
      game: room.game,
      seed: room.seed,
      state: room.state,
      result: room.result,
    };
  }
  function send(p, msg) {
    if (p.ws) p.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  function broadcast(room, msg, except) {
    const s = JSON.stringify(msg);
    for (const p of room.players.values()) if (p !== except) send(p, s);
  }
  function broadcastPlayers(room) {
    broadcast(room, { t: 'players', players: snapshotPlayers(room), hostId: room.hostId });
  }

  function createRoom({ kind, game, meta = {} }) {
    if (rooms.size >= WS_LIMITS.rooms) {
      const e = new Error('room_limit');
      e.code = 'room_limit';
      throw e;
    }
    let code;
    do { code = roomCode(6); } while (rooms.has(code));
    const room = {
      code, kind, game, meta,
      players: new Map(),
      hostId: null,
      phase: 'lobby',
      state: null,
      result: null,
      seed: crypto.randomInt(1, 2 ** 31 - 1),
      createdAt: now(),
      lastActive: now(),
      kv: new Map(),
      kvBytes: 0,
    };
    rooms.set(code, room);
    log('info', `room ${code} created (${kind})`);
    return room;
  }

  function deleteRoom(code, reason = 'closed') {
    const room = rooms.get(code);
    if (!room) return;
    rooms.delete(code);
    for (const p of room.players.values()) {
      send(p, { t: 'closed', reason });
      if (p.ws) p.ws.close(1000, 'room closed');
    }
    onRoomDeleted(room);
  }

  /** Attach a freshly-upgraded WebSocket. */
  function handleConnection(ws) {
    let player = null;
    let room = null;
    let windowStart = now();
    let count = 0;
    let warned = false;

    ws.on('message', (text) => {
      const t = now();
      if (t - windowStart >= 1000) { windowStart = t; count = 0; warned = false; }
      count++;
      if (count > WS_LIMITS.hardMsgsPerSec) { ws.close(1008, 'rate limit'); return; }
      if (count > WS_LIMITS.msgsPerSec) {
        if (!warned) { warned = true; ws.send(JSON.stringify({ t: 'error', error: 'rate_limited' })); }
        return;
      }
      let msg;
      try { msg = JSON.parse(text); } catch { return; }
      if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
      try {
        handle(msg, text.length);
      } catch (e) {
        log('error', `ws handler: ${e?.stack || e}`);
      }
    });

    ws.on('close', () => {
      if (player && player.ws === ws) {
        player.ws = null;
        player.disconnectedAt = now();
        if (room && rooms.has(room.code)) broadcastPlayers(room);
      }
    });

    const err = (error, extra = {}) => ws.send(JSON.stringify({ t: 'error', error, ...extra }));

    function handle(msg, size) {
      if (msg.t === 'ping') { ws.send('{"t":"pong"}'); return; }
      if (msg.t === 'create') { err('create_not_allowed'); return; }
      if (msg.t === 'join') { join(msg); return; }
      if (!player || !room || !rooms.has(room.code)) { err('not_joined'); return; }
      room.lastActive = now();
      const isHost = room.hostId === player.id;
      switch (msg.t) {
        case 'start': {
          if (!isHost) return err('host_only');
          room.phase = 'playing';
          room.state = null;
          room.result = null;
          room.seed = crypto.randomInt(1, 2 ** 31 - 1);
          broadcast(room, { t: 'started', game: room.game, seed: room.seed, hostId: room.hostId });
          return;
        }
        case 'setState': {
          if (!isHost) return err('host_only');
          if (room.phase !== 'playing') return err('not_playing');
          const s = JSON.stringify(msg.state ?? null);
          if (Buffer.byteLength(s) > WS_LIMITS.stateBytes) return err('state_too_large');
          room.state = msg.state ?? null;
          broadcast(room, `{"t":"state","state":${s}}`);
          return;
        }
        case 'patchState': {
          if (!isHost) return err('host_only');
          if (room.phase !== 'playing') return err('not_playing');
          if (!msg.patch || typeof msg.patch !== 'object' || Array.isArray(msg.patch)) return err('bad_patch');
          const next = { ...(room.state && typeof room.state === 'object' && !Array.isArray(room.state) ? room.state : {}), ...msg.patch };
          const s = JSON.stringify(next);
          if (Buffer.byteLength(s) > WS_LIMITS.stateBytes) return err('state_too_large');
          room.state = next;
          broadcast(room, `{"t":"state","state":${s}}`);
          return;
        }
        case 'action': {
          const host = room.players.get(room.hostId);
          if (!host) return;
          send(host, { t: 'action', from: player.id, name: String(msg.name ?? ''), data: msg.data ?? null });
          return;
        }
        case 'event': {
          broadcast(room, { t: 'event', from: player.id, name: String(msg.name ?? ''), data: msg.data ?? null });
          return;
        }
        case 'to': {
          const target = room.players.get(String(msg.target));
          if (!target) return err('no_such_player');
          send(target, { t: 'to', from: player.id, name: String(msg.name ?? ''), data: msg.data ?? null });
          return;
        }
        case 'end': {
          if (!isHost) return err('host_only');
          const result = msg.result && typeof msg.result === 'object' ? msg.result : {};
          room.phase = 'lobby';
          room.state = null;
          room.result = result;
          broadcast(room, { t: 'ended', result });
          return;
        }
        case 'leave': {
          room.players.delete(player.id);
          if (room.hostId === player.id) room.hostId = pickHost(room);
          broadcastPlayers(room);
          player.ws = null;
          player = null;
          ws.close(1000, 'left');
          return;
        }
        default:
          return err('unknown_type');
      }
    }

    function join(msg) {
      if (player) return err('already_joined');
      const code = String(msg.code || '').toUpperCase();
      const r = rooms.get(code);
      if (!r) return err('no_such_room');
      let p = null;
      let token = null;
      if (typeof msg.token === 'string' && msg.token.length >= 20 && msg.token.length < 200) {
        const h = sha256(msg.token);
        for (const x of r.players.values()) if (x.secretHash === h) { p = x; break; }
      }
      if (!p) {
        // New player. A public id alone never lets you take over someone else.
        if (r.players.size >= WS_LIMITS.playersPerRoom) return err('room_full');
        token = randomToken(24);
        p = { id: publicId(), secretHash: sha256(token), name: cleanName(msg.name), avatar: cleanAvatar(msg.avatar), ws: null, joinedAt: now() };
        r.players.set(p.id, p);
        if (!r.hostId) r.hostId = p.id;
      } else if (p.ws && p.ws !== ws) {
        const old = p.ws;
        p.ws = null;
        old.send(JSON.stringify({ t: 'replaced' }));
        old.close(4000, 'replaced');
      }
      if (msg.name !== undefined && !token) p.name = cleanName(msg.name);
      p.ws = ws;
      p.disconnectedAt = null;
      player = p;
      room = r;
      r.lastActive = now();
      const you = { id: p.id };
      if (token) you.token = token;
      ws.send(JSON.stringify({ t: 'welcome', you, room: snapshot(r) }));
      broadcastPlayers(r);
    }
  }

  function pickHost(room) {
    let best = null;
    for (const p of room.players.values()) {
      if (p.ws && (!best || p.joinedAt < best.joinedAt)) best = p;
    }
    if (best) return best.id;
    const first = room.players.values().next().value;
    return first ? first.id : null;
  }

  /** Periodic maintenance: host hand-over, idle room removal. */
  function sweep() {
    const t = now();
    for (const room of [...rooms.values()]) {
      const host = room.players.get(room.hostId);
      if (host && !host.ws && host.disconnectedAt && t - host.disconnectedAt > WS_LIMITS.hostGraceMs) {
        const next = pickHost(room);
        const nextP = room.players.get(next);
        if (nextP && nextP.ws && next !== room.hostId) {
          room.hostId = next;
          broadcastPlayers(room);
          broadcast(room, { t: 'host', hostId: next });
        }
      }
      const anyConnected = [...room.players.values()].some((p) => p.ws);
      if (!anyConnected && t - room.lastActive > WS_LIMITS.idleRoomMs) deleteRoom(room.code, 'idle');
    }
  }

  /** Identify a player by room code + secret token (for HTTP APIs such as the common API). */
  function authPlayer(code, token) {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room || typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
    const h = sha256(token);
    for (const p of room.players.values()) if (p.secretHash === h) return { room, player: p };
    return null;
  }

  return { rooms, createRoom, deleteRoom, getRoom: (c) => rooms.get(String(c || '').toUpperCase()), handleConnection, sweep, authPlayer, snapshot };
}
