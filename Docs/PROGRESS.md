# PROGRESS(先頭が最新)

## 2026-12-05 その9: yein開発ポータルを裏で動かす・作り方の説明に共通の素材
- **`start-depot.bat` は、窓を出さずに裏で動かす形にした。** 押すと、2秒ほどで「裏で動かしました」と出て、窓は自分で閉じる。様子は `Logs\depot.log`、まちがいは `Logs\depot-error.log`。
- **止めるときは `stop-depot.bat`**（`start-depot.bat` が `Logs\depot.pid` に覚えた番号の node だけを止める）。もう動いているときにもう一度 `start-depot.bat` を押すと、「起動できませんでした」と出る（番号が使われているため）。
- 本番の `skills/yein-game/SKILL.md` に、共通の素材（`/yein-assets.js`）の使い方を足した（Hub の写しと同じ文）。

**人が確認すること**
- bat は、こちらでは動かせない（Windows が無い）。はじめて押したとき、ちゃんと裏で動くか・`stop-depot.bat` で止まるかを見てほしい。パソコンを起動し直したら、もう一度 `start-depot.bat` を押す。

## 2026-12-04 その8: 共通の素材（/yein-assets.js）・本番のゲーム12本の描き直し・yein開発ポータル
人の指示: 「トランプ・サイコロ・チップを使っているゲームを、共通の素材で作り直して」「dev.yein.jp は yein開発ポータルという名前に。favicon もほしい」。

### 共通の素材を、1つのスクリプトにした
- **`/yein-assets.js`**（`hub/runtime/yein-assets.js`。本番は `public/yein-assets.js`）: トランプ・サイコロ・チップの絵を、その場で SVG にして `<img>` で出す。画像のファイルは要らない（12KB ほどのスクリプト1つ）。
- Hub の素材ファイル（`hub/assets/`）も、同じスクリプトから作る（絵のもとは1か所）。
- **小さく出す用のトランプ**を足した（数とマークが大きく、左寄せ。手札を重ねても読める）。`YeinAssets.cardBox(code)` は、入れた先の幅が 72px より小さいと、自動で小さく出す用になる。
- チップに 1000・5000 を足した。数の文字だけ変える `label`（A を 1 と書くゲーム用）も足した。
- Hub のプレビューと「スマホで試す」でも `/yein-assets.js` を読める。作り方の説明（`hub/runtime/yein-game-guide.md`）に書いた。

### 本番のゲームを描き直した（`Documents\yein\games`）
- **トランプ**: バカラ・ブラックジャック・UPDOWN・大富豪・ブラフ・インディアンポーカー・テキサスホールデム
- **サイコロ**: チンチロ・ヨット
- **チップ**（賭ける額のボタン）: バカラ・ブラックジャック・UPDOWN・チンチロ・プリンコ・スロット・ルーレット
- 変えたのは「絵を描く所」だけ（1ゲームにつき、関数1つと CSS 数行、`<script src="/yein-assets.js">` 1行）。ルール・進め方・文言・通信は変えていない。
- **`/yein-assets.js` が読めなかったときは、前の描き方のまま出る**（前のコードを残してある）。
- 前のファイルは `Documents\yein\data-backup\before-shared-assets-2026-12-04\` に写してある（28個）。戻すときは、そこから上書きする。
- サーバーの再起動は要らない（置いたファイルは、そのまま配られる）。開いたままの画面は、読み込み直すと新しい絵になる。

### yein開発ポータル（dev.yein.jp）
- 入口のページの名前を「yein開発ポータル」にした。タブに出る印（favicon）を足した（yein の「y.」を、濃い色の地にしたもの）。Hub の画面の「倉庫」という言葉も、「yein開発ポータル」に直した。

### テストと確かめたこと
- Hub 263/263、倉庫（開発ポータル）91/91。
- 大富豪・インディアンポーカー・テキサスホールデム・ヨットは、Hub のプレビューで3人で動かして、エラーが無いことと絵を確かめた。
- バカラ・ブラックジャック・UPDOWN・チンチロ・ブラフ・ルーレットは、絵を描く所だけを取り出して確かめた（専用API やオンライン対戦の部品が要るので、Hub では丸ごとは動かせない）。
- 本番（https://yein.jp）で、`/yein-assets.js` が配られていること、UPDOWN の画面に新しいカードとチップが出ることを確かめた。

**人が確認すること**
- 本番で、実際に部屋を作って遊ぶ所までは試していない。**バカラ・ブラックジャック・チンチロ・ルーレット・ブラフ**は、1回ずつ開いて見てほしい。
- 変わった見た目: チップのボタンは「+10」の文字から、数字入りのチップの絵になった（押すと足されるのは同じ）。カードの裏はピンク（インディアンポーカーとテキサスホールデムは紺）。ブラフの JOKER は黒い星の札。
- 本番の `skills/yein-game/SKILL.md` には、まだ `/yein-assets.js` のことを書いていない（Hub の写しにだけ書いた）。

## 2026-12-04 Hub その7: Mac 用の配る形・新しい版の知らせ(Hub 0.2.0)
- **Mac 用の zip**: `make-hub-zip.bat` で、Windows 用と一緒に `dist/yein-hub-mac.zip` もできる。中身は `hub/` + `start-hub.command`(実行できる印つき)+ 説明。Node.js は入れない。Mac に Node.js 22 以上が無いときだけ、起動スクリプトが公式サイト(nodejs.org)から受け取って、ひらいたフォルダの中の `node/` に置く(公式の一覧 SHASUMS256.txt と照らす)。倉庫の入口ページにも「Mac 用はこちら」が出る。
- **新しい版の知らせ**: Hub が、公開している git(github.com/dvyozakura/yein-studio の `hub/version.json`)を読んで、いまより新しい版があれば、プロジェクトの一覧の上に知らせを出す。送るものは無い(ファイルを1つ読むだけ)。自動では 6時間に1回まで。ヘルプ メニューで「いま確かめる」「自動で確かめるのを止める」ができる。つながらないときは、何も出さない。
- **版を上げるとき**: `hub/hub.mjs` の `VERSION` と `hub/version.json` の `version` を同じ数にして、git に push する(テストが、同じかを確かめる)。`notes` に一言、`url` に受け取る場所(github.com か dev.yein.jp)。
- テスト: Hub 258/258、倉庫 88/88。

**人が確認すること**
- Mac では動かしていない(こちらに Mac が無い)。起動スクリプトの書き方のまちがいが無いことと、zip をひらくと実行できる印が残ることだけ確かめた。
- 知らせは、git に push したあとの `version.json` を見る。いまの git が 0.1.0 のままなら、push するまで何も出ない。

## 2026-12-04 Hub その6: 倉庫と投稿・見本4つ・yoin・スマホで試す・配る zip
人の指示: 「全部作ってください」。

### 倉庫(`depot/`。dev.yein.jp)と投稿
- **倉庫のサーバー**(`depot/depot.mjs`。依存ゼロ): ログインは本番 yein の窓口に確かめる(パスワードは残さない)。投稿は小分けで受け取り、zip のまま預かる(開かない・実行しない)。掲載のときにもう一度チェックして、本番の `games/<id>/` と入れかえる。段階は「審査あり / 直接公開」。ゲームごとに 100MB〜1GB。操作の記録が残る。
- **Hub から投稿**: 「リリース」の場面の「投稿する」。上のメニュー「投稿」→ 倉庫の画面(ログイン・自分の投稿・取り下げ)。
- **審査**: 管理者は、倉庫の画面の「ダウンロードして試す」で、自分の Hub に `review-<id>` として取りこんで遊ぶ → 掲載 / 見送り(メモつき)。
- 起動は `start-depot.bat`(人が押す。1001 番)。`.env` に `ADMIN_LOGIN`(管理者の yein ID)・`YEIN_GAMES_DIR`(本番の games)・`YEIN_URL`(本番の場所)を書く。

### エンジンの足りなかった所
- **横に並べる**: 部品の「横幅」を「半分」「3分の1」にすると、続けて置いた部品が横に並ぶ。
- **yoin**: `await game.yoin.stake(人, 数)`(場に出す)・`pot()`・`payout({ 人: 数 })`(場から配る)・`refund()`(返す)・`balance(人)`。画面の文では `{自分のyoin}` `{場のyoin}`。場に出すのは本人の端末からで、たのめるのはホストだけ。
- **待つ形(async)の関数**: `async onPress(game, e) { await ... }` と書ける。終わったら、みんなに配り直す。
- **ひみつの値**: `game.secret.get/set`。ホストの画面だけが持つ(山札・伏せたカード)。みんなの端末には送らない。
- **画像**: 画像の部品に「画像を選ぶ」ボタン。プロジェクトの `img/` に入り、場所が自動で入る(3MB まで)。

### 見本4つ(エンジン + `scripts/game.js`)
新しいプロジェクトのひな形に足した。どれも、yein にあるゲームを短く作り直したもの。遊び方ページも、ブロックで直せる形で入る。
- **エンジン: ハイ&ロー** … yoin を場に出して、当てた人で分ける。山札は `game.secret`。
- **エンジン: 王様ゲーム** … くじ(ひとりずつの値)をこっそり配る。
- **エンジン: エイトルール** … 番を回す・脱落・かくれたルール(10種)。
- **エンジン: ブラフ** … 手札を伏せて出す・「ブラフ！」で指摘・脱落(JOKER と CPU はなし)。

### 同じ Wi-Fi のスマホで試す
- プレビューの「スマホで試す」→「入口を開く」で QR が出る。スマホのカメラで読むと、スマホがプレビューの席に入る(1〜4台。パソコンの席と合わせて 8 まで)。パソコンで「はじめから」を押すと、スマホも新しい部屋についてくる。
- 守り: 入口は、たのまれたときだけ開く。長いランダムの合言葉(QR に入っている)が無いと、席にも部屋にも入れない。出すのは、席のページと、いま試しているプロジェクトのファイルだけ(Hub の API・ほかのプロジェクト・下書きは出さない)。スマホは、パソコンの席の人になりすませない。「入口を閉じる」か、プロジェクトの画面を出るか、Hub を閉じると閉じる。

### 配る zip(Node.js を入れなくても動く)
- `make-hub-zip.bat`(= `node hub/tools/make-dist.mjs --publish`)で、`dist/yein-hub-win-x64.zip` を作る。中身は、その PC の `node.exe` + `hub/` + `start-hub.bat` + 説明。
- `--publish` で、倉庫の受け取り口(`data/depot/downloads/`)にも置く。置くと、dev.yein.jp の入口のページに「受け取る」リンクが出る(`/download/yein-hub-win-x64.zip`)。

### そのほか
- `CLAUDE.md` を、新しい設計に合わせて書き直した。前のものは `Docs/OLD_CLAUDE_2026-11.md` に残した。
- MCP の説明に、yoin・ひみつの値・横幅を足した。

### テスト
- `node hub/tests/hub-test.mjs` → **249/249**、`node depot/tests/depot-test.mjs` → **84/84**。
- ブラウザ(Playwright)で確かめたこと: 見本4つを3人で最後まで遊ぶ(ハイ&ローは、場の yoin 150 が当てた人に入り、残高が 1000 → 1100 になる)。スマホの形のブラウザで QR のアドレスを開く → 席に入る → 王様ゲームでくじが届く → 「はじめから」でついてくる。投稿 → ダウンロードして試す → 掲載。

**人が確認すること**
- **本物ではまだ試していないこと**: ① 倉庫を本番の yein につないだログイン(本番の `/api/account/login` の返事の形を、`{ ok, session, account: { loggedIn, loginId } }` と見て作った)② 本物のスマホでの QR(Windows のファイアウォールが、はじめに「許可しますか」と聞くはず)③ `make-hub-zip.bat` で作った zip が、Node.js の無い PC で動くか ④ 本番の部屋での `game.yoin`(Hub の中の、仮の yoin では動いた)。
- **投稿ルールの文面**: 5番の「1投稿 10MB まで」を、決まった上限に合わせて「100MB まで」に変えた。ほかの文は変えていない。
- **消してよいファイル**(ここからは消せない): `hub\public\engine-blocks.js`(空のファイル)、`hub\vendor\`。
- git のコミットは、していない(こちらからはコマンドを打てない)。

**まだ無いもの**
- 「台」と勝負するハイ&ロー(本番の UPDOWN の形)。yoin を台から出すには、**本番のサーバーが山札を持つ**必要がある(ゲームの画面にまかせると、yoin を好きに増やせてしまう)。本番 yein を変える話なので、手を付けていない。
- エンジンの「全員ぶんをくり返す」ルール(スクリプトならできる)、CPU。
- Mac 用の配る形。Hub の更新の知らせ。
- **あとでやること(人の指示)**: 本番の yein のゲームのうち、トランプ・サイコロ・チップを使うものを、共通の素材で作り直す。

## 2026-12-04 Hub その5: スクリプトをファイルに・部品に付ける・ファイルを作る
人が決めたこと: 動きは基本 JavaScript。ファイルに書く(B)+ 部品や画面に付ける(C。Unity に近い形)。ルールは残して「JavaScript にする」を付ける。
- **スクリプトはファイル**: プロジェクトの `scripts/` の `.js`。`export default { ... }` で、決まった名前の関数を書く。
  - `scripts/game.js`(ゲーム全体): `onStart` `onTimeUp` `onTurn` `onScreen`、どのファイルでも `setup(game)`(最初に1回。`game.on(...)` を登録できる)
  - 部品に付ける: `onPress` `onChoose` `onInput` `onCard` `onAllAnswered`、画面に付ける: `onShow`
  - **みんなの端末で動く所**: `onDraw(el, info)`(部品・画面・game.js)。描くたびに呼ばれる。動き・音・その人だけの見た目用。ほかはホストの画面だけで動く。
- エンジンの「画面」で部品(または画面)を選ぶと、右に「スクリプトを付ける」。押すと、ひな形の入ったファイルができて、コードの場面で開く。今あるファイルを付けることもできる。
- **ビルド**: `scripts/*.js` を1つずつ `index.html` に入れる(ファイルごとに別の `<script>`。1つが書きまちがっていても、ほかは動く)。ファイルどうしの `import` は使えない。VS Code などで直しても、Hub が気づいて作り直す。
- **ルール → JavaScript**: ルールごとに「JavaScript で見る」。「全部を JavaScript にする」で `scripts/rules.js` を作り、ルールを空にする(Ctrl+Z で戻せる)。見本のクイズを全部 JavaScript にして、同じように遊べることを確かめた。
- **コードの場面**(まん中の「コード」): 文字のファイルを Hub の中で書く。自動保存・Tab で字下げ・ほかのエディタで変わったら読み直す。Hub が作るファイル(`index.html` など)と `game.json` は見るだけ。
- **左のファイルの一覧**: 新しいファイル・新しいフォルダ(選んでいるフォルダの中に作る。何もない所を押すと、いちばん上の階)・名前を変える・消す(2回押し。消す前にバックアップ)。スクリプトの名前を変える・消すと、付け先も直す。
- エンジンの前の「スクリプト」の入力欄はやめた(中身が残っているプロジェクトだけ、前の形として出る)。
- MCP: `write_file` で `scripts/` に書くとゲームを作り直す。エンジンのゲームの `index.html` は直接書けない。
- テスト: `node hub/tests/hub-test.mjs` → 211/211。Playwright で、部品にスクリプトを付ける → コードを書く → プレビューで動く(ホストの `onPress` と、みんなの `onDraw`)、フォルダとファイルを作る・名前を変える・消す、ルールを JavaScript にして遊ぶ、を確かめた。

**人が確認すること**
- コードの場面は、色分けや補完のない入力欄。VS Code でフォルダを開いて書くほうが楽なら、そちらで。補完用の型ファイルは、まだ無い。
- スクリプトの書き方(`export default { onPress(game, e) {} }`)は、これでよいか。

## 2026-12-04 Hub その4: ブロックをやめた・ショートカット・元に戻す
- **ブロック(Blockly)をやめた**(人の判断: 発展性を感じない。基本は JavaScript で書く)。エンジンの場面は 画面 / 値 / ルール / スクリプト / 見た目 の5つ。`project.yein.json` の `blocks`・`blocksCode` は読み捨てる。
- **編集メニューとショートカット**: 元に戻す `Ctrl+Z`・やり直す `Ctrl+Shift+Z`(`Ctrl+Y`)・保存 `Ctrl+S`(自動保存だが、いますぐ全部保存する)・部品の複製 `Ctrl+D`・消す `Delete`/`Backspace`・上下へ `Alt+↑↓`・部品を選ぶ `↑↓`・場面の切りかえ `Alt+E/P/R/L`。入力欄で文字を打っているあいだは、入力欄のふつうの動きにまかせる。まん中のスマホを押したあとでも効く。
- **元に戻す・やり直す**: エンジン(画面・値・ルール・スクリプト・見た目)と、遊び方ページ。それぞれ 100 回ぶんまで。
- 遊び方ページとエンジンの「スマホでの見え方」を、縦に伸びすぎない形(16:9)にした。
- テスト: `node hub/tests/hub-test.mjs` → 180/180。ショートカットは Playwright で確かめた。

**消してよいファイル(人が消す。ここからは消せないため)**
- `hub/vendor/`(Blockly。もう使っていない)
- `hub/public/engine-blocks.js`(中身を空にしてある)

**人と決めること**: スクリプト(JavaScript)の書き方・置き場所。試案を出して相談中。

## 2026-12-04 Hub その3: エンジン(コードなしで作る)
`REDESIGN.md` の「作る順番」の 3〜5 の土台。部品を置き、値を決め、ルールを選んで、コードを書かずに動くゲームが作れる所まで。
- **始め方**: 新しいプロジェクトのひな形「エンジン: クイズ」(ルールだけで動く見本)か「エンジン: 白紙」。開くと、まん中に「エンジン」の場面が出る。
- **画面**: 部品 11種(文字・ボタン・選択肢・入力・人の一覧・順位表・タイマー・画像・手札・山札/場・すきま)。左の一覧でつかんで並べかえ、右で設定。まん中のスマホで押すと選べる。「見る人」(ホスト・ほかの人・番の人)を切りかえて、見せる相手の設定を確かめられる。
- **値**: みんなの値 / ひとりずつの値。ひとりずつの値は、本人の端末にだけ送る(「みんなに見せる」にしたものだけ、全員に配る)。
- **ルール**: きっかけ 9種(始まった・ボタン・選択肢・入力・全員が答えた・カード・時間切れ・番・画面)、条件、すること 16種(値を変える・足す・画面・タイマー・番・知らせる・山札/配る/引く/出す・終える など)。
- **ブロック**: Blockly 13.5.0(人が `hub/vendor/` に置いたもの)。yein 用のブロックを 26個作った(きっかけ・値・画面/番/時間・知らせる・カード)。日本語。JavaScript にして、ゲームの中に入れる。
- **スクリプト**: `game` の命令で JavaScript を書ける。**見た目**: 色・丸み・文字の大きさ・背景・自分の CSS。
- **動かす部品**(`hub/engine/engine.js`): ホストが進める・全員に配る・本人だけに送る・切れた人が戻る・**ホストが読み込み直しても続きから**(ホストだけが持つ値を、端末に覚えておく)。届いた操作は、ホストが「見えている部品か・1回だけか・手にあるカードか」を確かめる。
- 作ったゲームは、ふつうの yein のゲーム(`index.html` + `engine.js` + `engine.css`、手札を使うと `cards/`)。下書き `project.yein.json` はリリースに入らない。
- MCP に `get_engine_project` / `set_engine_project` を足した(AI が部品とルールを置ける)。
- プレビューの直し: ゲームを読み込み直したとき、本番と同じようにホストにも今の state が届くようにした。エンジンの場面を見ているあいだは、プレビューをやり直さない(戻ったときにやり直す)。
- テスト: `node hub/tests/hub-test.mjs` → 180/180。Playwright で、見本のクイズを3人で遊ぶ(答える → 答え合わせ → ホストを読み込み直しても続く → もう一回 → 終わる)、編集画面の6つの場面、ブロックを置いて JavaScript になる所まで確かめた。

**人が確認すること**
- Hub を開き直して、新しいプロジェクト →「エンジン: クイズ」。部品を足す・ルールを変える・ブロックを組む、が自分の手でできるか。
- ブロックの見た目(色・文字)はこれでよいか。

**まだ無いもの(エンジン)**
- 最初の見本にした Bluff・王様ゲーム・ハイ/ロー(yoin)・エイトルールは、まだ作っていない。部品とルールだけでは足りない所があり、ブロックかスクリプトを使えば作れるはず、という段階。
- 部品を横に並べる、yoin を賭ける部品、画像をドラッグで入れる、元に戻す(編集メニュー)、問題の一覧を表で入れる(クイズ用)、ルールで「全員ぶんをくり返す」。
- まん中のスマホの上で、つかんで動かすこと(いまは左の一覧で並べかえる)。

## 2026-12-04 Hub その2: リリース・バックアップ・チェック・遊び方ページ・素材・MCP
`REDESIGN.md` の「作る順番」の 2 と、3・4・6 のうち、エンジン(部品を置く画面)を使わない部分を作った。
- **リリース**: 番号は Hub が出す(最初は 1.0.0。小さな直し 1.0.1 / 機能を足した 1.1.0 / 大きな作り直し 2.0.0)。その時点のフォルダを zip にして `<プロジェクト>/.yein/releases/` に残す。チェックで止まる間は作れない。zip の保存・その版に戻す・いちばん新しい版を消す、ができる。
- **バックアップ**: `<プロジェクト>/.yein/backups/`。手で残す + 自動(プレビューを始めるとき・リリースの前・戻す前・AI が書きかえる前。自動は新しい20個まで)。「この時点に戻す」は、戻す前の状態も残してからフォルダを置きかえる。
- **提出前チェックを作り直した**(`hub/lib/checks.mjs`): 許可された拡張子だけ・`server.mjs` なし・合計 100MB・`game.json` の中身・`rule.html` が標準の型か・外への通信・`alert`/`confirm`/`prompt`・`yein.api`。
- **遊び方ページをブロックで書く**: まん中の「遊び方ページ」。今の rule.html を読み取ってブロックに直し、書きかえると Hub が標準の型の rule.html を作る。ブロックは 見出し・文・勝ち負け・手順・ポイント・コツ・質問・画像・表・カードの例。画像はドラッグ・貼り付け・ファイル選び(ブラウザで横 1280px までに縮めて webp にする)。下書きは `rule.yein.json`(リリースには入れない)。
- **素材**: トランプ 52枚 + ジョーカー2 + 裏面3色・サイコロ・チップを SVG で描いた(`hub/tools/make-assets.mjs`。図形から描いたもの)。裏面のまん中は yein のアイコンと同じ「y.」。Hub が起動のときに `hub/assets/` へ作る(git には入れない)。ファイル メニューからプロジェクトに入れる。`cards.js`(山札・切る・絵を出す)と `cards.css` つき。
- **ひな形を2つ足した**: クイズ、トランプ(みんなでハイ&ロー。素材が一緒に入る)。
- **MCP**(`hub/mcp.mjs`): AI アプリが起動して使う。道具は 作り方を読む・一覧・新規・読む・書く・消す・設定・素材・遊び方ページ・チェック・リリース。投稿の道具は無い。書けるのはプロジェクトの中の html/js/css/json/txt/md/svg だけ。つなぎ方は Hub の ヘルプ →「AI とつなぐ」。
- **守りを1つ足した**: プロジェクトのページ(`/games/<id>/...`)は、直接ひらいても囲い(CSP の sandbox)の中で動く。ゲームや rule.html の中のプログラムが、Hub の API をさわれない(審査で人のゲームを開くときのため)。
- まん中を「プレビュー / 遊び方ページ / リリース」の3つに分けた。ファイルの一覧は、フォルダをたためる。
- テスト: `node hub/tests/hub-test.mjs` → 159/159。画面は Playwright で、遊び方ページ(読み取り → カードの例・表・画像を足す)・リリース作成・バックアップ・AI とつなぐ・クイズとトランプを最後まで遊ぶ、を確かめた。

**人が確認すること**
- Hub を開き直す(黒い窓を閉じて `start-hub.bat`)。トランプのひな形で遊べるか、絵の見た目はよいか。
- MCP は、こちらでは「決まりどおりに答えるか」だけ確かめた。Claude のアプリから本当につながるかは、PC でやってみないと分からない。
- 画像の取り込み(ドラッグ・貼り付け)は、実際のブラウザでの操作をまだ人が試していない。

**まだ作っていないもの(大きい順)**
1. エンジン(部品を置く画面・「きっかけ → すること」・ブロック)。ブロック(Blockly)は、Hub に入れるファイルをネットから取ってくる必要があり、今回の作業の場所からは取れなかった。
2. 倉庫(dev.yein.jp)の作り直しと投稿、本番の「このセッションはだれ?」の窓口、「サーバーの山札」。本番 yein の `server.js` に手を入れるので、別に区切ってやる。
3. 同じ Wi-Fi の人と試す(QR)、1つの実行ファイルとしての配布。

## 2026-12-04 Hub: クイズのひな形を追加
- 新しいプロジェクトのひな形に「クイズ」を足した(4つから選ぶ・1問15秒・早く正しく答えるほど高い点・答え合わせ・点数表・最後に順位)。問題は `index.html` の `QUIZ` に足すだけ。
- 正しい答えは、答え合わせまで state に入れない(全員の端末から見えないように)。残り時間は「終わる時刻」を各自が見て描く。ホストが読み込み直したら、同じ問題を出し直す。
- 設計(`REDESIGN.md`)の「最初の見本」にクイズを足した。エンジンでは、問題の一覧を表で入力できるようにする。
- テスト: `node hub/tests/hub-test.mjs` → 84/84。Playwright で 3人・5問を最後まで遊んで確かめた。

## 2026-12-04 作り直し その1: yein Hub の土台(`hub/`)
設計は `Docs/REDESIGN.md`。その「作る順番」の 1(Hub の土台)を作った。11月のコード(`server/`・`studio/` など)には手を付けていない。
- **起動**: `start-hub.bat`(Mac は `start-hub.command`)→ ブラウザで Hub の画面が開く。依存ゼロ・Node 22 以上。127.0.0.1 だけで待つ。既定のポートは 4717(使われていたら空き番号。1001/1002/8789/3000/3001/1111 は使わない)。
- **プロジェクトの一覧**: 置き場(既定は書類フォルダの `yein-projects`。`YEIN_HUB_HOME` で変えられる)のゲームのフォルダが並ぶ。
- **新しいプロジェクト**: 質問(名前 → ID → 人数と時間 → 説明とアイコン → ひな形 → 作者)に答えると、`game.json`・`index.html`・`rule.html`(標準の型)ができる。ひな形は「同時に出す」「順番に1人ずつ」「話し合って投票」「白紙」。
- **プレビュー**: 1〜8人ぶんの画面を並べて試せる。保存すると自動ではじめから。席ごとに接続を切る・つなぐ(playerId だけで同じ人として戻る)。yoin とセーブは試し用(本番と同じ決まり: ゲームからは増やせない・配れるのは場の分まで・配るのはホスト)。
- **ログ**: ゲームの console とエラー、部屋の知らせ。
- **ゲームの設定**: 画面から game.json を変える(手で足した項目は残す)。
- **提出前チェック(一部)**: game.json・index.html・rule.html・server.mjs。zip の規則などは次の区切りで。
- **上のメニュー**: ファイル / 表示 / プロジェクト / 再生 / 投稿 / ヘルプ。まだ無いものは「これから」と出して押せないようにした。
- 部屋の仕組みは、今の本番 yein の `server.js` を見て `hub/lib/rooms.mjs` に書き直した。SDK・game-base.css・rule-base.css・wsmini.js は本番からの写し(`hub/runtime/`・`hub/lib/`)。
- テスト: `node hub/tests/hub-test.mjs` → 81/81。画面は Playwright(ヘッドレス)で、一覧・質問・プレビュー(3人で1回遊ぶ → 結果 → yein.end)・保存での自動やり直し・エラーのログ・暗い見た目・せまい窓を見て確かめた。

**人が確認すること**
- `start-hub.bat` をダブルクリックして、ブラウザが開くか。新しいプロジェクトを作って、3人ぶんで遊べるか。
- 置き場(書類フォルダの `yein-projects`)の場所でよいか。
- `CLAUDE.md` はまだ11月の作り(dev / play-dev / Studio・夜間の自動開発)のまま。新しい設計に合わせて書き直すかどうか。
- git のコミットはしていない(この作業は PC のコマンドを動かせない所からやったため)。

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
