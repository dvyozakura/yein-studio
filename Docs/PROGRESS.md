# PROGRESS(先頭が最新)

## 2026-11-04 人への質問を QUESTIONS.md に整理 + alert/confirm の警告
- これまで PROGRESS の「人が確認すること」に散らばっていた判断待ちを `Docs/QUESTIONS.md` の Q1〜Q5 にまとめた。**返事は `Docs/ANSWERS.md` に「Q番号: 答え」で。**
- Q3 の既定 (a) を先に入れた: 提出前チェックで `alert` / `confirm` / `prompt` を使っていると警告(投稿は止めない)。play-dev の iframe ではこれらが何も表示しないため。
- テスト: `tests/zipcheck.test.mjs` に 1 件。結果: lint 問題 0、test 95/95、smoke OK、check-ports OK、e2e 5/5、e2e --studio 9/9。

## 2026-11-04 TASKS から: Studio のアイコン(仮)
- `Tools/make-icon.mjs`: 画像ツールもパッケージも使わず、図形を描いて PNG(node:zlib)→ ICO(256/48/32/16)を作る。`studio/build/icon.ico`・`icon.png` を生成してコミット。
- **直した設定**: `signAndEditExecutable: false` は署名だけでなく exe へのアイコン書き込みも止めていた → `signExecutable: false` に(署名しないのは同じ)。作り直したインストーラーの `yein Studio.exe` にアイコンが入ったことを確認。
- テスト: アイコンが正しい ICO で生成スクリプトと一致すること(`tests/studio-lib.test.mjs`)。
- 結果: lint 問題 0、test 94/94、smoke OK、check-ports OK、e2e 5/5、e2e --studio 9/9(パッケージ版を含む)。

### 人が確認すること
- [ ] `studio/build/icon.png` を見て、仮のアイコンでよいか(本物を作ったら `icon.ico` を差し替え)

## 2026-11-04 TASKS から: Studio の「更新があります」表示
- インストール版で新しい版が見つかると、上に帯が出る:「新しい版 x.y.z をダウンロードしています… n%」→「準備ができました」+「再起動して更新」ボタン(押すと保存してから再起動・更新。押さなくても閉じたときに更新)。
- 接続先(https://dev.yein.jp/download/update/ 固定)・sha512 確認・ダウングレードなしは前のまま。OS 通知だけの `checkForUpdatesAndNotify` はやめて、イベントを画面に送る形に。
- テスト: `tests-e2e/studio-update.e2e.mjs`(メイン側から状態を送る → 帯の表示が変わる。更新が無いのに押しても終了しない。画面に届くのは決まった項目だけ)。
- インストーラーを作り直した(`studio/dist/yein-Studio-Setup-0.1.0.exe`、削除・名前変更・更新表示入り)。パッケージ版のテストも通過。
- 結果: lint 問題 0、test 93/93、smoke OK、check-ports OK、e2e 5/5、e2e --studio 9/9。

### 人が確認すること
- [ ] 本当の更新の流れ(0.1.0 を入れる → version を 0.2.0 にして `node Tools/release.mjs` → Studio を起動して帯が出る)は、dev.yein.jp が https で動いてからでないと試せない

## 2026-11-04 TASKS から: Studio のファイル名変更
- サイドバーの ✎ ボタンで、開いているファイルの名前を変える / 別フォルダへ移す(例: `js/main.js` → `lib/game.js`)。未保存の変更は先に保存して引き継ぐ。
- 同じ名前のファイルがあれば止める(大文字小文字だけの変更は可)。プロジェクトの外へのパスは拒否。
- テスト: `tests/studio-lib.test.mjs`(移動・衝突・パス逃げ・フォルダ不可・大文字小文字)、`studio-editor.e2e.mjs`(画面から名前変更 → 中身が残る、衝突でエラー表示)。
- 結果: lint 問題 0、test 93/93、smoke OK、check-ports OK、e2e 5/5、e2e --studio 8/8。
- `studio/dist` のインストーラーは古いビルドのまま(配る前に `node Tools/release.mjs`)。

## 2026-11-04 TASKS から: アクセスログ
- dev / play-dev の全 HTTP リクエストを `Logs/access-YYYY-MM-DD.log` に 1 行ずつ(JSON)。日ごとに分かれ、14 日より古いファイルは自動で消える。1 日 50MB まで。
- 秘密は残らない: クエリ文字列なし、トークンのような長い区間は `:tok`、Cookie・ヘッダ・User-Agent なし、IP は末尾を 0 に(DECISIONS)。
- テスト: `tests/accesslog.test.mjs` 3 件(伏せ字・IP、日替わり・削除・上限、本物のサーバーでログインや一時公開や Bearer を叩いてもセッション・トークン・コード・クエリ・生 IP がファイルに出ないこと)。
- 結果: lint 問題 0、test 93/93、smoke OK、check-ports OK、e2e 5/5。テストは一時フォルダにだけ書く(本物の `Logs/` に access ログが無いことを確認)。

### 人が確認すること
- [ ] start.bat で起動したあと `Logs/access-<今日>.log` ができること。見せたくない項目があれば DECISIONS の形を変える

## 2026-11-04 TASKS から: 掲載の取り消し
- 管理画面の投稿の詳細に「掲載の取り消し」: `backups/<id>-<日時>` の一覧と「この版に戻す」、今 games フォルダにあるときは「yein から外す」。どちらも確認ダイアログの後だけ。
- 戻す: 掲載と同じく**再チェックしてから**コピー、今の版は backups に退避、戻した backup は残る。外す: games フォルダから backups へ移す。操作ログに `restore` / `restore_blocked` / `unpublish`。
- `server.mjs` 入りの backup(本番に直接置いたゲームの退避など)は再チェックで止まる → 手で戻す(DECISIONS)。
- **直したバグ**: 「この版を掲載する」の成功メッセージが、直後の画面の再読み込みで消えて見えなかった。
- テスト: `tests/publish.test.mjs` に 1 件(+ 未設定時 503)、新しい `tests-e2e/admin-undo.e2e.mjs`(画面から 掲載 → 戻す → 外す)。
- 結果: lint 問題 0、test 90/90、smoke OK、check-ports OK、e2e 5/5。

### 人が確認すること
- [ ] 本番の games フォルダで使う前に、テスト用の YEIN_GAMES_DIR で「戻す」「外す」を一度試す

## 2026-11-04 TASKS から: 管理画面の「デバッグ部屋」タブ
- 管理画面に「デバッグ部屋」タブ: play-dev にあるデバッグ部屋の一覧(部屋コード・ゲーム ID と版・接続中/参加人数・ロビー/プレイ中・作成日時)と「閉じる」ボタン(確認あり)。
- 閉じると中の人に「管理者がデバッグ部屋を閉じました」と出る。操作ログに `close_room` が残る。
- 作者の一時公開の部屋は一覧に出さず、閉じることもできない(404)。非管理者は 401/403。
- API: `GET /api/admin/rooms`、`POST /api/admin/rooms/:code/close`。
- テスト: `tests/admin.test.mjs` に 1 件、`flow.e2e.mjs` で画面から閉じてプレイヤー側の表示を確認。
- 結果: lint 問題 0、test 89/89、smoke OK、check-ports OK、e2e 4/4、e2e --studio 8/8。

## 2026-11-04 TASKS から: 管理画面のファイルビューア
- 管理画面の版の「ファイル一覧」で、テキストのファイル(html/js/css/json/svg/txt/md)を押すと中身がその場に表示される。
- 安全のため: API `GET /api/admin/versions/:vid/file?path=` は**JSON でだけ返す**(投稿の HTML を dev.yein.jp の上で開かない。管理者の Cookie があるため)。
  画面には `textContent` で入れるだけ。登録されたファイル一覧にあるパスだけ、画像などは 415、512KB を超える分は省略、削除済みの版は 404。
- テスト: `tests/admin.test.mjs` に 1 件(非管理者 403、JSON + nosniff、パス逃げ・一覧外は 404、画像 415、削除済み 404)、`flow.e2e.mjs` で画面から表示。
- 結果: lint 問題 0、test 88/88、smoke OK、check-ports OK、e2e 4/4。

## 2026-11-04 セッション2 のあと(TASKS から 1 件)
- Studio に「開いているファイルを削除」ボタン(🗑 + 確認ダイアログ)。editor e2e に削除を追加。
- 直したバグ: プロジェクト名が長いと、サイドバー見出しの名前が + ボタンの上にかぶってクリックできなかった(CSS の `min-width: 0` 不足)。
- テスト: lint 問題 0、`node Tools/test.mjs` 87/87、`node Tools/e2e.mjs --studio` 8/8。
- `studio/dist` のインストーラーはこの変更の前のビルド。配る前に `node Tools/release.mjs` で作り直す(RELEASE.md)。

## 2026-11-04 夜間セッション2: yein Studio(項目 0〜9 完了)

### やったこと(項目1〜9)
Studio の本体コードはセッション1で書いてあったので、今回は**項目ごとに Electron を実際に起動するテストを書き、動かなかったところを直した**。
1. **雛形**: Electron 起動テスト(タイトル、contextIsolation / sandbox / nodeIntegration なし、window.open と外部遷移のブロック)
2. **エディタ**: Monaco がローカルの `node_modules` から読まれる、ファイルツリー、新しいファイル → 入力 → Ctrl+S / 保存ボタンでディスクに書かれる、`Yein.` で補完(`connect` など)が出る
3. **並べプレビュー**: 内蔵サーバー(127.0.0.1・ランダムポート・ランダムトークン、トークン無しは 403)で 4 人並べ、ホストの state が 3 人に届く。
   **直したバグ**: ゲームの iframe が真っ白だった。CSP の `frame-ancestors` は祖先すべて(部屋ページと Studio の file:// 画面)と照合されるので、Studio の内蔵サーバーだけ `file:` を追加(play-dev の CSP は変えていない。DECISIONS)
4. **テンプレ 3 種**: 画面の「新規作成」から 3 つとも作成 → 提出前チェック OK → 3 人のプレビューで state が流れる
5. **提出前チェック**: 違反 11 種(server.mjs、.exe、.bat、name なし、壊れた game.json、game.json なし、index.html なし、外部 URL、SDK 未使用、zip 10MB 超、1 ファイル 10MB 超)が理由つきで出て、**提出ボタンが無効になる**ように直した(前は無効にならなかった)。保存すると再び押せる(提出時にもう一度チェックする)
6. **ログイン・提出・一時公開**: セッション1のサーバーを DEV_MAIL=1・ランダムポートで起動し、Studio の接続先を差し替えて、メール + 6 桁コード(間違いコードは拒否)→ トークンは safeStorage で暗号化保存 → スマホで試す(QR + play-dev の URL)→ ルール同意して提出 → Web の一覧に出る・管理者に通知。再起動してもログインのまま、Web でトークンを消すと Studio はログアウト表示
7. **AI 用の書き出し**: ボタン → クリップボードに SKILL.md + 全テキストファイル(テストはクリップボードを元に戻す)。`shared/SKILL.md` が本番 SKILL.md と一致することのテスト
8. **インストーラー**: `npm run dist --prefix studio` で `studio/dist/yein-Studio-Setup-0.1.0.exe`(約 120MB、署名なし、NSIS)ができた。Defender には止められなかった。
   パッケージ版(`dist/win-unpacked`)を起動するテストも追加(asar から Monaco・共有コードを読み、プレビューとチェックが動く)。
   自動アップデートは接続先を `https://dev.yein.jp/download/update/` に固定(setFeedURL、ダウングレードなし。sha512 は electron-updater が確認。electron-builder の sha512 と自前計算が一致することを確認)。
   `Tools/release.mjs`(ビルド → `releases/` にコピー → `latest.json`(履歴つき)・`latest.yml`)と `Docs/RELEASE.md`

### テスト結果(最後に全部実行)
| コマンド | 結果 |
|---|---|
| `node Tools/lint.mjs` | 91 ファイル、問題 0 |
| `node Tools/test.mjs` | **87 / 87 pass**(skip 0) |
| `node Tools/smoke.mjs` | 全ステップ OK |
| `node Tools/check-ports.mjs` | OK(1111 などは別プロセス) |
| `node Tools/e2e.mjs` | 4 / 4 pass |
| `node Tools/e2e.mjs --studio` | **8 / 8 pass**(account / ai / check / editor / launch / packaged / preview / templates) |

### 人が確認すること
- [ ] `studio/dist/yein-Studio-Setup-0.1.0.exe` を実際にインストールして、画面で触ってみる(テストはウィンドウを隠して動かしている。特に並べプレビューのクリック — 下の注意)
- [ ] 公開してよければ `node Tools/release.mjs --no-build --notes "最初の版"` で `releases/` に置く(**今回は置いていない**。置くと start.bat 起動中の dev.yein.jp/download に出るため)
- [ ] アプリのアイコンが未設定(Electron の既定アイコン)。`studio/build/icon.ico` を用意すると electron-builder が使う
- [ ] 注意: テスト中は、隠したウィンドウの中の別オリジン iframe にマウス入力が届かないので、入れ子のボタンは DOM の click で押している。実際の画面でマウスで押せるかは人の確認が必要
- [ ] 前回からの持ち越し: PORTAL_PATCH を本番に入れるか、alert/confirm を使うゲームの扱い(下のセッション2 項目0 の欄)

## 2026-11-04 夜間セッション2 項目0: セッション1の検証と本番との突き合わせ(完了)

### セッション1 検証結果
今回は初めてコマンドが実行できた(overnight.ps1 の修正で解決)。セッション1のコードは実行してみると **84 件中 81 件がそのまま通った**。
残り 3 件は部屋の置き換え作業で入ったバグ(大きい state を 2 回 JSON 化していた)で、直した。

| コマンド | 結果 |
|---|---|
| `node Tools/lint.mjs` | 81 ファイル、問題 0 |
| `node Tools/test.mjs` | **84 / 84 pass**(skip 0。夜桜の本物の辞書 `dictionary.sqlite` があったので、実辞書テストも通った) |
| `node Tools/smoke.mjs` | 全ステップ OK(登録→リンクログイン→投稿→管理者コードログイン→デバッグ部屋→WS で 2 人→開始→state/action 中継→CSP 付き配信) |
| `node Tools/check-ports.mjs` | OK(8789 と 1111 は別のプロセスが使用中。このリポジトリではない) |
| `node Tools/e2e.mjs` | **4 / 4 pass**(flow / health / **prod-games(新規)** / templates。Chromium ヘッドレス) |

### 本番のコピーに置き換えた範囲(本番フォルダは読むだけ)
- `server/lib/wsmini.js` ← 本番 `lib/wsmini.js`(+ maxPayload で 1009、断片の合計上限、acceptUpgrade、startHeartbeat)
- `server/play/rooms.mjs` ← 本番 `server.js` の rooms / handle / joinRoom / publicRoom / LIMITS。**WS のプロトコルは本番と同じ**
  (`create/join/leave/profile/kick/setHost/pickGame/start/end/game{state,patch,action,event,to,sync}`)。
  重ねた変更: create 拒否、公開 ID + 秘密 token、部屋 1 つ = ゲーム 1 つ、上限(60 msg/秒・state 256KB・300KB・200 部屋・16 人)、部屋 KV、seed を room に載せる
- `play-public/yein-sdk.js` ← 本番 `public/yein-sdk.js`(`yein.me` はオブジェクト、`Yein.connect()`、`?mock=`、storage の代わり)+ `e.source` 確認 + `yein.api.*`
- `play-public/room.html` + `room.js` ← 本番 `public/room.html`(CSP のため script を room.js に分離。ゲーム一覧の代わりに部屋のゲーム 1 つ、名前入力欄、QR は自前 `/qr/<コード>`)
- `play-public/app.js`・`style.css`・`icon.svg`・`game-base.css` ← 本番 `public/` のコピー(app.js は token 保存に変更、他は無変更)
- `shared/common-api.mjs` の辞書 ← 本番 `games/yozakura/server.mjs` と同じテーブル(`words` / `prompts` / `metadata`)。`dict/has` `dict/question` `dict/check` `dict/info`
- `shared/SKILL.md` ← 本番 `skills/yein-game/SKILL.md` のそのままのコピー + 末尾に「8. dev.yein.jp の制限」
- `shared/yein-sdk.d.ts` を本番の SDK の形に合わせて書き直し
- Studio のテンプレ 3 種: 本番の game-base.css(`.screen.on` で表示)で見えるように `show()` を直した
- `Docs/PORTAL_PATCH.md` を本番コードに対する実際の差分に書き直し(`Docs/patches/*.diff` は `git diff --no-index 本番 yein-dev` の出力)

### 本番と同じ形のゲームがそのまま動くことの確認
- `tests-e2e/prod-games.e2e.mjs`: 本番の `tap-battle` / `number-pick` / `word-wolf` を一時フォルダにコピーし、play と同じコードの部屋で 3 人(Chromium)で開始 → state が全員に届く。ページエラー 0
- `tests/play.test.mjs`: 本番の `tap-battle` を zip にして投稿 → デバッグ部屋 → 配信される HTML が元ファイルと完全一致

### 人が確認すること
- [ ] `Docs/PORTAL_PATCH.md` を読んで、本番に ID 分離(なりすまし対策)を入れるか決める。**本番は今、部屋の一覧に出ている他人の playerId を名乗るとその人になれる**
- [ ] 本番の seed がロビーで待っていた人に届かない(全員 1 になる)件。PORTAL_PATCH §1.3
- [ ] play-dev の iframe は仕様どおり `sandbox="allow-scripts"` だけなので、`alert`/`confirm` を使うゲームは play-dev では動かない(本番は allow-modals 付き)。投稿ゲームのルールとしてこれでよいか

## 2026-11-04 夜間セッション1: 基盤と dev/play-dev サーバー(項目 1〜9 のコードを作成)

### ⚠ 最初に読んでください
- **このセッションではテストを 1 回も実行できていません。コミットもできていません。**
  `node Tools/test.mjs` などは settings.json の allow にあるのに、このセッションでは全部「承認が必要」で拒否されました
  (`git add` / `git commit` も同じ。`git status` と `node --version` だけ通った)。詳しくは Docs/BLOCKERS.md。
- そのため、コードは慎重に読み直して書き、別のレビュー担当にも読ませましたが、**未実行のバグが残っている可能性が高い**です。
- 本番フォルダ `Documents\yein\` も読めなかったので、部屋の仕組み・SDK・wsmini は**コピーではなく自作**です(SKILL.md の API に合わせた)。

### やったこと
1. **骨組み**: `package.json`(依存なし)、`server/main.mjs` → `server/app.mjs`(dev と play の 2 ポート、`/health`、不正 URL は 400、リクエストごとに try/catch)、
   `Tools/test.mjs・lint.mjs・smoke.mjs・e2e.mjs・check-ports.mjs`。予約ポート(1001/1002/8789/3000/3001/1111)はコード側でも拒否(1001/1002 は start.bat からだけ)。
2. **アカウント**: `server/lib/db.mjs`(node:sqlite、起動時マイグレーション)、`mail.mjs`(DEV_MAIL=1 で `Logs/mail.log` に JSON 行)、
   登録・リンク/6 桁コードでログイン・ログアウト・`/api/me`。トークン/コード/セッションはハッシュ保存、15 分・1 回限り、メール 5/時・IP 20/時、
   コード 5 回失敗で無効、登録の有無が分からない応答、Cookie(HttpOnly/Secure/SameSite=Lax/Domain なし)、Origin 照合。画面: index / login / me。
3. **投稿**: `shared/submission-rules.mjs`(規則を 1 か所に、純粋関数)、`server/lib/zipcheck.mjs`(自前の zip 読み。inflate ごとに `maxOutputLength` で**展開しながら**上限で打ち切り)、
   版管理、ルール同意(サーバー側でも確認)、管理者メール、自分の一覧・取り下げ・版の削除、1 日 20 件・300MB。画面: submit(§6 全文 + 同意チェック)/ mine。
4. **管理画面** `/admin/`: 一覧(状態で絞り込み)、版の詳細(ファイル・game.json・サイズ・チェック結果)、状態 + メモ、操作ログ。毎回 ADMIN_EMAIL を確認。
5. **play-dev**: 自作 `wsmini.js` / `rooms.mjs` / `room.html`・`room.js` / `yein-sdk.js` / `game-base.css`。WS からの create 拒否、公開 ID + 秘密トークン、
   `/g/v/<鍵>/`・`/g/p/<token>/` から CSP + nosniff で配信、iframe `sandbox="allow-scripts"` + `e.source` 確認、WS 上限、WS の Origin 確認。
   デバッグ部屋(部屋コード + 自作 QR SVG `shared/qr.mjs`)、一時公開(43 文字トークン、作者ごと 3 件、24 時間、起動時と 10 分ごとに削除)。
6. **共通API** `shared/common-api.mjs` + `/api/common/*`(辞書・シード・部屋 KV 64KB)、SDK に `yein.api.dict.has()` 等、`Docs/PORTAL_PATCH.md`(手順書のみ・本番未適用)。
7. **掲載**: 確認ダイアログ → 再チェック → `YEIN_GAMES_DIR/<id>/` にコピー、既存は `backups/<id>-<yyyyMMdd-HHmmss>/` へ。未設定なら拒否。操作ログ。
8. **Studio 用 API**: `/api/studio/login`・`/api/studio/token`(6 桁コード → `ys_...` トークン、ハッシュ保存)、一覧・失効・削除、Bearer で投稿・一覧・一時公開。
   `/download`(`releases/latest.json`、無ければ「準備中」、SmartScreen の注意文)、`/download/update/latest.yml`(sha512)と .exe。
9. `start.bat`、`Docs/SETUP.md`、`Docs/DECISIONS.md`、`Docs/TASKS.md`。

### テスト(書いたが未実行)
- `tests/basic` `auth` `zipcheck` `submissions` `admin` `play` `common` `publish` `studio-api` `smoke`(*.test.mjs、計 70 件ほど)。
- `tests-e2e/flow.e2e.mjs`: Chromium で 登録→リンクログイン→投稿→管理でデバッグ部屋→2 人で部屋→開始→sandbox iframe 内で state 中継→リロード復帰。
  dev と play を `dev.localhost` / `play.localhost` に分けて Cookie が play に行かないことも確認(Chromium が *.localhost を secure context として扱う前提)。

### 人が確認すること
- [ ] `node Tools/lint.mjs` → `node Tools/test.mjs` → `node Tools/smoke.mjs` → `node Tools/check-ports.mjs` → `node Tools/e2e.mjs` を実行して結果を見る(**未実行**)
- [ ] 問題なければ `git add -A && git commit`(**このセッションはコミットできていない**)
- [ ] 非対話の `claude -p` で allow ルールが効かない原因(overnight.ps1 に `--permission-mode acceptEdits --allowedTools ...` を足す等)。settings.json は変更していない
- [ ] 本番フォルダの読み取りを許可するか(PORTAL_PATCH を本番コードに合わせるため)
- [ ] Cloudflare に play-dev.yein.jp を追加(Docs/SETUP.md §2)
- [ ] `.env` を作る(Docs/SETUP.md §1)。`ADMIN_EMAIL` で初回ログイン
- [ ] 上限値(DECISIONS.md)でよいか
