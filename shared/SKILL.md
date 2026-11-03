---
name: yein-game
description: yein（部屋を作ってみんなで遊ぶパーティーゲームのポータル）に登録できるゲームを作る・直すときに使う。「yeinのゲーム」「yeinに登録」「部屋で遊ぶゲーム」「どこパみたいな」と言われたらこれ。
---

<!-- 本番 skills/yein-game/SKILL.md のそのままのコピー + 最後に「8. dev.yein.jp に投稿するゲームの制限」を追記 -->
# yein に登録できるゲームを作る

yein は「部屋を作る → コードやQRで集まる → ホストがゲームを選ぶ → 全員のスマホに同じゲームが開く」という遊び方のポータル。
ゲームは **iframe の中で動く静的なHTML** で、`games/<id>/` フォルダを置くだけで登録される（サーバー再起動不要、2秒で一覧に出る）。

依頼が明確なら質問せず作り始める。1ゲーム = 1フォルダ、外部素材なし、ビルド不要。

## 1. フォルダ構成（最小）

```
games/<id>/           idは英小文字・数字・ハイフン（例: word-wolf）
  game.json           登録情報
  index.html          ゲーム本体（SDK を読み込む）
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
  "keywords": ["わーどうるふ", "人狼", "wordwolf"],
  "author": "@ururuzawa",
  "entry": "index.html"
}
```
`enabled: false` を入れると一覧から隠せる。
`tags` はロビーの絞り込みチップになるので、既存のタグ（トーク・心理戦・対戦・お絵描き・駆け引き・推理・大喜利・パーティー など）と揃える。`keywords` は検索専用で、名前の読み（ひらがな）・別名・英語を入れる。

## 2. 進行モデル（これだけ守る）

**ホスト（部屋を作った人のブラウザ）がゲームを進行する。サーバーはゲームのロジックを持たない。**

- ホストが `state` を持ち、`yein.setState()` / `yein.patchState()` で全員に配る
- 参加者は `yein.action(name, data)` でホストに「やったこと」を送る
- 全員は `yein.on("state", ...)` で **state だけを見て画面を描く**（ホストも同じコードで描く）
- 個別に見せたい情報（手札・お題・役職）は `yein.to(playerId, ...)` でそのひとりにだけ送る。state に入れると全員に見える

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

## 3. SDK リファレンス（`/yein-sdk.js`）

`<script src="/yein-sdk.js"></script>` で `window.Yein`。絶対パスで読む（ゲームは `/games/<id>/` 配下で動く）。

| 名前 | 誰が | 何をする |
|---|---|---|
| `await Yein.connect()` | 全員 | 部屋情報が届いたら解決。戻り値が `yein` |
| `yein.me` / `yein.players` / `yein.isHost` / `yein.hostId` | 全員 | `players` は `[{id,name,avatar,connected}]`、ホストも含む |
| `yein.seed` / `yein.rng()` | 全員 | 部屋共通のシードと決定的乱数。ホストで引いて state で配るのが基本 |
| `yein.state` | 全員 | 今の共有state（ホストが更新） |
| `yein.setState(obj)` | ホスト | 丸ごと置き換えて全員へ |
| `yein.patchState(obj)` | ホスト | 浅いマージして全員へ |
| `yein.action(name, data)` | 参加者 | ホストへ送る。ホストが呼ぶと自分の `action` ハンドラに届く |
| `yein.event(name, data)` | 誰でも | 全員へ送る（自分にも届く）。エフェクトやチャットなど「state に残さない一瞬のもの」 |
| `yein.to(playerId, name, data)` | 誰でも | その人だけに送る。手札・役職・お題はこれ |
| `yein.end({title, ranking:[{playerId,label}], text})` | ホスト | ゲーム終了。ロビーに戻り結果が表示される |
| `yein.toast(text)` | 誰でも | 親画面にトースト |
| `yein.on("state"/"action"/"event"/"to"/"players", fn)` | 全員 | `action` はホストにだけ届く。`players` は接続状態の変化 |

## 3.5 サーバー側が必要なとき（辞書・大きなデータ・秘密にしたい判定）

`games/<id>/server.mjs` を置くと、`/games/<id>/api/<path>` で呼べるゲーム専用APIになる。ブラウザに置けないもの（巨大な辞書、答えを隠したい判定）だけをここに出す。進行はあくまでホストのブラウザ。

```js
// games/<id>/server.mjs
export async function init({ root }) { /* 起動時に1回。DBを開くなど */ }
export default async function api({ path, query, method, body, root }) {
  if (path === "/check") return { ok: true };           // → JSON で返る
  return { status: 404, body: { error: "not found" } };  // ステータスを指定するとき
}
```

- 依存パッケージは使わない。SQLite は `node:sqlite`（Node 22.13+ 組み込み）を `await import` で遅延読み込みする
- ファイルパスは `config.json` などに書き、`root` 基準で解決する。見つからなければ `/info` でエラーを返し、ゲーム側は開始ボタンを無効にする
- 参加者の入力はホストが受け取ってから API に問い合わせる（参加者が直接 API を叩いて答えを知る経路を作らない）
- 例: `games/yozakura/server.mjs`（辞書から出題・判定）

## 4. 守ること

- **state だけで画面が描けるようにする。** 途中で再接続した人は、最新 state を受け取って同じ画面に復帰する（`applyState(yein.state)` を最後に呼ぶ）
- **ホストはタイマーを `Date.now()` ベースの `endAt`/`startAt` で state に入れる。** 各端末はそれを見て残り時間を描く（ホストの setTimeout を頼りに他端末の画面を変えない）
- **参加者からの値は検証する**（範囲、重複、フェーズ外の送信は無視）
- **個別情報は `to` で。** 再接続で消えるので、参加者は「持っていなければ `action("myword")` などで再要求し、ホストは再送する」
- 「もう一回」は `setState({phase:"wait"})` で最初に戻す。ホストの「ロビーに戻る」は `yein.end(...)`
- `yein.players` の `connected: false` の人は待たない（締め切り判定は接続中の人だけ）
- 外部CDN・外部画像は使わない。絵はSVG・CSS、音はWeb Audio（ユーザー操作後に AudioContext）。`/game-base.css` は使ってよい
- ホスト専用ボタンは `hidden` で隠し、`yein.isHost` のときだけ出す
- 文章は短く、ルール説明は最初の画面に2〜3行

## 4.5 yein の制限（超えると捨てられる・断られる）

ゲームは **sandbox 付きの iframe** で動く（他人の情報や親画面に触れないため）。
- `localStorage` / `sessionStorage` は SDK が代わりのものを用意するので、いつも通り使ってよい（ゲームごとに分けて保存、上限 256KB）。ただし必ず try/catch で包む
- `parent.document`・`window.top.location`・Cookie には触れない。親とのやり取りは SDK だけ
- 外部リンクは `target="_blank"` で開く。外部サイトのスクリプト・画像・通信は使わない

通信の上限:
| 項目 | 上限 | 目安 |
|---|---|---|
| 1人（1接続）が送るメッセージ | 平均 60回/秒、瞬間 180回 | ホストの配信は **20回/秒以下**、参加者の入力は **20回/秒以下**にまとめる |
| 共有 state の大きさ | 1MB（JSON） | 普段は 100KB 以下に。絵や軌跡は点を間引く・小数をやめる |
| 1メッセージ | 1MB | |
| 1部屋の人数 | 16人 | |

リアルタイム系は「入力が来るたびに patchState」しない。ホストは一定間隔（50〜100ms）でまとめて配る。

## 5. 画面

- **スマホ縦が基準。** 320px / 375px で横スクロールが出ない。`100dvh`、grid は `minmax(0,1fr)`
- 大きなボタン（高さ48px以上）、片手・右手だけでも押せる配置（右側や下部に主ボタン）。`.right-hand` を使ってもよい
- iframe 内なので `position: fixed` の全画面演出も使える。上部にはポータルのバー（約36px）がある
- 結果画面は「誰が勝ったか」が1秒でわかるように。順位・票数・お題公開など
- `prefers-reduced-motion` に対応。アニメは短く

## 6. テスト

1. **モックモード**: `http://127.0.0.1:8789/games/<id>/?mock=4` を直接開くと、自分がホスト・ダミー3人の部屋になる。ホストの画面と進行を確認。DevTools で `Yein.mockAction("p1","pick",{n:30})` を呼ぶと参加者の action を再現できる
2. **実機テスト**: ブラウザを2つ（通常＋シークレット）で `http://127.0.0.1:8789/` を開き、部屋を作る→コードで入る→ゲームを開始。片方をリロードして途中復帰も確認する
3. 完了前に `node tools/smoke.js` で部屋作成〜開始〜中継が通ることを確認する
4. 確かめられなかったこと（実機の音、複数端末の体感）は正直に伝える

## 7. 渡し方

- `games/<id>/` 一式を置くだけ。zip で渡すときも同じ構造にする
- `game.json` の `description` はロビーで読まれる1行。遊び方ではなく「何が起きるか」を書く

## 8. dev.yein.jp に投稿するゲームの制限(yein-dev 追記。ここから下は本番の SKILL.md には無い)

- **`server.mjs` は使えない**(上の 3.5 は本番に直接置くゲームだけ)。辞書・乱数・保存が必要なら共通API を使う。どれも Promise で、失敗は `{ok:false, error}`:
  - `await yein.api.dict.has("りんご")` → `{ok, has, surface}`(夜桜の辞書。読みで探す。カタカナはひらがなに直す)
  - `await yein.api.dict.question("NORMAL", {used:["さくら"], prev:"5:1:ん"})` → `{ok, length, position, char, candidates, answer}`(夜桜と同じ出題。難易度 EASY / NORMAL / HARD / EXTRA / MISERABLE / ENDGAME)
  - `await yein.api.dict.check({word, length, position, char, used})` → `{ok, word, surface}` か `{ok:false, error}`(夜桜の判定と同じ)
  - `await yein.api.store.set("key", value)` / `await yein.api.store.get("key")` → 部屋ごとの小さな保存(64KB、部屋が消えると消える。`value=null` で削除)
  - `await yein.api.seed()` → `{ok, seed}`(部屋のシード)
  - 辞書の答えを参加者に知られたくないときは、本番と同じく「参加者の入力はホストが受け取ってから」問い合わせる
- 使えるファイル: html, js, css, json, png, jpg, jpeg, webp, gif, svg, mp3, ogg, wav, woff2, woff, ttf, txt, md(`.mjs` は不可)
- zip 10MB まで、展開後 50MB・500 ファイル・1 ファイル 10MB まで
- 外部への通信(`fetch("https://...")`、外部の画像・フォント・スクリプト)は禁止。iframe の sandbox は `allow-scripts` だけ(フォーム送信・ポップアップ・モーダル(alert/confirm)は使えない)
- 通信の上限は本番より小さい: 1接続 60 メッセージ/秒(瞬間も 60)、state 256KB、1メッセージ 300KB、1部屋 16 人
- ゲーム ID は `^[a-z0-9-]{2,40}$`、`game.json` の `name` と `index.html` は必須
- 試し方: yein Studio のプレビュー(ホスト + ダミーを並べて操作)か、「スマホで試す」(24 時間の一時公開)
