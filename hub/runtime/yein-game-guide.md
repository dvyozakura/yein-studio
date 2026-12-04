---
name: "yein-game"
description: "yein（部屋を作ってみんなで遊ぶパーティーゲームのポータル）に登録できるゲームを作る・直すときに使う。夜間自動開発で作るときの手順も含む。「yeinのゲーム」「yeinに登録」「部屋で遊ぶゲーム」と言われたらこれ。"
---

# yein に登録できるゲームを作る

yein は「部屋を作る → コードやQRで集まる → ホストがゲームを選ぶ → 全員のスマホに同じゲームが開く」という遊び方のポータル。
ゲームは **iframe の中で動く静的なHTML** で、`games/<id>/` フォルダを置くだけで登録される（サーバー再起動不要、2秒で一覧に出る）。

依頼が明確なら質問せず作り始める。1ゲーム = 1フォルダ、外部素材なし、ビルド不要。

## 1. フォルダ構成（最小）

```
games/<id>/           idは英小文字・数字・ハイフン（例: word-wolf）
  game.json           登録情報
  index.html          ゲーム本体（SDK を読み込む）
  rule.html           ルール説明ページ（必須。トップ・ロビー・ゲーム中から開ける。書き方は §7.5）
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
  "author": { "name": "D部位", "id": "partsofd" },
  "entry": "index.html"
}
```
`author`（作者）は `{ "name": 名前, "id": ID }` で書く（前からの `"@id"` の書き方も使える）。書くと rule.html のいちばん下に「作者：名前（@ID）」と自動で出る（rule.html には書かない）。
`enabled: false` を入れると一覧から隠せる。
**タグ**（`tags`）は部屋のゲーム選びの絞り込みと、トップの一覧（はじめの3つ）に出る。**下の中から 1〜3 個**、いちばん大事なものを先に。人数・「対戦」のような、ほとんどのゲームに当てはまる言葉は付けない（人数は別に出る）。探してほしい言葉は `keywords` に書く（一覧には出ない）。
- 遊び方: `トーク` `人狼` `心理戦` `推理` `大喜利` `ことば` `クイズ` `早押し` `協力` `ペア` `ほっこり`
- 操作: `アクション` `反射` `スマホを動かす` `音` `記憶` `パズル` `お絵描き` `3D`
- 種類: `定番`（よく知られたゲーム）`カード` `ボードゲーム` `サイコロ` `カジノ`（yoin を賭ける）`スポーツ` `シミュレーション` `スコアアタック`（同じ条件で各自が点数を競う）
- yein: `レート戦`（部屋の外の人とレートで対戦）`yoin`（yoin を育てる・増やす）`放置`（本物の時間で進む）
- 新しいタグを作るのは、2本以上のゲームに付くときだけ。rule.html の見出しの `#タグ` も同じものにする
部屋の外の人とも遊べるようにするなら `"online": { "minPlayers": 2, "maxPlayers": 2 }` を足す（§4.11）。

**アイコンを画像にする（任意）**: `"iconImage": "icon.png"` を足すと、トップの一覧・部屋のゲーム選択・「選択中」の表示で、絵文字の代わりにその画像を出す。
- 画像はそのゲームのフォルダの中に置く（png・jpg・jpeg・webp・svg・gif）。**正方形・128×128 以上**がおすすめ。縦横比が違うと真ん中で切り抜かれる
- `..` やほかのサイトの URL・`data/` などの非公開フォルダは使えない（書いても絵文字に戻る）
- `icon`（絵文字）は今までどおり必須。画像が無い・読めないときや、ボタンの文字・共有カード・rule.html は絵文字のまま
- 画像を差し替えたら、更新時刻から作った `?v=` が変わるので、すぐ反映される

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
| `yein.me` / `yein.players` / `yein.isHost` / `yein.hostId` | 全員 | `players` は `[{id,name,avatar,connected,hasAccount,yoin}]`、ホストも含む。`yoin` は登録していない人なら `null` |
| `yein.seed` / `yein.rng()` | 全員 | 部屋共通のシードと決定的乱数。ホストで引いて state で配るのが基本 |
| `yein.state` | 全員 | 今の共有state（ホストが更新） |
| `yein.setState(obj)` | ホスト | 丸ごと置き換えて全員へ |
| `yein.patchState(obj)` | ホスト | 浅いマージして全員へ |
| `yein.action(name, data)` | 参加者 | ホストへ送る。ホストが呼ぶと自分の `action` ハンドラに届く |
| `yein.event(name, data)` | 誰でも | 全員へ送る（自分にも届く）。エフェクトやチャットなど「state に残さない一瞬のもの」 |
| `yein.to(playerId, name, data)` | 誰でも | その人だけに送る。手札・役職・お題はこれ |
| `yein.end({title, ranking:[{playerId,label}], text})` | ホスト | ゲーム終了。ロビーに戻り結果が表示される |
| `yein.toast(text)` | 誰でも | 親画面にトースト |
| `await yein.ad.watch()` | 誰でも | ごほうび広告。親画面が yein の自作の広告を15秒見せ、最後まで見たら `{ok:true}`、やめたら `{ok:false}`。yoin は動かない（ゲームの中のごほうび用）。「広告なし」の人・出せる広告がないときは見ずに `{ok:true, skipped:true}`。ボタンのタップの中で呼ぶ。部屋の外では1秒で `{ok:true}` |
| `await yein.api(path, {query} / {method:"POST", body})` | 誰でも | そのゲームの専用API（`server.mjs`）を呼ぶ。戻り値は JSON。失敗しても例外にならず `{ok:false, error, apiError, httpStatus}`（§4.6） |
| `await yein.save.get()` / `.set(obj)` / `.add("gold", 5)` | 誰でも | このゲームの**自分の**セーブ(§4.7)。無ければ `{}`。1ゲーム64KBまで |
| `await yein.yoin.balance()` / `.add(n)` | 誰でも | 全ゲーム共通の通貨 yoin(§4.7)。登録していない人は `null` |
| `await yein.yoin.stake(n)` / `.payout({id:n})` / `.refund()` / `.pot()` | stake は誰でも・payout/refund はホスト | yoin を賭ける(§4.8) |
| `yein.on("state"/"action"/"event"/"to"/"players"/"stake", fn)` | 全員 | `action`・`stake` はホストにだけ届く。`players` は接続状態や yoin の変化 |
| `yein.online.available` / `await yein.online.find({...})` / `.cancel()` / `.match` / `.count()` / `.rating()` | 誰でも | 部屋の外の人と組んで遊ぶ（§4.11）。`find` が返す対戦 `m` は `yein` と同じ形 |
| `await yein.achievements.unlock(id, playerId?)` / `.add(id, n, playerId?)` / `.list()` / `.room()` / `.claim()`・`yein.on("achievement", fn)` | 自分の分は誰でも・ほかの人の分はホスト | 実績（§4.12）。`game.json` の `achievements` に書いたものだけ |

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
- 拡大縮小（ピンチ・ダブルタップ）は SDK が止める。ゲーム側で対策しなくてよい

| 項目 | 上限 | 目安 |
|---|---|---|
| 1人（1接続）が送るメッセージ | 平均 60回/秒、瞬間 180回 | ホストの配信は **20回/秒以下**、参加者の入力は **20回/秒以下**にまとめる |
| 共有 state の大きさ | 1MB（JSON） | 普段は 100KB 以下に。絵や軌跡は点を間引く・小数をやめる |
| 1部屋の人数 | 16人 | |

リアルタイム系は「入力が来るたびに patchState」しない。ホストは一定間隔（50〜100ms）でまとめて配る。

## 4.6 専用API（server.mjs）— ブラウザに置けないもの（辞書・学習済みCPUなど）

ふつうのゲームには要らない。どうしてもサーバーで計算・検索したいときだけ `games/<id>/server.mjs` を置く。

**ゲームからは必ず `yein.api()` で呼ぶ。`fetch("/games/<id>/api/...")` は使わない（断られる）。**
```js
const r = await yein.api("/check", { query: { word: "さくら" } });            // GET
const d = await yein.api("/decide", { method: "POST", body: { view } });      // POST（JSON）
if (r.apiError) { /* つながらない・時間切れ・回数オーバーなど。r.error に分かりやすい文 */ }
```
- 親画面が部屋のトークンを付けて `/games/<今のゲームID>/api<path>` を呼び、結果をゲームに返す。ゲームにトークンは渡らない。ほかのゲームの専用APIは呼べない
- `path` は `/` で始まる英数字と `_ - .`（`..` や `%` は使えない）。query は 14KB、body は 64KB、返事は 1MB、待つのは 15秒、同時に 4つまで
- 失敗の種類 `apiError`: `http`（サーバーがエラーを返した。返事の中身も一緒に入る）/ `timeout` / `network` / `busy` / `too_big` / `bad_path` / `no_room`
- サーバー側の制限: 1人あたり 1秒に8回（瞬間40回）、同じ接続元から 1秒に30回。超えると 429。重い計算は `LIMITS.apiConcurrentByGame` で同時に走る数を絞れる
- 部屋に入っている人（ロビーでそのゲームが選ばれている間も含む）だけが使える。部屋の外で単体で開いたとき（`?mock=4`）は直接呼ぶが、サーバーを `YEIN_DEV_API=1` で起動して、このPCから直接開いたときだけ通る

`server.mjs` の書き方（変わっていない）:
```js
export async function init({ root }) { /* 起動時に1回。root はゲームのフォルダ */ }
export default async function api({ path, query, method, body, root }) {
  if (path === "/info") return { ok: true };                     // そのまま JSON で返る
  return { status: 404, body: { error: "not found" } };          // ステータスも指定できる
}
```
- **yein 0.7 から、引数が増えた（使わなくてよい）**。例は `games/yein-stock-exchange/server.mjs`
  - `caller`: 呼んだ人 `{ playerId, name, isHost, registered, account }`。`account` は登録した人の「しるし」（登録していなければ `null`）。**しるしはブラウザに返さない**
  - `bank.balance(account)` / `bank.add(account, n, "理由")`: yoin の残高を見る・増減する（マイナスで減らす。足りなければ `false`）。その場にいない人の分も動かせる
  - `dataDir`: サーバー側に物を置く場所（`data/games/<id>/`。外から取れない・毎日の写しに入る）。`games()`: ゲームの一覧 `[{id,name,icon}]`。`now()`: 時刻
  - `init` にも同じもの（`caller` 以外）が渡る
  - `export function onPlay({ gameId, players, registered })`: どれかのゲームが始まったときに呼ばれる。今は `server.js` の `PLAY_LISTENERS` に書いたゲーム（証券取引所）だけ
- エラー文はそのまま遊んだ人に見える（不具合の報告に使う）。このPCのフォルダの場所は自動で消える
- `server.mjs`・`config.json`・`data/` などは配信されない。秘密にしたいものは `data/` に置く

## 4.7 セーブデータ(yein.save)と yoin(yein.yoin)

**アカウントは任意。登録しなくても全部遊べる。** セーブは、登録していない人も裏で「仮アカウント」に保存される(プレイヤーの操作は増えない)。yoin は登録した人だけが持つ。
- ゲームに ID・パスワード・セッションは渡らない。親画面が中継する。どのゲームの領域かは yein が決める(ほかのゲームのセーブは読めない)
- ゲーム中だけ使える(ロビーでは断られる)。部屋の外(`?mock=4`)では、そのページのメモリだけで動く(自分は登録済み・2000 yoin から)
- 失敗しても例外にならず `{ ok:false, error }`。登録が要るときは `needAccount:true` も付く
- **不正対策はしない方針。** 詳しい人は自分のセーブも yoin も書き換えられる。大事な勝ち負けをセーブや yoin だけで決めない

```js
// 例: 育成ゲームでレベルを保存する(自分の端末の分だけ。ホストでも参加者でも呼べる)
const save = await yein.save.get();             // 無ければ {}
let level = save.level ?? 1;
async function levelUp() {
  level++;
  const r = await yein.save.set({ ...save, level });
  if (r.ok === false) yein.toast(r.error);       // 64KB を超えたときなど
}
await yein.save.add("stats.win", 1);            // 数だけ足すなら add(同時に呼んでも合計が合う)
```
- `save.set` は丸ごと置き換え。中身は `{ }` の形で JSON にできるもの。`set({})` で消える
- `save.add(path, n)` は数をその場で足す(マイナスで引く)。`"stats.win"` のように点で深い所も指せる。返事は `{ ok, value }`
- yoin:`await yein.yoin.balance()`(登録していなければ `null`)、`await yein.yoin.add(n)`(**減らすだけ**。n は 0 以下。0 より下になるなら `{ ok:false, error:"足りません" }`)。全ゲームで同じ残高
- **ゲーム（端末）から yoin を増やすことはできない**（開発者ツールで増やせないように）。台が払うゲーム（カジノなど）は、乱数・勝ち負け・払い戻しを `server.mjs` に書き、`bank.add` で払う（例: `games/plinko/server.mjs`・`games/blackjack/server.mjs`、共通部品は `lib/house.js`）。みんなで賭けるゲームは `stake` / `payout`（ポットより多くは配れない）
- 登録すると 2000 yoin(2026年中)。毎日はじめて開いたとき、500 より少なければ 500 まで増える。お金で買えない・お金に換えられない
- 登録していない人に「登録して」と大きく出さない(入口は目立たせない方針)。`yein.me.hasAccount` が false なら、賭けの所だけ「登録すると参加できます」と小さく出す程度に

## 4.8 賭け(yoin を賭ける)

同じ部屋の人どうしで、ゲームの進行中に yoin を賭けられる。**自分の分は自分で出す、配るのはホスト。**
```js
// 例: 全員が好きな額を賭けて、勝った人が総取り
// 参加者(ホストも): 自分で出す。何回でも上乗せできる・0 でもよい
const r = await yein.yoin.stake(Number(input.value));
if (!r.ok) yein.toast(r.needAccount ? "賭けるには登録が必要です" : r.error);

// ホスト: 届いた賭けを state に載せて全員に見せる
yein.on("stake", ({ from, amount, total, pot }) => yein.patchState({ pot, bets: { ...(yein.state?.bets || {}), [from]: total } }));

// ホスト: 勝負がついたら、勝った人にポットを全部
const { pot } = await yein.yoin.pot();
await yein.yoin.payout({ [winnerId]: pot });     // 引き分けなら { [a]: half, [b]: pot - half } のように分ける
// 勝負なしにするなら: await yein.yoin.refund();  // 残りを出した額に応じて返す
```
- `stake(n)`:自分の残高から n をポットへ。残高より多くは出せない。登録していない人は `{ ok:false, error:"登録が必要です", needAccount:true }`
- `payout({ playerId: 金額 })`(ホスト):合計はポットの残りまで。何回でも。受け取れるのは登録済みの人だけ(部屋を出た人でも、賭けていた人なら届く)
- `refund()`(ホスト):残りを出した額に応じて返す。`pot()`:`{ pot, total, stakes:{ playerId: このゲームで出した合計 } }`
- **ゲームが終わる(`yein.end`)・ロビーに戻る・部屋が消える・サーバーが止まる と、残りは自動で出した額に応じて返る。** 配り忘れても yoin は消えない
- ポットは部屋ごと・ゲーム1回ごと。ホストがどう配るかは yein は確かめない(ゲームのルールどおりに配る)
- 部屋の外(モック)では `Yein.mockStake("p1", 200)` でダミーの人の賭けを試せる

## 4.9 動きを見せるゲーム（物理・アクション）は `/yein-net.js`
キャップ相撲や King Horn のように「ものが動く様子を全員の画面で見せる」ゲームは、共通部品 `/yein-net.js` を使う（server.js の変更は要らない）。
- **ホストだけが物理計算をする**。ほかの人は操作だけ送り、ホストが流す「いまの様子」を描く
- ホスト: `net.hostLoop(() => 様子)` で1秒20回流す。`net.onInput((from, name, data) => …)` で1回きりの操作、`net.inputs[playerId]` で押しっぱなしの操作を受ける
- ほかの人: `net.input("flick", {...})`（1回きり・必ず届く）、`net.setInput({...})`（押しっぱなし・最新だけ）
- 描くときは全員 `net.sample()`。ほかの人には、少し前（既定約120ミリ秒）の様子が前後の間をなめらかにつないで返る
- 角度の数は `YeinNet.create(yein, { angles: ["a"] })` のように名前を書く（一周をまたいでも正しくつなぐ）。瞬間移動したものは様子に `__snap: ["名前"]`
- 様子は小さく（使うものだけ・小数は自動で3桁に丸める）。保存はされないので、順番・点数・結果など残すものは今までどおり `setState`
- 向き: 順番にはじく・描いて戦わせる・ゆっくり動くもの。0.1秒の差で勝ち負けが決まるもの（格闘・シューティング）は遅れが目立つので向かない
- ホストのスマホが計算を全部受け持つので、重い物理は粒の数を減らす
```html
<script src="/yein-sdk.js"></script>
<script src="/yein-net.js"></script>
<script>
(async () => {
  const yein = await Yein.connect();
  const net = YeinNet.create(yein, { rate: 20, angles: ["a"] });
  if (yein.isHost) {
    net.onInput((from, name, d) => { if (name === "flick") world.flick(from, d); });
    setInterval(() => world.step(1 / 60), 1000 / 60);               // 物理はホストだけ
    net.hostLoop(() => ({ caps: world.caps.map((c) => ({ id: c.id, x: c.x, y: c.y, a: c.a })) }));
  }
  canvas.onpointerup = (e) => net.input("flick", { dx: …, dy: … }); // ホストが押しても自分に届く
  (function draw() { const s = net.sample(); if (s) render(s); requestAnimationFrame(draw); })();
})();
</script>
```
使い方の全部は `/yein-net.js` の先頭のコメントにある。

## 4.10 ミニゲームラッシュ対応（すごろく＋ミニゲーム）
ラッシュは「すごろくの1ターンごとにミニゲームを1本遊ぶ」部屋。くわしくは `Docs/RUSH.md`。収録するゲームだけ対応する（収録の一覧は `Docs/RUSH_GAMES.md` と `lib/rush.js` の `RUSH_GAMES`）。
- `game.json` に `"rush": { "maxSec": 90, "howto": "20字くらいの一言ルール" }`。`maxSec` は結果を見せる時間までふくめた制限時間（10〜600）。`howto` は紹介画面に出る（やさしい日本語）
- **`yein.rush` があるときだけ** ふるまいを変える（`{ turn, totalTurns }`。普通の部屋では `null`）。普通の部屋のルール・見た目・文言・動きは1つも変えない
- ラッシュ中は：設定・待ち画面を出さずホストがすぐ始める（既定の設定）／短い版で遊ぶ／結果を数秒見せたら **ホストが自動で** `yein.rushEnd({ title, ranking })`／「もう一回」「ロビーへ」は出さない／ホストのボタン待ちは締め切り時間で自動で進める
- ranking は **全員分**。同じ順位は同じ `rank`（1,1,3）。`yein.rankScores([{ playerId, score, label }], { lower })` で作れる。載せ忘れた人は `rushEnd` が最後の順位で足す（`yein.fillRanking` と同じ）
- `yein.on("rushTimeup", () => …)`：制限時間が来た（ホストに届く）。その時点の順位ですぐ `yein.rushEnd`。5秒たっても来なければ全員 +1 で先へ進む
- ラッシュ中にホストが切れると、ミニゲーム中は10秒待ってから、つながっている人にホストが移る（戻ればそのまま）。`yein.on("players")` で `yein.isHost` が true になったら、結果の画面ならそのまま自動で終わるようにしておく
- yoin・賭けはラッシュ中は使わない
- 試すとき：ゲームを直接 `?mock=4&rush=1` で開く（`Yein.mockTimeup()` で時間切れ）
```js
const yein = await Yein.connect();
const RUSH = !!yein.rush;
if (RUSH && yein.isHost) start({ rounds: 1 });                 // すぐ・短く
function showResult(scores) {                                  // scores: [{ playerId, score, label }]
  if (RUSH && yein.isHost) setTimeout(() => yein.rushEnd({ title: "結果", ranking: yein.rankScores(scores) }), 4000);
}
yein.on("rushTimeup", () => yein.rushEnd({ title: "時間切れ", ranking: yein.rankScores(currentScores()) }));
```

## 4.11 部屋の外の人と遊ぶ（オンライン対戦・`yein.online`）
同じゲームを「部屋の外の人と遊びたい」と探している人どうしを yein が組み合わせ、**部屋と同じ中継**（state / action / event / to）をする。**部屋にひとりのときだけ**使う（2人以上いるなら部屋の人と遊ぶ）。サーバーは yein 0.8 から。対応済み: チェス・オセロ・ナインメンズモリス・ドカン迷路・早押しクイズ・ブラフ・King Horn・夜桜。**対戦の結果でレートが変わる**（下の「レート」）。
- `game.json` に `"online": { "minPlayers": 2, "maxPlayers": 2 }`（組む人数の範囲。2〜16。`true` は 2人対戦）。書いていないゲームでは使えない
- **ロビー**: online を書いたゲームは、部屋にひとりのとき「🌐 外の人と」の印が付き、`minPlayers` が2以上でもひとりで始められる（ゲームの中で相手を探す）。2人以上いるときは今までどおり
- 使えるのは部屋でそのゲームを遊んでいる最中だけ（ロビー・ミニゲームラッシュでは使えない）。`yein.online.available` が false なら出さない（古いサーバー・ラッシュ中・online を書いていないゲーム）

**ふつうは部品 `/yein-online.js` を使う**（ゲームの進行を書き直さなくてよい）。`yein` を「部屋」と「対戦」で切り替えられる入れ物にする:
```html
<script src="/yein-sdk.js"></script>
<script src="/yein-online.js"></script>
<button class="btn ghost" id="online" hidden>🌐 部屋の外の人と対戦</button>   <!-- 最初の画面に置く -->
<script>
(async () => {
  let hostReady = false;
  const hostApi = {};
  const yein = YeinOnline.create(await Yein.connect(), {
    find: { key: "othello-1" },                  // yein.online.find に渡すもの。人数に幅があるなら { key, min: 2, max: 4, waitSec: 15 }
    timeoutSec: 60,                              // 見つからなければ「見つかりませんでした」
    button: "#online",                           // 部屋にひとり・使える・canShow() のときだけ見える
    canShow: () => hostReady && yein.state?.phase === "wait",
    onSwitch: (mode) => { if (mode === "online" && yein.isHost && !yein.state) hostApi.onlineStart(); },
  });
  // ここから下は今までどおり yein.on("state") / yein.action / yein.setState … で書く（対戦中は自動で対戦に向く）
  if (yein.isHost) {
    hostReady = true;                            // この端末で進行の処理が動いている（途中でホストになった人は対戦に出さない）
    hostApi.onlineStart = () => { /* 対戦のホスト: 先後をランダムに決めてすぐ始める など */ };
    $("#finish").onclick = () => { if (yein.isOnline) return yein.leaveOnline(); /* 部屋なら今までどおり yein.end(...) */ };
  }
})();
</script>
```
- 切り替えると、ゲームが登録した `yein.on(...)` は対戦に付け直され、`players` と `state` が届き直す。`yein.isOnline`（対戦中か）・`yein.onlineAlone`（ほかの人が全員抜けた）・`yein.leaveOnline()`（対戦を抜けて自分の部屋のゲームに戻る）・`yein.refreshOnline()`（`canShow` の条件が変わったとき。例: 問題を読み終えた）
- 探している間は部品が画面いっぱいに「さがしています（いま n / max 人）」と「やめる」を出す。相手が抜けた・切れた・戻ったはトーストで知らせる
- **ホスト用のボタンは毎回 `yein.isHost` で出し分ける**（対戦ではホストが入れ替わる。部屋では最初に1回出すだけでもよかったもの）。対戦の結果画面では、だれでも押せる「もどる」（`leaveOnline`）と、ホストだけの「もう一回」
- **相手が全員抜けたら**、残った人（自動でホストになる）が結果にする（2人対戦なら残った人の勝ち）。対戦のホストが抜けたあと、続きを持っていないゲーム（物理など）は、その試合を勝ち負けなしで終える
- ホストの「時間で進める処理」（setInterval など）は、**頭で `if (!yein.isHost) return;`**。対戦では部屋のホストだった人どうしが組むので、全員の端末で動いている
- **レート**: 勝負がついたら、対戦のホストが `yein.onlineReport([{ playerId, rank }], key)` で順位を送る（1位が1。同じ順位は引き分け。抜けた人も入れてよい・入れないと変わらない）。部屋で遊んでいるときは何もしないので、結果を出すところに1行足すだけでよい。`key` は1回の勝負ごとに別の文字（同じ key は2回数えない）。部品がボタンに「（レート 1500）」、組んだときに相手のレート、結果で「レート 1500 → 1524（+24）」を出す
  - しくみ: ゲームごと・アカウントごと（仮のアカウントも）。はじめは 1500。イロレーティング（はじめの10戦は K=48、そのあと 32。3人以上は全員の組み合わせで比べて K を人数−1 で割る）。結果を送れるのは対戦のホストだけ・1つの対戦で3秒に1回まで
  - ゲームに自分のレートがあるとき（King Horn のレート戦）は `YeinOnline.create(room, { …, rating: false })` で部品のレート表示を止め、`onlineReport` も呼ばない

`yein.online` を直接使うときのきまり（部品の中身）:
- `await yein.online.find({ key, min, max, waitSec, profile })` が返す対戦 `m` は **`yein` と同じ形**（`me players isHost hostId seed state setState patchState action event to on player rng end save api toast`）。**対戦のホスト（先に探した人）が進行する**。やめた・失敗は `{ ok:false, error, canceled? }`
- `key`: 同じ key の人とだけ組む（ルール違い・版違いを分ける）。`min`/`max`: 組む人数（game.json の範囲の中）。`waitSec`: min 人そろってから max 人を待つ秒数（既定 15）。`profile`: 相手に見せる小さなデータ（1KBまで）
- 相手に見えるのは**その対戦だけの ID**・名前・アイコン・`profile` だけ。部屋の playerId・部屋コード・アカウント・yoin は渡らない。`m.players` の ID は部屋の ID とは別物
- `m.save` / `m.yoin.balance()` / `m.yoin.add()` / `m.api()` / `m.achievements`（§4.12）は自分の部屋の分がそのまま使える（実績は、対戦のホストがほかの人の分を `unlock(id, 対戦のID)` すると、その人の端末がその人のアカウントに入れる）。**賭け（`stake` / `payout` …）は使えない**（`{ ok:false, online:true }`）。賭けのあるゲームは、対戦中は賭けの設定を隠す
- 相手が切れると `players` で `connected:false`。戻れば `true`（3分戻らなければ `left:true`）。**ホストが抜ける・15秒以上切れると、残った人にホストが移る**
- 自分がリロードしても対戦は続く。`yein.online.match` があればその対戦に戻る（部品は自動で戻る。15秒使わなければ自動で抜ける）
- 相手から届くデータは知らない人のもの。**必ず確かめる**（範囲・手番・形）。名前は `innerHTML` にそのまま入れない
- `m.end({ title, ranking })` は、対戦を抜けて自分の部屋のロビーへ（ranking の playerId は対戦の ID のままでよい）
- `m.report(ranking, key)`（対戦のホストだけ）で全員のレートが変わり、全員に `m.on("rated", ({ key, changes, mine }) => …)` が届く（`changes[対戦のID] = { before, after, result: "w"|"l"|"d" }`）。`await yein.online.rating()` で自分のレート（`{ rating, games, wins, losses, draws }`）
- 同じ部屋の人どうしは組まない。探し直す・部屋のゲームが終わる・部屋を出ると、前の対戦からは抜ける。1人が持てる対戦は1つ
- 試すとき: ゲームを直接 `?mock=1&online=1` で開くと、`find` でダミーと組める。`Yein.mockOnline.action("o1", "move", {...})`・`.leave("o1")`・`.disconnect("o1")`・`.setHost("o1")`
- 制限は部屋と同じ（1人 1秒60通・state 1MB）。同時に探せるのは全体で1000人、対戦は500まで（`lib/online.js` の `ONLINE_LIMITS`）

## 4.12 実績（`yein.achievements`）

yein 全体とゲームごとに実績がある。等級は **特級・一級・二級・三級**。解除すると部屋のみんなに知らせが出て、等級に応じた yoin が報酬としてたまる（受け取りは実績ギャラリーで）。持っている実績のいちばん高い等級で称号（特級泳者〜三級泳者、特級5個以上で特級超過）が決まり、公式 Discord のロールになる。くわしくは `Docs/ACHIEVEMENTS.md`。

1. `game.json` に書く（ゲームが解除できるのは、ここに書いたものだけ）
```json
"achievements": [
  { "id": "quickdraw", "name": "早撃ち", "desc": "0.3秒以内に撃つ", "grade": "一級" },
  { "id": "win10", "name": "常勝", "desc": "10回勝つ", "grade": "二級", "goal": 10 },
  { "id": "secret", "name": "ひみつ", "desc": "鐘の前に3回お手つきする", "grade": "三級", "hidden": true }
]
```
- `id` は英小文字・数字・`_` `-`。`goal` を書くと「数える実績」（`add` で進む）。`hidden: true` はだれも持っていないあいだ「？？？」
- 等級の目安：三級＝ふつうに遊べば取れる／二級＝少しうまくなると取れる／一級＝かなりうまい・何回も遊ぶ／特級＝ほとんどの人は取れない。1ゲーム3〜8個くらい

2. 条件を満たしたら呼ぶ（何回呼んでもよい。2回目からは `already: true`）
```js
// 進行はホストが持っているので、ホストがほかの人の分も解除できる
if (yein.isHost && reactionMs[pid] <= 300) await yein.achievements.unlock("quickdraw", pid);
// 自分の画面で分かることなら自分で
await yein.achievements.add("win10", 1);          // goal に届くと解除 → { ok, progress, goal, unlocked }
const r = await yein.achievements.unlock("secret"); // → { ok, unlocked, already, reward, achievement }
```
- 解除の知らせ（画面の上の帯）・yoin の報酬・称号・Discord のロールは yein がやる。**ゲームが自分で「解除！」を出さなくてよい**（出したいときは `yein.on("achievement", ({ playerId, achievement }) => {})`）
- 報酬はすぐには残高に入らない（ゲーム中・賭けの途中・ラッシュで残高が動かないように）。受け取りは実績ギャラリー
- 登録していない人の分も裏の仮アカウントに残る。ゲーム中だけ使える（ロビーでは断られる）
- 部屋の外の人との対戦（`yein.online`）中は、自分の分（`playerId` なし）だけ解除する
- モック（`?mock=4`）では同じフォルダの `game.json` を読み、ページのメモリだけで動く
- **不正対策はしない方針**（yoin と同じ）。ブラウザのコンソールからでも解除できてしまうので、大事な勝ち負けを実績で決めない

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

- `games/<id>/` 一式を置くだけ。zip で渡すときも同じ構造にする（rule.html を忘れない）
- `game.json` の `description` はロビーで読まれる1行。遊び方ではなく「何が起きるか」を書く
- `game.json` の `keywords` に名前の読み（ひらがな）・別名・英語を入れる（検索用）
- 共有カード画像を作る: `node tools/make-og.mjs <id>` で `games/<id>/og.png` ができる（リンクを X や Discord に貼ったとき、そのゲームのアイコンと名前が出る。名前・説明・アイコンを変えたら作り直す。無ければ yein 共通の画像になる）

## 7.5 ルール説明ページ（rule.html）

ゲームを作ったら、同じフォルダに `rule.html` を必ず作る。置くだけでトップの一覧・ロビー・ゲーム中のバーに「📖 ルール」が出る。
初めての人が**遊ぶ前に1〜2分で読んで、そのまま遊べる**ことが目標。

**作り方**
- ルールの中身は**コードから読み取った事実だけ**を書く（エンジン・ホストの判定・数値・時間・人数）。推測で書かない。RULES.md があればそれが正
- 共通スタイル `/rule-base.css` を読む。外部の画像・フォント・CDN は使わない。図は SVG を直接書く
- スクリプトは基本書かない（ページは sandbox で配信され、localStorage・通信は使えない）
- 「このゲームで部屋を作る」は `/r/new?game=<id>`（そのゲームが選ばれた部屋ができる）
- 文はですます調・短く。1文1つのこと。専門用語には一言の説明
- スマホ 375px / 320px で横スクロールが出ないか確認する

**構成（この順。不要な節は省く）**
1. 見出し: アイコン・名前・1〜2文の「どんなゲームか」・人数／時間／タグ
2. 勝ち負け: `.win` の囲みで1〜2文。点数計算があれば表で
3. 遊び方: `ol.steps` で 3〜6 手順。各手順は太字の見出し＋1〜2文。具体例は `.point`
4. （必要なら）カード・役職・役の一覧: `table` か `.cards`
5. 画面の見方・操作（ボタンの意味、ホストだけができること）
6. 細かいルール: `dl.faq`（同点、時間切れ、途中で切れたら、人数による違い）
7. コツ: `ul.tips` 2〜4個
8. `a.play`「このゲームで部屋を作る」

**テンプレート**
```html
<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>〇〇のルール - yein</title>
<meta name="description" content="（game.json の description）">
<link rel="icon" href="/icon.svg?v=2" type="image/svg+xml">
<link rel="stylesheet" href="/rule-base.css">
</head>
<body>
<header class="rh"><a class="back" href="/">yein</a><span class="crumb">› ゲームのルール</span></header>
<main class="rule">
  <div class="hero">
    <div class="icon">🎲</div>
    <h1>〇〇</h1>
    <p class="lead">どんなゲームかを1〜2文で。</p>
    <ul class="meta"><li>👥 2〜6人</li><li>⏱ 約5分</li><li>#タグ</li></ul>
  </div>
  <section><h2>勝ち負け</h2><div class="win">〇〇した人の勝ち。</div></section>
  <section><h2>遊び方</h2>
    <ol class="steps">
      <li><b>手順の見出し</b><p>説明。</p></li>
    </ol>
    <div class="point"><b>たとえば</b>　具体例。</div>
  </section>
  <section><h2>細かいルール</h2>
    <dl class="faq"><dt>同点のときは？</dt><dd>答え。</dd></dl>
  </section>
  <section><h2>コツ</h2><ul class="tips"><li>コツ。</li></ul></section>
  <a class="play" href="/r/new?game=〇〇">このゲームで部屋を作る</a>
  <p class="rf">yein ・ <a href="/">トップへ</a></p>
</main>
</body>
</html>
```
使えるクラス: `.win` `.steps` `.point` `table`（横に長い表は `.table-wrap` で囲む）`.cards`（`div` を並べる。`.big` で大きな絵文字）`figure.fig`＋`figcaption` `dl.faq` `ul.tips` `kbd`。
見本: `games/word-wolf/rule.html`

## 8. 夜間自動開発で作るとき（/overnight-autodev-setup と組み合わせる）

「寝ている間に作って」と言われたら、overnight-autodev-setup のテンプレート（CLAUDE.md・overnight.ps1・Docs/NEXT_SESSION.md）を **ゲームフォルダの中** に置く。yein ならではの違いは次の通り。大衆遊戯（games/taishu-yugi）で確立した形。

### 置き場所と本番保護
- 開発場所は本番の `games/<id>/` そのもの。`game.json` に `"enabled": false` を入れ、ロビーに出さない（URL 直打ち `/games/<id>/?mock=4` でだけ開ける）。外すのは人が確認してから
- CLAUDE.md に必ず書く：**このフォルダの外は読むだけ**（`../../public/yein-sdk.js`、`../../skills/yein-game/SKILL.md`、`../bluff/` などは参照可）／**ポート 8789 で起動も停止もしない**（本番・Cloudflare 公開中）／`author` と `enabled: false` を変えない／node_modules をこのフォルダに作らない（静的配信される）
- 親 `package.json` が `type: module` なので、ゲームフォルダに `package.json`（`"type": "commonjs"`, `"private": true`, 依存ゼロ）を置く。これで `js/`・`test/`・`Tools/` の `require` が動く
- git はゲームフォルダ単体で `git init`（親は git 管理外）。`.gitignore` に `Logs/` と `node_modules/`
- `.claude/settings.json` はリモートツールからは書けない。`SETTINGS_PUT_IN_.claude_folder.json` の名前で置き、人に `.claude\settings.json` へ移動してもらう。deny に `git push`・`rm -rf`・`npm install`・`npx`・`node server.js`・`node ../../server.js`・`Edit(../**)`・`Write(../**)`

### 構成（ブラフと同じ）
- `js/engine.js`：UMD の純粋ロジック（`createGame(players, rand)`, `apply(game, from, action, data, now)`）。乱数は `rand` だけ、`Math.random` 禁止。`game.state` は公開情報、`game.hands` は非公開
- `test/*.test.js`：`node --test test/`（依存ゼロ）
- `index.html`：SDK を使う画面。自動化用に `window.__xxx = { step(), phase() }` をホスト側で公開し、`step()` は今の手番（ダミー含む）の合法手を 1 つ進める
- `RULES.md`：ルールの正（人も読む、ですます調）。曖昧なら決めて RULES.md と DECISIONS.md の両方を直す

### Tools/（Git Bash。許可リストはこの 4 つ＋ node/git/ls/cat 系）
- `run_tests.sh`：`node --test test/`
- `run_server.sh`：`PORT=$((20000+RANDOM%10000)) node ../../server.js &` で **別インスタンス** を起動、`Logs/port.txt`・`Logs/server.pid` に記録、`/health` を待つ。`stop` で止める。8789 なら拒否。同じ games/ を読むだけなので本番に影響しない
- `check_browser.sh` → `browser_check.js`：Playwright を `../../../yein-dev/node_modules` → `../../node_modules` → `npm root -g` の順に探し、無ければ `SKIP`（exit 0）。375px/320px で開いて横スクロール・console エラー・pageerror を集め、`page.on("dialog", d => d.dismiss())`（モックの `yein.end()` は console に出すだけ。ほかの alert に備えて残す）、`__xxx.step()` で result まで進め、`Logs/shot_*.png` を残す
- `sim.sh` → `sim.js`：エンジンだけで 2〜最大人数 × N 回ランダム自動対戦。例外・無限ループは即失敗。平均手番・終了条件の内訳をバランス確認に使う

### 完成したらループを止める（トークンの無駄を防ぐ）
- CLAUDE.md：「NEXT_SESSION.md の全項目が終わってコミットしたら `Docs/SESSION_DONE.txt`（日時＋一言）を作る。終わっていないのに作らない。既にあって新しい指示が無ければ何もせず『完了済み』とだけ出力して終わる」
- NEXT_SESSION.md の「最後に」の末尾にも「`Docs/SESSION_DONE.txt` を作る → ループが止まる」を書く
- overnight.ps1 に 2 か所足す（ASCII のみ）：
  ```powershell
  # startup: move an old marker aside so a new run is not stopped by it
  if (Test-Path Docs\SESSION_DONE.txt) {
      Move-Item -Force Docs\SESSION_DONE.txt ("Logs\SESSION_DONE_{0:yyyyMMdd_HHmmss}.txt" -f (Get-Date))
  }
  # after a call ends (right after Save-CallLog "done"):
  if (Test-Path Docs\SESSION_DONE.txt) { $finished = $true; $lastNote = "(all items done - SESSION_DONE.txt found)" }
  ```
  `finally` では `Logs/server.pid` の開発サーバーだけ止める（port.txt が 8789 なら触らない）。`-Hours` の時間切れは保険として残す

### NEXT_SESSION の典型（9 項目）
1. M0 基盤（git init、Tools 動作確認、ポートが 8789 でないことをログで確認、Docs 一式）
2. データ（カード・お題など） 3. エンジン＋テスト 4. sim でバランス（数値は暫定、DECISIONS に理由） 5. 画面（待機・プレイ・結果、`__xxx.step()`） 6. ブラウザ確認 7. 再接続と切断（`connected:false` の手番は `turnEndAt` で自動パス） 8. 文言・演出・音 9. 最後に（rule.html を RULES.md から作る・全テスト・sim・PROGRESS 先頭に「人が確認すること」・SESSION_DONE.txt）

### 人に伝える「寝る前の 3 つ」
設定ファイルを `.claude\settings.json` へ移動／PC のスリープを切る／ゲームフォルダで `powershell -ExecutionPolicy Bypass -File .\overnight.ps1 -Hours 8`。朝は `Docs\PROGRESS.md` の先頭と `Docs\QUESTIONS.md`、`enabled: false` を外すのは人

## 共通の素材（トランプ・サイコロ・チップ）: `/yein-assets.js`
トランプ・サイコロ・チップの絵は、自分で描かずに、共通の素材を使えます。`/yein-sdk.js` と同じ場所にあります（本番にも Hub にもある）。画像のファイルは要りません。

```html
<script src="/yein-sdk.js"></script>
<script src="/yein-assets.js"></script>
```

```js
box.innerHTML = YeinAssets.cardBox("sA");            // 幅を決めた要素の中に入れる。幅に合わせて、ふつうの絵と「小さく出す用」が切りかわる
YeinAssets.cardHTML("h10")                           // <img class="ya-card">（文字列）。大きさは CSS で決める（縦横の比は 5:7）
YeinAssets.cardHTML("h10", { small: true })          // 小さく出す用（数とマークが大きく、左に寄っている。重ねた手札向け）
YeinAssets.cardHTML(null, { back: "navy" })          // 裏（pink / navy / green）
YeinAssets.cardHTML("sA", { label: "1" })            // 数の文字だけ変える（A を 1 と書くゲーム用）
YeinAssets.dieHTML(3)   YeinAssets.chipHTML(100)     // サイコロ・チップ（1 5 10 50 100 500 1000 5000）
YeinAssets.code("♥", 10)                             // → "h10"（マークは s h d c か ♠♥♦♣、数は "A"〜"K" か 1〜13）
```

- カードの名前は `"sA"`（スペードのA）`"h10"` `"dK"` `"cJ"`、ジョーカーは `"joker-red"` `"joker-black"`。
- 読めなかったとき（古い環境など）に備えるなら、`if (window.YeinAssets) { … } else { 自分の描き方 }` と書く。
- 本番のゲーム（バカラ・ブラックジャック・UPDOWN・大富豪・ブラフ・インディアンポーカー・テキサスホールデム・チンチロ・ヨット・ルーレット・プリンコ・スロット）は、これで描いている。
