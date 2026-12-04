#!/usr/bin/env node
// yein Hub の MCP サーバー（AI から Hub を道具として使うための入口）。
//   Claude などの AI アプリが、このファイルを子プロセスとして起動して使う（stdio・1行に1つの JSON-RPC）。
//   node hub/mcp.mjs --home <プロジェクトの置き場>   （--home が無ければ YEIN_HUB_HOME、それも無ければ書類フォルダの yein-projects）
//   Hub の画面を開いていなくても動く。同じ「プロジェクトの置き場」を見るので、作ったものは Hub の一覧にすぐ出る。
// できること: プロジェクトを作る・読む・ファイルを書く・設定を変える・素材を入れる・遊び方ページを書く・チェック・リリース
// できないこと: 投稿（人が Hub の画面で押す）・プロジェクトの外のファイル・server.mjs などの実行ファイル
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { createProjects, TEMPLATES, ID_RE } from "./lib/projects.mjs";
import { createHistory } from "./lib/history.mjs";
import { cleanDoc, defaultDoc, renderRule, BLOCK_TYPES } from "./lib/rule.mjs";
import { ensureAssets } from "./tools/make-assets.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VERSION = "0.2.0";
const WRITABLE = ["html", "js", "css", "json", "txt", "md", "svg"];
const MAX_WRITE = 1024 * 1024, MAX_READ = 512 * 1024;
const PACKS = { cards: "トランプ（52枚・ジョーカー2枚・裏面3色）と cards.js / cards.css", dice: "サイコロ（d1〜d6）", chips: "チップ（1・5・10・50・100・500）" };

const argHome = () => { const i = process.argv.indexOf("--home"); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : null; };
export function createMcp({ home = argHome() || process.env.YEIN_HUB_HOME || path.join(os.homedir(), "Documents", "yein-projects") } = {}) {
  ensureAssets();
  const projects = createProjects({ home });
  const history = createHistory({ projects });
  const backedUp = new Set(); // この起動で、もう写しを取ったプロジェクト
  const need = (id) => { if (!ID_RE.test(String(id || "")) || !projects.exists(id)) throw new Error(`プロジェクト「${id}」が見つかりません。list_projects で確かめてください`); return id; };
  const safeBackup = (id) => { if (backedUp.has(id)) return; backedUp.add(id); try { history.backup(id, { label: "AI が書きかえる前", auto: true, force: false }); } catch {} };
  const fileOf = (id, rel) => {
    rel = String(rel || "").replace(/^\.\//, "");
    if (!rel || rel.length > 200 || rel.includes("\\") || rel.split("/").some((p) => !p || p === "." || p === ".." || p.startsWith(".") || p.includes(":"))) throw new Error("ファイルの場所が正しくありません（プロジェクトの中の、ふつうの名前だけ使えます）");
    const fp = path.join(projects.dirOf(id), ...rel.split("/"));
    return { rel, fp };
  };
  const view = (id) => { const d = projects.detail(id); return { id: d.id, folder: d.dir, settings: { name: d.name, description: d.description, icon: d.icon, minPlayers: d.minPlayers, maxPlayers: d.maxPlayers, minutes: d.minutes, tags: d.tags, author: d.author }, files: d.files.filter((f) => !f.dir).map((f) => ({ path: f.path, bytes: f.size })), totalBytes: d.bytes, limitBytes: d.limitBytes, problems: d.problems, nextRelease: history.nextVersions(id), releases: history.listReleases(id).map((r) => ({ version: r.version, note: r.note, at: new Date(r.at).toISOString() })) }; };
  const S = (props, required = []) => ({ type: "object", properties: props, required, additionalProperties: false });
  const ID = { type: "string", description: "プロジェクトの ID（フォルダ名。英小文字・数字・ハイフン）" };
  const settingsProps = { name: { type: "string", description: "ゲームの名前" }, description: { type: "string", description: "ひとことの説明（ロビーの一覧に出る）" }, icon: { type: "string", description: "アイコンの絵文字 1つ" }, minPlayers: { type: "integer", minimum: 1, maximum: 16 }, maxPlayers: { type: "integer", minimum: 1, maximum: 16 }, minutes: { type: "integer", minimum: 1, maximum: 180, description: "1回の時間（分）" }, tags: { type: "array", items: { type: "string" }, maxItems: 3, description: "タグ（3つまで。get_guide の一覧から選ぶ）" }, author: { type: "object", properties: { name: { type: "string" }, id: { type: "string" } }, description: "作者（名前と yein の ID）" } };

  const tools = [
    { name: "get_guide", description: "yein のゲームの作り方（SDK の使い方・守ること・制限）を読む。ゲームを作る・直す前に、最初に1回読むこと。", inputSchema: S({}), run: () => "【Hub からの注意】投稿するゲームでは server.mjs（専用API・yein.api）は使えません。外のサイトへの通信・外の素材の読み込みもしません。alert / confirm / prompt は使いません。トランプ・サイコロ・チップの絵は add_assets で入れられます。夜間自動開発の説明は、Hub では関係ありません。\n\n" + fs.readFileSync(path.join(HERE, "runtime", "yein-game-guide.md"), "utf8") },
    { name: "list_projects", description: "プロジェクト（ゲーム）の一覧を見る。", inputSchema: S({}), run: () => ({ home, projects: projects.list().map((p) => ({ id: p.id, name: p.name, description: p.description, players: `${p.minPlayers}-${p.maxPlayers}`, updated: new Date(p.mtime).toISOString() })) }) },
    { name: "list_templates", description: "新しいプロジェクトのひな形の一覧を見る。", inputSchema: S({}), run: () => TEMPLATES },
    { name: "create_project", description: "新しいプロジェクトを作る。ひな形から game.json・index.html・rule.html ができる。作ったあと read_file で index.html を読んで、write_file で書きかえる。ひな形が engine- で始まるものは「エンジンのプロジェクト」（部品とルールで作る。get_engine_project / set_engine_project を使う）。", inputSchema: S({ id: ID, ...settingsProps, template: { type: "string", enum: TEMPLATES.map((t) => t.id), description: "ひな形（list_templates で見られる）" } }, ["id", "name"]),
      run: (a) => { const r = projects.create(a); if (!r.ok) throw new Error(r.error); backedUp.add(r.id); return view(r.id); } },
    { name: "get_project", description: "プロジェクトの設定・ファイルの一覧・提出前チェックの結果・リリースを見る。", inputSchema: S({ id: ID }, ["id"]), run: (a) => view(need(a.id)) },
    { name: "update_settings", description: "ゲームの設定（game.json）を変える。渡した項目だけ変わる。game.json を write_file で直接書くより、こちらを使う。", inputSchema: S({ id: ID, ...settingsProps }, ["id"]),
      run: (a) => { need(a.id); safeBackup(a.id); const { id, ...rest } = a; const r = projects.updateGame(id, rest); if (!r.ok) throw new Error(r.error); return view(id).settings; } },
    { name: "read_file", description: "プロジェクトの中の文字のファイル（html・js・css・json など）を読む。", inputSchema: S({ id: ID, path: { type: "string", description: "プロジェクトの中の場所（例: index.html、js/main.js）" } }, ["id", "path"]),
      run: (a) => { need(a.id); const { rel, fp } = fileOf(a.id, a.path); if (!fs.existsSync(fp) || !fs.statSync(fp).isFile()) throw new Error(`${rel} はありません`); const st = fs.statSync(fp); if (st.size > MAX_READ) throw new Error(`${rel} は大きすぎて読めません（${st.size} バイト）`); const buf = fs.readFileSync(fp); if (buf.includes(0)) throw new Error(`${rel} は文字のファイルではありません`); return buf.toString("utf8"); } },
    { name: "write_file", description: "プロジェクトの中に、文字のファイルを書く（新しく作る・丸ごと置きかえる）。書けるのは html・js・css・json・txt・md・svg。最初に書く前に、Hub が自動でバックアップを残す。書いたあと run_checks で確かめること。", inputSchema: S({ id: ID, path: { type: "string" }, content: { type: "string", description: "ファイルの中身の全部" } }, ["id", "path", "content"]),
      run: (a) => {
        need(a.id); const { rel, fp } = fileOf(a.id, a.path);
        const base = rel.split("/").pop(), ext = base.includes(".") ? base.split(".").pop().toLowerCase() : "";
        if (base === "server.mjs" || !WRITABLE.includes(ext)) throw new Error(`この種類のファイルは書けません（.${ext || "拡張子なし"}）。書けるのは ${WRITABLE.join("・")} です`);
        if (/\.yein\.json$/.test(rel)) throw new Error("これは Hub の下書きです。遊び方ページは set_rule_page を使ってください");
        const content = String(a.content ?? "");
        if (Buffer.byteLength(content) > MAX_WRITE) throw new Error("大きすぎます（1MB まで）");
        if (rel === "game.json") { let g; try { g = JSON.parse(content); } catch (e) { throw new Error("game.json の書き方が正しくありません: " + e.message); } if (!g || typeof g !== "object" || !String(g.name || "").trim()) throw new Error("game.json には name が必要です"); }
        const engine = !!projects.getEngine(a.id);
        if (engine && ["index.html", "engine.js", "engine.css"].includes(rel)) throw new Error(`${rel} は Hub のエンジンが作るファイルです。動きは scripts フォルダの .js（例: scripts/game.js）に書き、画面や部品は set_engine_project で変えてください`);
        safeBackup(a.id);
        fs.mkdirSync(path.dirname(fp), { recursive: true });
        projects.writeAtomic(fp, content);
        if (engine && rel.startsWith("scripts/")) projects.rebuildEngine(a.id); // スクリプトを書いたら、ゲームを作り直す
        return { written: rel, bytes: Buffer.byteLength(content), problems: projects.problems(a.id) };
      } },
    { name: "delete_file", description: "プロジェクトの中のファイルを1つ消す（先にバックアップを残す）。game.json は消せない。", inputSchema: S({ id: ID, path: { type: "string" } }, ["id", "path"]),
      run: (a) => { need(a.id); const { rel, fp } = fileOf(a.id, a.path); if (rel === "game.json") throw new Error("game.json は消せません"); if (!fs.existsSync(fp) || !fs.statSync(fp).isFile()) throw new Error(`${rel} はありません`); safeBackup(a.id); fs.rmSync(fp); return { deleted: rel }; } },
    { name: "run_checks", description: "提出前チェックをする。level が error のものがあると、リリースを作れない。warn は直したほうがよい所。", inputSchema: S({ id: ID }, ["id"]), run: (a) => { const p = projects.problems(need(a.id)); return { ok: !p.some((x) => x.level === "error"), problems: p }; } },
    { name: "add_assets", description: "配っている素材をプロジェクトに入れる。cards = " + PACKS.cards + "。カードは \"sA\"（スペードのA）\"h10\" \"dK\" \"cJ\" \"joker-red\" のように表し、絵は cards/<名前>.svg。index.html から <link rel=\"stylesheet\" href=\"cards/cards.css\"> と <script src=\"cards/cards.js\"></script> で読み、Cards.deck()・Cards.shuffle()・Cards.el(code) などを使う（くわしくは read_file で cards/cards.js を読む）。", inputSchema: S({ id: ID, pack: { type: "string", enum: Object.keys(PACKS) } }, ["id", "pack"]),
      run: (a) => { need(a.id); if (!Object.hasOwn(PACKS, a.pack)) throw new Error("その素材はありません"); const from = path.join(HERE, "assets", a.pack), to = path.join(projects.dirOf(a.id), a.pack); fs.mkdirSync(to, { recursive: true }); const names = fs.readdirSync(from); for (const f of names) fs.copyFileSync(path.join(from, f), path.join(to, f)); return { folder: a.pack, files: names }; } },
    { name: "get_rule_page", description: "遊び方ページ（rule.html）の下書き（ブロックの並び）を見る。まだ無ければ、ひな形が返る。", inputSchema: S({ id: ID }, ["id"]),
      run: (a) => { need(a.id); let doc = null; try { doc = cleanDoc(JSON.parse(fs.readFileSync(path.join(projects.dirOf(a.id), "rule.yein.json"), "utf8"))); } catch {} return { hasDraft: !!doc, doc: doc || defaultDoc(projects.readGame(a.id)), blockTypes: BLOCK_TYPES }; } },
    { name: "set_rule_page", description: "遊び方ページをブロックで書く。Hub が、標準の型の rule.html を作る（rule.html を自分で書かないこと）。doc = { lead: 紹介の文, blocks: [...] }。ブロック: {t:\"heading\",text} / {t:\"text\",text} / {t:\"win\",text}（勝ち負け）/ {t:\"steps\",items:[{title,text}]} / {t:\"point\",label,text} / {t:\"tips\",items:[文字]} / {t:\"faq\",items:[{q,a}]} / {t:\"image\",src,alt,caption}（src はプロジェクトの中の画像）/ {t:\"table\",head:[..],rows:[[..]]} / {t:\"cards\",cards:[\"sA\",..],caption}。文の中は **太字** だけ使える。ふつうは「勝ち負け」「遊び方」「コツ」の見出しを入れる。", inputSchema: S({ id: ID, doc: { type: "object", properties: { lead: { type: "string" }, blocks: { type: "array", items: { type: "object" } } }, required: ["blocks"] } }, ["id", "doc"]),
      run: (a) => { need(a.id); safeBackup(a.id); const doc = cleanDoc(a.doc); const dir = projects.dirOf(a.id); projects.writeAtomic(path.join(dir, "rule.yein.json"), JSON.stringify(doc, null, 2) + "\n"); projects.writeAtomic(path.join(dir, "rule.html"), renderRule(projects.readGame(a.id), a.id, doc)); return { blocks: doc.blocks.length, problems: projects.problems(a.id).filter((p) => p.file === "rule.html") }; } },
    { name: "get_engine_project", description: "エンジンのプロジェクト（ひな形が engine- で始まるもの）の中身を見る。画面・部品・値・ルール・スクリプト・見た目が JSON で返る。エンジンのプロジェクトでは index.html を直接書かず、これを set_engine_project で書きかえる（Hub が index.html を作り直す）。", inputSchema: S({ id: ID }, ["id"]),
      run: (a) => { need(a.id); const p = projects.getEngine(a.id); if (!p) throw new Error("これはエンジンのプロジェクトではありません（index.html を read_file / write_file で直します）"); return p; } },
    { name: "set_engine_project", description: "エンジンのプロジェクトを丸ごと書きかえる（先に get_engine_project で今の形を見て、それを直して渡す）。project = { vars: [{ name, scope: \"shared\"（みんなの値）|\"player\"（ひとりずつの値）, type: \"number\"|\"text\"|\"bool\"|\"cards\"|\"list\", init, open?: true（みんなに見せる）|\"count\" }], screens: [{ id, name, parts: [...] }], start: 最初の画面の id, script?（部品や画面に付けるスクリプトの場所。例 \"scripts/出すボタン.js\"）, rules: [{ name, on: { type, part?: 部品の id, screen? }, when: [{ name, op: \"=\"|\"≠\"|\"<\"|\">\"|\"≤\"|\"≥\", value }], do: [{ t, ... }] }], theme: { accent, bg, ink, card, radius, size, css } }。部品 type: text{text,kind:title|body|small|big|center|box} / button{label,kind} / choices{options:\"1行に1つ\",once,columns} / input{kind:text|number,placeholder,label,once} / players{value,part} / ranking{value,order,unit} / timer / image{src,width} / hand{value:ひとりずつのカードの値,pick} / pile{value:みんなのカードの値,face:top|back|all} / spacer{grow}。どの部品にも name（ルールで選ぶ目印）と show{who:all|host|notHost|turn|notTurn|answered|notAnswered, part?, if?:{name,op,value}} を付けられる。きっかけ type: start|press|choose|input|allAnswered|card|timeup|turn|screen。すること t: set{name,value,all?} add{name,value} show{screen:画面の名前} timer{value:秒} stopTimer clearAnswers{part?} firstTurn{who:first|actor|random} nextTurn say{text} tell{text} deck{name,jokers} deal{from,to,value} draw{from,to,value} play{from,to} end{name?,order,title?} call{name}。【動きは JavaScript で書くのが基本】write_file で scripts フォルダに .js を書く（書くとゲームが作り直される）。scripts/game.js はゲーム全体: export default { onStart(game) {}, onTimeUp(game) {}, onTurn(game, e) {}, onScreen(game, e) {}, setup(game) { game.on(\"press\", \"部品の名前\", (e) => {}) } }。部品に付けるスクリプト（部品の script にファイルの場所を入れる）: export default { onPress(game, e) {}, onChoose(game, e) {}, onInput(game, e) {}, onCard(game, e) {}, onAllAnswered(game, e) {}, onDraw(el, info) {} }。画面に付けるスクリプト: export default { onShow(game, e) {} }。e.player = きっかけの人、e.value = 答え、e.card = カード。game の命令: get/set/add(名前), of(人).get/set/add, players(), name(人), show(画面), turn()/setTurn/nextTurn, timer(秒)/stopTimer, answers(部品)/clearAnswers, newDeck/shuffle/deal/draw/moveCard/top/cardValue/cardSuit, say/tell, random/pick, end({by,order}), yoin.stake(人,数)/yoin.pot()/yoin.payout({人のid:数})/yoin.refund()（どれも await。配れるのは場に出た分まで）, yoin.balance(人), secret.get/set(名前)（ホストだけが持つ値。山札や伏せたカードはここへ）。部品の w: \"half\"|\"third\" で横に並ぶ。game.js の onPress などは、どの部品のきっかけでも呼ばれる（e.part.name で見分ける）。onPress などはホストの画面だけで動き、onDraw だけ全員の端末で動く。ファイルどうしの import は使えない。文字や value の中の {値の名前} は、その値に置きかわる（{答え} {カードの数} {押した人} {自分の名前} {番の人} {人数} {自分のyoin} {場のyoin} も使える）。", inputSchema: S({ id: ID, project: { type: "object" } }, ["id", "project"]),
      run: (a) => { need(a.id); if (!projects.getEngine(a.id)) throw new Error("これはエンジンのプロジェクトではありません"); safeBackup(a.id); const p = projects.setEngine(a.id, a.project); return { screens: p.screens.map((x) => ({ id: x.id, name: x.name, parts: x.parts.length })), vars: p.vars.length, rules: p.rules.length, problems: projects.problems(a.id) }; } },
    { name: "create_release", description: "リリース（投稿するための版）を作る。チェックで error があると作れない。bump: patch = 小さな直し / minor = 機能を足した / major = 大きな作り直し。人にたのまれたときだけ使う。投稿そのものは、人が Hub の画面でやる。", inputSchema: S({ id: ID, bump: { type: "string", enum: ["patch", "minor", "major"] }, note: { type: "string", description: "変えたこと" } }, ["id", "bump"]),
      run: (a) => { need(a.id); const r = history.createRelease(a.id, { bump: a.bump, note: a.note }); if (!r.ok) throw new Error(r.error + (r.problems ? "\n" + r.problems.filter((p) => p.level === "error").map((p) => `- ${p.file ? p.file + ": " : ""}${p.text}`).join("\n") : "")); return r.release; } },
  ];

  function handle(msg) {
    const { id, method, params } = msg;
    const reply = (result) => ({ jsonrpc: "2.0", id, result });
    const fail = (code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
    if (method === "initialize") return reply({ protocolVersion: typeof params?.protocolVersion === "string" ? params.protocolVersion : "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "yein-hub", version: VERSION }, instructions: "yein（部屋を作ってみんなで遊ぶパーティーゲームのポータル）のゲームを、作者の PC の中で作る道具です。最初に get_guide を読み、create_project か get_project から始めてください。ファイルを書いたら run_checks で確かめます。人が読む文（画面の文言・説明）は、やさしい日本語で書きます。" });
    if (id === undefined) return null; // 知らせ（notifications/…）には返事をしない
    if (method === "ping") return reply({});
    if (method === "tools/list") return reply({ tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    if (method === "tools/call") {
      const tool = tools.find((t) => t.name === params?.name);
      if (!tool) return fail(-32602, "知らない道具です: " + params?.name);
      try { const out = tool.run(params.arguments && typeof params.arguments === "object" ? params.arguments : {}); return reply({ content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out, null, 2) }] }); }
      catch (e) { return reply({ content: [{ type: "text", text: String(e?.message || e) }], isError: true }); }
    }
    if (method === "resources/list") return reply({ resources: [] });
    if (method === "prompts/list") return reply({ prompts: [] });
    return fail(-32601, "知らない頼みです: " + method);
  }
  return { handle, tools, home };
}

const samePath = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && samePath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const mcp = createMcp();
  process.stderr.write(`yein Hub MCP ${VERSION}  置き場: ${mcp.home}\n`);
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let msg; try { msg = JSON.parse(line); } catch { process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON として読めません" } }) + "\n"); return; }
    for (const m of Array.isArray(msg) ? msg : [msg]) { let out; try { out = mcp.handle(m); } catch (e) { out = { jsonrpc: "2.0", id: m?.id ?? null, error: { code: -32603, message: String(e?.message || e) } }; } if (out) process.stdout.write(JSON.stringify(out) + "\n"); }
  });
  rl.on("close", () => process.exit(0));
}
