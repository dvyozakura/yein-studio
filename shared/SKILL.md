---
name: yein-game
description: yein(部屋を作ってみんなで遊ぶパーティーゲームのポータル)に登録できるゲームを作る・直すときに使う。「yeinのゲーム」「yeinに登録」「部屋で遊ぶゲーム」と言われたらこれ。
---
<!-- 本番 skills/yein-game/SKILL.md の内容を元にしたコピー(yein-dev 用に「投稿ゲームの制限」と「共通API」を追記)。
     本番フォルダを読めなかったため、Claude のスキルとして配布されている同じ文書から作成。 -->

# yein に登録できるゲームを作る

yein は「部屋を作る → コードやQRで集まる → ホストがゲームを選ぶ → 全員のスマホに同じゲームが開く」という遊び方のポータル。
ゲームは **iframe の中で動く静的なHTML** で、`games/<id>/` フォルダを置くだけで登録される(サーバー再起動不要、2秒で一覧に出る)。

依頼が明確なら質問せず作り始める。1ゲーム = 1フォルダ、外部素材なし、ビルド不要。

## 1. フォルダ構成(最小)

```
games/<id>/           idは英小文字・数字・ハイフン(例: word-wolf)
  game.json           登録情報
  index.html          ゲーム本体(SDK を読み込む)
  (任意) js/ css/ assets/
```

`game.json`:
```json
{
  "name": "ワードウルフ",
  "description": "1行で、何をするゲームか。ロビーの一覧に出る",
  "icon": "🐺",
  "minPlayers": 3,
  "maxPlayers": 12,
  "minutes": 5,
  "tags": ["トーク"],
  "author": "@ururuzawa",
  "entry": "index.html"
}
```
`enabled: false` を入れると一覧から隠せる。

## 2. 進行モデル(これだけ守る)

**ホスト(部屋を作った人のブラウザ)がゲームを進行する。サーバーはゲームのロジックを持たない。**

- ホストが `state` を持ち、`yein.setState()` / `yein.patchState()` で全員に配る
- 参加者は `yein.action(name, data)` でホストに「やったこと」を送る
- 全員は `yein.on("state", ...)` で **state だけを見て画面を描く**(ホストも同じコードで描く)
- 個別に見せたい情報(手札・お題・役職)は `yein.to(playerId, ...)` でそのひとりにだけ送る。state に入れると全員に見える

```js
// 骨組み
const yein = await Yein.connect();

function applyState(s) {           // 全員共通: state → 画面
  if (!s) return;
  if (s.phase === "wait")   showWait();
  if (s.phase === "play")   showPlay(s);
  if (s.phase === "result") showResult(s);
}
yein.on("state", applyState);

if (yein.isHost) {                   // ホストだけ: 進行とルール判定
  let picks = {};
  yein.on("action", ({ from, name, data }) => {
    if (name === "pick") { picks[from] = data.n; if (allDone()) yein.setState({ phase: "result", ... }); }
  });
  if (!yein.state) yein.setState({ phase: "wait" });
}
applyState(yein.state);              // 再接続時に途中から復帰
```

## 3. SDK リファレンス(`/yein-sdk.js`)

`<script src="/yein-sdk.js"></script>` で `window.Yein`。絶対パスで読む(ゲームは `/games/<id>/` 配下で動く)。

| 名前 | 誰が | 何をする |
|---|---|---|
| `await Yein.connect()` | 全員 | 部屋情報が届いたら解決。戻り値が `yein` |
| `yein.me` / `yein.players` / `yein.isHost` / `yein.hostId` | 全員 | `players` は `[{id,name,avatar,connected}]`、ホストも含む |
| `yein.seed` / `yein.rng()` | 全員 | 部屋共通のシードと決定的乱数。ホストで引いて state で配るのが基本 |
| `yein.state` | 全員 | 今の共有state(ホストが更新) |
| `yein.setState(obj)` | ホスト | 丸ごと置き換えて全員へ |
| `yein.patchState(obj)` | ホスト | 浅いマージして全員へ |
| `yein.action(name, data)` | 参加者 | ホストへ送る。ホストが呼ぶと自分の `action` ハンドラに届く |
| `yein.event(name, data)` | 誰でも | 全員へ送る(自分にも届く)。エフェクトやチャットなど「state に残さない一瞬のもの」 |
| `yein.to(playerId, name, data)` | 誰でも | その人だけに送る。手札・役職・お題はこれ |
| `yein.end({title, ranking:[{playerId,label}], text})` | ホスト | ゲーム終了。ロビーに戻り結果が表示される |
| `yein.toast(text)` | 誰でも | 親画面にトースト |
| `yein.on("state"/"action"/"event"/"to"/"players", fn)` | 全員 | `action` はホストにだけ届く。`players` は接続状態の変化 |

## 4. 守ること

- **state だけで画面が描けるようにする。** 途中で再接続した人は、最新 state を受け取って同じ画面に復帰する(`applyState(yein.state)` を最後に呼ぶ)
- **ホストはタイマーを `Date.now()` ベースの `endAt`/`startAt` で state に入れる。** 各端末はそれを見て残り時間を描く(ホストの setTimeout を頼りに他端末の画面を変えない)
- **参加者からの値は検証する**(範囲、重複、フェーズ外の送信は無視)
- **個別情報は `to` で。** 再接続で消えるので、参加者は「持っていなければ `action("myword")` などで再要求し、ホストは再送する」
- 「もう一回」は `setState({phase:"wait"})` で最初に戻す。ホストの「ロビーに戻る」は `yein.end(...)`
- `yein.players` の `connected: false` の人は待たない(締め切り判定は接続中の人だけ)
- 外部CDN・外部画像は使わない。絵はSVG・CSS、音はWeb Audio(ユーザー操作後に AudioContext)。`/game-base.css` は使ってよい
- ホスト専用ボタンは `hidden` で隠し、`yein.isHost` のときだけ出す
- 文章は短く、ルール説明は最初の画面に2〜3行

## 5. 画面

- **スマホ縦が基準。** 320px / 375px で横スクロールが出ない。`100dvh`、grid は `minmax(0,1fr)`
- 大きなボタン(高さ48px以上)、片手・右手だけでも押せる配置(右側や下部に主ボタン)。`.right-hand` を使ってもよい
- iframe 内なので `position: fixed` の全画面演出も使える。上部にはポータルのバー(約36px)がある
- 結果画面は「誰が勝ったか」が1秒でわかるように。順位・票数・お題公開など
- `prefers-reduced-motion` に対応。アニメは短く

## 6. テスト

1. **モックモード**: ゲームの `index.html` を `?mock=4` 付きで直接開くと、自分がホスト・ダミー3人の部屋になる。DevTools で `Yein.mockAction("p1","pick",{n:30})` を呼ぶと参加者の action を再現できる
2. **yein Studio のプレビュー**: ホスト + ダミーの画面を 1 画面に並べて、それぞれ操作できる(人数 2〜8)。「スマホで試す」で 24 時間だけ遊べる URL と QR が出る
3. 確かめられなかったこと(実機の音、複数端末の体感)は正直に伝える

## 7. 渡し方

- `games/<id>/` 一式を置くだけ。zip で渡すときも同じ構造にする
- `game.json` の `description` はロビーで読まれる1行。遊び方ではなく「何が起きるか」を書く

## 8. dev.yein.jp に投稿するゲームの制限(yein-dev 追記)

- **`server.mjs` は使えない。** 辞書・乱数・保存が必要なら共通API を使う:
  - `await yein.api.dict.has("りんご")` → `{ok, has}`(夜桜の辞書。使えないときは `{ok:false}`)
  - `await yein.api.dict.question(1)` → `{ok, word, reading}`
  - `await yein.api.store.set("key", value)` / `await yein.api.store.get("key")` → 部屋ごとの小さな保存(64KB、部屋が消えると消える)
  - `await yein.api.seed()` → `{ok, seed}`(`yein.seed` と同じ)
- 使えるファイル: html, js, css, json, png, jpg, jpeg, webp, gif, svg, mp3, ogg, wav, woff2, woff, ttf, txt, md(`.mjs` は不可)
- zip 10MB まで、展開後 50MB・500 ファイル・1 ファイル 10MB まで
- 外部への通信(`fetch("https://...")`、外部の画像・フォント・スクリプト)は禁止。ゲームは sandbox の iframe で動き、localStorage や Cookie は使えない
- ゲーム ID は `^[a-z0-9-]{2,40}$`、`game.json` の `name` と `index.html` は必須
