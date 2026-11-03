# PORTAL_PATCH: 本番 yein に「ID 分離」と「共通API」を入れるための差分と手順

**本番には適用していません。** 人が読んで、入れるかどうか・いつ入れるかを決めてください。
対象: `C:\Users\izumi shota\Documents\yein\`(2026-11-04 時点の `server.js` v0.3.0、`public/room.html`・`app.js`・`yein-sdk.js`、`lib/wsmini.js`)。
yein-dev 側の実装はこれらを**コピーして改変したもの**で、同じ形のゲーム(`tap-battle` / `number-pick` / `word-wolf`)がそのまま動くことを
`tests-e2e/prod-games.e2e.mjs` と `tests/play.test.mjs`(tap-battle)で確認済み。

## 0. 何が変わるか(本番の遊び方は変わらない)
| | 本番(今) | パッチ後 |
|---|---|---|
| 本人確認 | 端末が作った `playerId` を `join` で名乗る。**部屋の一覧に出ている他人の `playerId` を名乗るとその人になれる**(ゲーム中の再接続・ホスト権限も) | `playerId` は**サーバーが配る公開 ID**。再接続は `joined` で本人にだけ返す**秘密の `token`** で行う |
| サーバーの API | ゲームごとの `games/<id>/server.mjs` | そのまま残す + 全ゲーム共通の `/api/common/...`(辞書・シード・部屋 KV)を追加 |
| seed | `joined` にだけ載る(ロビーで待っていた人には開始時の seed が届かず、全員 `1` になる) | `room` メッセージにも載せる |

WS のメッセージ形式(`create/join/leave/profile/kick/setHost/pickGame/start/end/game{state,patch,action,event,to,sync}`)は**変えない**。
`join` に `token` が増え、`joined` に `token` が増えるだけ。古いクライアントが `playerId` を送っても無視されて、新しい人として入る。

## 1. `server.js`

### 1.1 joinRoom: 公開 ID はサーバーが作り、秘密 token で本人確認
```diff
-function validId(s) { return typeof s === "string" && /^[A-Za-z0-9_-]{6,40}$/.test(s); }
+const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
+function findByToken(room, token) {
+  if (typeof token !== "string" || token.length < 20 || token.length > 200) return null;
+  const h = sha256(token);
+  for (const p of room.players.values()) if (p.secretHash === h) return p;
+  return null;
+}

 function joinRoom(ws, room, msg) {
   if (ws.ctx.room && ws.ctx.room !== room) handle(ws, { type: "leave" });
-  let playerId = validId(msg.playerId) ? msg.playerId : null;
-  let p = playerId ? room.players.get(playerId) : null;
+  let p = findByToken(room, msg.token);
+  let token = null;
   if (!p) {
-    if (!playerId) playerId = crypto.randomBytes(8).toString("base64url");
+    token = crypto.randomBytes(24).toString("base64url"); // 秘密。本人にだけ 1 回返す
+    const playerId = "p" + crypto.randomBytes(6).toString("base64url"); // 公開 ID
     p = {
       id: playerId,
+      secretHash: sha256(token),
       name: cleanName(msg.name),
       ...
     };
     room.players.set(playerId, p);
   } else { ... }
   p.sockets.add(ws);
-  ws.ctx = { room, playerId };
-  if (!room.hostId) room.hostId = playerId;
+  ws.ctx = { room, playerId: p.id };
+  if (!room.hostId || !room.players.has(room.hostId)) room.hostId = p.id;
   ...
-  send(ws, { type: "joined", playerId, room: publicRoom(room), seed: room.seed ?? null, lastResults: room.lastResults ?? null });
+  const joined = { type: "joined", playerId: p.id, room: publicRoom(room), seed: room.seed ?? null, lastResults: room.lastResults ?? null };
+  if (token) joined.token = token;
+  send(ws, joined);
```
(以降の `playerId` は `p.id` に読み替え。)

### 1.2 handle("join"): ゲーム中・満員の判定も token で
```diff
-    const known = !!(validId(msg.playerId) && room.players.has(msg.playerId));
+    const known = !!findByToken(room, msg.token);
```

### 1.3 publicRoom に seed
```diff
     gameId: room.gameId,
+    seed: room.seed ?? null,
     players: [...]
```

### 1.4 共通API `/api/common/...`(任意。投稿ゲームを本番に載せるなら必要)
1. yein-dev の `shared/common-api.mjs` を本番の `lib/common-api.mjs` にコピー(依存ゼロ、`node:sqlite` を遅延 import)。
2. `server.js` に追加:
```diff
+import { createCommonApi } from "./lib/common-api.mjs";
+const commonApi = createCommonApi({ dictPath: process.env.YOZAKURA_DICT || "C:\\Users\\izumi shota\\source\\yein\\data\\dictionary.sqlite" });

 function handleHttp(req, res) {
   ...
+  // 共通API: 部屋ページが X-Room-Code / X-Player-Token(秘密)を付けて呼ぶ。ゲーム(iframe)は token を知らない
+  const cm = p.match(/^\/api\/common\/([a-z/]{1,40})$/);
+  if (cm && (req.method === "POST" || req.method === "GET")) {
+    const room = rooms.get(String(req.headers["x-room-code"] || "").toUpperCase());
+    const who = room && findByToken(room, req.headers["x-player-token"]);
+    if (!who) return json(res, { ok: false, error: "not_in_room" }, 403);
+    readBody(req, 70 * 1024).then(async (body) => {   // gameApi と同じ読み方(64KB 程度で打ち切り)
+      const params = req.method === "POST" ? body : Object.fromEntries(url.searchParams);
+      json(res, await commonApi.call(cm[1], params || {}, room));
+    }).catch(() => json(res, { ok: false, error: "bad_request" }, 400));
+    return;
+  }
```
3. 部屋オブジェクト(`create` の `room = {...}`)に `kv: new Map(), kvBytes: 0` を足す(`store/get`・`store/set` が使う。部屋が消えれば消える)。
4. 回数制限が要るなら yein-dev の `server/play/common.mjs`(1 人 20 回/秒)を参考に。

## 2. `public/app.js`
差分: [patches/public-app.js.diff](patches/public-app.js.diff)(`git diff --no-index 本番 yein-dev` の出力)
- `profile()` から `playerId` を外す(名前とアバターだけ保存)
- `roomToken(code)` / `saveRoomToken(code, token)` を追加(`localStorage` の `yein.tok.<コード>`)
- `connect()` の第 3 引数 `{accessKey}` は Studio 用なので本番には不要(入れても害はない)

## 3. `public/room.html`(`<script type="module">` の中)
```diff
-import { profile, saveProfile, connect } from "/app.js";
+import { profile, saveProfile, connect, roomToken, saveRoomToken } from "/app.js";
 ...
 const ws = connect(onMessage, (st) => {
   if (st === "open") {
-    if (codeParam === "NEW" && !joinedOnce) ws.send({ type: "create", name: pr.name, avatar: pr.avatar, playerId: pr.playerId });
-    else ws.send({ type: "join", code: codeParam, name: pr.name, avatar: pr.avatar, playerId: pr.playerId });
+    if (codeParam === "NEW" && !joinedOnce) ws.send({ type: "create", name: pr.name, avatar: pr.avatar });
+    else ws.send({ type: "join", code: codeParam, name: pr.name, avatar: pr.avatar, token: roomToken(codeParam) || undefined });
   }
 });
 ...
     case "joined":
       joinedOnce = true;
       me = m.playerId;
       room = m.room;
-      seed = m.seed;
+      seed = room.seed ?? m.seed;
       codeParam = room.code;
+      if (m.token) saveRoomToken(room.code, m.token);
       ...
     case "room":
       room = m.room;
+      if (room.seed != null) seed = room.seed;
 ...
+    case "kicked": case "left": saveRoomToken(codeParam, null); ...(既存の処理)
```
共通API の橋渡し(ゲームの `yein.api.*` → 親が token を付けて fetch → 結果を返す)を `window.addEventListener("message", ...)` の switch に追加:
```diff
     case "storage": gameStorageWrite(room.gameId, m); break;
+    case "api": callApi(m); break;
   }
 });
+async function callApi(m) {
+  let result;
+  try {
+    const path = String(m.path || "").replace(/[^a-z/]/g, "").slice(0, 40);
+    const r = await fetch(`/api/common/${path}`, { method: "POST",
+      headers: { "Content-Type": "application/json", "X-Room-Code": room.code, "X-Player-Token": roomToken(room.code) || "" },
+      body: JSON.stringify(m.params && typeof m.params === "object" ? m.params : {}) });
+    result = await r.json();
+  } catch { result = { ok: false, error: "network" }; }
+  postToFrame({ type: "apiResult", id: m.id, result });
+}
```
yein-dev の `play-public/room.js` が完成形(本番の room.html の script をそのまま移し、上の変更を入れたもの)。

**本番に入れないもの**(play-dev だけの変更): `create` の拒否、部屋 1 つ = ゲーム 1 つ、ゲーム一覧の削除、名前入力欄、QR を `/qr/<コード>` に、
iframe の sandbox を `allow-scripts` だけにする(本番は `allow-forms allow-modals allow-popups ...` も付けている。
`alert`/`confirm` を使う本番ゲームがあるので、本番は今のままがよい)、Studio 用の `?k=` `?slot=` `?name=`。

## 4. `public/yein-sdk.js`
差分: [patches/public-yein-sdk.js.diff](patches/public-yein-sdk.js.diff)。そのまま本番に置き換えられる(既存の API は変えていない)。
- 親からのメッセージは `e.source === window.parent` のものだけ受け取る(他のウィンドウからの偽の state を無視)
- `yein.api.dict.has / question / check`、`yein.api.store.get / set`、`yein.api.seed`、`yein.api.call` を追加(モックモードでは store と seed だけ動く)
- `init` を 2 回受けても無視

## 5. `lib/wsmini.js`
差分: [patches/lib-wsmini.js.diff](patches/lib-wsmini.js.diff)。本番に入れるなら次の 2 点だけで十分:
- 1 メッセージの上限を `maxPayload` で指定(超えたら close 1009。今は 2MB で `terminate`)、断片化したメッセージの合計にも上限
- `close()` で `socket.end()` を呼ぶ
(`acceptUpgrade` / `startHeartbeat` は 2 ポートを 1 プロセスで扱うための分割で、本番には不要。)

## 6. `public/game-base.css`・`style.css`・`icon.svg`
変更なし(yein-dev は本番と同じファイル)。

## 7. 適用手順(人がやる)
1. 本番を止める前に `Documents\yein` を丸ごとバックアップ(例: `yein-backup-20261104`)。
2. 上の 1〜5 を入れる(`git` で管理しているならブランチで)。
3. `node --check server.js` → 本番を起動 → `node tools/smoke.js` を**次の 2 か所だけ直してから**流す:
   - 「同じ playerId で同じ人として戻れる」: `a2.send({type:"join", code, token: <最初の joined の token>})` に変える
   - `host.send({ type: "create", ..., playerId: "host00" })` などの `playerId` は消してよい(無視される)
4. スマホ 2 台で: 部屋を作る → 入る → ゲーム中に片方をリロード → 同じ人として戻ることを確認。
5. 共通API を入れた場合: 夜桜(`games/yozakura`)は今まで通り `server.mjs` を使う。投稿ゲームを掲載するときに共通API が要る。

## 8. yein-dev にある関連テスト
- `tests/play.test.mjs`: 公開 ID だけでなりすませない(本番方式の `playerId` 名乗りも拒否)、秘密 token で再接続、WS 上限、本番の tap-battle がそのまま通る
- `tests/common.test.mjs`: 共通API(token 必須、seed の一致、KV 64KB、夜桜と同じ辞書テーブル)
- `tests-e2e/prod-games.e2e.mjs`: 本番の tap-battle / number-pick / word-wolf を 3 人でブラウザ実行
