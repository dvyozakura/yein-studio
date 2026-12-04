# yein Hub と yein開発ポータル

[yein](https://yein.jp)（部屋を作って、みんなで遊ぶパーティーゲームのポータル）のゲームを、作って投稿するための道具です。

- **yein Hub**（`hub/`）: ゲームを作る人のパソコンで動きます。プロジェクトを作る・部品を並べて組む・JavaScript を書く・3人ぶんの画面を並べて試す・スマホで試す・投稿する、ができます。くわしくは [hub/README.md](hub/README.md)。
- **yein開発ポータル**（`depot/`）: dev.yein.jp。投稿を預かり、管理者が確かめてから yein に載せます。

## Hub を動かす
- Windows: `start-hub.bat` をダブルクリック
- Mac: `start-hub.command` をダブルクリック

Node.js 22 以上が要ります。ほかに入れるものはありません（`npm install` は不要）。
Node.js を入れずに使いたいときは、[yein開発ポータル](https://dev.yein.jp) から zip を受け取ってください。

## 開発ポータルを動かす（管理者）
- `start-depot.bat`（裏で動きます）/ `stop-depot.bat`（止める）
- 設定は `.env` に書きます: `ADMIN_LOGIN` `YEIN_GAMES_DIR` `YEIN_URL` `PORT_DEV` `DATA_DIR`
