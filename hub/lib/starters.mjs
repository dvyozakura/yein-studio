// エンジンの見本（スクリプトつき）。yein にあるゲームを、エンジンで短く作り直したもの。
// どれも scripts/game.js の JavaScript で動く。画面と値は project.yein.json、動きは game.js。
// ・ハイ&ロー: yoin を場に出して、当てた人で分ける（game.yoin）
// ・王様ゲーム: ひとりずつに、ちがう文字をこっそり配る
// ・エイトルール: 番を回す・脱落・ホストだけが持つ値（game.secret）
// ・ブラフ: 手札・伏せて出す・指摘

const host = (extra) => ({ show: { who: "host", ...(extra || {}) } });

// ------------------------------------------------------------ ハイ&ロー
const hilo = {
  project: {
    vars: [
      { id: "v1", name: "場", scope: "shared", type: "cards", init: [] },
      { id: "v2", name: "結果", scope: "shared", type: "text", init: "" },
      { id: "v3", name: "回", scope: "shared", type: "number", init: 0 },
      { id: "v4", name: "賭け", scope: "player", type: "number", init: 0, open: true },
      { id: "v5", name: "予想", scope: "player", type: "text", init: "" },
      { id: "v6", name: "もうけ", scope: "player", type: "number", init: 0, open: true },
      { id: "v7", name: "結果文", scope: "player", type: "text", init: "" },
    ],
    screens: [
      { id: "s1", name: "賭ける", parts: [
        { id: "p1", type: "text", kind: "small", text: "{{ICON}} {{NAME}}　第{回}回", w: "half" },
        { id: "p2", type: "text", kind: "small", text: "持っている yoin: {自分のyoin}　場: {場のyoin}", align: "right", w: "half" },
        { id: "p3", type: "pile", name: "場のカード", value: "場", face: "top", count: false },
        { id: "p4", type: "text", kind: "center", text: "次のカードは、これより高い？ 低い？" },
        { id: "p5", type: "text", kind: "small", text: "① 賭ける yoin を選ぶ（0 でも遊べます）", show: { who: "notAnswered", part: "p6" } },
        { id: "p6", type: "choices", name: "賭け", options: "0\n10\n50\n100", columns: 2, once: true },
        { id: "p7", type: "text", kind: "small", text: "② 高いか低いかを選ぶ", show: { who: "answered", part: "p6" } },
        { id: "p8", type: "choices", name: "予想", options: "高い\n低い", columns: 2, once: true, show: { who: "answered", part: "p6" } },
        { id: "p9", type: "players", value: "賭け", unit: " yoin", mark: "answered", part: "p8" },
        { id: "p10", type: "spacer" },
        { id: "p11", type: "button", name: "しめきる", label: "しめきって、めくる", kind: "ghost", ...host() },
      ] },
      { id: "s2", name: "結果", parts: [
        { id: "p12", type: "pile", name: "めくったカード", value: "場", face: "all", count: false },
        { id: "p13", type: "text", kind: "title", text: "{結果}", align: "center" },
        { id: "p14", type: "text", kind: "center", text: "{結果文}" },
        { id: "p15", type: "ranking", value: "もうけ", unit: " yoin" },
        { id: "p16", type: "spacer" },
        { id: "p17", type: "button", name: "次へ", label: "次の回へ", w: "half", ...host() },
        { id: "p18", type: "button", name: "終わる", label: "ロビーに戻る", kind: "ghost", w: "half", ...host() },
      ] },
    ],
    start: "s1",
    rules: [],
  },
  files: { "scripts/game.js": `// ハイ&ロー: みんなで yoin を場に出して、当てた人で分ける。
// ・山札は game.secret に入れる（ホストの画面だけが持つ。次のカードをのぞけない）。
// ・yoin を増やせるのは「場に出た分」まで。当てた人が、出した額に合わせて分ける。
// ・登録していない人や、yoin が足りない人は、0 で遊ぶ。

let waits = []; // yoin を出す返事を待っているもの
let busy = false;

function newRound(game) {
  let deck = game.secret.get("山札") || [];
  if (deck.length < 6) deck = game.shuffle(game.newDeck(0));
  const first = deck.pop();
  game.secret.set("山札", deck);
  game.set("場", [first]);
  game.add("回", 1);
  game.clearAnswers();
  for (const p of game.players()) {
    game.of(p).set("賭け", 0);
    game.of(p).set("予想", "");
    game.of(p).set("結果文", "");
  }
  game.show("賭ける");
}

async function reveal(game) {
  if (busy || game.screen() !== "賭ける") return;
  busy = true;
  try {
    await Promise.all(waits); waits = [];
    const deck = game.secret.get("山札");
    const now = game.top("場");
    let next = deck.pop();
    while (deck.length && game.cardValue(next) === game.cardValue(now)) next = deck.pop(); // 同じ数は引き直す
    game.secret.set("山札", deck);
    game.set("場", [now, next]);
    const answer = game.cardValue(next) > game.cardValue(now) ? "高い" : "低い";

    const all = game.players();
    const stake = (p) => game.of(p).get("賭け");
    const hit = (p) => game.of(p).get("予想") === answer;
    const winners = all.filter((p) => hit(p) && stake(p) > 0);
    const winStake = winners.reduce((a, p) => a + stake(p), 0);
    const pot = await game.yoin.pot();
    const pay = {};
    let paid = false;
    if (pot > 0 && winners.length) { // 場の yoin を、当てた人で分ける（出した額に合わせて。あまりは最初の人へ）
      let rest = pot;
      for (const p of winners) { const n = Math.floor((pot * stake(p)) / winStake); pay[p.id] = n; rest -= n; }
      pay[winners[0].id] += rest;
      const r = await game.yoin.payout(pay);
      paid = !!(r && r.ok !== false);
    }
    if (pot > 0 && !paid) await game.yoin.refund(); // 当てた人がいないときは、出した人に返す
    for (const p of all) {
      const net = paid ? (pay[p.id] || 0) - stake(p) : 0;
      game.of(p).add("もうけ", net);
      const mark = game.of(p).get("予想") === "" ? "選びませんでした" : hit(p) ? "当たり！" : "はずれ…";
      game.of(p).set("結果文", mark + (stake(p) > 0 ? "　" + (net > 0 ? "+" : "") + net + " yoin" + (paid ? "" : "（返しました）") : ""));
    }
    game.set("結果", "「" + answer + "」でした");
    game.show("結果");
  } finally { busy = false; }
}

export default {
  onStart(game) { newRound(game); },

  async onChoose(game, e) {
    if (e.part.name === "賭け") game.of(e.player).set("賭け", Number(e.value) || 0);
    if (e.part.name === "予想") {
      game.of(e.player).set("予想", e.value);
      const n = game.of(e.player).get("賭け");
      if (n > 0) {
        const wait = game.yoin.stake(e.player, n).then((r) => {
          if (r.ok) return;
          game.of(e.player).set("賭け", 0);
          game.tell(e.player, "yoin を出せませんでした。この回は 0 で遊びます");
        });
        waits.push(wait);
        await wait;
      }
    }
  },

  onAllAnswered(game, e) { if (e.part.name === "予想") return reveal(game); },

  async onPress(game, e) {
    if (e.part.name === "しめきる") return reveal(game);
    if (e.part.name === "次へ") newRound(game);
    if (e.part.name === "終わる") {
      await game.yoin.refund(); // 場に残っている分は返す
      game.end({ by: "もうけ", order: "desc", title: "ハイ&ロー 結果" });
    }
  },
};
` },
  rule: { lead: "めくったカードを見て、次のカードが高いか低いかを当てます。みんなで yoin を場に出して、当てた人で分けます。", blocks: [
    { t: "heading", text: "勝ち負け" }, { t: "win", text: "当てた人が、**場に出た yoin** を分け合います。たくさん出した人ほど、たくさんもらえます。" },
    { t: "heading", text: "遊び方" }, { t: "steps", items: [
      { title: "賭ける yoin を選ぶ", text: "0・10・50・100 から選びます。0 でも遊べます。" },
      { title: "高いか低いかを選ぶ", text: "次にめくるカードが、いまのカードより高いか低いかを選びます。" },
      { title: "めくる", text: "全員が選ぶと、次のカードがめくられます。同じ数のカードは出ません。" },
    ] },
    { t: "heading", text: "細かいルール" }, { t: "faq", items: [
      { q: "当てた人がいないときは？", a: "場の yoin は、出した人にそのまま返ります。" },
      { q: "アカウント登録していない人は？", a: "yoin を出せないので、0 で遊びます。" },
    ] },
  ] },
};

// ------------------------------------------------------------ 王様ゲーム
const king = {
  project: {
    vars: [
      { id: "v1", name: "王様", scope: "shared", type: "text", init: "" },
      { id: "v2", name: "命令", scope: "shared", type: "text", init: "" },
      { id: "v3", name: "公開", scope: "shared", type: "text", init: "" },
      { id: "v4", name: "回", scope: "shared", type: "number", init: 0 },
      { id: "v5", name: "くじ", scope: "player", type: "text", init: "" },
      { id: "v6", name: "王様の回数", scope: "player", type: "number", init: 0, open: true },
    ],
    screens: [
      { id: "s1", name: "くじ", parts: [
        { id: "p1", type: "text", kind: "title", text: "{{ICON}} {{NAME}}" },
        { id: "p2", type: "text", kind: "body", text: "くじで王様と番号が決まります。王様は「2番と3番が○○する」と、番号で命令します。" },
        { id: "p3", type: "players" },
        { id: "p4", type: "spacer" },
        { id: "p5", type: "text", kind: "small", text: "ホストが始めるのを待っています", align: "center", show: { who: "notHost" } },
        { id: "p6", type: "button", name: "くじを引く", label: "くじを引く", ...host() },
      ] },
      { id: "s2", name: "命令", parts: [
        { id: "p7", type: "text", kind: "small", text: "第{回}回" },
        { id: "p8", type: "text", kind: "title", text: "王様は {王様} さん" },
        { id: "p9", type: "text", kind: "box", text: "あなたのくじ: {くじ}（ひみつ）" },
        { id: "p10", type: "text", kind: "center", text: "番号で命令を書いてください（例: 1番と2番が、ものまねをする）", show: { who: "all", if: { name: "くじ", op: "=", value: "王様" } } },
        { id: "p11", type: "input", name: "命令を書く", kind: "text", placeholder: "40文字まで", label: "命令する", once: true, show: { who: "all", if: { name: "くじ", op: "=", value: "王様" } } },
        { id: "p12", type: "text", kind: "center", text: "王様の命令を待っています…", show: { who: "all", if: { name: "くじ", op: "≠", value: "王様" } } },
      ] },
      { id: "s3", name: "実行", parts: [
        { id: "p13", type: "text", kind: "small", text: "王様（{王様} さん）の命令" },
        { id: "p14", type: "text", kind: "title", text: "{命令}" },
        { id: "p15", type: "text", kind: "box", text: "あなたのくじ: {くじ}" },
        { id: "p16", type: "text", kind: "body", text: "{公開}" },
        { id: "p17", type: "spacer" },
        { id: "p18", type: "button", name: "番号を明かす", label: "だれが何番かを明かす", ...host({ if: { name: "公開", op: "=", value: "" } }) },
        { id: "p19", type: "button", name: "次のくじ", label: "次のくじ", w: "half", ...host() },
        { id: "p20", type: "button", name: "終わる", label: "ロビーに戻る", kind: "ghost", w: "half", ...host() },
      ] },
    ],
    start: "s1",
    rules: [],
  },
  files: { "scripts/game.js": `// 王様ゲーム: ひとりずつに「くじ」をこっそり配る。
// 「くじ」は、ひとりずつの値（本人の端末にしか送られない）。

function lots(game) {
  const people = game.shuffle(game.players());
  if (people.length < 2) { game.say("2人以上で遊べます"); return; }
  const kingOne = people[0];
  game.set("王様", kingOne.name);
  game.set("命令", "");
  game.set("公開", "");
  game.add("回", 1);
  game.of(kingOne).set("くじ", "王様");
  game.of(kingOne).add("王様の回数", 1);
  people.slice(1).forEach((p, i) => game.of(p).set("くじ", (i + 1) + "番"));
  game.clearAnswers();
  game.show("命令");
}

export default {
  onPress(game, e) {
    if (e.part.name === "くじを引く" || e.part.name === "次のくじ") lots(game);
    if (e.part.name === "番号を明かす") {
      const lines = game.players()
        .map((p) => ({ name: p.name, lot: game.of(p).get("くじ") }))
        .filter((x) => x.lot && x.lot !== "王様")
        .sort((a, b) => parseInt(a.lot) - parseInt(b.lot))
        .map((x) => x.lot + " … " + x.name + " さん");
      game.set("公開", lines.join("\\n"));
    }
    if (e.part.name === "終わる") game.end({ by: "王様の回数", order: "desc", title: "王様ゲーム おしまい" });
  },

  onInput(game, e) {
    if (e.part.name !== "命令を書く") return;
    if (game.of(e.player).get("くじ") !== "王様") return; // 王様だけが命令できる
    game.set("命令", String(e.value).slice(0, 40));
    game.show("実行");
  },
};
` },
  rule: { lead: "くじで王様と番号が決まります。王様は「2番と3番が○○する」と番号で命令。だれが何番かは、命令のあとで明かします。", blocks: [
    { t: "heading", text: "勝ち負け" }, { t: "win", text: "勝ち負けはありません。**盛り上がった人の勝ち**です。" },
    { t: "heading", text: "遊び方" }, { t: "steps", items: [
      { title: "くじを引く", text: "ホストが「くじを引く」を押すと、1人が王様、ほかの人に番号が配られます。番号はひみつです。" },
      { title: "王様が命令する", text: "王様は、番号で命令を書きます（40文字まで）。" },
      { title: "番号を明かす", text: "ホストが「だれが何番かを明かす」を押すと、全員の番号が出ます。命令を実行しましょう。" },
    ] },
    { t: "heading", text: "コツ" }, { t: "tips", items: ["命令は、みんなが笑って終われるものにしましょう。", "いやな命令は断ってOK、と最初に決めておくと安心です。"] },
  ] },
};

// ------------------------------------------------------------ エイトルール
const eight = {
  project: {
    vars: [
      { id: "v1", name: "番号", scope: "shared", type: "number", init: 1 },
      { id: "v2", name: "周", scope: "shared", type: "number", init: 1 },
      { id: "v3", name: "正解", scope: "shared", type: "text", init: "" },
      { id: "v4", name: "めくった", scope: "shared", type: "bool", init: false },
      { id: "v5", name: "星", scope: "shared", type: "text", init: "ルールはまだありません" },
      { id: "v6", name: "お知らせ", scope: "shared", type: "text", init: "" },
      { id: "v7", name: "点", scope: "player", type: "number", init: 0, open: true },
      { id: "v8", name: "脱落", scope: "player", type: "bool", init: false },
    ],
    screens: [
      { id: "s1", name: "あそぶ", parts: [
        { id: "p1", type: "text", kind: "small", text: "{{ICON}} {{NAME}}　{周}周目", w: "half" },
        { id: "p2", type: "text", kind: "small", text: "{星}", align: "right", w: "half" },
        { id: "p3", type: "text", kind: "big", text: "{番号}" },
        { id: "p4", type: "text", kind: "center", text: "{番の人} さんの番" },
        { id: "p5", type: "text", kind: "small", text: "声に出して言ってから「めくる」を押します", align: "center", show: { who: "turn", if: { name: "めくった", op: "=", value: "いいえ" } } },
        { id: "p6", type: "button", name: "めくる", label: "めくる", show: { who: "turn", if: { name: "めくった", op: "=", value: "いいえ" } } },
        { id: "p7", type: "text", kind: "box", text: "正解: {正解}", show: { who: "all", if: { name: "めくった", op: "=", value: "はい" } } },
        { id: "p8", type: "button", name: "セーフ", label: "セーフ", w: "half", show: { who: "turn", if: { name: "めくった", op: "=", value: "はい" } } },
        { id: "p9", type: "button", name: "まちがえた", label: "まちがえた", kind: "ghost", w: "half", show: { who: "turn", if: { name: "めくった", op: "=", value: "はい" } } },
        { id: "p10", type: "text", kind: "small", text: "あなたは脱落しました。見ていてください", align: "center", show: { who: "all", if: { name: "脱落", op: "=", value: "はい" } } },
        { id: "p11", type: "spacer" },
        { id: "p12", type: "players", value: "点", unit: "回" },
      ] },
      { id: "s2", name: "ルール", parts: [
        { id: "p13", type: "text", kind: "small", text: "{周}周目が終わりました" },
        { id: "p14", type: "text", kind: "title", text: "新しいルール" },
        { id: "p15", type: "text", kind: "box", text: "{お知らせ}" },
        { id: "p16", type: "text", kind: "small", text: "このルールが見えるのは、いまだけです。覚えてください。" },
        { id: "p17", type: "spacer" },
        { id: "p18", type: "button", name: "つぎの周へ", label: "覚えた！ つぎの周へ（だれでも押せます）" },
      ] },
    ],
    start: "s1",
    rules: [],
  },
  files: { "scripts/game.js": `// エイトルール: 順番に 1〜8 を言う。1周ごとに、どこかの番号の「言うこと」が変わる。
// どの番号にどのルールが付いたかは game.secret に入れる（みんなの端末には送らない）。

// seq = 回ってくるたびに、順番に進むもの / say = いつも同じもの / next = 次の人の名前
const RULES = [
  { name: "素数を小さい順に", seq: ["2", "3", "5", "7", "11", "13", "17", "19", "23", "29", "31", "37"] },
  { name: "干支を順番に", seq: ["ね", "うし", "とら", "う", "たつ", "み", "うま", "ひつじ", "さる", "とり", "いぬ", "い"] },
  { name: "曜日を月曜から", seq: ["月曜", "火曜", "水曜", "木曜", "金曜", "土曜", "日曜"] },
  { name: "ドレミを順番に", seq: ["ド", "レ", "ミ", "ファ", "ソ", "ラ", "シ"] },
  { name: "7の段を順番に", seq: ["7", "14", "21", "28", "35", "42", "49", "56", "63"] },
  { name: "「エイト！」と叫ぶ", say: "エイト！" },
  { name: "何も言わずに手をたたく", say: "（手をたたく）" },
  { name: "次の人の名前を言う", next: true },
  { name: "英語で言う", english: true },
  { name: "2倍の数を言う", double: true },
];
const ENGLISH = ["one", "two", "three", "four", "five", "six", "seven", "eight"];

const alive = (game) => game.players().filter((p) => !game.of(p).get("脱落"));
// 番を、脱落していない次の人へ
function nextAlive(game) {
  for (let i = 0; i < 20; i++) { game.nextTurn(); if (!game.of(game.turn()).get("脱落")) return; }
}
function nextName(game) {
  const list = alive(game), i = list.findIndex((p) => p.id === game.turn());
  return list.length ? list[(i + 1) % list.length].name : "";
}
// いまの番号で、言うべきこと
function answer(game) {
  const n = game.get("番号"), rules = game.secret.get("ルール") || {}, r = rules[n];
  if (!r) return String(n);
  const def = RULES[r.i];
  let text;
  if (def.seq) { text = def.seq[r.at % def.seq.length]; r.at++; game.secret.set("ルール", rules); } // 回ってくるたびに進む
  else if (def.next) text = nextName(game) + " さん";
  else if (def.english) text = ENGLISH[n - 1];
  else if (def.double) text = String(n * 2);
  else text = def.say;
  return text + "　（" + def.name + "）";
}
function finish(game, title) { game.end({ by: "点", order: "desc", title }); }

function advance(game) {
  const left = alive(game);
  if (left.length === 0 || (left.length === 1 && game.players().length > 1)) return finish(game, left.length ? left[0].name + " さんの勝ち！" : "全員脱落…");
  game.set("めくった", false);
  game.set("正解", "");
  if (game.get("番号") < 8) { game.add("番号", 1); nextAlive(game); return; }
  // 8 まで来た: 新しいルールを足す
  const rules = game.secret.get("ルール") || {};
  const free = [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => !rules[n]);
  if (!free.length) return finish(game, "8個のルールを生き残った！");
  const used = Object.values(rules).map((r) => r.i);
  const n = game.pick(free), i = game.pick(RULES.map((_, k) => k).filter((k) => !used.includes(k)));
  rules[n] = { i, at: 0 };
  game.secret.set("ルール", rules);
  game.set("星", "★ ルールのある番号: " + Object.keys(rules).join("・"));
  game.set("お知らせ", n + " 番は「" + RULES[i].name + "」");
  if (game.of(game.turn()).get("脱落")) nextAlive(game); // 8 を言った人が、次の「1」番
  game.show("ルール");
}

export default {
  onStart(game) {
    game.secret.set("ルール", {});
    game.setTurn(game.players()[0]);
  },

  onPress(game, e) {
    const name = e.part.name;
    if (name === "つぎの周へ") {
      game.set("番号", 1);
      game.add("周", 1);
      game.show("あそぶ");
      return;
    }
    if (e.player !== game.turn()) return; // 番の人だけ
    if (name === "めくる" && !game.get("めくった")) {
      game.set("正解", answer(game));
      game.set("めくった", true);
    }
    if (name === "セーフ" && game.get("めくった")) { game.of(e.player).add("点", 1); advance(game); }
    if (name === "まちがえた" && game.get("めくった")) { game.of(e.player).set("脱落", true); advance(game); }
  },
};
` },
  rule: { lead: "順番に1から8まで言うだけ。でも1周するたびに、どこかの番号で「言うこと」が変わっていきます。ルールが見えるのは、決まったときの一度だけ。", blocks: [
    { t: "heading", text: "勝ち負け" }, { t: "win", text: "**最後のひとり**になったら勝ち。ルールが8個そろった周を終えたら、**残った全員の勝ち**です。" },
    { t: "heading", text: "遊び方" }, { t: "steps", items: [
      { title: "1〜8を順番に言う", text: "自分の番では、先に声に出して言ってから「めくる」を押します。" },
      { title: "合っていたか申告する", text: "正解が出ます。合っていれば「セーフ」、まちがえたら「まちがえた」を押して脱落です。" },
      { title: "8まで行くとルールが増える", text: "どこかの番号に新しいルールが付きます（例: 3番は「素数を小さい順に」）。見えるのは一度だけです。" },
    ] },
    { t: "heading", text: "コツ" }, { t: "tips", items: ["順番もののルールは「いまどこまで進んだか」を覚えておきましょう。", "引っかけのルールは、とっさに数字を言ってしまいがちです。"] },
  ] },
};

// ------------------------------------------------------------ ブラフ
const bluff = {
  project: {
    vars: [
      { id: "v1", name: "場", scope: "shared", type: "cards", init: [] },
      { id: "v2", name: "宣言", scope: "shared", type: "text", init: "—" },
      { id: "v3", name: "出した人", scope: "shared", type: "text", init: "" },
      { id: "v4", name: "お知らせ", scope: "shared", type: "text", init: "" },
      { id: "v5", name: "最大", scope: "shared", type: "number", init: 4 },
      { id: "v6", name: "手札", scope: "player", type: "cards", init: [], open: "count" },
      { id: "v7", name: "脱落", scope: "player", type: "bool", init: false },
      { id: "v8", name: "順位点", scope: "player", type: "number", init: 0 },
    ],
    screens: [
      { id: "s1", name: "あそぶ", parts: [
        { id: "p1", type: "text", kind: "small", text: "{お知らせ}" },
        { id: "p2", type: "pile", name: "場のカード", value: "場", face: "back", back: "navy", count: true, w: "half" },
        { id: "p3", type: "text", kind: "big", text: "{宣言}", w: "half" },
        { id: "p4", type: "text", kind: "center", text: "{番の人} さんの番" },
        { id: "p5", type: "input", name: "数を宣言", kind: "number", placeholder: "宣言する数（1〜{最大}）", label: "宣言", once: false, show: { who: "turn", if: { name: "宣言", op: "=", value: "—" } } },
        { id: "p6", type: "text", kind: "small", text: "カードを1枚選んで、伏せて出します（宣言とちがう数でもOK）", align: "center", show: { who: "turn", if: { name: "宣言", op: "≠", value: "—" } } },
        { id: "p7", type: "hand", name: "自分の手札", value: "手札", pick: true },
        { id: "p8", type: "button", name: "パス", label: "パス", kind: "ghost", w: "half", show: { who: "turn", if: { name: "宣言", op: "≠", value: "—" } } },
        { id: "p9", type: "button", name: "ブラフ", label: "ブラフ！", w: "half", show: { who: "all", if: { name: "出した人", op: "≠", value: "{自分の名前}" } } },
        { id: "p10", type: "text", kind: "small", text: "あなたは脱落しました。見ていてください", align: "center", show: { who: "all", if: { name: "脱落", op: "=", value: "はい" } } },
        { id: "p11", type: "spacer" },
        { id: "p12", type: "players", value: "手札", unit: "枚" },
      ] },
    ],
    start: "s1",
    rules: [],
  },
  files: { "scripts/game.js": `// ブラフ: 数を宣言して、カードを伏せて出す。うそだと思ったら「ブラフ！」。
// ・伏せたカードの中身は game.secret に入れる（みんなの端末には送らない）。
//   みんなに見える「場」には、枚数ぶんの「?」だけを入れる。
// ・yein の「ブラフ」を短くしたもの（JOKER と CPU はありません）。

const LABEL = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q"];
const MAX = { 2: 4, 3: 5, 4: 7, 5: 9, 6: 11, 7: 12 }; // 人数 → 使う数
const label = (card) => card.slice(1);

const alive = (game) => game.players().filter((p) => !game.of(p).get("脱落"));
function nextAlive(game) {
  for (let i = 0; i < 20; i++) { game.nextTurn(); if (!game.of(game.turn()).get("脱落")) return; }
}
function clearField(game) {
  game.set("場", []);
  game.secret.set("中身", []);
  game.secret.set("最後", null);
  game.secret.set("パス", 0);
  game.set("宣言", "—");
  game.set("出した人", "");
}
let outCount = 0;
function drop(game, p) {
  game.of(p).set("脱落", true);
  game.of(p).set("手札", []);
  game.of(p).set("順位点", ++outCount); // 遅く脱落した人ほど上
}
function win(game, p, why) {
  game.of(p).set("順位点", 100);
  for (const q of alive(game)) if (q.id !== p) game.of(q).set("順位点", 50);
  game.end({ by: "順位点", order: "desc", title: game.name(p) + " さんの勝ち！（" + why + "）" });
}
// 残りが1人なら、その人の勝ち
function lastOne(game) {
  const left = alive(game);
  if (left.length === 1) { win(game, left[0].id, "最後のひとり"); return true; }
  return false;
}

export default {
  onStart(game) {
    outCount = 0;
    const people = game.players();
    const max = MAX[Math.max(2, Math.min(7, people.length))];
    game.set("最大", max);
    let deck = [];
    for (const s of "shdc") for (let i = 0; i < max; i++) deck.push(s + LABEL[i]);
    deck = game.shuffle(deck);
    const each = Math.min(7, Math.floor(deck.length / people.length));
    for (const p of people) game.of(p).set("手札", deck.splice(0, each));
    clearField(game);
    game.secret.set("あがり", null);
    game.set("お知らせ", "数を宣言して、カードを1枚 伏せて出します。うそでもOK");
    game.setTurn(game.pick(people));
  },

  // 数を宣言する（場に数が決まっていないときだけ）
  onInput(game, e) {
    if (e.part.name !== "数を宣言" || e.player !== game.turn() || game.get("宣言") !== "—") return;
    const n = Math.floor(Number(e.value));
    if (!(n >= 1 && n <= game.get("最大"))) return game.tell(e.player, "1〜" + game.get("最大") + " の数を入れてください");
    game.set("宣言", LABEL[n - 1]);
  },

  // カードを伏せて出す
  onCard(game, e) {
    if (e.player !== game.turn()) return;
    if (game.get("宣言") === "—") return game.tell(e.player, "先に、数を宣言してください");
    const waiting = game.secret.get("あがり");
    if (waiting) return win(game, waiting, "手札を出し切った"); // 前の人の最後の1枚は、指摘されなかった
    const hand = game.of(e.player).get("手札");
    hand.splice(hand.indexOf(e.card), 1);
    game.of(e.player).set("手札", hand);
    game.secret.set("中身", [...game.secret.get("中身"), e.card]);
    game.set("場", [...game.get("場"), "?"]);
    game.secret.set("最後", e.player);
    game.secret.set("パス", 0);
    game.set("出した人", game.name(e.player));
    game.set("お知らせ", game.name(e.player) + " さんが「" + game.get("宣言") + "」と言って出しました");
    if (!hand.length) { game.secret.set("あがり", e.player); game.set("お知らせ", game.name(e.player) + " さんの最後の1枚！ 指摘されなければ勝ち"); }
    nextAlive(game);
  },

  onPress(game, e) {
    if (e.part.name === "パス") {
      if (e.player !== game.turn() || game.get("宣言") === "—") return;
      const passes = game.secret.get("パス") + 1, last = game.secret.get("最後");
      game.secret.set("パス", passes);
      if (passes < alive(game).length - (last ? 1 : 0)) return nextAlive(game);
      // 全員がパスした
      const waiting = game.secret.get("あがり");
      if (waiting) return win(game, waiting, "手札を出し切った");
      clearField(game);
      game.set("お知らせ", "全員がパス。場を流します");
      if (last && !game.of(last).get("脱落")) game.setTurn(last); else nextAlive(game);
    }

    if (e.part.name === "ブラフ") {
      const last = game.secret.get("最後"), cards = game.secret.get("中身") || [];
      if (!last || !cards.length || e.player === last || game.of(e.player).get("脱落")) return;
      const top = cards[cards.length - 1], truth = label(top) === game.get("宣言");
      const said = game.name(e.player) + " さん「ブラフ！」 → 出したのは " + game.cardName(top) + "。";
      const waiting = game.secret.get("あがり");
      game.secret.set("あがり", null);
      if (truth) { // 本当だった: 指摘した人が脱落
        drop(game, e.player);
        if (waiting === last) return win(game, last, "手札を出し切った");
        game.set("お知らせ", said + "本当でした。" + game.name(e.player) + " さんが脱落");
      } else { // うそだった: 出した人が脱落
        drop(game, last);
        game.set("お知らせ", said + "うそでした。" + game.name(last) + " さんが脱落");
      }
      if (lastOne(game)) return;
      clearField(game);
      game.setTurn(truth ? last : e.player); // 判定に勝った人から
    }
  },
};
` },
  rule: { lead: "数を宣言して、カードを伏せて出します。出すカードは宣言とちがっていてもかまいません。うそだと思ったら「ブラフ！」。", blocks: [
    { t: "heading", text: "勝ち負け" }, { t: "win", text: "**手札を出し切る**か、**最後のひとり**になったら勝ちです。" },
    { t: "heading", text: "遊び方" }, { t: "steps", items: [
      { title: "数を宣言して、1枚出す", text: "場に数が決まっていなければ、好きな数を宣言します。決まっていれば、同じ数として出します。**出すカードは、ちがう数でもOK**です。" },
      { title: "出したくなければ「パス」", text: "全員がパスしたら場を流して、最後に出した人が新しい数を宣言します。" },
      { title: "あやしいと思ったら「ブラフ！」", text: "いちばん上のカードがめくられます。うそなら出した人が、本当なら指摘した人が脱落です。" },
    ] },
    { t: "heading", text: "細かいルール" }, { t: "faq", items: [
      { q: "最後の1枚を出したらすぐ勝ち？", a: "いいえ。指摘されないまま次の人がカードを出すか、全員がパスすると勝ちです。" },
      { q: "使うカードは？", a: "数は各4枚。2人なら 1〜4、3人なら 1〜5、4人なら 1〜7、5人なら 1〜9 を使います。" },
    ] },
  ] },
};

export const SCRIPT_STARTERS = { "engine-hilo": hilo, "engine-king": king, "engine-eight": eight, "engine-bluff": bluff };
