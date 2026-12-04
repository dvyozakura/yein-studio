// 倉庫の通しテスト。にせものの yein（ログインだけ答える）と、一時フォルダ・空いているポートで確かめる。
//   node depot/tests/depot-test.mjs
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http"; import crypto from "node:crypto";
import { startDepot, LIMITS } from "../depot.mjs";
import { zipFiles } from "../../hub/lib/zip.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "yein-depot-test-"));
const gamesDir = path.join(tmp, "games"); fs.mkdirSync(path.join(gamesDir, "old-game"), { recursive: true }); fs.writeFileSync(path.join(gamesDir, "old-game", "game.json"), "{}");
// にせものの yein: ID と同じパスワードなら通す
const seen = [];
const fake = http.createServer((req, res) => { let b = ""; req.on("data", (c) => { b += c; }); req.on("end", () => { let j = {}; try { j = JSON.parse(b || "{}"); } catch {} seen.push({ url: req.url, ip: req.headers["cf-connecting-ip"] || null }); res.setHeader("Content-Type", "application/json"); if (req.url === "/api/account/login") { const ok = j.password === "pw-" + j.loginId; res.end(JSON.stringify(ok ? { ok: true, session: "sess-" + j.loginId, account: { loggedIn: true, loginId: j.loginId } } : { ok: false, error: "IDかパスワードがちがいます" })); } else res.end("{\"ok\":true}"); }); });
await new Promise((r) => fake.listen(0, "127.0.0.1", r));
let clock = Date.now();
const depot = await startDepot({ port: 0, dataDir: path.join(tmp, "data"), yeinUrl: `http://127.0.0.1:${fake.address().port}`, gamesDir, adminLogin: "boss", quiet: true, now: () => clock });
let pass = 0, failN = 0;
const ok = (c, name, extra = "") => { if (c) { pass++; console.log("  ok  " + name); } else { failN++; console.log("  NG  " + name + (extra ? "  → " + extra : "")); } };
const call = async (method, p, { token, body, raw, headers = {} } = {}) => { const r = await fetch(depot.url + p, { method, headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(body ? { "Content-Type": "application/json" } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) }); let j = null; const ct = r.headers.get("content-type") || ""; if (ct.includes("json")) j = await r.json(); return { status: r.status, j, r }; };
const login = async (id) => (await call("POST", "/api/login", { body: { loginId: id, password: "pw-" + id } })).j.token;
const game = (name, extra = {}) => ({ "game.json": JSON.stringify({ name, description: "説明", icon: "🎲", minPlayers: 2, maxPlayers: 4, author: { name: "a", id: "a" } }), "index.html": '<script src="/yein-sdk.js"></script>', "rule.html": '<link rel="stylesheet" href="/rule-base.css"><header class="rh"></header><main class="rule"><div class="hero"></div><a class="play"></a></main>', ...extra });
const zipOf = (files) => zipFiles(Object.entries(files).map(([name, data]) => ({ name, data: Buffer.from(data) })));
async function upload(token, gameId, version, zip, { chunk = 100, note = "" } = {}) {
  const s = await call("POST", "/api/uploads", { token, body: { gameId, version, note, bytes: zip.length, sha256: crypto.createHash("sha256").update(zip).digest("hex") } });
  if (!s.j.ok) return s;
  let n = 0; for (let at = 0; at < zip.length; at += chunk) { const r = await call("PUT", `/api/uploads/${s.j.uploadId}/chunks?n=${n++}`, { token, raw: zip.subarray(at, at + chunk) }); if (!r.j.ok) return r; }
  return call("POST", `/api/uploads/${s.j.uploadId}/finish`, { token });
}

try {
  console.log("1. 入口とログイン");
  let r = await call("GET", "/"); ok(r.status === 200 && (r.r.headers.get("content-security-policy") || "").includes("default-src 'none'"), "入口のページが返る（CSP つき）");
  r = await call("GET", "/api/info"); ok(r.j.depot === true, "倉庫の情報が返る");
  r = await call("GET", "/api/me"); ok(r.status === 401, "ログインなしでは使えない");
  r = await call("POST", "/api/login", { body: { loginId: "alice", password: "wrong" } }); ok(r.status === 401 && !r.j.token, "パスワードがちがうと入れない");
  r = await call("POST", "/api/login", { body: { loginId: "ali ce<", password: "x" } }); ok(r.status === 401, "おかしな ID は、yein に聞く前に断る");
  r = await call("POST", "/api/login", { body: { loginId: "alice", password: "pw-alice" }, headers: { "CF-Connecting-IP": "203.0.113.9" } });
  const alice = r.j.token; ok(r.j.ok && alice && r.j.user.loginId === "alice" && r.j.user.admin === false, "yein の ID とパスワードでログインできる");
  ok(seen.some((x) => x.url === "/api/account/login" && x.ip === "203.0.113.9"), "本番 yein に、元の人の IP を伝える（回数制限が効くように）");
  ok(!JSON.stringify(depot._db()).includes("pw-alice") && !fs.readFileSync(path.join(tmp, "data", "depot.json"), "utf8").includes(alice), "パスワードも合言葉も、そのままでは残さない");
  const bob = await login("bob"), boss = await login("boss");
  r = await call("GET", "/api/me", { token: boss }); ok(r.j.user.admin === true, "ADMIN_LOGIN の人は管理者");
  r = await call("GET", "/api/me", { token: "x".repeat(40) }); ok(r.status === 401, "でたらめな合言葉は通らない");

  console.log("2. 投稿（小分け）");
  const z1 = zipOf(game("アリスのゲーム"));
  r = await upload(alice, "alice-game", "1.0.0", z1, { note: "はじめて" });
  ok(r.j.ok && r.j.published === false && r.j.submission.status === "pending" && r.j.submission.name === "アリスのゲーム" && r.j.submission.files === 3, "小分けで送って、審査待ちになる", JSON.stringify(r.j));
  const sub1 = r.j.submission.id;
  ok(fs.existsSync(path.join(tmp, "data", "pending", sub1 + ".zip")) && fs.readdirSync(path.join(tmp, "data", "pending")).length === 1 && !fs.existsSync(path.join(gamesDir, "alice-game")), "預かるのは zip のまま。まだ games には置かない");
  r = await call("GET", "/api/me", { token: alice }); ok(r.j.games[0].id === "alice-game" && r.j.games[0].stage === "review" && r.j.submissions[0].id === sub1, "自分のゲームと投稿が見える");
  r = await upload(bob, "alice-game", "1.0.0", z1); ok(r.status === 403, "ほかの人のゲームの ID では投稿できない");
  r = await upload(bob, "old-game", "1.0.0", z1); ok(r.status === 403, "もう yein にあるゲームの ID は使えない");
  r = await upload(bob, "../evil", "1.0.0", z1); ok(r.status === 400, "おかしな ID は断る");
  r = await upload(bob, "bob-game", "v1", z1); ok(r.status === 400, "番号の形がちがうと断る");
  r = await upload(bob, "bob-game", "1.0.0", zipOf(game("x", { "server.mjs": "export default {}" }))); ok(r.status === 400 && r.j.problems.some((x) => /server\.mjs/.test(x.text)), "server.mjs が入っていたら受け取らない");
  r = await upload(bob, "bob-game", "1.0.0", zipOf(game("x", { "a.exe": "MZ" }))); ok(r.status === 400, "実行ファイルが入っていたら受け取らない");
  r = await upload(bob, "bob-game", "1.0.0", zipOf(game("x", { ".secret": "x" }))); ok(r.status === 400, "点で始まるファイルは受け取らない");
  r = await upload(bob, "bob-game", "1.0.0", Buffer.from("zip ではないもの".repeat(10))); ok(r.status === 400, "zip でないものは受け取らない");
  ok(!depot._db().games["bob-game"], "断った投稿では、ゲームの持ち主は決まらない");
  // 順番ちがい・約束とちがう大きさ
  let s = await call("POST", "/api/uploads", { token: bob, body: { gameId: "bob-game", version: "1.0.0", bytes: z1.length, sha256: crypto.createHash("sha256").update(z1).digest("hex") } });
  r = await call("PUT", `/api/uploads/${s.j.uploadId}/chunks?n=3`, { token: bob, raw: z1.subarray(0, 10) }); ok(r.status === 409 && r.j.next === 0, "順番がちがうと、どこから続けるか教える");
  r = await call("PUT", `/api/uploads/${s.j.uploadId}/chunks?n=0`, { token: alice, raw: z1.subarray(0, 10) }); ok(r.status === 404, "ほかの人の送信には足せない");
  r = await call("POST", `/api/uploads/${s.j.uploadId}/finish`, { token: bob }); ok(r.status === 409, "全部届く前には終われない");
  r = await call("PUT", `/api/uploads/${s.j.uploadId}/chunks?n=0`, { token: bob, raw: Buffer.concat([z1, z1]) }); ok(r.status === 400, "約束より多く送ったら、やり直し");
  s = await call("POST", "/api/uploads", { token: bob, body: { gameId: "bob-game", version: "1.0.0", bytes: z1.length, sha256: "0".repeat(64) } });
  await call("PUT", `/api/uploads/${s.j.uploadId}/chunks?n=0`, { token: bob, raw: z1 }); r = await call("POST", `/api/uploads/${s.j.uploadId}/finish`, { token: bob }); ok(r.status === 400 && /ちがいます/.test(r.j.error), "中身が送ったものとちがえば受け取らない");
  s = await call("POST", "/api/uploads", { token: bob, body: { gameId: "bob-game", version: "1.0.0", bytes: LIMITS.defaultGameBytes + 1, sha256: "0".repeat(64) } }); ok(s.status === 413, "100MB を超えるものは、送る前に断る");
  ok(fs.readdirSync(path.join(tmp, "data", "uploads")).length === 0, "やめた送信の残りは消えている");
  // 出し直すと、前の待ちは消える
  r = await upload(alice, "alice-game", "1.0.1", zipOf(game("アリスのゲーム改")));
  const sub2 = r.j.submission.id;
  ok(r.j.ok && depot._db().submissions.find((x) => x.id === sub1).status === "replaced" && fs.readdirSync(path.join(tmp, "data", "pending")).join() === sub2 + ".zip", "出し直すと、待ちは新しい1つだけになる");

  console.log("3. 審査（管理者）");
  r = await call("GET", "/api/admin/overview", { token: alice }); ok(r.status === 403, "管理者でない人は、審査の画面を使えない");
  r = await call("GET", `/api/admin/submissions/${sub2}/zip`, { token: alice }); ok(r.status === 403, "管理者でない人は、zip を取れない");
  r = await call("GET", "/api/admin/overview", { token: boss }); ok(r.j.pending.length === 1 && r.j.pending[0].id === sub2 && r.j.canPublish === true, "待っている投稿が見える");
  r = await call("GET", `/api/admin/submissions/${sub2}/zip`, { token: boss }); const got = Buffer.from(await r.r.arrayBuffer());
  ok(r.status === 200 && got.length > 100 && crypto.createHash("sha256").update(got).digest("hex") === depot._db().submissions.find((x) => x.id === sub2).sha256, "管理者は zip をダウンロードできる（自分の Hub で遊ぶため）");
  r = await call("POST", `/api/admin/submissions/${sub2}/decide`, { token: alice, body: { action: "publish" } }); ok(r.status === 403, "作者が自分で掲載はできない");
  r = await call("POST", `/api/admin/submissions/${sub2}/decide`, { token: boss, body: { action: "publish", note: "いいね" } });
  ok(r.j.ok && r.j.submission.status === "published" && JSON.parse(fs.readFileSync(path.join(gamesDir, "alice-game", "game.json"), "utf8")).name === "アリスのゲーム改" && fs.existsSync(path.join(gamesDir, "alice-game", "index.html")), "掲載すると、本番の games フォルダに置かれる");
  ok(fs.readdirSync(path.join(tmp, "data", "pending")).length === 0 && fs.readdirSync(gamesDir).sort().join() === "alice-game,old-game", "決まったら zip は消える。games に余分なフォルダも残らない");
  r = await call("POST", `/api/admin/submissions/${sub2}/decide`, { token: boss, body: { action: "reject" } }); ok(r.status === 400, "決まった投稿は、もう変えられない");
  r = await upload(bob, "bob-game", "1.0.0", zipOf(game("ボブのゲーム")));
  r = await call("POST", `/api/admin/submissions/${r.j.submission.id}/decide`, { token: boss, body: { action: "reject", note: "もう少し" } });
  ok(r.j.submission.status === "rejected" && r.j.submission.adminNote === "もう少し" && !fs.existsSync(path.join(gamesDir, "bob-game")), "見送ると、games には置かれない");
  r = await call("GET", "/api/me", { token: bob }); ok(r.j.submissions[0].status === "rejected" && r.j.submissions[0].adminNote === "もう少し", "作者は結果とメモを見られる");
  // 預かっている zip がすりかえられたら、掲載しない
  r = await upload(bob, "bob-game", "1.0.1", zipOf(game("ボブのゲーム2"))); const sub3 = r.j.submission.id;
  fs.writeFileSync(path.join(tmp, "data", "pending", sub3 + ".zip"), zipOf(game("すりかえ", { "server.mjs": "x" })));
  r = await call("POST", `/api/admin/submissions/${sub3}/decide`, { token: boss, body: { action: "publish" } }); ok(r.status === 400 && !fs.existsSync(path.join(gamesDir, "bob-game")), "預かった zip が変わっていたら、掲載しない");
  r = await call("POST", `/api/submissions/${sub3}/withdraw`, { token: alice }); ok(r.status === 404, "ほかの人の投稿は取り下げられない");
  r = await call("POST", `/api/submissions/${sub3}/withdraw`, { token: bob }); ok(r.j.ok && fs.readdirSync(path.join(tmp, "data", "pending")).length === 0, "作者は、待っている投稿を取り下げられる");

  console.log("4. 更新・直接公開・容量");
  r = await upload(alice, "alice-game", "1.1.0", zipOf(game("アリスのゲーム1.1", { "img/a.png": "png" })));
  ok(r.j.published === false, "審査ありのゲームは、更新も審査待ちになる");
  await call("POST", `/api/admin/submissions/${r.j.submission.id}/decide`, { token: boss, body: { action: "publish" } });
  ok(fs.existsSync(path.join(gamesDir, "alice-game", "img", "a.png")), "更新を掲載すると、中身が入れかわる");
  r = await call("POST", "/api/admin/games/alice-game", { token: alice, body: { stage: "direct" } }); ok(r.status === 403, "段階を変えられるのは管理者だけ");
  r = await call("POST", "/api/admin/games/alice-game", { token: boss, body: { stage: "direct", limitMB: 1024, owners: ["alice", "carol"] } });
  ok(r.j.game.stage === "direct" && r.j.game.limitBytes === 1024 * 1048576 && r.j.game.owners.join() === "alice,carol", "管理者が、直接公開・1GB・共同作者を決められる");
  r = await upload(alice, "alice-game", "1.2.0", zipOf(game("アリスのゲーム1.2")));
  ok(r.j.published === true && r.j.submission.direct === true && JSON.parse(fs.readFileSync(path.join(gamesDir, "alice-game", "game.json"), "utf8")).name === "アリスのゲーム1.2" && !fs.existsSync(path.join(gamesDir, "alice-game", "img")), "直接公開: チェックを通ったら、そのまま本番へ（古いファイルは残らない）");
  const carol = await login("carol"); r = await upload(carol, "alice-game", "1.2.1", zipOf(game("共同作者の更新"))); ok(r.j.published === true, "共同作者も更新できる");
  r = await upload(alice, "alice-game", "1.3.0", zipOf(game("x", { "server.mjs": "x" }))); ok(r.status === 400 && JSON.parse(fs.readFileSync(path.join(gamesDir, "alice-game", "game.json"), "utf8")).name === "共同作者の更新", "直接公開でも、チェックで止まれば本番は変わらない");
  r = await upload(alice, "alice-game", "1.3.0", zipOf(game("yoin を使う", { "main.js": "yein.yoin.stake(10);" }))); ok(r.j.ok && r.j.published === false, "yoin を使うゲームは、直接公開でも審査待ちになる");
  r = await call("POST", "/api/admin/games/alice-game/unpublish", { token: boss }); ok(r.j.ok && !fs.existsSync(path.join(gamesDir, "alice-game")) && r.j.game.live === null, "管理者は yein から外せる");
  r = await call("POST", "/api/admin/games/old-game/unpublish", { token: boss }); ok(r.status === 404 && fs.existsSync(path.join(gamesDir, "old-game")), "倉庫から掲載していないゲームは、外せない（まちがって消さない）");
  r = await call("GET", "/api/admin/overview", { token: boss }); ok(r.j.log.some((l) => l.what === "published" && l.who === "boss") && r.j.log.some((l) => l.what === "direct-publish") && r.j.log.some((l) => l.what === "unpublish"), "だれが何をしたかの記録が残る");

  console.log("5. 回数の制限・片づけ");
  let limited = false; for (let i = 0; i < LIMITS.loginPerIpPerMin + 2; i++) { r = await call("POST", "/api/login", { body: { loginId: "x", password: "y" }, headers: { "CF-Connecting-IP": "198.51.100.7" } }); if (r.status === 429) limited = true; } ok(limited, "ログインは、同じ IP から続けてためせない");
  r = await call("POST", "/api/logout", { token: bob }); r = await call("GET", "/api/me", { token: bob }); ok(r.status === 401, "ログアウトすると、合言葉は使えなくなる");
  clock += LIMITS.tokenTtlMs + 1000; r = await call("GET", "/api/me", { token: alice }); ok(r.status === 401, "合言葉は、90日で切れる");
  r = await call("GET", "/%E0%A4%A"); ok(r.status === 400, "おかしなアドレスで落ちない");
  r = await call("POST", "/"); ok(r.status === 405, "入口のページには書きこめない");

  console.log("6. Hub から投稿して、管理者の Hub で審査する");
  clock = Date.now();
  const { startHub } = await import("../../hub/hub.mjs");
  const homeA = path.join(tmp, "home-author"), homeB = path.join(tmp, "home-boss");
  const hubA = await startHub({ home: homeA, port: 0, quiet: true, depotUrl: depot.url }), hubB = await startHub({ home: homeB, port: 0, quiet: true, depotUrl: depot.url });
  const H = { "Content-Type": "application/json", "X-Yein-Hub": "1" };
  const hub = async (h, method, p, body) => (await fetch(h.url + p, { method, headers: method === "GET" ? {} : H, body: body ? JSON.stringify(body) : undefined })).json();
  let j = await hub(hubA, "POST", "/api/projects", { id: "dave-quiz", name: "デイブのクイズ", description: "クイズ", template: "quiz", author: { name: "dave", id: "dave" } });
  j = await hub(hubA, "POST", "/api/projects/dave-quiz/releases", { bump: "patch", note: "最初" }); ok(j.ok && j.release.version === "1.0.0", "作者の Hub でリリースを作る");
  j = await hub(hubA, "POST", "/api/depot/submit", { project: "dave-quiz", version: "1.0.0" }); ok(!j.ok && j.needLogin, "ログインしていないと投稿できない");
  j = await hub(hubA, "POST", "/api/depot/login", { loginId: "dave", password: "nope" }); ok(!j.ok, "Hub からも、パスワードがちがうと入れない");
  j = await hub(hubA, "POST", "/api/depot/login", { loginId: "dave", password: "pw-dave" }); ok(j.ok && j.user.loginId === "dave" && !("token" in j), "Hub から yein のアカウントでログインできる（合言葉は画面に渡さない）");
  const setA = fs.readFileSync(path.join(homeA, ".yein-hub.json"), "utf8"); ok(!setA.includes("pw-dave") && JSON.parse(setA).depot.token.length > 20, "Hub に残るのは合言葉だけ（パスワードは残さない）");
  j = await hub(hubA, "GET", "/api/hub"); ok(j.depot.user.loginId === "dave" && !JSON.stringify(j).includes(JSON.parse(setA).depot.token), "Hub の画面には、合言葉を出さない");
  j = await hub(hubA, "POST", "/api/depot/login", { loginId: "dave", password: "pw-dave", url: "http://evil.example" }); ok(!j.ok, "倉庫の場所を、https でない外の場所には変えられない");
  j = await hub(hubA, "POST", "/api/depot/login", { loginId: "dave", password: "pw-dave", url: depot.url });
  j = await hub(hubA, "POST", "/api/depot/submit", { project: "dave-quiz", version: "9.9.9" }); ok(!j.ok, "無いリリースは投稿できない");
  j = await hub(hubA, "POST", "/api/depot/submit", { project: "dave-quiz", version: "1.0.0" }); ok(j.ok && j.published === false && j.submission.status === "pending" && j.submission.gameId === "dave-quiz", "リリースを投稿できる", JSON.stringify(j));
  const subD = j.submission.id;
  j = await hub(hubA, "GET", "/api/depot"); ok(j.submissions[0].id === subD && j.games[0].id === "dave-quiz", "投稿の様子が Hub で見える");
  j = await hub(hubA, "POST", "/api/depot/admin/overview"); ok(!j.ok, "作者の Hub からは、審査はできない");
  await hub(hubB, "POST", "/api/depot/login", { loginId: "boss", password: "pw-boss" });
  j = await hub(hubB, "POST", "/api/depot/admin/overview"); ok(j.ok && j.pending.some((x) => x.id === subD), "管理者の Hub に、待っている投稿が出る");
  j = await hub(hubB, "POST", "/api/depot/admin/fetch", { id: subD }); ok(j.ok && j.project === "review-dave-quiz" && fs.existsSync(path.join(homeB, "review-dave-quiz", "index.html")), "管理者の Hub にダウンロードして、プロジェクトとして開ける", JSON.stringify(j));
  j = await hub(hubB, "GET", "/api/projects/review-dave-quiz"); ok(j.ok && j.project.name === "デイブのクイズ" && !j.project.files.some((f) => f.path === "project.yein.json"), "ダウンロードしたものは、ふつうのプロジェクトとしてプレビューできる");
  const gr = await fetch(hubB.url + "/games/review-dave-quiz/"); ok((gr.headers.get("content-security-policy") || "").startsWith("sandbox "), "審査するゲームは、囲いの中で動く");
  j = await hub(hubB, "POST", "/api/depot/admin/decide", { id: subD, action: "publish", note: "OK" });
  ok(j.ok && j.submission.status === "published" && fs.existsSync(path.join(gamesDir, "dave-quiz", "index.html")) && !fs.existsSync(path.join(homeB, "review-dave-quiz")), "掲載を押すと本番へ置かれ、試した写しは消える");
  j = await hub(hubA, "GET", "/api/depot"); ok(j.submissions[0].status === "published" && j.submissions[0].adminNote === "OK" && j.games[0].live.version === "1.0.0", "作者の Hub に、結果が出る");
  j = await hub(hubA, "POST", "/api/depot/logout"); j = await hub(hubA, "GET", "/api/depot"); ok(j.user === null, "Hub からログアウトできる");
  await hubA.close(); await hubB.close();
  console.log("yein Hub の受け取り口");
  {
    const { buildDist, collectHubFiles } = await import("../../hub/tools/make-dist.mjs");
    const { unzip } = await import("../../hub/lib/zip.mjs");
    let r = await fetch(depot.url + "/download/yein-hub-win-x64.zip"); ok(r.status === 404, "置く前は「準備中」");
    let page = await (await fetch(depot.url + "/")).text(); ok(page.includes("準備中") && !page.includes("<!--HUB-->"), "入口のページに「準備中」と出る");
    const fakeNode = path.join(tmp, "node.exe"); fs.writeFileSync(fakeNode, "MZ-fake-node");
    const d = buildDist({ nodePath: fakeNode, version: "9.9.9" });
    const names = unzip(d.zip).map((e) => e.name);
    ok(d.withNode && names.includes("yein-hub/node.exe") && names.includes("yein-hub/start-hub.bat") && names.includes("yein-hub/hub/hub.mjs") && names.includes("yein-hub/hub/engine/engine.js") && names.includes("yein-hub/README.txt"), "配る zip に node.exe・起動用 bat・Hub 本体が入る");
    ok(!names.some((x) => x.includes("/tests/") || x.includes("/assets/") || x.includes("/vendor/") || x.includes(".env")) && collectHubFiles().length > 30, "配る zip に、テストや設定は入らない");
    const dl = path.join(tmp, "data", "downloads"); fs.mkdirSync(dl, { recursive: true });
    fs.writeFileSync(path.join(dl, "yein-hub-win-x64.zip"), d.zip); fs.writeFileSync(path.join(dl, "yein-hub.json"), JSON.stringify({ version: "9.9.9", bytes: d.zip.length }));
    r = await fetch(depot.url + "/download/yein-hub-win-x64.zip"); const got = Buffer.from(await r.arrayBuffer());
    ok(r.status === 200 && got.equals(d.zip) && (r.headers.get("content-disposition") || "").includes("attachment"), "置いた zip を受け取れる");
    page = await (await fetch(depot.url + "/")).text(); ok(page.includes("yein Hub 9.9.9 を受け取る") && page.includes('href="/download/yein-hub-win-x64.zip"'), "入口のページに、受け取るリンクが出る");
    const { buildMacDist } = await import("../../hub/tools/make-dist.mjs");
    const mac = buildMacDist({ version: "9.9.9" }); const macEntries = unzip(mac.zip);
    const cmd = macEntries.find((e) => e.name === "yein-hub/start-hub.command");
    ok(cmd && cmd.data.toString("utf8").startsWith("#!/bin/bash") && cmd.data.toString("utf8").includes("SHASUMS256.txt") && !macEntries.some((e) => e.name.endsWith("node.exe")) && macEntries.some((e) => e.name === "yein-hub/hub/hub.mjs"), "Mac 用の zip に、起動用のスクリプトと Hub 本体が入る");
    { const b = mac.zip; let at = b.length - 22; while (b.readUInt32LE(at) !== 0x06054b50) at--; let q = b.readUInt32LE(at + 16), mode = 0; for (let i = 0; i < b.readUInt16LE(at + 10); i++) { const nl = b.readUInt16LE(q + 28), nm = b.subarray(q + 46, q + 46 + nl).toString("utf8"); if (nm === "yein-hub/start-hub.command") mode = (b.readUInt32LE(q + 38) >>> 16) & 0o777; q += 46 + nl + b.readUInt16LE(q + 30) + b.readUInt16LE(q + 32); } ok(mode === 0o755, "起動用のスクリプトに、実行できる印が付く"); }
    fs.writeFileSync(path.join(dl, "yein-hub-mac.zip"), mac.zip);
    r = await fetch(depot.url + "/download/yein-hub-mac.zip"); ok(r.status === 200 && Buffer.from(await r.arrayBuffer()).equals(mac.zip), "Mac 用の zip も受け取れる");
    page = await (await fetch(depot.url + "/")).text(); ok(page.includes('href="/download/yein-hub-mac.zip"'), "入口のページに、Mac 用のリンクも出る");
    r = await fetch(depot.url + "/favicon.svg"); const fav = await r.text();
    ok(r.status === 200 && (r.headers.get("content-type") || "").includes("svg") && fav.startsWith("<svg"), "タブに出る印（favicon）が返る");
    r = await fetch(depot.url + "/favicon.ico"); ok(r.status === 200, "favicon.ico でも返る");
    page = await (await fetch(depot.url + "/")).text(); ok(page.includes("<title>yein開発ポータル</title>") && page.includes('rel="icon"'), "入口のページの名前は「yein開発ポータル」");
    r = await fetch(depot.url + "/download/../depot.json"); ok(r.status === 404, "受け取り口から、ほかのファイルは出さない");
  }
} catch (e) { failN++; console.error("テストの途中で止まりました:", e); }
finally { await depot.close(); await new Promise((r) => fake.close(r)); fs.rmSync(tmp, { recursive: true, force: true }); console.log(`\n${pass} 件 OK / ${failN} 件 NG`); process.exit(failN ? 1 : 0); }
