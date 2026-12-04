# yein-dev とは
- **yein**(https://yein.jp)は、自宅の Windows PC で動くパーティーゲームのポータル。本番のコードは `C:\Users\izumi shota\Documents\yein\`。
- このフォルダ(yein-dev)は、**yein のゲームを作って投稿するための道具**を作る場所。2026-12 に作り直した。設計は `Docs/REDESIGN.md`。
  1. **yein Hub**(`hub/`): ゲームを作る人の PC で動く。プロジェクトを作る・エンジンで組む・コードを書く・3人ぶん並べて試す・リリース・投稿。
  2. **yein開発ポータル**(`depot/`。コードの中では「倉庫」と呼ぶ): dev.yein.jp。投稿を預かり、管理者が確かめて、本番の `games/` に置く。
- 11月に作った前の形(`server/` `studio/` `play-public/` `shared/` `public/` `tests/` `Tools/`)は、もう使っていない。消してはいない。前の説明は `Docs/OLD_CLAUDE_2026-11.md`。

# 絶対に守る(安全)
- **ポート 1001・1002・8789・3000・3001・1111 でサーバーを起動しない。** テストは必ず空いているポート(`port: 0`)。倉庫の本番起動(1001)は、人が `start-depot.bat` で行う(裏で動く。止めるのは `stop-depot.bat`)。
- `C:\Users\izumi shota\Documents\yein\`(本番)は**読むだけ**。書き込み・削除・サーバーの起動や停止をしない。本番に手を入れる必要があるときは、人に聞く。
- テストのデータは一時フォルダ(`os.tmpdir()` の下)に作る。`data/` の本物はさわらない。
- `.env` は読まない・表示しない・作らない・コミットしない。秘密(合言葉・セッション)をログや Docs に書かない。
- `git push` しない。`rm -rf` しない。
- **外部パッケージなし(依存ゼロ)**。`npm install` はしない。足りない機能は Node の標準機能で書く(Node 22 以上)。例外は `hub/public/qrcode.min.js`(QR を描く部品。本番 yein と同じもの)だけ。
- 投稿されたゲームは**どこでも実行しない**(require / import しない)。`server.mjs` は、どの入口からも受け取らない。
- **投稿は AI がしない。** MCP に投稿の道具は作らない。投稿・審査・掲載は、人がボタンを押したときだけ。
- 人が読む文章(画面の文言・Docs・コードのコメント)は、やさしい日本語で書く。
- 画面では `confirm` `alert` `prompt` を使わない(押しまちがいを防ぐ所は、2回押しのボタン)。

# 構成
| 場所 | 役割 |
|---|---|
| `hub/hub.mjs` | Hub のサーバー。127.0.0.1 だけ(既定 4717)。API・プレビューの部屋・ファイル配信 |
| `hub/lib/` | `projects`(プロジェクト)・`rooms`(プレビューの部屋)・`engine`(エンジンのビルド)・`starters`(スクリプトつきの見本)・`checks`(提出前チェック)・`history`(リリースとバックアップ)・`rule`(遊び方ページ)・`zip`・`depot-client`(倉庫とのやりとり)・`lan`(スマホで試す)・`wsmini`(自前の WebSocket) |
| `hub/engine/` | エンジンの「動かす部品」(`engine.js` `engine.css`)。ゲームのフォルダに写される |
| `hub/public/` | Hub の画面(素の HTML/CSS/JS。ビルドなし) |
| `hub/runtime/` | 本番からの写し(`yein-sdk.js` `game-base.css` `rule-base.css` と作り方の説明) |
| `hub/runtime/yein-assets.js` | 共通の素材(トランプ・サイコロ・チップ)を描く部品。ゲームは `/yein-assets.js` で読む。**本番の `public/yein-assets.js` と同じ中身にしておく**(ここを直したら、本番にも写す) |
| `hub/templates/` | コードのひな形 |
| `hub/mcp.mjs` | AI から Hub を使うための入口(MCP。stdio) |
| `hub/tools/make-assets.mjs` | トランプ・サイコロ・チップの絵を作る(Hub の起動のたびに `hub/assets/` へ。git には入れない) |
| `hub/tools/make-dist.mjs` | Node.js 入りの配る zip を作る(`make-hub-zip.bat`) |
| `hub/version.json` | Hub の版。公開している git のこのファイルを、Hub が「新しい版の知らせ」に使う。`hub.mjs` の `VERSION` と同じ数にする |
| `depot/depot.mjs` | 倉庫のサーバー。ログイン(本番 yein に確かめる)・小分けの受け取り・審査・掲載 |
| `Docs/` | `REDESIGN.md`(設計)・`PROGRESS.md`(やったこと。先頭が最新)・`DECISIONS.md`(決めたこと) |

# 仕組みの要点
- **プロジェクトは作者の PC の中**(`ドキュメント\yein-projects\<id>\`)。リリースとバックアップは、その中の `.yein/`。倉庫には、投稿したときの zip だけが行く。倉庫に古い版は残さない。
- **エンジンのプロジェクト**: `project.yein.json`(画面・部品・値・ルール・見た目)+ `scripts/*.js`(動き)。保存のたびに Hub が `index.html` を作り直す。できたものは、ふつうの yein のゲーム。
  - ホストの画面がゲームを進める。みんなの値は state で全員へ、ひとりずつの値は本人にだけ送る。
  - のぞかれたくないもの(山札・伏せたカード)は `game.secret`(ホストだけが持つ)。
  - yoin は `game.yoin`(場に出す・場から配る・返す)。配れるのは、場に出た分まで(yein の決まり)。
- **プレビュー**: Hub の中の部屋(本番の `server.js` と同じ中継)。ゲームは sandbox の iframe(`allow-same-origin` なし)。
- **スマホで試す**: たのまれたときだけ、家のネットワーク向けに別の入口を開く(`lib/lan.mjs`)。長い合言葉(QR)が要る。出すのは、席のページと、いま試しているプロジェクトのファイルだけ。
- **審査**: 管理者が、投稿を自分の Hub にダウンロードして遊ぶ(`review-<id>` というプロジェクトになる)。掲載の前に、倉庫がもう一度チェックする。

# 変えてはいけないこと(人が決めたこと)
- 1ゲーム 100MB まで。管理者が認めたゲームは 1GB まで(ファイルの数・1つの大きさの上限なし)。
- 投稿ルールの文面(`depot/public/index.html`)。大きさの数字だけ、100MB に合わせてある。
- ブロック(Blockly)は入れない。動きは JavaScript で書く。
- 切れた人が `playerId` だけで同じ人として戻れること(本番と同じ)。秘密鍵方式にしない。
- アカウントのパスワードと確認コードは、人が入れる。Hub も倉庫も、パスワードを残さない。

# テスト
| コマンド | 役割 |
|---|---|
| `node hub/tests/hub-test.mjs` | Hub の通しテスト(一時フォルダ・空きポート) |
| `node depot/tests/depot-test.mjs` | 倉庫の通しテスト(本番 yein の代わりに、にせものの窓口を立てる) |
- 画面を変えたら、ブラウザ(Playwright・ヘッドレス)でも動かして確かめる。
- どのテストも、終わったら自分が起動したサーバーを止める。

# 記録のしかた
- `Docs/PROGRESS.md`: 先頭に新しいものを足す。何をしたか・テスト結果・「人が確認すること」。
- `Docs/DECISIONS.md`: 自分で決めたことと理由。数値は「暫定」と書く。
- 人に決めてほしいことは、`Docs/REDESIGN.md` の「決めること」に、選択肢とおすすめを書く。
