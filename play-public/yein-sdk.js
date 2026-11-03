/* yein ゲームSDK v1(play-dev / yein Studio 版)
 * 本番 yein の public/yein-sdk.js のコピー。yein-dev での変更点(Docs/PORTAL_PATCH.md):
 *  - 親画面からのメッセージは e.source === window.parent のものだけ受け取る
 *  - 共通API の入口 yein.api.*(投稿ゲームは server.mjs を持てないので、その代わり)
 *
 * ゲーム(iframe)から読み込む: <script src="/yein-sdk.js"></script>  → window.Yein
 *
 *   const yein = await Yein.connect();
 *   yein.me        // 自分の player {id,name,avatar}
 *   yein.players   // 参加者 [{id,name,avatar,connected}]（ホスト含む）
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
 *   yein.end({title, ranking:[{playerId,label}], text})  // ホスト専用: ゲーム終了→ロビーへ
 *   yein.toast(text)          // 親画面の通知
 *
 *   yein.on("state",   (state) => {})
 *   yein.on("action",  ({from, name, data}) => {})   // ホストだけが受け取る
 *   yein.on("event",   ({from, name, data}) => {})
 *   yein.on("to",      ({from, name, data}) => {})
 *   yein.on("players", (players) => {})               // 参加者の接続状態が変わった
 *   yein.rng()                // seed 由来の決定的乱数 0..1（全員で同じ列）
 *   yein.player(id)           // id → player
 *
 *   // 共通API(どれも Promise を返す。失敗は {ok:false, error})
 *   await yein.api.dict.has("りんご")          // → {ok, has, surface}  夜桜の辞書にあるか
 *   await yein.api.dict.question("NORMAL")     // → {ok, length, position, char, candidates, answer}
 *   await yein.api.dict.check({word, length, position, char, used}) // → {ok, word, surface} | {ok:false, error}
 *   await yein.api.store.get("key")            // → {ok, value}  部屋ごとの小さな保存(64KB、部屋が消えたら消える)
 *   await yein.api.store.set("key", value)     // → {ok}         value=null で削除
 *   await yein.api.seed()                      // → {ok, seed}   部屋のシード
 *
 * iframe の外で直接開くとモックモード: ?mock=4 で自分+ダミー3人の部屋になり、自分がホスト。
 */
(function () {
  const inFrame = window.parent && window.parent !== window;
  const handlers = {};
  let apiSeq = 0;
  const apiWait = new Map();
  const mockStore = new Map();
  function apiCall(path, params) {
    return new Promise((resolve) => {
      const id = ++apiSeq;
      if (!inFrame) return setTimeout(() => resolve(mockApi(path, params || {})), 0);
      apiWait.set(id, resolve);
      post({ type: "api", id, path, params: params || {} });
      setTimeout(() => { if (apiWait.has(id)) { apiWait.delete(id); resolve({ ok: false, error: "timeout" }); } }, 10000);
    });
  }
  function mockApi(path, p) {
    if (path === "store/get") return { ok: true, value: mockStore.has(String(p.key)) ? JSON.parse(mockStore.get(String(p.key))) : null };
    if (path === "store/set") { if (p.value == null) mockStore.delete(String(p.key)); else mockStore.set(String(p.key), JSON.stringify(p.value)); return { ok: true }; }
    if (path === "seed") return { ok: true, seed: api.seed };
    return { ok: false, error: "mock", message: "モックモードでは辞書を使えません(play-dev か Studio のプレビューで試してください)" };
  }
  const api = {
    me: null, players: [], hostId: null, isHost: false, seed: 0, state: null, room: null, ready: false,
    on(name, fn) { (handlers[name] ||= []).push(fn); return () => api.off(name, fn); },
    off(name, fn) { handlers[name] = (handlers[name] || []).filter((f) => f !== fn); },
    player(id) { return api.players.find((p) => p.id === id) || null; },
    setState(state) { if (!api.isHost) return warn("setState はホスト専用"); api.state = state; emit("state", state); post({ type: "state", state }); },
    patchState(patch) { if (!api.isHost) return warn("patchState はホスト専用"); api.state = { ...(api.state || {}), ...patch }; emit("state", api.state); post({ type: "patch", patch }); },
    action(name, data) { if (api.isHost) emit("action", { from: api.me.id, name, data }); else post({ type: "action", name, data }); },
    event(name, data) { post({ type: "event", name, data }); if (!inFrame) emit("event", { from: api.me.id, name, data }); },
    to(playerId, name, data) { if (playerId === api.me?.id) return emit("to", { from: api.me.id, name, data }); post({ type: "to", playerId, name, data }); },
    end(results) { if (!api.isHost) return warn("end はホスト専用"); post({ type: "end", results: results || null }); if (!inFrame) alert("ゲーム終了: " + JSON.stringify(results)); },
    toast(text) { post({ type: "toast", text }); if (!inFrame) console.log("[toast]", text); },
    rng: null,
    connect() { return readyPromise; },
    api: {
      call: apiCall,
      dict: {
        has: (word) => apiCall("dict/has", { word: String(word ?? "") }),
        question: (difficulty, opts) => apiCall("dict/question", { difficulty, ...(opts || {}) }),
        check: (q) => apiCall("dict/check", q || {}),
      },
      store: {
        get: (key) => apiCall("store/get", { key: String(key) }),
        set: (key, value) => apiCall("store/set", { key: String(key), value: value === undefined ? null : value }),
      },
      seed: () => apiCall("seed", {}),
    },
  };
  function warn(m) { console.warn("[yein]", m); }
  function emit(name, payload) { for (const fn of handlers[name] || []) { try { fn(payload); } catch (e) { console.error(e); } } }
  function post(m) { if (inFrame) window.parent.postMessage({ yein: true, ...m }, "*"); }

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

  function init(m) {
    if (api.ready) return;
    if (shim && m.storage) { shim.local._load(m.storage.local); shim.session._load(m.storage.session); }
    api.players = m.players; api.hostId = m.hostId; api.isHost = m.isHost; api.seed = m.seed || 1;
    api.me = api.players.find((p) => p.id === m.me) || { id: m.me, name: "?", avatar: "?" };
    api.room = m.room || null; api.rng = makeRng(api.seed); api.ready = true;
    resolveReady(api);
  }

  if (inFrame) {
    window.addEventListener("message", (e) => {
      if (e.source !== window.parent) return; // 親画面(部屋ページ)からのものだけ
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
        case "players": api.players = m.players; api.hostId = m.hostId; api.isHost = api.hostId === api.me?.id; emit("players", api.players); break;
        case "apiResult": { const r = apiWait.get(m.id); if (r) { apiWait.delete(m.id); r(m.result); } break; }
      }
    });
    const announce = () => post({ type: "ready" });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", announce); else announce();
  } else {
    // モックモード
    const n = Math.max(1, Math.min(16, Number(new URLSearchParams(location.search).get("mock") || 4)));
    const names = ["あなた", "たろう", "はなこ", "ぽち", "みけ", "じろう", "さくら", "ゆき", "こん", "まる", "ぴよ", "ごん", "もも", "りん", "てつ", "なな"];
    const avs = ["🐱", "🐶", "🦊", "🐼", "🐸", "🐙", "🦄", "🐧", "🍙", "🍣", "🍩", "🌵", "👻", "🤖", "🎃", "🦖"];
    const players = Array.from({ length: n }, (_, i) => ({ id: "p" + i, name: names[i], avatar: avs[i], connected: true }));
    const seed = Number(new URLSearchParams(location.search).get("seed") || 12345);
    setTimeout(() => init({ me: "p0", players, hostId: "p0", isHost: true, seed, room: { code: "MOCK", gameId: "mock" } }), 0);
    // ダミーの参加者として action を送る補助: Yein.mockAction("p1", "tap", {...})
    api.mockAction = (from, name, data) => emit("action", { from, name, data });
    api.mockPlayers = players;
  }

  window.Yein = api;
})();
