# 最優先:無人の自動開発モード
- ユーザーは寝ていて返事ができない。質問・確認・承認待ちはしない。
- overnight.ps1 で繰り返し呼び出される。毎回 Docs/NEXT_SESSION.md → Docs/ANSWERS.md → Docs/PROGRESS.md → Docs/TASKS.md の順に読み、続きから再開する。
- NEXT_SESSION.md は人が書く指示書。書き換えたり git で古い版に戻したりしない。「完了済み」「取りやめ」と書かれた項目は飛ばす。
- 項目に着手したとき・終えたときに Docs/STATUS.json を更新(UTF-8):
  {"phase":"<NEXT_SESSION のタイトル>","done":<終わった数>,"total":<項目数>,"current":"<今の項目>","detail":"<一言>"}
- .claude/settings.json は変更しない。許可されたコマンドだけ使う。拒否されたら別の方法、無理なら Docs/BLOCKERS.md に書いて次へ。
- 迷ったら合理的に決めて Docs/DECISIONS.md に記録し、人への確認は Docs/QUESTIONS.md に残す(止まらない)。
- 一区切りついても止まらず次の項目へ。呼び出しの終わりには、テストが通る状態でコミットしておく。
- GUI 操作・画面操作は使わない。コマンドライン実行・自動テスト(node --test / Playwright ヘッドレス / Playwright の Electron 起動)でデバッグする。
- 変更しないもの: ドメイン名(dev.yein.jp / play-dev.yein.jp / mail.yein.jp)、公開ポート(1001/1002)、ADMIN_EMAIL、投稿ルールの文面(§6)。

## 絶対に守る(安全)
- **ポート 1001・1002・8789・3000・3001・1111 でサーバーを起動しない。** 1001/1002 は Cloudflare で世界に公開されている。開発・テストは必ずランダムな空きポート(`listen(0)`)。本番起動は人が `start.bat` で行う。
- `C:\Users\izumi shota\Documents\yein\` (本番 yein) は**読むだけ**。書き込み・削除・サーバー起動・停止をしない。いま友達が遊んでいる。
- テストのデータは一時フォルダ(`os.tmpdir()` 配下)に作る。`data/ submissions/ previews/ backups/` の本物は触らない。
- メールは必ず `DEV_MAIL=1`(送らずに `Logs/mail.log` に書く)。本物の送信をしない。`.env` は作らない(`.env.example` だけ)。
- `git push` 禁止。`rm -rf` 禁止(不要ファイルは git rm か、一時フォルダ内だけ Node の `fs.rm` で消す)。
- npm パッケージの追加は Studio 用(electron / monaco-editor / electron-builder / electron-updater / @playwright/test または playwright)と、zip 展開用の小さなライブラリ **1つまで**。それ以外は DECISIONS.md に理由を書いてから。サーバー側(ルート)は依存ゼロが理想。
- 秘密情報(APIキー・トークン・セッション)をログや STATUS/PROGRESS に書かない。

---

# yein-dev とは
- **yein**(https://yein.jp)は、自宅 Windows PC で動くパーティーゲームのポータル。部屋を作る → コードで集まる → ホストがゲームを選ぶ → 全員の画面にゲームが iframe で開く。
  - 本番コード: `C:\Users\izumi shota\Documents\yein\`(Node、依存ゼロ、127.0.0.1:8789、Cloudflare Tunnel)
  - ゲームは `games/<id>/game.json` + `index.html`。SDK は `public/yein-sdk.js`、作り方は `skills/yein-game/SKILL.md`(最初に一度読む)
  - 部屋の仕組み: `server.js`(HTTP + WS 中継、ゲームロジックなし)、`lib/wsmini.js`(自前 WebSocket)、`public/room.html`(ロビー + iframe)、`tools/smoke.js`(通しテスト)
- このリポジトリで作るもの:
  1. **dev.yein.jp**: 誰でもメール認証でアカウントを作り、ゲームを zip で投稿できるサイト。管理者(私)が友達と試して、良ければ本番 `games/` にコピーする
  2. **yein Studio**: yein 用ゲームを作る Windows デスクトップアプリ(Electron)。dev.yein.jp からダウンロード

# 構成とポート
| 名前 | ローカル | 公開 | 役割 |
|---|---|---|---|
| dev サーバー | 127.0.0.1:1001 | https://dev.yein.jp | アカウント・投稿・管理画面・Studio ダウンロード・API |
| play-dev サーバー | 127.0.0.1:1002 | https://play-dev.yein.jp | 投稿ゲームを遊ぶ部屋(デバッグ部屋・一時公開)。**別ドメインにするのはセキュリティのため**(dev の Cookie をゲームに渡さない) |

- 1つの Node プロセスで2ポートを開いてよい(`node server/main.mjs` が `PORT_DEV` と `PORT_PLAY` を listen。`0` ならランダム)。
- Node 24。SQLite は `node:sqlite`(`DatabaseSync`)。
- データ: `data/`(DB)、`submissions/`(投稿 zip と展開物)、`previews/`(一時公開)、`backups/`(掲載時の旧版退避)。すべて .gitignore 済み。
- 設定は `.env`(.gitignore 済み、人が作る)。`.env.example` が正。キー:
  `RESEND_API_KEY` / `MAIL_FROM` / `APP_URL` / `PLAY_URL` / `ADMIN_EMAIL` / `DEV_MAIL` / `YEIN_GAMES_DIR` / `YOZAKURA_DICT` / `PORT_DEV` / `PORT_PLAY` / `DATA_DIR`
- `DEV_MAIL=1` のときメールを送らず、ログイン用リンク/コードを `Logs/mail.log` に書く(テストはこれを読んで続ける)。

## フォルダ(推奨。変えるなら DECISIONS に)
```
server/            dev + play-dev サーバー(依存ゼロ)
  main.mjs         起動: 2ポート listen、.env 読み込み
  dev/             アカウント・投稿・管理・API・download
  play/            部屋(本番からコピーした WS 中継)・ゲーム配信・一時公開
  lib/             db.mjs, mail.mjs, zipcheck.mjs, ratelimit.mjs, wsmini.js(本番からコピー)
shared/
  common-api.mjs   共通API(辞書・乱数・保存)。play-dev と Studio 内蔵サーバーの両方で使う
  submission-rules.mjs  zip/ファイルのチェック規則(サーバーと Studio で共有)
  yein-sdk.d.ts    Studio の型補完用
public/            dev.yein.jp の画面(静的 HTML/CSS/JS、ビルド不要)
play-public/       play-dev の room.html / yein-sdk.js など(本番からコピーして改変)
studio/            Electron アプリ(独自 package.json)
Tools/             定型スクリプト(下)
tests/             node --test のテスト
Docs/              指示書・記録
Logs/              ログ(.gitignore)
```

# 技術方針
- サーバーはフレームワークなし(`node:http`)。本番 yein と同じ書き方(ES Modules、`.mjs`)。
- 画面は素の HTML/CSS/JS。スマホ縦でも崩れないこと。ビルド工程を作らない。
- テスト: `node --test tests/`。サーバーはランダムポートで起動して HTTP/WS を叩く。Playwright はヘッドレス、Chromium のみ。
- 一時フォルダ: テストごとに `fs.mkdtemp` し、`DATA_DIR` / `YEIN_GAMES_DIR` / `YOZAKURA_DICT` を環境変数で差し替えられる設計にする。
- 辞書 `YOZAKURA_DICT`(既定 `C:\Users\izumi shota\source\yein\data\dictionary.sqlite`)が無ければ、辞書APIは `{ok:false}` を返し、辞書のテストは skip する(失敗にしない)。
- 本番の部屋の仕組みは**コピーして**使う(本番フォルダを import しない)。コピー元: `server.js` の rooms/handle/joinRoom 部分、`lib/wsmini.js`、`public/room.html`、`public/yein-sdk.js`、`public/game-base.css`。
- ゲームの `server.mjs` は受け付けない(本番は `games/<id>/server.mjs` を動かすが、投稿ゲームでは禁止。代わりに共通API)。
- zip 展開: Node 組み込み(`node:zlib` の `inflateRawSync` + 自前の central directory 読み)で安全に書けるならそれを優先。難しければ小さなライブラリ1つ(例: `fflate` か `yauzl`)を選び、理由を DECISIONS に書く。いずれも**展開しながら**サイズ・件数を数えて上限で中断する。

# 仕様
## アカウント(dev)
- メールアドレス + 表示名で登録。ログインはメールに届く**リンク**と、アプリ用の**6桁コード**(同じメールに両方)。パスワードは作らない。
- 管理者は `ADMIN_EMAIL` のアカウントだけ。管理操作は毎回サーバー側で確認。
- セッション Cookie: HttpOnly / Secure / SameSite=Lax。POST は Origin ヘッダを `APP_URL` と照合(CSRF 対策)。テストでは `APP_URL` を `http://127.0.0.1:<port>` に差し替えてよい(Chromium は 127.0.0.1 を secure context として扱うので Secure Cookie も通る)。

## 投稿(dev)
- zip で投稿(圧縮後 10MB まで)。中身は `game.json` + `index.html` + 素材。
- 同じゲームID(作者ごと)で出し直すと**新しい版**。古い版も残す。
- 投稿ページに投稿ルール(§6)を表示し、同意チェック必須(サーバー側でも確認)。
- 投稿されたら管理者にメール通知(DEV_MAIL=1 ならログ)。
- 自分の投稿一覧と状態(審査中 / デバッグ中 / 掲載 / 見送り)、取り下げ。
- **上限(暫定、DECISIONS に記録)**: 1ユーザー 1日 20 投稿まで、保存容量 合計 300MB まで(全版の展開後サイズの合計。超えたら古い版の削除を促す)。一時公開は作者ごと同時 3 件まで。

## 管理画面(dev、管理者のみ)
- 投稿一覧(新着順・状態で絞り込み)、版ごとの中身(ファイル一覧・game.json・サイズ・チェック結果)。
- **デバッグ部屋を作る**: 選んだ版で play-dev に部屋を作り、部屋コードと QR(自前 SVG 生成、外部サービスなし)を出す。友達はアカウント無しで部屋コードで参加。
- 状態の変更(デバッグ中 / 掲載 / 見送り + メモ)。
- **掲載**: 確認ダイアログの後、サーバーで再チェックしてから `YEIN_GAMES_DIR\<id>\` にコピー。既にあれば旧版を `backups\<id>-<日時>\` に退避。**自動では絶対にやらない。ボタンを押したときだけ。** 再チェックで `server.mjs` や禁止拡張子が混ざっていたら止める。
- 操作ログ(誰がいつ何をしたか)を DB に残し、管理画面で見られる。

## Studio 配布(dev)
- `/download`: 最新版インストーラー、バージョン、更新履歴(`releases/` フォルダに置いたものを配信。無ければ「準備中」)。
- electron-updater 用の `latest.yml` と `.exe` を `/download/update/` で配信(sha512 付き)。

## Studio 用 API(dev、トークン認証)
- 6桁コードでログイン → APIトークン発行(`Authorization: Bearer`)。失効・一覧・削除。トークンはハッシュで保存。
- 投稿、自分の投稿一覧、一時公開の作成/削除。

## play-dev
- 本番と同じ部屋の仕組み(WS 中継・SDK・room.html)。
- 部屋を作れるのは「管理者のデバッグ部屋」(dev の管理画面から内部APIで)と「作者の一時公開」だけ。`create` を WS から直接は受け付けない。参加はコードがあれば誰でも。
- **一時公開**: Studio から作りかけを送ると 24 時間だけ遊べる部屋ができる。推測できない URL(32文字以上のランダム)、作者ごとの数の上限、24 時間で自動削除(起動時と定期)。
- 部屋の playerId は**公開ID**と**秘密の再接続トークン**に分ける。再接続は秘密トークンで。本番の room.html/SDK はこれに合わせて改変(本番用の差分は PORTAL_PATCH.md に書く)。
- ゲームの iframe は `sandbox="allow-scripts"`(allow-same-origin なし)。親とのやり取りは postMessage のみ、origin は "null" になるので `e.source` で相手を確かめる。
- ゲーム配信の CSP: `default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self' ws: wss:(自分のホストのみ); frame-ancestors <play-dev 自身>`。`X-Content-Type-Options: nosniff`。
- WS 上限: 1接続あたり 60 メッセージ/秒、state 256KB、1メッセージ 300KB、部屋数 200、1部屋 16 人(暫定)。

## 共通API(`shared/common-api.mjs`)
- 投稿ゲームの `server.mjs` の代わり。入口: `/api/common/...`(play-dev と Studio 内蔵サーバー)。
- 最初に入れるもの:
  - 辞書: `dict/has?word=`、`dict/question?difficulty=`(夜桜の `dictionary.sqlite` を読む。`games/yozakura/server.mjs` を参考に)
  - 乱数: 部屋共通シード(既存の `seed` を API でも返す)
  - 保存: 部屋単位の小さな KV(`store/get`, `store/set`、1部屋 64KB、部屋が消えたら消える)
- SDK に `yein.api.dict.has(word)` のような入口を足す(fetch のラッパー)。
- 本番 yein への組み込みは `Docs/PORTAL_PATCH.md` に**パッチと手順書を書くだけ**。本番には適用しない。

## yein Studio(`studio/`、Electron、Windows のみ、署名なし)
- エディタ: Monaco、ファイルツリー、SDK 型補完(`shared/yein-sdk.d.ts`)。
- 新規作成: テンプレ 3 種(連打バトル型 / 提出待ち型 / ワードウルフ型 = 個別配布 + 投票)。本番の `games/tap-battle`, `games/number-pick`, `games/word-wolf` を参考に自作する(コピーではなく、雛形として短く)。
- プレビュー: アプリ内に yein サーバー(play-dev と同じコード)を 127.0.0.1 のランダムポートで起動。**1画面にホスト + ダミーを並べて**それぞれ操作できる(人数 2〜8 で切り替え)。
- 「スマホで試す」: 一時公開に送り、QR を表示。
- 提出前チェック: `shared/submission-rules.mjs` をサーバーと共有。10MB、game.json 必須項目、`server.mjs`・実行ファイル・外部 URL への通信(`fetch("http`/`https://` などの文字列検出で警告)、SDK 未使用(`/yein-sdk.js` が無い)。違反は理由つきで表示し、提出ボタンを止める。
- 「AI用の説明を書き出す」: SKILL.md(yein-game、本番からコピーして `shared/` に置く)+ 今のファイル一式を 1 つのテキストにしてクリップボードへ。
- 提出: 6桁コードログイン → zip を作って API へ。トークンは `safeStorage`。
- 自動アップデート: electron-updater、NSIS、https の dev.yein.jp のみ、sha512 確認。
- セキュリティ: contextIsolation: true、nodeIntegration: false、sandbox: true、preload で必要な機能だけ。外部遷移と新規ウィンドウはブロック(外部リンクは `shell.openExternal`)。プレビュー URL はランダムトークン付き。

# 投稿ルール(§6。投稿ページと Studio の提出画面に、この文面のまま表示)
```
yein ゲーム投稿ルール
投稿されたゲームは、管理者が確認したうえで yein.jp に掲載するかどうかを決めます。
1. 自分で作ったもの、または使ってよいと許可されている素材だけを使ってください。他人のキャラクター・音楽・画像・フォントを無断で使わないでください
2. 性的な表現、過度な暴力、差別や特定の人への攻撃を含むものは掲載しません
3. 個人情報を集めたり、外部のサイトへ勝手に通信したり、広告や追跡を入れたりしないでください
4. 遊ぶ人の端末や yein に害を与えるプログラムを入れないでください
5. 1投稿 10MB まで。ゲームの著作権は作者に残ります。投稿すると、yein で公開・表示するために必要な範囲(縮小・説明文の調整など)の利用を許可したことになります
6. 管理者は理由を示さずに掲載を見送ったり、掲載後に取り下げたりすることがあります。作者からの取り下げ依頼にも応じます
```
一文版: 自作または許可を得た素材のみ、成人向け・差別・個人情報の収集・有害なプログラムは禁止。掲載は管理者が判断します。

# セキュリティ要件(必須。各項目にテストを付ける)
## 認証
- ログイン用トークン・コードはハッシュで保存、15 分で失効、1 回だけ有効、メールごと・IP ごとに回数制限(暫定: メール 5 回/時、IP 20 回/時)。
- 「そのメールは登録されていません」などで登録の有無がわからないようにする(常に「送りました」と返す)。
- 6桁コードの照合は回数制限(5 回失敗で無効)。
- Studio の API トークンはハッシュで保存。
## 投稿 zip
- 圧縮後 10MB、**展開後の合計 50MB・ファイル数 500・1 ファイル 10MB まで**。展開しながら数えて超えたら中断。
- `..`・絶対パス・ドライブ文字・バックスラッシュ・シンボリックリンク(外部属性)を拒否。
- 拡張子は許可リスト: html, js, css, json, png, jpg, jpeg, webp, gif, svg, mp3, ogg, wav, woff2, woff, ttf, txt, md。`.mjs` は拒否。`server.mjs`・exe・bat・cmd・ps1・dll・htaccess・など許可リスト外はすべて拒否。
- ゲーム ID は `^[a-z0-9-]{2,40}$`。`game.json` の `name` 必須、`index.html` 必須。
- 投稿データは**どこでも実行しない**(require/import しない)。Web からは play-dev 経由でのみ配信。
- ユーザーごとの投稿回数・容量の上限(上の数値)。
## play-dev
- ゲームは play-dev からだけ配信。dev の Cookie が届かないこと(ドメイン分離)をテストで確認(Cookie の Domain を付けない)。
- iframe sandbox、postMessage の `e.source` 確認、CSP、nosniff(上の仕様)。
- 公開 ID / 秘密トークン分離。公開 ID だけでは他人になりすませないテスト。
- WS 上限のテスト。
## サーバー全般
- `decodeURIComponent` などの例外で落ちない(不正な URL で 400)。リクエストごとに try/catch。
- 秘密情報をログに出さない。
- 掲載はコピー前に再チェック。

# 定型スクリプト(Tools/。すべて Node、Windows でそのまま動く)
| コマンド | 役割 |
|---|---|
| `node Tools/test.mjs` | `node --test tests/` を一時フォルダ・ランダムポートで実行 |
| `node Tools/lint.mjs` | `node --check` を全 .mjs/.js に、JSON の構文確認 |
| `node Tools/smoke.mjs` | サーバーをランダムポートで起動 → 登録→ログイン→投稿→管理→デバッグ部屋→WS 中継 を叩いて終了 |
| `node Tools/e2e.mjs` | Playwright ヘッドレス(dev の画面)。`--studio` で Electron 起動テスト |
| `node Tools/check-ports.mjs` | 1001/1002/8789/3000/3001/1111 を自分が開いていないことを確認(開いていたら失敗) |
- どのスクリプトも終了時に起動したサーバーを必ず止める。
- `package.json` の `test` は `node Tools/test.mjs`。

# マイルストーン
- 夜間セッション1: 基盤と dev/play-dev サーバー(Docs/NEXT_SESSION.md)
- 夜間セッション2: yein Studio(同ファイルの `---` 以降)
- その後: 人が確認 → 本番への PORTAL_PATCH 適用は人が判断

# 記録のしかた
- PROGRESS.md: 先頭に最新(日付・やったこと・テスト結果・「人が確認すること」)。
- DECISIONS.md: 迷って決めたこと(数値・ライブラリ・構成)。
- QUESTIONS.md: 人に聞きたいこと。ANSWERS.md に返事が来たら反映。
- BLOCKERS.md: 許可が無くてできなかったこと、環境の問題。
- TASKS.md: 残タスク(セッションの範囲外に気づいたもの)。
