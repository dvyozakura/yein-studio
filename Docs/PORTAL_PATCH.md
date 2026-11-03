# PORTAL_PATCH: 本番 yein に「共通API」と「ID 分離」を入れるための手順書

**この文書は手順書だけです。本番(`C:\Users\izumi shota\Documents\yein\`)には何も適用していません。**
適用するかどうか・いつやるかは人が決めてください。

> 注意(2026-11-03): このセッションでは本番フォルダを読む許可が無く(Docs/BLOCKERS.md)、本番の `server.js` / `room.html` /
> `yein-sdk.js` の実際のコードと突き合わせできていません。以下は yein-dev 側で自作した実装(同じ SDK API)を基準にした
> 「どこをどう変えるか」の説明です。適用前に本番コードと見比べてください。行番号付きの差分は、読み取り許可をもらえたら作り直します。

## 0. 目的
| 変更 | 理由 |
|---|---|
| A. 共通API `/api/common/...` | 投稿ゲームは `server.mjs` を持てない。辞書・乱数・部屋 KV をサーバーが共通で提供する |
| B. playerId を「公開 ID」と「秘密の再接続トークン」に分ける | 公開 ID はプレイヤー一覧で全員に見える。それだけで再接続(=なりすまし)できないようにする |
| C. iframe `sandbox="allow-scripts"` + postMessage の `e.source` 確認 | 投稿ゲームがポータルの Cookie / localStorage / DOM に触れないようにする |
| D. ゲーム配信の CSP / nosniff、WS の上限 | 外部通信・埋め込み・巨大メッセージの防止 |

## 1. 参考にする yein-dev のファイル
| yein-dev | 内容 |
|---|---|
| `server/play/rooms.mjs` | 部屋の中継。`join` で `token` を照合、新規参加者には `{you:{id, token}}` を返す。WS からの `create` は拒否(本番では残す。下記) |
| `server/lib/wsmini.js` | `maxPayload`(300KB)超過で 1009 で切断、マスク無しフレーム拒否 |
| `server/play/common.mjs` + `shared/common-api.mjs` | `/api/common/*`。`X-Room-Code` + `X-Player-Token` で部屋メンバーを確認 |
| `server/play/index.mjs` | `gameCsp()`、`/g/...` 配信ヘッダ |
| `play-public/room.js` | iframe 生成(sandbox)、`e.source` 確認、API 呼び出しの中継、トークンを localStorage に保存 |
| `play-public/yein-sdk.js` | `Yein.connect()`(postMessage 版)、`yein.api.dict.has()` など |

## 2. ファイルごとの変更点

### 2.1 `server.js`(部屋・HTTP)
1. **参加者の ID を2つに分ける**
   - 参加時に `id`(公開、例 `p` + 8 文字)と `token`(秘密、`crypto.randomBytes(24).toString('base64url')`)を作る。
   - サーバーには `sha256(token)` だけを保存する。`token` はその人への最初の応答(welcome)にだけ入れる。
   - 再接続は `{t:'join', code, token}`。`token` のハッシュが一致したプレイヤーに WS を付け替える。古い WS には `{t:'replaced'}` を送って閉じる。
   - **今の「playerId を送れば再接続できる」経路は削除する**(公開 ID だけでなりすませる原因)。
   - プレイヤー一覧・state・action の `from` などに出るのは公開 ID だけ。
2. **WS の上限**(`rooms.mjs` の `WS_LIMITS` を参考に)
   - 1 接続 60 メッセージ/秒(超えた分は捨てて `{t:'error',error:'rate_limited'}`、180/秒で切断)
   - state 256KB、1 メッセージ 300KB(wsmini の maxPayload)、部屋 200、1 部屋 16 人
3. **WS の Origin 確認**: `Origin` ヘッダがあり、かつ yein.jp 以外なら 403(クロスサイト WebSocket 乗っ取り対策)。
4. **共通API のルート**: `server.js` の HTTP ハンドラに `/api/common/` を追加し、`shared/common-api.mjs` の `createCommonApi({dictPath}).call(path, params, room)` を呼ぶ。
   - 部屋 KV は部屋オブジェクトに `kv`(Map)/`kvBytes` を持たせる。部屋が消えれば一緒に消える。
   - 本番では `games/yozakura/server.mjs` が辞書を使っているので、`dictPath` はそれと同じファイルを指す。
5. 部屋作成(`create`)は本番では**今まで通り WS から受け付ける**(本番は誰でも部屋を作るポータル)。yein-dev の「create 拒否」は play-dev 専用の制限。
6. ゲーム配信 `/games/<id>/...` に CSP と `X-Content-Type-Options: nosniff` を付ける(下記 2.4)。**ただし `games/<id>/server.mjs` を使う既存ゲーム(夜桜など)は今まで通り動かす**(投稿ゲームを本番に掲載するときは server.mjs が無いことを掲載時に再チェック済み)。

### 2.2 `public/room.html`(ロビー + iframe)
1. iframe に `sandbox="allow-scripts"` を付ける(`allow-same-origin` は付けない)。ゲームの origin は `"null"` になる。
2. `message` イベントでは `e.source === iframe.contentWindow` のときだけ処理する(origin は "null" なので origin では判定できない)。
3. ゲームへの送信は `iframe.contentWindow.postMessage(msg, '*')`(opaque origin なので `'*'` が必要)。
4. 再接続トークンを `localStorage['yein:<部屋コード>']` に保存し、再接続時に `join` に付ける。
5. ゲームからの `{type:'api', id, path, params}` を受けたら、`fetch('/api/common/' + path, {headers:{'X-Room-Code', 'X-Player-Token'}})` で呼び、`{type:'apiResult', id, result}` を返す。**トークンはゲーム(iframe)に渡さない。**
6. 既存ゲームが iframe 内で `fetch('/games/<id>/...')` や localStorage を使っている場合、sandbox で動かなくなる可能性がある → 適用前に全ゲームを `?mock` とロビーで確認する。

### 2.3 `public/yein-sdk.js`
1. 今の SDK が親フレームの変数や同一 origin 前提の API を触っているなら、postMessage だけでやり取りする形に変える(yein-dev の `play-public/yein-sdk.js` の `frameTransport` / `receive` を参考)。
   - iframe → 親: `{yein:1, type:'hello'|'setState'|'patchState'|'action'|'event'|'to'|'end'|'toast'|'api', ...}`
   - 親 → iframe: `{yein:1, type:'init'|'state'|'players'|'action'|'event'|'to'|'apiResult', ...}`
   - iframe 側も `e.source === window.parent` を確認する。
2. 追加する API(既存 API はそのまま):
   - `yein.api.dict.has(word)` → `{ok, has}`
   - `yein.api.dict.question(difficulty)` → `{ok, word, reading}`
   - `yein.api.store.get(key)` / `yein.api.store.set(key, value)` → 部屋単位 64KB
   - `yein.api.seed()` → `{ok, seed}`(`yein.seed` と同じ値)
3. モックモード(`?mock=4`)にも同じ API を(辞書は `{ok:false}`)。

### 2.4 ゲーム配信の CSP(投稿ゲーム由来の `games/<id>/` に付ける)
```
Content-Security-Policy: default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self' wss://yein.jp;
  frame-ancestors https://yein.jp; base-uri 'none'; form-action 'none'; sandbox allow-scripts
X-Content-Type-Options: nosniff
Access-Control-Allow-Origin: *      (sandbox の opaque origin からフォント・module script を読むため)
```
`sandbox allow-scripts` は HTML にだけ付ける(直接開かれても opaque origin になる)。

### 2.5 `lib/wsmini.js`
- `maxPayload` オプション(既定 300KB)を足し、超えたら close 1009。
- クライアントからのマスク無しフレームは 1002 で切断。
- (yein-dev の `server/lib/wsmini.js` は自作。本番の wsmini と API が違う場合は上限チェック部分だけ移植する)

## 3. 適用手順(人がやる)
1. 本番フォルダを丸ごとバックアップ(`yein-backup-<日付>` にコピー)。
2. 友達が遊んでいない時間に `server.js` を止める。
3. 2.1〜2.5 を適用。`shared/common-api.mjs` を本番の `lib/common-api.mjs` としてコピー(Node 24 の `node:sqlite` を使う)。
4. `node tools/smoke.js` を実行(部屋作成〜開始〜中継)。再接続(リロード)で同じプレイヤーに戻ることを確認。
5. 全ゲームをロビーから 1 回ずつ開始して動作確認(特に sandbox の影響)。
6. 問題があればバックアップに戻す。

## 4. 確認のためのテスト(yein-dev にあるもの)
- `tests/play.test.mjs`: 公開 ID だけでなりすませない / 秘密トークンで再接続 / WS 上限 / CSP / 別 Origin の WS 拒否
- `tests/common.test.mjs`: 共通API(KV 上限、シード一致、辞書は辞書ファイルがあるときだけ)
