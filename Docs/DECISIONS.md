# DECISIONS(迷って決めたこと)
## セットアップ時(人が決めた暫定値)
- 投稿の上限: 1ユーザー 1日 20 投稿、保存容量 合計 300MB(全版の展開後サイズ)。一時公開は作者ごと同時 3 件。
- ログインの回数制限: メールごと 5 回/時、IP ごと 20 回/時。6桁コードは 5 回失敗で無効。
- WS 上限: 1接続 60 メッセージ/秒、state 256KB、1メッセージ 300KB、部屋 200、1部屋 16 人。
- 定型スクリプトは Windows でそのまま動くように Node(.mjs)で書く(.sh にしない)。
- zip 展開は Node 組み込み(zlib)で自前実装を優先、難しければ小さなライブラリ 1 つ。

## 夜間セッション1(2026-11-03〜04)
### 構成
- `server/app.mjs` の `createApp(cfg)` が dev と play の 2 つの `http.Server` を作る。機能は `server/modules.mjs` の順に `setup(ctx)` で登録(ルートは配列を先頭から試す。`pages` は静的ファイルなので最後)。テスト・smoke・main.mjs すべて同じ `createApp` を使う。
- dev → play の「内部API」は同じプロセス内の関数呼び出し(`ctx.play.rooms.createRoom`)。HTTP の内部 API は作らない(公開ポートに内部 API を出さないため)。
- `submissions/ previews/ backups/` は `DATA_DIR` の**隣**に置く(`DATA_DIR=<tmp>/data` なら `<tmp>/submissions`)。環境変数 `SUBMISSIONS_DIR` 等でも個別に変更可。`MAIL_LOG` / `LOGS_DIR` / `RELEASES_DIR` も追加(テスト用、.env には不要)。
- **ポートの安全装置**: `createApp` は 8789/3000/3001/1111 を常に拒否、1001/1002 は `YEIN_START_BAT=1`(start.bat が設定)のときだけ許可。
- `DEV_MAIL` は「`0` と明示したときだけ送信」(未設定なら送らない)。

### 本番コードを読めなかったことによる決定(BLOCKERS 参照)
- wsmini / rooms / room.html / yein-sdk.js / game-base.css は**自作**(SKILL.md の SDK API 表に合わせた)。
- `yein.me` は `{id, name, avatar}` のプレイヤーオブジェクト(本番が id 文字列なら PORTAL_PATCH 時に合わせる)。
- WS プロトコル: クライアント→`{t:'join'|'start'|'setState'|'patchState'|'action'|'event'|'to'|'end'|'leave'|'ping'}`、サーバー→`{t:'welcome'|'players'|'started'|'state'|'action'|'event'|'to'|'ended'|'host'|'closed'|'replaced'|'error'|'pong'}`。
- ゲーム(iframe)と部屋ページは postMessage `{yein:1, type:...}` だけでやり取り。共通API もゲーム→部屋ページ→HTTP の順で中継し、**秘密トークンはゲームに渡さない**。
- 辞書 `dictionary.sqlite` のテーブル構造が不明なので、列名(word/reading/difficulty 系)から自動判定。実ファイルがあるときだけ走るテストで確認。

### 認証
- ログインリンクは `APP_URL/login.html#t=<token>`(フラグメントなのでサーバーログや Referer に残らない)。開いたページで「ログインする」ボタンを押して POST(メールのリンクプレビュー/スキャナーがトークンを消費しないように)。
- 新しいログインメールを送ると、それまでの未使用リンク/コードは無効。
- 登録済みアドレスで再登録しても応答は同じ。未確認アカウントだけ表示名を上書き、確認済みは変えない。
- IP は接続元が 127.0.0.1 のときだけ `CF-Connecting-IP` を信頼(Cloudflare Tunnel 経由)。
- 6 桁コードの照合には IP ごと 30 回/時の上限も追加。
- セッション 30 日。Cookie 名 `sid`、Domain なし。
- CSRF: Cookie で認証する POST/DELETE は `Origin` が `APP_URL` と一致必須(Origin 無しも拒否)。`Authorization: Bearer` のリクエストと `/api/studio/login`・`/api/studio/token`(Cookie を読まない・作らない)は対象外。

### 投稿
- アップロードは `application/zip` の生ボディ + ヘッダ(`X-Game-Id`, `X-Agree-Rules: 1`)。multipart は作らない(パーサー不要で安全)。
- ゲーム ID は `X-Game-Id`、無ければ game.json の `id`。どちらも無ければ 400。
- 1 日 20 件は「直近 24 時間」で数える(カレンダー日ではない)。失敗した投稿は数えない。別に 1 時間 60 回の試行上限。
- zip の中身が 1 つのフォルダに包まれている(`my-game/game.json`)場合は、そのフォルダを外して受け付ける。
- `__MACOSX/`・`.DS_Store`・`Thumbs.db`・`desktop.ini` は黙って無視(エラーにしない)。
- 日本語ファイル名: UTF-8 フラグが無い zip(Windows のエクスプローラー)は Shift_JIS として読む。
- 大文字小文字だけ違う同名ファイル、Windows で使えない名前(CON など)、制御文字は拒否。パスワード付き・ZIP64・分割は非対応。
- **エラー(拒否)**: パス・拡張子・サイズ・件数・game.json/index.html。**警告(保存して管理画面に表示)**: 外部 URL らしき文字列、SDK 未読み込み、description なし。Studio(セッション2)は警告でも提出を止める予定。
- 版の削除は作者が自分で行い、展開物を実際に消す(`removeInside` で `submissions/` 配下だけ)。取り下げは状態を `withdrawn` にするだけ。取り下げ・見送り後に出し直すと `review` に戻る。

### 管理・掲載
- 状態: `review`(審査中) / `debug`(デバッグ中) / `published`(掲載) / `rejected`(見送り) / `withdrawn`(取り下げ)。
- 掲載はボタン(`confirm:true`)のときだけ。`YEIN_GAMES_DIR` 未設定なら 503 で拒否(既定値を持たない)。
- 掲載のコピーは `backups/.staging-*` で組み立ててから rename(本番 yein の 2 秒スキャンが途中のフォルダを拾わないように)。
- 掲載で状態を自動的に `published` にする。

### play-dev
- 部屋コード 6 文字(紛らわしい文字なし)。最初に入った人がホスト。ホストが 2 分以上切断していたら接続中の人に交代。誰もいない状態が 1 時間続いた部屋は削除。
- ゲーム URL: 投稿版 `/g/v/<serve_key>/...`(版ごとのランダム鍵)、一時公開 `/g/p/<token>/...`。
- HTML のゲームファイルには CSP に `sandbox allow-scripts` も付ける(直接開かれても opaque origin)。`Access-Control-Allow-Origin: *`(opaque origin からフォント・module を読むため。中身は公開物)。
- WS: 60 通/秒を超えた分は捨てて 1 回だけ `rate_limited` を返す。180 通/秒を超えたら 1008 で切断。300KB 超のメッセージは 1009 で切断。WS の `Origin` が PLAY_URL 以外なら 403(Origin 無しは許可: ブラウザ以外)。
- 一時公開のトークンは 32 バイト(base64url 43 文字)。部屋は `/p/<token>` を開いたとき無ければ作り直す。
- 部屋ページの `?name=` で名前入力を省略、`?slot=` で同じブラウザ内の別プレイヤー(Studio の並べプレビュー用)。

- **(2026-11-04 セッション2 で変更)部屋の仕組みは本番 `server.js` のコピーに置き換えた。** 上の play-dev の項目のうち次は本番の動きに合わせて変わった:
  - WS のメッセージは本番と同じ `type` 形式(自作の `t: 'welcome'/'started'/...` 形式は廃止)。
  - ホスト交代は本番どおり「ロビー中に切断・退出したら、接続中で一番古い人へ」(2 分待ちは廃止)。ゲーム中の切断は再接続を待つ。
  - 1 人が複数タブで入っても同じ人(本番どおり。`replaced` で古い方を切る動きは廃止)。
  - 連打は本番どおりトークンバケットで捨てる(最初の 1 回だけ `error: rate`)。切断(1008)はしない。瞬間の上限は本番の 180 ではなく仕様の 60。
  - state の上限超えは本番どおり `error: state_too_big`。参加者が state を送っても黙って無視(本番どおり)。
  - minPlayers / maxPlayers は本番どおり `start` で確認する。
  - seed は部屋を作ったときにも決め(共通API の seed をロビーでも返せるように)、`start` で振り直す。`room` メッセージにも載せる。
  - 全員が leave しても部屋は消さない(サーバーが作った部屋なので。idle 1 時間で消える)。
  - 本番の room.html の QR は cdnjs の qrcodejs だが、play-dev は外部 CDN を使わないので `/qr/<コード>`(`shared/qr.mjs` の SVG)にした。
  - 部屋ページの script は CSP(`script-src 'self'`)のため `room.js` に分けた。中身は本番の script のコピー。
- Studio のテンプレは本番の `game-base.css` に合わせて `.screen.on` で画面を切り替える。

### 共通API
- 辞書は本番 `games/yozakura/server.mjs` と同じテーブル(`words(reading,surface,length)` / `prompts(length,position,char,answer,candidates)` / `metadata`)を読む。
  難易度は夜桜と同じ名前(EASY / NORMAL / HARD / EXTRA / MISERABLE / ENDGAME)、出題は candidates 30 以上。列の自動判定は廃止。
- `/api/common/<path>` は GET(クエリ)/POST(JSON)両方。`X-Room-Code` + `X-Player-Token` で部屋メンバー確認。1 人 20 回/秒。
- KV: キー 100 文字まで、合計(キー + JSON 値のバイト数)64KB。`value: null` で削除。

### その他
- QR は `shared/qr.mjs` に自作(バイトモード、誤り訂正 M、バージョン 1〜10)。
- Studio の API トークンは `ys_` + 43 文字。名前を付けられる(既定 "yein Studio")。
- `/download/update/latest.yml` は `releases/latest.yml` 優先、無ければ `latest.json` から生成。

## 夜間セッション2(Studio)
- Studio 内蔵サーバーのゲーム配信 CSP は `frame-ancestors http://127.0.0.1:<port> file:`。frame-ancestors は祖先すべて(部屋ページ + Studio の file:// 画面)と照合されるため、`file:` が無いとゲームが読み込まれない(e2e で確認)。play-dev の CSP は変えていない。トークン付き URL と 127.0.0.1 限定は維持。
- Studio の e2e はウィンドウを表示しない(`YEIN_STUDIO_HIDDEN=1`)。この状態だと別オリジンの iframe(部屋ページ)にマウス入力が届かないため、入れ子の iframe のボタンは DOM の `click()` で押す。
- 掲載の取り消し: 「この版に戻す」は `backups/<id>-<日時>` を掲載と同じ手順(再チェック → staging → 今の版を backups へ退避 → 置き換え)で戻す。戻した backup は消さずに残す。「yein から外す」は games フォルダの `<id>` を backups へ移すだけ(投稿の状態は自動では変えない)。
- 戻すときも掲載と同じ再チェックをかける。そのため `server.mjs` 入りの本番ゲーム(夜桜など、投稿ではなく本番に直接置いたもの)の backup は画面からは戻せない(手で戻す)。投稿ゲームの規則を本番フォルダに書き込む全経路で守るため。
- dev / play-dev のアクセスログ: `Logs/access-YYYY-MM-DD.log`(JSON 1 行 = 1 リクエスト: t, srv(dev/play), m, p, s, ms, ip)。日ごとに新しいファイル、14 日より古いものは自動削除、1 日 50MB まで(超えたらその日は記録をやめる)。
  秘密を残さないため: クエリ文字列は捨てる、16 文字以上の英数字の区間(一時公開トークン・配信キーなど)は `:tok` に置き換え、ヘッダ・Cookie・User-Agent は記録しない、IP は IPv4 の最後の 1 つを 0、IPv6 は先頭 3 区切りまで。WS の接続は記録しない(HTTP だけ)。
- Studio のアイコンは仮のもの(`Tools/make-icon.mjs` が図形だけで生成: 濃い紺の角丸に、ピンクの中心と白い 3 人)。`studio/build/icon.ico`(256/48/32/16)と `icon.png`。本物のデザインができたら `studio/build/icon.ico` を差し替えるだけ(差し替えたら tests/studio-lib.test.mjs のアイコン一致テストは消すか直す)。
- electron-builder の `win.signAndEditExecutable: false` → `win.signExecutable: false` に変更。前者は署名だけでなく exe へのアイコン・バージョン情報の書き込みも止めていたため。署名しないのは同じ。
- alert / confirm / prompt(QUESTIONS Q3 の既定 (a)): play-dev の iframe は仕様どおり `allow-scripts` だけのまま。提出前チェック(サーバー・Studio 共通の `shared/submission-rules.mjs`)に**警告** `modal_dialog` を追加(エラーではないので投稿・提出は止めない)。html/js のみ、`x.confirm()` のようなメソッド呼び出しは対象外。Q3 で (b) と返事が来たら、play-dev に `allow-modals` を足して警告を消す。
