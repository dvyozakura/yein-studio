// 部屋: ホスト(ゲームを進める人のブラウザ)と参加者の間で WS を中継するだけ。ゲームロジックは置かない。
// 本番 yein の server.js(rooms / handle / joinRoom)のコピーを元にしている。プロトコルは本番と同じ:
//   create / join / leave / profile / kick / setHost / pickGame / start / end / game{state,patch,action,event,to,sync}
// yein-dev での変更点(Docs/PORTAL_PATCH.md):
//  (a) WS の create は受け付けない。部屋はサーバー内部の createRoom() だけが作る(管理者のデバッグ部屋・作者の一時公開・Studio)
//  (b) playerId は公開 ID。再接続は join の token(秘密。joined で本人にだけ返す)で行う。公開 ID だけでは他人になれない
//  (c) 部屋ごとに遊べるゲームは 1 つ(room.game)。pickGame はそのゲームか null だけ
//  (d) 上限: 1接続 60 メッセージ/秒、state 256KB、1メッセージ 300KB(wsmini)、部屋 200、1部屋 16 人
//  (e) 部屋単位の小さな KV(共通API の store)を持つ。部屋が消えたら消える
//  (f) seed は部屋を作ったときにも決める(本番は start のときだけ)。start で振り直すのは本番と同じ
//  (h) publicRoom に seed を載せる(本番ではロビーで待っていた人に開始時の seed が届かない)
//  (g) 部屋はサーバーが作ったものなので、全員が leave しても消さない(idle で消える)
import crypto from 'node:crypto';
import { randomToken, sha256, roomCode } from '../lib/crypto.mjs';

export const WS_LIMITS = Object.freeze({
  msgPerSec: 60,            // 1接続あたり、平均してこれ以上は捨てる
  msgBurst: 60,             // 一瞬でもここまで(1秒 60 を超えない)
  stateBytes: 256 * 1024,   // 共有 state の大きさ
  messageBytes: 300 * 1024, // 1メッセージ(WSフレーム)
  rooms: 200,
  playersPerRoom: 16,
  idleRoomMs: 60 * 60_000,  // 誰も接続していない状態がこれだけ続いたら部屋を消す
});

function cleanName(s) {
  return String(s || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, 16) || '名無し';
}
function cleanAvatar(s) {
  const a = String(s || '').trim();
  return [...a].slice(0, 2).join('') || '🙂';
}
function validToken(s) { return typeof s === 'string' && s.length >= 20 && s.length <= 200; }

export function createRoomManager({ now = () => Date.now(), log = () => {}, onRoomDeleted = () => {} } = {}) {
  const rooms = new Map(); // code -> room

  function publicRoom(room) {
    return {
      code: room.code,
      kind: room.kind,
      hostId: room.hostId,
      phase: room.phase,
      gameId: room.gameId,
      game: room.game,
      seed: room.seed, // 本番は joined のときだけ seed を送るので、ロビーで待っていた人には届かない(全員 1 になる)。room にも載せる
      players: [...room.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        connected: p.sockets.size > 0,
        joinedAt: p.joinedAt,
      })),
    };
  }

  function send(ws, msg) {
    if (ws.readyState === ws.OPEN) ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  function broadcast(room, msg, exceptPlayerId = null) {
    const s = typeof msg === 'string' ? msg : JSON.stringify(msg); // 大きい state は文字列で渡される(2 回 stringify しない)
    for (const p of room.players.values()) {
      if (p.id === exceptPlayerId) continue;
      for (const ws of p.sockets) send(ws, s);
    }
  }
  function sendToPlayer(room, playerId, msg) {
    const p = room.players.get(playerId);
    if (!p) return;
    for (const ws of p.sockets) send(ws, msg);
  }
  function pushRoom(room) {
    broadcast(room, { type: 'room', room: publicRoom(room) });
  }

  /**
   * サーバー内部からだけ部屋を作る。
   * @param {{kind:string, game:{id:string,name:string,icon?:string,minPlayers?:number,maxPlayers?:number,url:string}, meta?:object}} o
   */
  function createRoom({ kind, game, meta = {} }) {
    if (rooms.size >= WS_LIMITS.rooms) {
      const e = new Error('room_limit');
      e.code = 'room_limit';
      throw e;
    }
    let code;
    do { code = roomCode(6); } while (rooms.has(code));
    const g = {
      id: String(game.id || 'game'),
      name: String(game.name || 'ゲーム'),
      description: String(game.description || ''),
      icon: String(game.icon || '🎲'),
      minPlayers: Number(game.minPlayers || 1),
      maxPlayers: Math.min(WS_LIMITS.playersPerRoom, Number(game.maxPlayers || 8)),
      minutes: game.minutes ?? null,
      tags: Array.isArray(game.tags) ? game.tags : [],
      url: String(game.url || '/'),
    };
    const room = {
      code,
      kind,
      meta,
      game: g,
      hostId: null,
      phase: 'lobby',
      gameId: g.id, // ゲームは 1 つだけなので最初から選ばれている
      gameState: null,
      players: new Map(),
      seed: crypto.randomInt(1, 2 ** 31), // 本番は start で決める。共通API の seed をロビーでも返せるよう作成時にも決める(start で振り直す)
      lastResults: null,
      lastSeen: now(),
      createdAt: now(),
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
      for (const ws of p.sockets) {
        send(ws, { type: 'closed', reason });
        ws.ctx = { room: null, playerId: null };
        ws.close(1000);
      }
    }
    onRoomDeleted(room);
  }

  function pickNewHost(room) {
    const list = [...room.players.values()].sort((a, b) => a.joinedAt - b.joinedAt);
    const online = list.find((p) => p.sockets.size > 0);
    return (online || list[0])?.id ?? null;
  }

  /** upgrade 済みの WebSocket を受け取る。 */
  function handleConnection(ws) {
    ws.ctx = { room: null, playerId: null };
    ws.isAlive = true;
    ws.bucket = WS_LIMITS.msgBurst; ws.bucketAt = now(); ws.warned = false;
    ws.on('pong', () => (ws.isAlive = true));

    ws.on('message', (raw) => {
      // トークンバケットで連打を間引く(超えた分は捨てる)
      const t = now();
      ws.bucket = Math.min(WS_LIMITS.msgBurst, ws.bucket + ((t - ws.bucketAt) / 1000) * WS_LIMITS.msgPerSec);
      ws.bucketAt = t;
      if (ws.bucket < 1) {
        if (!ws.warned) { ws.warned = true; send(ws, { type: 'error', error: 'rate', message: '送信が多すぎるので一部を捨てています' }); log('warn', `rate ${ws.ctx.room?.code || '-'}`); }
        return;
      }
      ws.bucket -= 1;
      if (raw.length > WS_LIMITS.messageBytes) return send(ws, { type: 'error', error: 'too_big', message: 'データが大きすぎます' });
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return send(ws, { type: 'error', error: 'bad json' });
      }
      if (!msg || typeof msg !== 'object') return send(ws, { type: 'error', error: 'bad json' });
      try {
        handle(ws, msg);
      } catch (e) {
        log('error', `ws: ${e?.stack || e}`);
        send(ws, { type: 'error', error: 'server error' });
      }
    });

    ws.on('close', () => {
      const { room, playerId } = ws.ctx;
      if (!room || !playerId || !rooms.has(room.code)) return;
      const p = room.players.get(playerId);
      if (p) {
        p.sockets.delete(ws);
        if (p.sockets.size === 0) {
          if (room.phase === 'lobby') {
            // ロビー中は即退出扱い。ゲーム中は再接続を待つ
            room.players.delete(playerId);
            if (room.hostId === playerId) room.hostId = pickNewHost(room);
          } else {
            broadcast(room, { type: 'game', kind: 'players', event: 'disconnect', playerId });
          }
        }
      }
      room.lastSeen = now();
      pushRoom(room);
    });
  }

  function handle(ws, msg) {
    const { type } = msg;

    if (type === 'create') {
      // play-dev では部屋は管理画面・一時公開・Studio からだけ作る
      return send(ws, { type: 'error', error: 'create_not_allowed', message: 'この部屋はここでは作れません' });
    }

    if (type === 'join') {
      const code = String(msg.code || '').toUpperCase();
      const room = rooms.get(code);
      if (!room) return send(ws, { type: 'error', error: 'no_room', message: 'その部屋はありません' });
      const known = findByToken(room, msg.token);
      if (room.phase === 'playing' && !known) {
        return send(ws, { type: 'error', error: 'playing', message: 'ゲーム中です。終わるまで待ってね' });
      }
      if (room.players.size >= WS_LIMITS.playersPerRoom && !known) {
        return send(ws, { type: 'error', error: 'full', message: '満員です' });
      }
      joinRoom(ws, room, msg, known);
      return;
    }

    const room = ws.ctx.room;
    const me = ws.ctx.playerId;
    if (!room || !me || !rooms.has(room.code)) return send(ws, { type: 'error', error: 'not_in_room' });
    room.lastSeen = now();
    const isHost = room.hostId === me;

    switch (type) {
      case 'leave': {
        const p = room.players.get(me);
        if (p) p.sockets.delete(ws);
        room.players.delete(me);
        if (room.hostId === me) room.hostId = pickNewHost(room);
        ws.ctx = { room: null, playerId: null };
        // 部屋はサーバーが作ったものなので、空になっても消さない(idle で消える)
        pushRoom(room);
        send(ws, { type: 'left' });
        return;
      }
      case 'profile': {
        const p = room.players.get(me);
        if (!p) return;
        if (msg.name != null) p.name = cleanName(msg.name);
        if (msg.avatar != null) p.avatar = cleanAvatar(msg.avatar);
        pushRoom(room);
        return;
      }
      case 'kick': {
        if (!isHost) return;
        const target = room.players.get(msg.playerId);
        if (!target || target.id === me) return;
        for (const s of target.sockets) {
          send(s, { type: 'kicked' });
          s.ctx = { room: null, playerId: null };
        }
        room.players.delete(target.id);
        pushRoom(room);
        return;
      }
      case 'setHost': {
        if (!isHost) return;
        if (room.players.has(msg.playerId)) {
          room.hostId = msg.playerId;
          pushRoom(room);
        }
        return;
      }
      case 'pickGame': {
        // ホストが候補を選ぶ(全員に見せる)。この部屋で遊べるのは room.game だけ
        if (!isHost || room.phase !== 'lobby') return;
        room.gameId = msg.gameId === room.game.id ? room.game.id : null;
        pushRoom(room);
        return;
      }
      case 'start': {
        if (!isHost || room.phase !== 'lobby') return;
        const g = (msg.gameId || room.gameId || room.game.id) === room.game.id ? room.game : null;
        if (!g) return send(ws, { type: 'error', error: 'no_game', message: 'ゲームが見つかりません' });
        const n = [...room.players.values()].filter((p) => p.sockets.size > 0).length;
        if (n < g.minPlayers) return send(ws, { type: 'error', error: 'few', message: `${g.name}は${g.minPlayers}人以上で遊べます` });
        if (n > g.maxPlayers) return send(ws, { type: 'error', error: 'many', message: `${g.name}は${g.maxPlayers}人までです` });
        // オフラインの人は今回のゲームから外す
        for (const [id, p] of room.players) if (p.sockets.size === 0) room.players.delete(id);
        room.gameId = g.id;
        room.phase = 'playing';
        room.gameState = null;
        room.seed = crypto.randomInt(1, 2 ** 31);
        pushRoom(room);
        return;
      }
      case 'end': {
        // ホストが終了。results はロビーに表示される
        if (!isHost || room.phase !== 'playing') return;
        room.phase = 'lobby';
        room.gameState = null;
        const results = msg.results && typeof msg.results === 'object' ? msg.results : null;
        room.lastResults = results ? { gameId: room.gameId, at: now(), ...results } : null;
        if (room.lastResults && JSON.stringify(room.lastResults).length > 16 * 1024) room.lastResults = { gameId: room.gameId, at: now(), title: '結果' };
        broadcast(room, { type: 'ended', results: room.lastResults });
        pushRoom(room);
        return;
      }
      case 'game': {
        // ゲームiframeからの中継。kind: state | patch | action | event | to | sync
        if (room.phase !== 'playing') return;
        switch (msg.kind) {
          case 'state': {
            if (!isHost) return;
            const s = JSON.stringify(msg.state ?? null);
            if (Buffer.byteLength(s) > WS_LIMITS.stateBytes) return send(ws, { type: 'error', error: 'state_too_big', message: 'ゲームのデータが大きすぎます' });
            room.gameState = msg.state ?? null;
            broadcast(room, `{"type":"game","kind":"state","state":${s}}`, me);
            return;
          }
          case 'patch': {
            if (!isHost) return;
            const base = room.gameState && typeof room.gameState === 'object' && !Array.isArray(room.gameState) ? room.gameState : {};
            const patch = msg.patch && typeof msg.patch === 'object' && !Array.isArray(msg.patch) ? msg.patch : {};
            const next = { ...base, ...patch };
            const s = JSON.stringify(next);
            if (Buffer.byteLength(s) > WS_LIMITS.stateBytes) return send(ws, { type: 'error', error: 'state_too_big', message: 'ゲームのデータが大きすぎます' });
            room.gameState = next;
            broadcast(room, `{"type":"game","kind":"state","state":${s}}`, me);
            return;
          }
          case 'action': // 参加者 → ホスト
            sendToPlayer(room, room.hostId, { type: 'game', kind: 'action', from: me, name: msg.name, data: msg.data });
            return;
          case 'event': // 誰か → 全員(送信者含む)
            broadcast(room, { type: 'game', kind: 'event', from: me, name: msg.name, data: msg.data });
            return;
          case 'to': // 誰か → 特定の人
            sendToPlayer(room, msg.playerId, { type: 'game', kind: 'to', from: me, name: msg.name, data: msg.data });
            return;
          case 'sync': // 再接続した人が今の state を要求
            send(ws, { type: 'game', kind: 'state', state: room.gameState });
            return;
        }
        return;
      }
      default:
        send(ws, { type: 'error', error: 'unknown_type', message: String(type).slice(0, 40) });
    }
  }

  function findByToken(room, token) {
    if (!validToken(token)) return null;
    const h = sha256(token);
    for (const p of room.players.values()) if (p.secretHash === h) return p;
    return null;
  }

  function joinRoom(ws, room, msg, known) {
    // 既に別の部屋に居たら抜ける
    if (ws.ctx.room && ws.ctx.room !== room) handle(ws, { type: 'leave' });

    // 秘密の token で本人を見分ける(同じ token で入り直せば同じ人として復帰)。
    // msg.playerId(公開 ID)は本人確認に使わない。
    let p = known;
    let token = null;
    if (!p) {
      token = randomToken(24);
      p = {
        id: 'p' + crypto.randomBytes(6).toString('base64url'),
        secretHash: sha256(token),
        name: cleanName(msg.name),
        avatar: cleanAvatar(msg.avatar),
        sockets: new Set(),
        joinedAt: now(),
      };
      room.players.set(p.id, p);
    } else {
      if (msg.name) p.name = cleanName(msg.name);
      if (msg.avatar) p.avatar = cleanAvatar(msg.avatar);
    }
    p.sockets.add(ws);
    ws.ctx = { room, playerId: p.id };
    if (!room.hostId || !room.players.has(room.hostId)) room.hostId = p.id;
    room.lastSeen = now();

    const joined = {
      type: 'joined',
      playerId: p.id,
      room: publicRoom(room),
      seed: room.seed ?? null,
      lastResults: room.lastResults ?? null,
    };
    if (token) joined.token = token; // 秘密。本人にだけ、最初の 1 回だけ返す
    send(ws, joined);
    if (room.phase === 'playing') {
      send(ws, { type: 'game', kind: 'state', state: room.gameState });
      broadcast(room, { type: 'game', kind: 'players', event: 'reconnect', playerId: p.id }, p.id);
    }
    pushRoom(room);
  }

  /** 定期掃除: 誰も接続していない状態が続いた部屋を消す。 */
  function sweep() {
    const t = now();
    for (const room of [...rooms.values()]) {
      const anyone = [...room.players.values()].some((p) => p.sockets.size > 0);
      if (anyone) room.lastSeen = t;
      else if (t - room.lastSeen > WS_LIMITS.idleRoomMs) deleteRoom(room.code, 'idle');
    }
  }

  /** 部屋コード + 秘密 token で参加者を確かめる(共通API など HTTP 用)。 */
  function authPlayer(code, token) {
    const room = rooms.get(String(code || '').toUpperCase());
    if (!room) return null;
    const p = findByToken(room, token);
    return p ? { room, player: p } : null;
  }

  return { rooms, createRoom, deleteRoom, getRoom: (c) => rooms.get(String(c || '').toUpperCase()), handleConnection, sweep, authPlayer, publicRoom };
}
