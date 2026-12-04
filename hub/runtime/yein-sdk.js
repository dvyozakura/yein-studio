/* yein ゲームSDK v1
 * ゲーム(iframe)から読み込む: <script src="/yein-sdk.js"></script>  → window.Yein
 *
 *   const yein = await Yein.connect();
 *   yein.me        // 自分の player {id,name,avatar}
 *   yein.players   // 参加者 [{id,name,avatar,connected,hasAccount,yoin}]（ホスト含む）。yoin は登録していなければ null
 *   yein.me.hasAccount // 自分が登録済みか（アカウントは任意。登録しなくても遊べる）
 *   yein.isHost    // 自分がホスト（ゲーム進行役）か
 *   yein.hostId
 *   yein.seed      // 部屋で共有される乱数シード（数値）
 *   yein.state     // 共有state（ホストが setState/patchState で更新、全員に配られる）
 *
 *   yein.setState(obj)        // ホスト専用: state を丸ごと置き換えて全員へ
 *   yein.patchState(obj)      // ホスト専用: 浅いマージで更新して全員へ
 *   yein.action(name, data)   // 参加者 → ホスト（ホスト自身が呼んでも自分に届く）
 *   yein.event(name, data)    // 誰か → 全員（自分にも届く）
 *   yein.to(playerId, name, data) // 誰か → 特定の一人
 *   yein.end({title, ranking:[{playerId,label,rank}], text})  // ホスト専用: ゲーム終了→ロビーへ
 *        rank は任意（同じ順位を表す 1,1,3 のような数）。無ければ並び順が順位
 *
 *   ---- ミニゲームラッシュ（Docs/RUSH.md）----
 *   yein.rush                 // ラッシュ中なら { turn, totalTurns }、普通の部屋なら null
 *   yein.on("rushTimeup", () => {})  // ラッシュの制限時間が来た（ホストに届く）。その時点の順位ですぐ yein.end する
 *   yein.rankScores([{playerId, score, label}], { lower })  // 点の高い順（lower:true なら低い順）に並べ、同点は同じ rank（1,1,3）
 *   yein.fillRanking(ranking, "未参加")  // rank を付けそろえ、載っていない参加者を最後の順位で足す
 *   yein.rushEnd(results)     // ホスト: 1回だけ end する（fillRanking してから）。2回目以降は何もしない
 *        協力ミニゲーム（game.json の rush.coop: true）は ranking のかわりに { cleared: true/false } を渡す
 *   yein.toast(text)          // 親画面の通知
 *   await yein.ad.watch()     // ごほうび広告：親画面が yein の広告を出し、最後まで見たら { ok:true }。やめた・出せないときは { ok:false, error }
 *        yoin は動かない（ゲームの中のごほうび用）。「広告なし」の人と、出せる広告がないときは見ずに { ok:true, skipped:true }。ユーザーのタップの中で呼ぶ
 *   await yein.api("/check", { query: {...} })            // 専用API（games/<id>/server.mjs）。戻り値は JSON
 *   await yein.api("/decide", { method: "POST", body: {...} })
 *        失敗しても例外にならず { ok:false, error, apiError, httpStatus } が返る
 *
 *   yein.on("state",   (state) => {})
 *   yein.on("action",  ({from, name, data}) => {})   // ホストだけが受け取る
 *   yein.on("event",   ({from, name, data}) => {})
 *   yein.on("to",      ({from, name, data}) => {})
 *   yein.on("players", (players) => {})               // 参加者の接続状態が変わった
 *   yein.requestMotion()      // スマホの動き（加速度）を使う。ユーザーのタップの中で呼ぶ。iPhone は親画面に許可ボタンが出る
 *   yein.on("motion", ({x,y,z,gx,gy,gz,t}) => {})     // x,y,z=重力ぬきの加速度(m/s^2, 取れない端末は null) / gx,gy,gz=重力こみ / t=時刻
 *        ra,rb,rg = 回転の速さ（度/秒。ra は画面に垂直な軸＝机に置いて回す向き。取れない端末は null）
 *   yein.on("motionState", ({ok}) => {})              // センサーが使えるようになった / 使えない
 *
 *   ---- セーブ（このゲームの自分の分。登録していない人も、裏で仮アカウントに保存される）----
 *   await yein.save.get()               // 丸ごと読む（無ければ {}）
 *   await yein.save.set({ level: 3 })   // 丸ごと書く（JSON にできるもの・1ゲーム64KBまで）
 *   await yein.save.add("gold", 5)      // 数をその場で足す（マイナスで引く）。"stats.win" のように点で深い所も指せる → { ok, value }
 *   ---- yoin（全ゲーム共通の通貨。登録した人だけが持つ）----
 *   await yein.yoin.balance()           // 自分の残高（登録していなければ null）
 *   await yein.yoin.add(n)              // 減らす（n は 0 以下）。0 より下にはならない（{ ok:false, error:"足りません" }）
 *        ゲーム（端末）から増やすことはできない（開発者ツールで増やせないように）。台が払うゲームは server.mjs の bank で払う
 *   await yein.yoin.stake(n)            // 賭ける: 自分の残高から n を部屋のポットへ（何回でも・0 も可）
 *   await yein.yoin.payout({ [playerId]: n })  // ホスト: ポットから配る（合計はポットの残りまで）
 *   await yein.yoin.payout(map, { bonus: { [playerId]: n } }) // ポットとは別のボーナス（サーバーの POT_BONUS_MAX に書いたゲームだけ）
 *   await yein.yoin.refund()            // ホスト: ポットの残りを、出した額に応じて返す
 *   await yein.yoin.pot()               // { pot, total, stakes:{ playerId: 出した合計 } }
 *   yein.on("stake", ({from, amount, total, pot}) => {})   // ホストだけが受け取る
 *        ゲームが終わる・ロビーに戻る・部屋が消える・サーバーが止まると、ポットの残りは自動で返る
 *        失敗しても例外にならず { ok:false, error } が返る（登録が要るときは needAccount:true）
 *
 *   ---- 実績（game.json の "achievements" に書いたもの。等級は 特級／一級／二級／三級）----
 *   await yein.achievements.unlock("quickdraw")          // 自分の分を解除 → { ok, unlocked, already, reward, achievement }
 *   await yein.achievements.unlock("quickdraw", playerId) // ホスト: ほかの人の分を解除（進行はホストが持っているので）
 *   await yein.achievements.add("win10", 1, playerId?)  // 進み具合を足す（goal のある実績）。goal に届くと解除 → { ok, progress, goal, unlocked }
 *   await yein.achievements.list()                        // このゲームの実績と、自分の解除・進み具合
 *   await yein.achievements.room()                        // 部屋の全員の実績（全ゲーム分・称号つき）。実績ギャラリーが使う
 *   await yein.achievements.claim()                       // たまった報酬（yoin）を受け取る → { ok, yoin, balance }（登録した人だけ）
 *   yein.achieve("quickdraw")                             // unlock の短い書き方
 *   yein.on("achievement", ({ playerId, name, achievement, reward, title, rankUp }) => {})  // 部屋のだれかが解除した（全員に届く）
 *        解除の知らせ・称号・Discord のロールは yein がやる。ゲームは解除を呼ぶだけ。何回呼んでもよい（2回目からは already:true）
 *        報酬の yoin はすぐには入らず「受け取る」まで たまる（ゲーム中に残高が動かないように）。実績ギャラリーで受け取れる
 *        登録していない人の分も仮アカウントに残り、登録すると受け取れる
 *
 *   yein.rng()                // seed 由来の決定的乱数 0..1（全員で同じ列）
 *   yein.player(id)           // id → player
 *
 *   ---- 部屋の外の人と遊ぶ（オンライン対戦）。game.json に "online": { "minPlayers": 2, "maxPlayers": 2 } を書いたゲームだけ ----
 *   yein.online.available     // このゲーム・このサーバー・この部屋で使えるか（ラッシュ中・古いサーバーでは false）
 *   const m = await yein.online.find({ key, min, max, waitSec, profile })  // 同じゲームを探している人と組む。そろうまで待つ
 *        key: 同じ key の人とだけ組む（ルール違い・版違いを分ける。英数字40字まで）。min/max: 人数（game.json の範囲内）
 *        waitSec: min 人そろってから max 人を待つ秒数（既定15）。profile: 相手に見せる小さなデータ（レートなど。1KBまで）
 *        見つかると m（対戦）が返る。やめた・失敗したときは { ok:false, error, canceled? } が返る（例外にならない）
 *   yein.online.cancel()      // 探すのをやめる
 *   yein.online.on("waiting", ({ count, min, max }) => {})   // 探している間の人数
 *   yein.online.match         // 今の対戦（無ければ null）。リロードしても対戦が続いていれば、connect の時点で入っている
 *   await yein.online.count() // { ok, waiting, playing } 同じゲームで今探している人数・遊んでいる対戦の数
 *   await yein.online.rating() // { ok, rating, games, wins, losses, draws } このゲームの自分のレート（はじめは 1500）
 *   m は yein と同じ形: m.me m.players m.isHost m.hostId m.seed m.state m.rng() m.player(id)
 *        m.setState / m.patchState / m.action / m.event / m.to / m.on("state"|"action"|"event"|"to"|"players")
 *        m.players の各人は { id, name, avatar, connected, left, profile, rating, games }。ID はこの対戦だけのもの（部屋の ID とは別）
 *        await m.report([{ playerId, rank }], key)  // 対戦のホスト: 1回の勝負の順位を送る → 全員のレートが変わる（key は同じ勝負を2回送らないため）
 *        m.on("rated", ({ changes, mine }) => {})   // レートが変わった。changes[id] = { before, after, result: "w"|"l"|"d" }
 *        m.on("closed", ({ reason }) => {})  // 自分がこの対戦から抜けた（leave・接続が切れて戻れなかった など）
 *        m.leave()            // 対戦を抜ける（相手には players で left:true が届く）
 *        m.end(results)       // 対戦を抜けて、自分の部屋のゲームを終える（ロビーへ）。ranking は対戦の ID のままでよい
 *        m.save / m.yoin.balance / m.yoin.add / m.api / m.toast は自分の部屋の yein と同じ。賭け（stake など）は使えない
 *   モック（部屋の外で直接開く）: ?mock=1&online=1 で find するとダミーと組める。Yein.mockOnline.action("o1", name, data) など
 *
 * iframe の外で直接開くとモックモード: ?mock=4 で自分+ダミー3人の部屋になり、自分がホスト。
 */
(function () {
  const inFrame = window.parent && window.parent !== window;
  const handlers = {};
  const api = {
    me: null, players: [], hostId: null, isHost: false, seed: 0, state: null, room: null, ready: false, rush: null,
    on(name, fn) { (handlers[name] ||= []).push(fn); return () => api.off(name, fn); },
    off(name, fn) { handlers[name] = (handlers[name] || []).filter((f) => f !== fn); },
    player(id) { return api.players.find((p) => p.id === id) || null; },
    setState(state) { if (!api.isHost) return warn("setState はホスト専用"); api.state = state; emit("state", state); post({ type: "state", state }); },
    patchState(patch) { if (!api.isHost) return warn("patchState はホスト専用"); api.state = { ...(api.state || {}), ...patch }; emit("state", api.state); post({ type: "patch", patch }); },
    action(name, data) { if (api.isHost) emit("action", { from: api.me.id, name, data }); else post({ type: "action", name, data }); },
    event(name, data) { post({ type: "event", name, data }); if (!inFrame) emit("event", { from: api.me.id, name, data }); },
    to(playerId, name, data) { if (playerId === api.me?.id) return emit("to", { from: api.me.id, name, data }); post({ type: "to", playerId, name, data }); },
    end(results) { if (!api.isHost) return warn("end はホスト専用"); post({ type: "end", results: results || null }); if (!inFrame) console.log("[yein] ゲーム終了:", JSON.stringify(results)); },
    toast(text) { post({ type: "toast", text }); if (!inFrame) console.log("[toast]", text); },
    // 専用API（games/<id>/server.mjs）を呼ぶ。戻り値は JSON。失敗しても例外にせず { ok:false, error, apiError, httpStatus } を返す
    api(path, opts) { return callApi(path, opts || {}); },
    requestMotion() { if (inFrame) return post({ type: "motion" }); localMotion(); },
    // ごほうび広告（ゲームの中のごほうび用。yoin は動かない）
    ad: { watch: () => watchAd() },
    rng: null,
    connect() { return readyPromise; },
    // ---- ラッシュ用の道具（普通の部屋で使ってもよい）----
    rankScores(rows, opts) { return rankScores(rows, opts || {}); },
    fillRanking(ranking, missingLabel) { return fillRanking(ranking, missingLabel, api.players); },
    rushEnd(results) {
      if (!api.isHost || rushEnded) return false;
      rushEnded = true;
      const r = results || {};
      const out = { ...r, ranking: fillRanking(r.ranking, "—", api.players) };
      if ("cleared" in r) out.cleared = r.cleared === true; // 協力ミニゲーム
      api.end(out);
      return true;
    },
  };
  let rushEnded = false;
  // 点 → 順位（同点は同じ順位: 1,1,3）
  function rankScores(rows, opts) {
    const lower = !!opts.lower;
    const list = (Array.isArray(rows) ? rows : []).filter((r) => r && r.playerId != null).map((r, i) => ({ r, i, s: Number(r.score) || 0 }));
    list.sort((a, b) => (lower ? a.s - b.s : b.s - a.s) || a.i - b.i);
    let rank = 0;
    return list.map((x, k) => { if (k === 0 || x.s !== list[k - 1].s) rank = k + 1; const { score, ...rest } = x.r; return { ...rest, rank }; });
  }
  // rank を付けそろえ（無ければ並び順。前の人より小さくはしない）、載っていない参加者を「最後の次」の順位で足す。同じ人は1回だけ
  function fillRanking(ranking, missingLabel, players) {
    const out = [], seen = new Set();
    let last = 0;
    for (const it of Array.isArray(ranking) ? ranking : []) {
      if (!it || it.playerId == null || seen.has(it.playerId)) continue;
      seen.add(it.playerId);
      let rank = Number.isInteger(it.rank) && it.rank >= 1 ? it.rank : out.length + 1;
      if (rank < last) rank = last;
      last = rank;
      out.push({ ...it, rank });
    }
    const missRank = out.length ? Math.max(last + 1, out.length + 1) : 1; // 1,1 のあとは 3位
    for (const p of players || []) if (!seen.has(p.id)) { seen.add(p.id); out.push({ playerId: p.id, label: missingLabel == null ? "" : String(missingLabel), rank: missRank }); }
    return out;
  }
  function warn(m) { console.warn("[yein]", m); }
  function emit(name, payload) { for (const fn of handlers[name] || []) { try { fn(payload); } catch (e) { console.error(e); } } }
  function post(m) { if (inFrame) window.parent.postMessage({ yein: true, ...m }, "*"); }

  // ---- 専用API ----
  // 部屋の中: 親画面に頼む（親画面がトークンを付けて、今のゲームの /games/<id>/api<path> を呼ぶ）
  // 部屋の外で単体で開いたとき（開発中の確認）: 今までどおり直接呼ぶ
  const apiWaiting = new Map();
  let apiSeq = 0;
  // ごほうび広告：親画面に頼む。部屋の外（?mock=4 など）では1秒待って見たことにする
  const adWaiting = new Map();
  let adSeq = 0;
  function watchAd() {
    if (!inFrame) return new Promise((ok) => setTimeout(() => ok({ ok: true, mock: true }), 1000));
    return new Promise((resolve) => {
      const id = ++adSeq;
      // 古い親画面は返事をしないので、しばらくしたらあきらめる（広告は15秒ほど）
      const t = setTimeout(() => { adWaiting.delete(id); resolve({ ok: false, error: "広告を出せませんでした。ページを開き直してください" }); }, 120000);
      adWaiting.set(id, (v) => { clearTimeout(t); resolve(v && typeof v === "object" ? v : { ok: false }); });
      post({ type: "ad", id });
    });
  }
  function apiFail(apiError, error, httpStatus, body) {
    const extra = body && typeof body === "object" && !Array.isArray(body) ? body : {};
    return { ...extra, ok: false, error: (typeof extra.error === "string" && extra.error) || error, apiError, httpStatus: httpStatus || 0 };
  }
  function callApi(path, opts) {
    const req = { path: String(path || ""), method: String(opts.method || "GET").toUpperCase(), query: opts.query || null, body: opts.body };
    if (inFrame) {
      return new Promise((resolve) => {
        const id = ++apiSeq;
        const t = setTimeout(() => { apiWaiting.delete(id); resolve(apiFail("timeout", "時間内に返事がありませんでした")); }, 20000);
        apiWaiting.set(id, (v) => { clearTimeout(t); resolve(v); });
        try { post({ type: "api", id, ...req }); }
        catch { apiWaiting.delete(id); clearTimeout(t); resolve(apiFail("bad_request", "APIへの頼み方が正しくありません")); }
      });
    }
    const m = location.pathname.match(/^\/games\/([a-z0-9-]+)\//);
    if (!m || !/^(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*\/?$/.test(req.path) || !req.path.startsWith("/")) return Promise.resolve(apiFail("bad_path", "APIの場所が正しくありません"));
    const qs = req.query ? new URLSearchParams(Object.entries(req.query).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])).toString() : "";
    const init = { method: req.method, cache: "no-store" };
    if (req.method === "POST") { init.headers = { "Content-Type": "application/json" }; init.body = JSON.stringify(req.body ?? null); }
    return fetch(`/games/${m[1]}/api${req.path}${qs ? "?" + qs : ""}`, init).then(async (r) => {
      const text = await r.text();
      let data = null; try { data = text ? JSON.parse(text) : null; } catch { return apiFail(r.ok ? "bad_json" : "http", "返事を読めませんでした", r.status); }
      return r.ok ? data : apiFail("http", `エラー（${r.status}）`, r.status, data);
    }, () => apiFail("network", "サーバーに接続できません"));
  }

  // ---- セーブ（yein.save）と yoin（yein.yoin）----
  // 部屋の中: 親画面に頼む（親画面が WebSocket でサーバーへ。どのゲームの領域かはサーバーが決める）
  // 部屋の外で単体で開いたとき（?mock=4 など）: このページのメモリだけで動く（閉じると消える）
  const acctWaiting = new Map();
  let acctSeq = 0;
  function acctCall(op, extra) {
    if (!inFrame) return Promise.resolve().then(() => mockAcct(op, extra || {}));
    return new Promise((resolve) => {
      const id = ++acctSeq;
      const t = setTimeout(() => { acctWaiting.delete(id); resolve({ ok: false, error: "時間内に返事がありませんでした" }); }, 20000);
      acctWaiting.set(id, (v) => { clearTimeout(t); resolve(v); });
      try { post({ type: "acct", id, op, ...(extra || {}) }); }
      catch { acctWaiting.delete(id); clearTimeout(t); resolve({ ok: false, error: "送れないデータです（JSON にできるものだけ）" }); }
    });
  }
  api.save = {
    get() { return acctCall("save.get").then((r) => (r && r.ok === true && "value" in r ? r.value : r)); },
    set(value) { return acctCall("save.set", { value }); },
    add(path, n) { return acctCall("save.add", { path, n }); },
  };
  api.achievements = {
    unlock(id, playerId) { return acctCall("ach.unlock", { ach: String(id ?? ""), ...(playerId != null ? { playerId: String(playerId) } : {}) }); },
    add(id, n, playerId) { return acctCall("ach.add", { ach: String(id ?? ""), n: n == null ? 1 : n, ...(playerId != null ? { playerId: String(playerId) } : {}) }); },
    list() { return acctCall("ach.list"); },
    room() { return acctCall("ach.room"); },
    claim() { return acctCall("ach.claim"); },
  };
  api.achieve = (id, playerId) => api.achievements.unlock(id, playerId);
  api.yoin = {
    balance() { return acctCall("yoin.balance").then((r) => (r && r.ok === true ? r.balance : r)); },
    add(n) { return acctCall("yoin.add", { n }); },
    stake(n) { return acctCall("yoin.stake", { n }); },
    payout(map, opts) { return acctCall("yoin.payout", { map, ...(opts && opts.bonus ? { bonus: opts.bonus } : {}) }); },
    refund() { return acctCall("yoin.refund"); },
    pot() { return acctCall("yoin.pot"); },
  };

  // ---- 部屋の外の人と遊ぶ（yein.online）----
  // 部屋の中: 親画面に頼む（親画面が WebSocket でサーバーへ）。相手に見えるのは対戦だけの ID・名前・アイコン・profile
  // 部屋の外（?mock=1&online=1）: このページの中だけでダミーと組む
  const onHandlers = {};
  const onEmit = (name, payload) => { for (const fn of onHandlers[name] || []) { try { fn(payload); } catch (e) { console.error(e); } } };
  const onlineWaiting = new Map();
  let onlineSeq = 0, search = null, onlineReady = Promise.resolve();
  const onFail = (error, extra) => ({ ok: false, error, ...(extra || {}) });
  function onlineCall(op, extra) {
    if (!inFrame) return Promise.resolve(onFail("部屋の外では使えません"));
    return new Promise((resolve) => {
      const id = ++onlineSeq;
      const t = setTimeout(() => { onlineWaiting.delete(id); resolve(onFail("時間内に返事がありませんでした", { timeout: true })); }, 20000);
      onlineWaiting.set(id, (v) => { clearTimeout(t); resolve(v && typeof v === "object" ? v : onFail("返事がおかしいです")); });
      try { post({ type: "online", id, op, ...(extra || {}) }); }
      catch { onlineWaiting.delete(id); clearTimeout(t); resolve(onFail("送れないデータです（JSON にできるものだけ）")); }
    });
  }
  function onlinePost(m) { try { post({ type: "online", ...m }); return true; } catch { console.warn("[yein] 送れないデータです（JSON にできるものだけ）"); return false; } }

  // 対戦の人の一覧（部屋の yein.players と同じ形にそろえる。相手の yoin・登録の有無は分からないので null）
  function matchPlayers(list) {
    return (Array.isArray(list) ? list : []).map((p) => ({ id: String(p.id), name: String(p.name ?? "?"), avatar: String(p.avatar ?? "🙂"), connected: !!p.connected, left: !!p.left, profile: p.profile ?? null, rating: Number.isFinite(p.rating) ? p.rating : null, games: Number.isFinite(p.games) ? p.games : 0, hasAccount: null, yoin: null }));
  }
  const ACH_MSG = "__yein.ach"; // 対戦で、ホストがほかの人の実績を頼むときの名前（ゲームには届かない）
  // 対戦（m）。yein と同じ形なので、部屋用に書いたゲームの処理をそのまま動かせる
  function makeMatch(snap, io) {
    const h = {};
    const emit2 = (name, payload) => { for (const fn of h[name] || []) { try { fn(payload); } catch (e) { console.error(e); } } };
    const m = {
      online: true, id: snap.id, matchId: snap.id, key: snap.key || "", seed: Number(snap.seed) || 1, state: snap.state ?? null,
      me: null, players: [], hostId: null, isHost: false, left: false, room: api.room, rush: null, claimed: true, ready: true,
      on(name, fn) { m.claimed = true; (h[name] ||= []).push(fn); return () => m.off(name, fn); },
      off(name, fn) { h[name] = (h[name] || []).filter((f) => f !== fn); },
      player(id) { return m.players.find((p) => p.id === id) || null; },
      setState(state) { m.claimed = true; if (m.left) return; if (!m.isHost) return warn("setState は対戦のホスト専用"); m.state = state; emit2("state", state); io.relay("state", { state }); },
      patchState(patch) { m.claimed = true; if (m.left) return; if (!m.isHost) return warn("patchState は対戦のホスト専用"); m.state = { ...(m.state || {}), ...patch }; emit2("state", m.state); io.relay("patch", { patch }); },
      action(name, data) { m.claimed = true; if (m.left) return; if (m.isHost) emit2("action", { from: m.me.id, name, data }); else io.relay("action", { name, data }); },
      event(name, data) { m.claimed = true; if (m.left) return; io.relay("event", { name, data }); },
      to(playerId, name, data) { m.claimed = true; if (m.left) return; if (playerId === m.me?.id) return emit2("to", { from: m.me.id, name, data }); io.relay("to", { to: playerId, name, data }); },
      sync() { if (!m.left) io.relay("sync", {}); },
      // 対戦のホスト: 順位を送ってレートを変える。ranking: [{ playerId, rank }]
      report(ranking, key) {
        m.claimed = true;
        if (m.left) return Promise.resolve(onFail("対戦から抜けています"));
        if (!m.isHost) return Promise.resolve(onFail("結果を送れるのは対戦のホストだけです"));
        const list = (Array.isArray(ranking) ? ranking : []).map((it) => ({ id: it && (it.playerId ?? it.id), rank: it && it.rank }));
        return io.report(list, key == null ? null : String(key));
      },
      leave() { m.claimed = true; if (m.left) return Promise.resolve({ ok: true }); const r = io.leave(); close("leave"); return r; },
      // 対戦を抜けて、自分の部屋のゲームを終える。ranking の playerId は対戦の ID のままでよい（名前に直して部屋に出す）
      end(results) {
        const r = results || {};
        const ranking = (Array.isArray(r.ranking) ? r.ranking : []).map((it) => {
          const p = it && m.player(it.playerId);
          if (!p) return it;
          return p.id === m.me.id ? { ...it, playerId: api.me.id } : { ...it, playerId: "online:" + p.id, name: `${p.avatar} ${p.name}` };
        });
        m.leave();
        return api.end({ ...r, ranking });
      },
      rng: null,
      toast(text) { return api.toast(text); },
      api(path, opts) { return api.api(path, opts); },
      requestMotion() { return api.requestMotion(); },
      save: api.save,
      // 実績: 自分の分は自分の部屋（アカウント）に入る。ほかの人の分（ホストが進行を持つゲーム）は、その人の端末に頼んで入れてもらう
      achievements: {
        unlock(id, playerId) { return matchAch("unlock", id, 1, playerId); },
        add(id, n, playerId) { return matchAch("add", id, n, playerId); },
        list() { return api.achievements.list(); },
        room() { return api.achievements.room(); },
        claim() { return api.achievements.claim(); },
      },
      achieve(id, playerId) { return m.achievements.unlock(id, playerId); },
      yoin: {
        balance() { return api.yoin.balance(); },
        add(n) { return api.yoin.add(n); },
        stake() { return Promise.resolve(onFail("部屋の外の人との対戦では賭けられません", { online: true })); },
        payout() { return Promise.resolve(onFail("部屋の外の人との対戦では賭けられません", { online: true })); },
        refund() { return Promise.resolve(onFail("部屋の外の人との対戦では賭けられません", { online: true })); },
        pot() { return Promise.resolve(onFail("部屋の外の人との対戦では賭けられません", { online: true })); },
      },
      rankScores(rows, opts) { return rankScores(rows, opts || {}); },
      fillRanking(ranking, missingLabel) { return fillRanking(ranking, missingLabel, m.players); },
      rushEnd() { return false; },
      connect() { return Promise.resolve(m); },
      _update(s2) {
        if (s2.players) m.players = matchPlayers(s2.players);
        if (s2.hostId !== undefined) m.hostId = s2.hostId;
        const meId = s2.me || m.me?.id;
        const mine = m.players.find((p) => p.id === meId);
        m.me = mine ? { ...mine, hasAccount: api.me?.hasAccount ?? null, yoin: api.me?.yoin ?? null } : { id: meId, name: api.me?.name || "?", avatar: api.me?.avatar || "🙂" };
        m.players = m.players.map((p) => (p.id === meId ? m.me : p));
        m.isHost = !m.left && m.hostId === meId;
      },
      _emit: emit2,
    };
    function matchAch(op, id, n, playerId) {
      m.claimed = true;
      if (playerId == null || playerId === m.me?.id) return op === "add" ? api.achievements.add(id, n) : api.achievements.unlock(id);
      if (m.left) return Promise.resolve(onFail("対戦から抜けています"));
      if (!m.isHost) return Promise.resolve(onFail("ほかの人の実績を入れられるのは対戦のホストだけです"));
      const p = m.player(String(playerId));
      if (!p || p.left) return Promise.resolve(onFail("その人は対戦にいません"));
      io.relay("to", { to: p.id, name: ACH_MSG, data: { op, id: String(id ?? ""), n: n == null ? 1 : n } });
      return Promise.resolve({ ok: true, relayed: true });
    }
    function close(reason) {
      if (m.left) return;
      m.left = true; m.isHost = false;
      if (api.online.match === m) api.online.match = null;
      emit2("closed", { reason });
    }
    m._close = close;
    m.rng = makeRng(m.seed);
    m._update(snap);
    return m;
  }
  // サーバーから届いたもの（親画面が渡す）
  function onOnline(msg) {
    const cur = api.online.match;
    switch (msg.ev) {
      case "waiting": if (search) onEmit("waiting", { count: msg.count, min: msg.min, max: msg.max }); return;
      case "start": {
        if (!search) { onlinePost({ op: "leave", matchId: msg.match?.id }); return; } // 探していないのに組まれた（やめたのと行き違い）
        const s = search; search = null; api.online.searching = false;
        const m = makeMatch(msg.match, frameIo(msg.match.id));
        api.online.match = m;
        s.resolve(m);
        onEmit("match", m);
        return;
      }
      case "reconnect": return onReconnect(msg.status || null);
    }
    if (!cur || cur.left || msg.matchId !== cur.id) return;
    switch (msg.ev) {
      case "state": if (msg.state === undefined) return; cur.state = msg.state; cur._emit("state", msg.state); return;
      case "action": if (cur.isHost) cur._emit("action", { from: msg.from, name: msg.name, data: msg.data }); return;
      case "event": cur._emit("event", { from: msg.from, name: msg.name, data: msg.data }); return;
      case "to":
        if (msg.name === ACH_MSG) { // 対戦のホストからの「実績を入れて」: 自分の部屋（アカウント）に入れる。ゲームには渡さない
          const d = msg.data || {};
          if (msg.from === cur.hostId && typeof d.id === "string") (d.op === "add" ? api.achievements.add(d.id, d.n) : api.achievements.unlock(d.id)).catch?.(() => {});
          return;
        }
        cur._emit("to", { from: msg.from, name: msg.name, data: msg.data }); return;
      case "players": cur._update({ players: msg.players, hostId: msg.hostId }); cur._emit("players", cur.players); return;
      case "error": cur._emit("error", { error: msg.error }); console.warn("[yein] 対戦:", msg.error); return;
      case "rated": {
        const ch = msg.changes && typeof msg.changes === "object" ? msg.changes : {};
        cur.players = cur.players.map((p) => (ch[p.id] ? { ...p, rating: ch[p.id].after, games: (p.games || 0) + 1 } : p));
        cur._update({});
        cur._emit("rated", { key: msg.key ?? null, changes: ch, mine: ch[cur.me.id] || null });
        return;
      }
    }
  }
  function frameIo(matchId) {
    return {
      relay(kind, payload) { onlinePost({ op: "relay", matchId, kind, ...payload }); },
      leave() { return onlineCall("leave", { matchId }); },
      report(ranking, key) { return onlineCall("report", { matchId, ranking, key }); },
    };
  }
  // 親画面がつなぎ直した: 探している途中なら探し直す。対戦中なら最新の様子を取り寄せる
  async function onReconnect(st) {
    if (search) {
      if (st && st.state === "waiting") return;
      if (st && st.state === "match") { const r = await onlineCall("status"); if (r.ok && r.status?.state === "match" && search) onOnline({ ev: "start", match: r.status.match }); return; }
      const opts = search.opts;
      const r = await onlineCall("find", { opts });
      if (r.ok === false && search) { const s = search; search = null; api.online.searching = false; s.resolve(r); }
      return;
    }
    const cur = api.online.match;
    if (!cur || cur.left) return;
    if (!st || st.state !== "match" || st.matchId !== cur.id) return cur._close("lost");
    const r = await onlineCall("status");
    if (r.ok && r.status?.state === "match" && r.status.match.id === cur.id && !cur.left) {
      const snap = r.status.match;
      cur._update(snap); cur._emit("players", cur.players);
      if (snap.state !== undefined) { cur.state = snap.state; cur._emit("state", cur.state); }
    } else cur._close("lost");
  }
  api.online = {
    available: false, searching: false, match: null,
    on(name, fn) { (onHandlers[name] ||= []).push(fn); return () => api.online.off(name, fn); },
    off(name, fn) { onHandlers[name] = (onHandlers[name] || []).filter((f) => f !== fn); },
    find(opts) {
      opts = opts && typeof opts === "object" ? opts : {};
      if (!api.online.available) return Promise.resolve(onFail("このゲーム・この部屋では、部屋の外の人と遊べません", { unavailable: true }));
      if (search) { const s = search; search = null; s.resolve(onFail("探し直しました", { canceled: true })); }
      if (api.online.match) api.online.match._close("leave"); // サーバー側でも前の対戦から抜ける
      const clean = { key: opts.key ?? "", min: opts.min, max: opts.max, waitSec: opts.waitSec, profile: opts.profile ?? null };
      return new Promise((resolve) => {
        const me = { opts: clean, resolve };
        search = me; api.online.searching = true;
        if (!inFrame) return mockFind(me);
        onlineCall("find", { opts: clean }).then((r) => {
          if (search !== me) return;
          if (r.ok === false) { search = null; api.online.searching = false; resolve(r); }
          else if (r.waiting) onEmit("waiting", r.waiting);
        });
      });
    },
    cancel() {
      const s = search;
      if (!s) return Promise.resolve({ ok: true, canceled: false });
      search = null; api.online.searching = false;
      s.resolve(onFail("やめました", { canceled: true }));
      if (!inFrame) { clearTimeout(s.timer); return Promise.resolve({ ok: true, canceled: true }); }
      return onlineCall("cancel");
    },
    rating() {
      if (!api.online.available) return Promise.resolve(onFail("このゲーム・この部屋では、部屋の外の人と遊べません", { unavailable: true }));
      if (!inFrame) return Promise.resolve({ ok: true, rating: mockRate.r, games: mockRate.n, wins: 0, losses: 0, draws: 0 });
      return onlineCall("rating");
    },
    count(opts) {
      if (!api.online.available) return Promise.resolve(onFail("このゲーム・この部屋では、部屋の外の人と遊べません", { unavailable: true }));
      if (!inFrame) return Promise.resolve({ ok: true, waiting: 1, playing: 0 });
      return onlineCall("count", { key: opts && opts.key != null ? String(opts.key) : null });
    },
  };
  // 部屋の外（モック）: ダミーと組む。Yein.mockOnline.action("o1", "move", {...}) でダミーの操作を再現
  const mockRate = { r: 1500, n: 0 };
  function mockFind(me) {
    const n = Math.max(2, Math.min(16, Number(me.opts.min) || 2));
    me.timer = setTimeout(() => {
      if (search !== me) return;
      search = null; api.online.searching = false;
      const names = ["あなた", "とおくのひと", "よそのひと", "たびびと"], avs = ["🐱", "🦉", "🐢", "🦩"];
      const players = Array.from({ length: n }, (_, i) => ({ id: "o" + i, name: names[i % 4] + (i >= 4 ? i : ""), avatar: avs[i % 4], connected: true, left: false, profile: i === 0 ? me.opts.profile : null, rating: i === 0 ? mockRate.r : 1500, games: i === 0 ? mockRate.n : 0 }));
      let m = null;
      const io = {
        relay(kind, p) {
          if (kind === "event") setTimeout(() => m && !m.left && m._emit("event", { from: m.me.id, name: p.name, data: p.data }), 0);
          else if (kind === "to") console.log("[yein] mock online to", p.to, p.name, p.data);
        },
        leave() { return Promise.resolve({ ok: true }); },
        // モック: 1位 +16・それ以外 −16（だいたいの動きを見るだけ）
        report(ranking) {
          const top = Math.min(...ranking.map((x) => Number(x.rank) || 99));
          const changes = {};
          for (const x of ranking) { const p = m.player(x.id); if (!p) continue; const b = p.rating || 1500, d = Number(x.rank) === top ? 16 : -16; changes[p.id] = { before: b, after: b + d, result: d > 0 ? "w" : "l" }; }
          if (changes.o0) { mockRate.r = changes.o0.after; mockRate.n++; }
          setTimeout(() => onOnline({ ev: "rated", matchId: m.id, changes }), 0);
          return Promise.resolve({ ok: true, changes });
        },
      };
      m = makeMatch({ id: "mock-match", key: me.opts.key, me: "o0", players, hostId: "o0", seed: 777, state: null }, io);
      api.online.match = m;
      me.resolve(m);
      onEmit("match", m);
    }, 600);
  }

  // モック（部屋の外）のセーブと yoin。自分は登録済み・2000 yoin から
  const mockState = { save: {}, yoin: 2000, pot: 0, stakes: {}, ach: {}, prog: {}, defs: null };
  // モックの実績: 同じフォルダの game.json の achievements を読む（読めなければ、どんな id でも解除できる）
  const MOCK_GRADES = { "特級": ["s", 3000], "一級": ["1", 1000], "二級": ["2", 300], "三級": ["3", 100] };
  const mockGrade = (g) => { const s = String(g ?? "").normalize("NFKC"); for (const [k, v] of Object.entries(MOCK_GRADES)) if (s === k || s === v[0] || s === k.replace("一", "1").replace("二", "2").replace("三", "3")) return { grade: v[0], gradeLabel: k, yoin: v[1] }; return { grade: "3", gradeLabel: "三級", yoin: 100 }; };
  function mockDefs() {
    if (mockState.defs) return Promise.resolve(mockState.defs);
    return fetch("game.json", { cache: "no-store" }).then((r) => r.json()).then((j) => (Array.isArray(j.achievements) ? j.achievements : [])).catch(() => []).then((list) => {
      mockState.defs = list.filter((d) => d && typeof d.id === "string").map((d) => ({ id: d.id.toLowerCase(), name: String(d.name || d.id), desc: String(d.desc || ""), hidden: d.hidden === true, goal: Number.isInteger(d.goal) && d.goal > 1 ? d.goal : null, ...mockGrade(d.grade) }));
      return mockState.defs;
    });
  }
  async function mockAch(op, x) {
    const defs = await mockDefs();
    const id = String(x.ach || "").toLowerCase();
    const def = defs.find((d) => d.id === id) || (defs.length ? null : { id, name: id, desc: "", hidden: false, goal: null, ...mockGrade("三級") });
    if (op === "ach.list") return { ok: true, achievements: defs.map((d) => ({ ...d, unlockedAt: mockState.ach[d.id] || null, progress: mockState.ach[d.id] ? d.goal : (mockState.prog[d.id] || 0), rate: 0 })), title: null };
    if (op === "ach.claim") { const y = mockState.unclaimed || 0; mockState.unclaimed = 0; mockState.yoin += y; return { ok: true, yoin: y, balance: mockState.yoin }; }
    if (op === "ach.room") return { ok: true, me: api.me?.id, players: api.players.map((p) => ({ playerId: p.id, name: p.name, avatar: p.avatar, connected: true, hasAccount: true, saved: true, title: null, counts: { s: 0, 1: 0, 2: 0, 3: 0 }, total: 0, got: p.id === api.me?.id ? Object.fromEntries(Object.entries(mockState.ach).map(([k, t]) => ["mock:" + k, t])) : {}, progress: {}, ...(p.id === api.me?.id ? { unclaimed: mockState.unclaimed || 0 } : {}) })), catalog: defs.map((d) => ({ ...d, id: "mock:" + d.id, local: d.id, gameId: "mock", gameName: "このゲーム", rate: 0, reward: d.yoin })), games: [{ id: "mock", name: "このゲーム", icon: "🎲" }], grades: [], titles: {}, overCount: 5 };
    if (!def) return mockFail(`このゲームに「${id}」という実績はありません（game.json の achievements に書いてください）`);
    if (x.playerId != null && x.playerId !== api.me?.id) { if (!api.isHost) return mockFail("ほかの人の実績を解除できるのはホストだけです"); return { ok: true, unlocked: true, already: false, yoin: 0, achievement: def }; }
    if (mockState.ach[id]) return { ok: true, unlocked: false, already: true, yoin: 0, achievement: def };
    if (op === "ach.add" && def.goal) {
      mockState.prog[id] = Math.min(def.goal, (mockState.prog[id] || 0) + (Number(x.n) || 0));
      if (mockState.prog[id] < def.goal) return { ok: true, unlocked: false, progress: mockState.prog[id], goal: def.goal, achievement: def };
    }
    mockState.ach[id] = Date.now(); mockState.unclaimed = (mockState.unclaimed || 0) + def.yoin;
    const ev = { playerId: api.me?.id, name: api.me?.name, avatar: api.me?.avatar, achievement: def, reward: def.yoin, registered: true, title: null, rankUp: false };
    setTimeout(() => emit("achievement", ev), 0);
    console.log(`[yein] 実績解除: ${def.name}（${def.gradeLabel}） 報酬 ${def.yoin} yoin`);
    return { ok: true, unlocked: true, already: false, reward: def.yoin, registered: true, achievement: def, ...(def.goal ? { progress: def.goal, goal: def.goal } : {}) };
  }
  const mockFail = (error, extra) => ({ ok: false, error, ...(extra || {}) });
  const isInt = (n) => Number.isInteger(n) && Math.abs(n) <= 1e9;
  function mockAcct(op, x) {
    const meId = api.me?.id || "p0";
    if (op.startsWith("ach.")) return mockAch(op, x);
    switch (op) {
      case "save.get": return JSON.parse(JSON.stringify(mockState.save));
      case "save.set": {
        let v; try { v = x.value == null ? {} : JSON.parse(JSON.stringify(x.value)); } catch { return mockFail("JSON にできないデータです"); }
        if (typeof v !== "object" || Array.isArray(v)) return mockFail("セーブは { } の形で渡してください");
        if (new TextEncoder().encode(JSON.stringify(v)).length > 64 * 1024) return mockFail("セーブデータが大きすぎます（1ゲーム64KBまで）");
        mockState.save = v; return { ok: true };
      }
      case "save.add": {
        if (typeof x.n !== "number" || !Number.isFinite(x.n)) return mockFail("数がおかしいです");
        const segs = typeof x.path === "string" ? x.path.split(".") : [];
        if (!segs.length || segs.some((s) => !s || s === "__proto__" || s === "constructor" || s === "prototype")) return mockFail("場所の書き方がちがいます（例: \"gold\" や \"stats.win\"）");
        let o = mockState.save;
        for (const s of segs.slice(0, -1)) { if (o[s] == null) o[s] = {}; if (typeof o[s] !== "object" || Array.isArray(o[s])) return mockFail(`「${s}」は数や文字なので、その下には足せません`); o = o[s]; }
        const last = segs[segs.length - 1], cur = o[last] ?? 0;
        if (typeof cur !== "number") return mockFail("数値ではないので足せません");
        o[last] = cur + x.n; return { ok: true, value: o[last] };
      }
      case "yoin.balance": return { ok: true, balance: mockState.yoin };
      case "yoin.add": {
        if (!isInt(x.n)) return mockFail("数がおかしいです");
        if (x.n > 0) return mockFail("ゲームから yoin を増やすことはできません", { balance: mockState.yoin }); // 本物のサーバーと同じ
        if (mockState.yoin + x.n < 0) return mockFail("足りません", { balance: mockState.yoin });
        mockState.yoin += x.n; return { ok: true, balance: mockState.yoin };
      }
      case "yoin.stake": return mockStake(meId, x.n, true);
      case "yoin.pot": return { ok: true, pot: mockState.pot, total: Object.values(mockState.stakes).reduce((a, b) => a + b, 0), stakes: { ...mockState.stakes } };
      case "yoin.payout": {
        if (!api.isHost) return mockFail("配れるのはホストだけです");
        const m = x.map && typeof x.map === "object" ? x.map : null;
        if (!m) return mockFail("配り方がおかしいです");
        const ents = Object.entries(m);
        if (ents.some(([, v]) => !Number.isInteger(v) || v < 0)) return mockFail("数がおかしいです");
        const sum = ents.reduce((a, [, v]) => a + v, 0);
        if (sum > mockState.pot) return mockFail("ポットより多くは配れません", { pot: mockState.pot });
        mockState.pot -= sum; if (m[meId]) mockState.yoin += m[meId];
        return { ok: true, pot: mockState.pot };
      }
      case "yoin.refund": {
        if (!api.isHost) return mockFail("返せるのはホストだけです");
        const total = Object.values(mockState.stakes).reduce((a, b) => a + b, 0);
        if (total > 0 && mockState.stakes[meId]) mockState.yoin += Math.floor((mockState.pot * mockState.stakes[meId]) / total);
        mockState.pot = 0; return { ok: true, pot: 0 };
      }
    }
    return mockFail("知らない頼みです");
  }
  function mockStake(from, n, mine) {
    if (!Number.isInteger(n) || n < 0 || n > 1e9) return mockFail("数がおかしいです");
    if (mine) { if (n > mockState.yoin) return mockFail("足りません", { balance: mockState.yoin }); mockState.yoin -= n; }
    mockState.stakes[from] = (mockState.stakes[from] || 0) + n; mockState.pot += n;
    const ev = { from, amount: n, total: mockState.stakes[from], pot: mockState.pot };
    if (api.isHost) setTimeout(() => emit("stake", ev), 0);
    return { ok: true, total: ev.total, pot: ev.pot, ...(mine ? { balance: mockState.yoin } : {}) };
  }

  // 直接開いたとき（モック）は、このページで動きセンサーを読む
  let localMotionOn = false;
  async function localMotion() {
    if (typeof DeviceMotionEvent === "undefined") return emit("motionState", { ok: false });
    try { if (typeof DeviceMotionEvent.requestPermission === "function" && (await DeviceMotionEvent.requestPermission()) !== "granted") return emit("motionState", { ok: false }); } catch { return emit("motionState", { ok: false }); }
    if (!localMotionOn) {
      localMotionOn = true;
      window.addEventListener("devicemotion", (e) => {
        const a = e.acceleration || {}, g = e.accelerationIncludingGravity || {};
        const r = e.rotationRate || {};
        emit("motion", { x: a.x ?? null, y: a.y ?? null, z: a.z ?? null, gx: g.x ?? null, gy: g.y ?? null, gz: g.z ?? null, ra: r.alpha ?? null, rb: r.beta ?? null, rg: r.gamma ?? null, t: Date.now() });
      });
    }
    emit("motionState", { ok: true });
  }

  // mulberry32
  function makeRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  let resolveReady;
  const readyPromise = new Promise((r) => (resolveReady = r));

  // ---- 画面の拡大・縮小を止める（ゲームの中でのピンチ・ダブルタップ・Ctrl+ホイール）----
  (function noZoom() {
    try {
      const css = document.createElement("style");
      css.textContent = "html{touch-action:manipulation;-webkit-text-size-adjust:100%;text-size-adjust:100%}";
      (document.head || document.documentElement).appendChild(css);
    } catch {}
    const stop = (e) => e.preventDefault();
    document.addEventListener("gesturestart", stop, { passive: false });
    document.addEventListener("gesturechange", stop, { passive: false });
    document.addEventListener("touchmove", (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
    let last = 0;
    document.addEventListener("touchend", (e) => {
      const now = Date.now(), t = e.target;
      if (now - last < 350 && !(t && t.closest && t.closest("input, textarea, select, [contenteditable]"))) e.preventDefault();
      last = now;
    }, { passive: false });
    window.addEventListener("wheel", (e) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, { passive: false });
    window.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && ["+", "-", "=", "0", ";", "_"].includes(e.key)) e.preventDefault(); });
  })();

  // ---- 長押しで文字選択・コピーのメニュー・画像保存が出ないようにする（入力欄は除く）----
  (function noSelect() {
    const EDIT = "input, textarea, select, [contenteditable]:not([contenteditable=false])";
    try {
      const css = document.createElement("style");
      css.textContent =
        "*{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}" +
        "img,a,svg,canvas{-webkit-user-drag:none}" +
        EDIT.split(", ").map((s) => s + "," + s + " *").join(",") + "{-webkit-user-select:text;user-select:text;-webkit-touch-callout:default}";
      (document.head || document.documentElement).appendChild(css);
    } catch {}
    const inEdit = (t) => !!(t && t.closest && t.closest(EDIT));
    document.addEventListener("contextmenu", (e) => { if (!inEdit(e.target)) e.preventDefault(); }, { capture: true });
    document.addEventListener("selectstart", (e) => { if (!inEdit(e.target)) e.preventDefault(); }, { capture: true });
    document.addEventListener("dragstart", (e) => { const t = e.target; if (t && t.closest && t.closest("img, a")) e.preventDefault(); }, { capture: true });
  })();

  // ---- sandbox 用の保存領域 ----
  // yein はゲームを sandbox 付き iframe で開くので、ゲームから localStorage を直接は使えない。
  // そのときは同じ使い方ができる代わりの localStorage / sessionStorage を用意し、親画面に保存してもらう。
  function makeStorage(area) {
    const map = new Map();
    const store = {
      get length() { return map.size; },
      key(i) { return [...map.keys()][i] ?? null; },
      getItem(k) { k = String(k); return map.has(k) ? map.get(k) : null; },
      setItem(k, v) { k = String(k); v = String(v); map.set(k, v); post({ type: "storage", area, op: "set", key: k, value: v }); },
      removeItem(k) { k = String(k); map.delete(k); post({ type: "storage", area, op: "remove", key: k }); },
      clear() { map.clear(); post({ type: "storage", area, op: "clear" }); },
      _load(obj) { for (const [k, v] of Object.entries(obj || {})) map.set(k, String(v)); },
    };
    return store;
  }
  let shim = null;
  if (inFrame) {
    let blocked = false;
    try { window.localStorage.getItem("__yein"); } catch { blocked = true; }
    if (blocked) {
      shim = { local: makeStorage("local"), session: makeStorage("session") };
      try {
        Object.defineProperty(window, "localStorage", { configurable: true, get: () => shim.local });
        Object.defineProperty(window, "sessionStorage", { configurable: true, get: () => shim.session });
      } catch (e) { console.warn("[yein] storage shim failed", e); }
    }
  }

  // ラッシュ中の情報。普通の部屋では null
  function rushInfo(r) {
    if (!r || typeof r !== "object") return null;
    const turn = Number(r.turn), totalTurns = Number(r.totalTurns);
    return Number.isFinite(turn) && Number.isFinite(totalTurns) ? { turn, totalTurns } : null;
  }
  function init(m) {
    if (shim && m.storage) { shim.local._load(m.storage.local); shim.session._load(m.storage.session); }
    api.players = m.players; api.hostId = m.hostId; api.isHost = m.isHost; api.seed = m.seed || 1;
    api.me = api.players.find((p) => p.id === m.me) || { id: m.me, name: "?", avatar: "?" };
    api.room = m.room || null; api.rng = makeRng(api.seed); api.ready = true;
    api.rush = rushInfo(m.rush);
    api.online.available = !!(m.online && m.online.available);
    // リロードしたとき: 対戦が続いていれば取り寄せて yein.online.match に入れておく。探している途中だったものはやめる
    const st = m.online && m.online.status;
    if (inFrame && st && st.state === "match") {
      onlineCall("status").then((r) => {
        if (r.ok && r.status?.state === "match") {
          const mm = makeMatch(r.status.match, frameIo(r.status.match.id));
          mm.claimed = false; // ゲームがこの対戦を使わないまま15秒たったら抜ける（相手を待たせないため）
          api.online.match = mm;
          setTimeout(() => { if (!mm.claimed && !mm.left) mm.leave(); }, 15000);
        }
        resolveReady(api);
      });
      return;
    }
    if (inFrame && st && st.state === "waiting") onlineCall("cancel");
    resolveReady(api);
  }

  if (inFrame) {
    window.addEventListener("message", (e) => {
      if (e.source !== window.parent) return; // yein の親画面からのメッセージだけ受け取る
      const m = e.data;
      if (!m || !m.yein) return;
      switch (m.type) {
        case "init": init(m); break;
        case "state":
          if (m.state === undefined) break;
          if (m.state === null && api.state !== null) break; // 「まだ無い」で上書きしない
          api.state = m.state; emit("state", m.state); break;
        case "action": emit("action", { from: m.from, name: m.name, data: m.data }); break;
        case "event": emit("event", { from: m.from, name: m.name, data: m.data }); break;
        case "to": emit("to", { from: m.from, name: m.name, data: m.data }); break;
        case "motion": emit("motion", m); break;
        case "motionState": emit("motionState", { ok: !!m.ok }); break;
        case "acctResult": { const f = acctWaiting.get(m.id); if (f) { acctWaiting.delete(m.id); f(m.value); } break; }
        case "rushTimeup": if (api.isHost) emit("rushTimeup", {}); break;
        case "stake": emit("stake", { from: m.from, amount: m.amount, total: m.total, pot: m.pot }); break;
        case "achievement": emit("achievement", { playerId: m.playerId, name: m.name, avatar: m.avatar, achievement: m.achievement, reward: m.reward || 0, registered: !!m.registered, title: m.title || null, rankUp: !!m.rankUp }); break;
        case "apiResult": { const f = apiWaiting.get(m.id); if (f) { apiWaiting.delete(m.id); f(m.value); } break; }
        case "adResult": { const f = adWaiting.get(m.id); if (f) { adWaiting.delete(m.id); f(m.value); } break; }
        case "onlineResult": { const f = onlineWaiting.get(m.id); if (f) { onlineWaiting.delete(m.id); f(m.value); } break; }
        case "online": onOnline(m); break;
        case "players": api.players = m.players; api.hostId = m.hostId; api.isHost = api.hostId === api.me?.id; api.me = api.players.find((p) => p.id === api.me?.id) || api.me; emit("players", api.players); break;
      }
    });
    const announce = () => post({ type: "ready" });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", announce); else announce();
  } else {
    // モックモード
    const n = Math.max(1, Math.min(16, Number(new URLSearchParams(location.search).get("mock") || 4)));
    const names = ["あなた", "たろう", "はなこ", "ぽち", "みけ", "じろう", "さくら", "ゆき", "こん", "まる", "ぴよ", "ごん", "もも", "りん", "てつ", "なな"];
    const avs = ["🐱", "🐶", "🦊", "🐼", "🐸", "🐙", "🦄", "🐧", "🍙", "🍣", "🍩", "🌵", "👻", "🤖", "🎃", "🦖"];
    const players = Array.from({ length: n }, (_, i) => ({ id: "p" + i, name: names[i], avatar: avs[i], connected: true, hasAccount: true, yoin: 2000 }));
    const seed = Number(new URLSearchParams(location.search).get("seed") || 12345);
    // ?rush=1 でラッシュ中のふるまいを試せる。Yein.mockTimeup() で時間切れの知らせ
    const mockRush = new URLSearchParams(location.search).get("rush") ? { turn: 1, totalTurns: 10 } : null;
    // ?online=1 で yein.online が使える（find するとダミーと組む）
    const mockOnline = !!new URLSearchParams(location.search).get("online");
    setTimeout(() => init({ me: "p0", players, hostId: "p0", isHost: true, seed, room: { code: "MOCK", gameId: "mock" }, rush: mockRush, online: { available: mockOnline } }), 0);
    api.mockOnline = {
      // ダミーの人の action（自分が対戦のホストなら届く）
      action(from, name, data) { const mm = api.online.match; if (mm && mm.isHost) mm._emit("action", { from, name, data }); },
      event(from, name, data) { const mm = api.online.match; if (mm) mm._emit("event", { from, name, data }); },
      to(from, name, data) { const mm = api.online.match; if (mm) mm._emit("to", { from, name, data }); },
      // ダミーの人が state を配った（自分がホストでないときの確認用）
      state(state) { const mm = api.online.match; if (mm) { mm.state = state; mm._emit("state", state); } },
      // ダミーの人が抜けた・切れた・ホストが移った
      leave(id) { const mm = api.online.match; if (!mm) return; const list = mm.players.map((p) => (p.id === id ? { ...p, left: true, connected: false } : p)); mm._update({ players: list, hostId: mm.hostId === id ? mm.me.id : mm.hostId }); mm._emit("players", mm.players); },
      disconnect(id, off = true) { const mm = api.online.match; if (!mm) return; mm._update({ players: mm.players.map((p) => (p.id === id ? { ...p, connected: !off } : p)) }); mm._emit("players", mm.players); },
      setHost(id) { const mm = api.online.match; if (!mm) return; mm._update({ hostId: id }); mm._emit("players", mm.players); },
    };
    api.mockTimeup = () => emit("rushTimeup", {});
    // ダミーの参加者として action を送る補助: Yein.mockAction("p1", "tap", {...})
    api.mockAction = (from, name, data) => emit("action", { from, name, data });
    api.mockPlayers = players;
    // ダミーの参加者が賭けた、を試す補助: Yein.mockStake("p1", 100)
    api.mockStake = (from, n) => mockStake(from, n, false);
  }

  window.Yein = api;
})();
