# yein Hub と yein開発ポータル

[yein](https://yein.jp)（部屋を作って、みんなで遊ぶパーティーゲームのポータル）のゲームを、作って投稿するための道具です。

- **yein Hub**（`hub/`）: ゲームを作る人のパソコンで動きます。プロジェクトを作る・部品を並べて組む・JavaScript を書く・3人ぶんの画面を並べて試す・スマホで試す・投稿する、ができます。くわしくは [hub/README.md](hub/README.md)。
- **yein開発ポータル**（`depot/`）: dev.yein.jp。投稿を預かり、管理者が確かめてから yein に載せます。

## Hub を使う
[yein開発ポータル](https://dev.yein.jp) から zip を受け取って、ひらきます。
- Windows: `yein-hub.exe` をダブルクリック。**ほかに入れるものはありません**（Node.js も要りません）。
- Mac: `start-hub.command` を右クリック →「開く」。

## Hub を自分で作る
`yein-hub.exe` は git に入っていません。もと（`hub/go/`。Go で書いたサーバー）から作ります。
```
bash hub/go/build.sh
```
Go・Node.js（素材の絵を作るのに使う）・llvm-rc / llvm-cvtres（Windows 用のアイコンを付けるのに使う。無くても作れる）が要ります。
いちばん上のフォルダに `yein-hub.exe`、`dist/bin/` に Mac 用の本体ができます。画面・エンジン・ひな形・素材は、exe の中に入ります。

## 開発ポータルを動かす（管理者）
- `start-depot.bat`（裏で動きます）/ `stop-depot.bat`（止める）
- 開発ポータルは Node.js 22 以上で動きます（ほかに入れるものはありません。`npm install` は不要）。
- 設定は `.env` に書きます: `ADMIN_LOGIN` `YEIN_GAMES_DIR` `YEIN_URL` `PORT_DEV` `DATA_DIR`
