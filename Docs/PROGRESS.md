# PROGRESS(先頭が最新)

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
