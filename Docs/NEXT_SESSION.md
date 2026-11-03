# 夜間セッション1: 基盤と dev/play-dev サーバー
**新しい指示(未着手)。** STATUS.json は phase を「夜間セッション1」、total=9 にして項目1から始めること。
このファイルを書き換えたり git で古い版に戻したりしないこと。上から順に。各項目ごとにテスト・回帰・コミット。
最初に `C:\Users\izumi shota\Documents\yein\README.md`、`server.js`、`public/room.html`、`public/yein-sdk.js`、`skills/yein-game/SKILL.md`、`games/yozakura/server.mjs` を読んで本番の仕組みを把握すること(読むだけ)。

## 1. M0: 定型スクリプトと骨組み
- `package.json`(`"type":"module"`、`test`=`node Tools/test.mjs`、依存なし)、`.gitignore` の確認、`server/main.mjs` が `PORT_DEV`/`PORT_PLAY`(0 ならランダム)で 2 ポート listen して `/health` を返す最小構成。
- `Tools/test.mjs`・`lint.mjs`・`smoke.mjs`・`e2e.mjs`・`check-ports.mjs` を CLAUDE.md の表どおりに作る。e2e は Playwright が無ければ「未インストール」と表示して成功扱い(`studio/node_modules` に playwright があればそれを使う)。
- `tests/` に `/health` と「不正 URL(`%zz`)で 400」のテスト。`check-ports.mjs` が通ることを確認。
- 確認: `node Tools/test.mjs` と `node Tools/smoke.mjs`(この時点では /health だけ)が通る。

## 2. DB・メール・アカウント
- `server/lib/db.mjs`: `node:sqlite`。テーブル users / login_tokens / sessions / api_tokens / submissions / submission_versions / previews / audit_log / rate_limits(必要に応じて)。`DATA_DIR` 配下に `yein-dev.sqlite`。起動時マイグレーション。
- `server/lib/mail.mjs`: `DEV_MAIL=1` なら `Logs/mail.log` に JSON 行(to, subject, link, code)で追記。`0` なら Resend の HTTP API(`fetch`)で送る(テストでは呼ばない)。
- 登録(メール + 表示名)、ログインメール送信(リンク + 6 桁コード)、リンクでログイン、コードでログイン、ログアウト、`/api/me`。
- セキュリティ: トークン/コードはハッシュ保存・15 分・1 回限り、メール/IP の回数制限、登録の有無が分からない応答、Cookie 属性、Origin 確認。コード照合は 5 回失敗で無効。
- 画面: `public/index.html`(説明 + ログイン/登録フォーム)、`public/login.html`、`public/me.html`。スマホ縦で崩れないこと。
- テスト: 上の各セキュリティ項目に 1 つずつ(`mail.log` を読んでリンク/コードを取り出して進める)。

## 3. 投稿(zip 検証・版管理・ルール同意・管理者通知)
- `shared/submission-rules.mjs`: 上限値・許可拡張子・ID 規則・game.json 必須項目を 1 か所に。サーバーと Studio で共有できる純粋な関数にする(Node の API に依存しない部分を分ける)。
- `server/lib/zipcheck.mjs`: zip を**展開しながら**検証(圧縮後 10MB、展開後合計 50MB、500 ファイル、1 ファイル 10MB、zip slip、禁止拡張子、`server.mjs`)。違反は理由の配列で返す。展開先は `submissions/<userId>/<gameId>/v<N>/`。
- `/api/submissions`(POST multipart または `application/zip` + ヘッダ)、同意チェック必須、同じ gameId は版を増やす、管理者へメール通知、`/api/submissions/mine`、取り下げ。ユーザーごとの回数・容量上限。
- 画面: `public/submit.html`(ルール §6 の全文 + 同意チェック + ファイル選択)、`public/mine.html`。
- テスト: 正常投稿、zip slip(`../`、絶対パス、`C:\`、バックスラッシュ)、zip 爆弾(展開後 50MB 超・501 ファイル)、禁止拡張子、`server.mjs` 入り、10MB 超、同意なし、回数上限。テスト用 zip は Node で生成する(zipcheck と同じライブラリ、または `zlib.deflateRawSync` で自前生成)。

## 4. 管理画面
- `/admin/`(管理者のみ。毎回サーバーで `ADMIN_EMAIL` を確認): 投稿一覧(新着順・状態で絞り込み)、版の詳細(ファイル一覧・game.json・サイズ・チェック結果)、状態変更(審査中/デバッグ中/掲載/見送り + メモ)、操作ログ一覧。
- `audit_log` に誰が・いつ・何を。
- テスト: 非管理者は 403、状態変更がログに残る。

## 5. play-dev(部屋・配信・デバッグ部屋・一時公開)
- 本番の部屋の仕組みをコピー(`server/play/rooms.mjs`、`server/lib/wsmini.js`、`play-public/room.html`、`play-public/yein-sdk.js`、`game-base.css`)。
- 変更点: (a) WS の `create` を受け付けず、部屋はサーバー内部の関数で作る。(b) playerId を公開 ID + 秘密の再接続トークンに分離(SDK/room.html も対応)。(c) ゲーム配信は `/g/<roomKind>/<key>/...` のように投稿版または一時公開に紐づく URL から、CSP・nosniff 付きで。(d) iframe `sandbox="allow-scripts"`、postMessage は `e.source` 照合。(e) WS 上限。
- デバッグ部屋: 管理画面の「デバッグ部屋を作る」→ play-dev に部屋を作り、`PLAY_URL/r/<code>` と QR(自前 SVG)を表示。
- 一時公開: `/api/previews`(作者のログインまたは API トークン)に zip → 同じ検証 → `previews/<token>/` に展開 → `PLAY_URL/p/<token>` で 24 時間。作者ごと同時 3 件。期限切れは起動時と 10 分ごとに削除。
- テスト: 公開 ID だけでなりすませない、dev の Cookie が play 側に届かない(別 Origin の確認)、CSP ヘッダ、WS 上限、一時公開の 24 時間削除(時刻を注入できるようにする)、推測不能な token 長。
- `node Tools/smoke.mjs` を「登録→ログイン→投稿→管理でデバッグ部屋→WS で 2 人参加→start→state 中継」まで伸ばす。

## 6. 共通API と PORTAL_PATCH
- `shared/common-api.mjs`: 辞書(`YOZAKURA_DICT`、無ければ `{ok:false}`)、乱数(部屋のシード)、部屋単位 KV(64KB)。`server/play` に `/api/common/...` として組み込む。
- `play-public/yein-sdk.js` に `yein.api.dict.has(word)` / `yein.api.dict.question(difficulty)` / `yein.api.store.get/set` を追加。
- `Docs/PORTAL_PATCH.md`: 本番 yein に共通API と ID 分離を入れるための差分(ファイルごとの変更点)と手順。**本番には適用しない。**
- テスト: 辞書は辞書ファイルがあるときだけ実行(無ければ skip)、KV の上限、乱数の一致。

## 7. 掲載(再チェック → コピー → 旧版退避)
- 管理画面の「掲載」ボタン → 確認ダイアログ → サーバーで版を再チェック → `YEIN_GAMES_DIR/<id>/` にコピー、既存があれば `backups/<id>-<yyyyMMdd-HHmmss>/` に退避。ログに記録。
- **テストは `YEIN_GAMES_DIR` を一時フォルダにして行う。** 本番 `Documents\yein\games` に書き込むコードパスがテストで動かないことを確認(環境変数未設定なら掲載を拒否する、など)。
- テスト: 正常掲載、旧版退避、再チェックで止まる(禁止ファイルを後から混ぜる)。

## 8. Studio 用 API と /download
- 6 桁コード → API トークン発行、`Authorization: Bearer`、一覧・失効・削除。トークンで投稿・自分の一覧・一時公開。
- `/download`: `releases/latest.json`(version, notes, file, sha512)を読んで表示。無ければ「準備中」。`/download/update/latest.yml` と `.exe` を配信。インストーラーは仮ファイル(小さなダミー)で動作確認。SmartScreen の注意文を載せる:「このインストーラーは署名していないため、Windows の「WindowsによってPCが保護されました」が出ることがあります。「詳細情報」→「実行」で進めてください。」
- テスト: トークンの発行・失効・不正トークンで 401。

## 9. 最後に
- `node Tools/lint.mjs` → `node Tools/test.mjs` → `node Tools/smoke.mjs` → `node Tools/check-ports.mjs` をすべて通す。
- `start.bat`: `.env` を読んで(PowerShell や Node で読む簡単な方法でよい)`node server/main.mjs` を 1001/1002 で起動。
- `Docs/SETUP.md`: 人がやる手順(`.env` 作成、Cloudflare に play-dev を追加、`start.bat`、初回ログインで管理者になること、掲載の流れ)。
- `Docs/PROGRESS.md` の先頭に要約と「人が確認すること」のチェックリスト。コミット。

---
# 夜間セッション2: yein Studio
**前のセッションの最後の項目まで終わったら止まらずにこちらへ。** STATUS.json は phase を「夜間セッション2」、total=10 にして項目0から。

## 0. 【あとから追加・次の区切りで先にこれ】セッション1の検証と本番との突き合わせ
セッション1は許可の不具合でテストを実行できず、コミットもできず、本番フォルダも読めなかった(Docs/BLOCKERS.md)。overnight.ps1 を直したので、今はコマンドの実行と本番フォルダの読み取りができる。Studio の作業を続ける前に、ここを終わらせる。
- まず `git add -A && git commit -m "feat: session 1 (untested)"` で現状をコミットする(履歴に残すため。壊れていてもよい)。
- `C:\Users\izumi shota\Documents\yein\` の `server.js`・`lib/wsmini.js`・`public/room.html`・`public/yein-sdk.js`・`public/game-base.css`・`games/yozakura/server.mjs`・`tools/smoke.js` を読む(読むだけ)。
- 自作した部屋の仕組み(`server/lib/wsmini.js`・`server/play/rooms.mjs`・`play-public/room.html`・`yein-sdk.js`・`game-base.css`)を**本番のコピーをベースにしたものに置き換える**。本番の WS プロトコル(`create/join/leave/profile/kick/setHost/pickGame/start/end/game{state,patch,action,event,to,sync}`)と SDK の API(`yein.me` はオブジェクト、`Yein.connect()`、`?mock=` など)を保ち、そこにセッション1の変更(WS の create 拒否、公開ID+秘密トークン、sandbox iframe、CSP、WS 上限、共通API の入口)を重ねる。本番と同じ形のゲーム(`games/tap-battle` などを一時フォルダにコピー)が**そのまま動く**ことをテストで確認する。
- `shared/common-api.mjs` の辞書部分は `games/yozakura/server.mjs` のテーブル構造(`words(reading,surface,length)`, `prompts(length,position,char,answer,candidates)`, `metadata`)に合わせる。
- `Docs/PORTAL_PATCH.md` を本番コードに対する実際の差分に書き直す。
- `node Tools/lint.mjs` → `node Tools/test.mjs` → `node Tools/smoke.mjs` → `node Tools/check-ports.mjs` → `node Tools/e2e.mjs` を実行し、失敗を直して全部通す。通ったらコミット。
- PROGRESS.md の先頭に「セッション1 検証結果」(実行したテストの件数・結果、本番コピーに置き換えた範囲)を書く。

## 1. Electron の雛形
- `studio/`(独自 `package.json`。すでに `node_modules` があればそれを使い、無ければ `npm install electron monaco-editor electron-updater` と `-D electron-builder playwright`)。
- main / preload / renderer の分離。contextIsolation: true、nodeIntegration: false、sandbox: true。外部遷移・新規ウィンドウをブロックし、外部リンクは `shell.openExternal`。
- `Tools/e2e.mjs --studio`: Playwright の `_electron.launch` で起動し、ウィンドウタイトルが出ることを確認。
- 確認: 起動テストが通る。

## 2. エディタ
- Monaco(ローカルの `node_modules/monaco-editor/min` から読む、CDN 不可)、ファイルツリー、プロジェクト(フォルダ)の新規/開く/保存、`shared/yein-sdk.d.ts` を `addExtraLib` して `Yein` の補完が効く。
- テスト: Playwright でファイルを作って保存し、ディスクに書かれたことを確認。

## 3. 内蔵サーバーと並べプレビュー
- `server/play` と `shared/common-api.mjs` を Studio から起動(127.0.0.1、ランダムポート、ランダムトークン付き URL)。プロジェクトのフォルダを配信。
- プレビュー画面: ホスト + ダミー(人数 2〜8 を切り替え)を 1 画面に iframe で並べ、それぞれ操作できる。各 iframe は別プレイヤーとして部屋に入る。
- テスト: Playwright で 4 人並び、ホストの state が他の 3 枠に届く。

## 4. テンプレ 3 種
- 連打バトル型 / 提出待ち型 / ワードウルフ型(個別配布 + 投票)。`studio/templates/<name>/` に `game.json` + `index.html`。本番の `tap-battle`・`number-pick`・`word-wolf` を参考に短く自作。
- 「新規作成」でテンプレを選んでフォルダに展開。
- テスト: 3 つとも提出前チェックが通り、プレビューで state が流れる。

## 5. 提出前チェック
- `shared/submission-rules.mjs` を使って、10MB、game.json 必須項目、`server.mjs`・実行ファイル・外部 URL への通信(文字列検出で警告)、SDK 未使用を判定。違反は理由つきで表示し、提出ボタンを無効化。
- テスト: 違反ケースごとに表示が出る。

## 6. ログイン・提出・一時公開
- メール + 6 桁コードでログイン → API トークンを `safeStorage` に保存。提出(zip 作成 → API)、一時公開(→ QR 表示、`qrcode` ライブラリは使わず自前 SVG、サーバー側の生成を再利用してよい)。
- 結合テスト: セッション1のサーバーを `DEV_MAIL=1`・ランダムポートで起動し、Studio の設定で接続先を差し替えて、ログイン→一時公開→提出まで通す。

## 7. AI 用の説明を書き出す
- `shared/SKILL.md`(本番 `skills/yein-game/SKILL.md` をコピー)+ 現在のファイル一式(テキストのみ、サイズ上限 200KB)を 1 つのテキストにしてクリップボードへ。
- テスト: 生成テキストに SKILL と各ファイルが含まれる。

## 8. インストーラーと自動アップデート
- electron-builder(NSIS、署名なし、`win.target=nsis`、`publish` は generic で `https://dev.yein.jp/download/update/`)。
- electron-updater: 起動時に確認、https のみ、sha512。
- `Docs/RELEASE.md`: ビルドして `releases/` に置き、`latest.json` を更新する手順。`Tools/release.mjs` があると良い(ビルド → `releases/` へコピー → `latest.json`・`latest.yml` 更新)。
- 確認: `npx electron-builder --win nsis` が通り、`dist/` に `.exe` ができる(Defender に止められたら BLOCKERS に書く)。

## 9. 最後に
- 全テスト(サーバー + Studio)、インストーラー作成、`Docs/PROGRESS.md` の先頭に要約と「人が確認すること」。コミット。
