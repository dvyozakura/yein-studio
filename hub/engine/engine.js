// yein エンジンの「動かす部品」。Hub のエンジンで作ったゲームに入る（ゲームのフォルダに engine.js として写される）。
// ・ホストの画面がゲームを進める。みんなの値は state で全員へ、ひとりずつの値は本人にだけ送る（ほかの人の端末には届かない）。
// ・切れた人が戻ったら、今の state と自分の値をもらい直して、同じ画面になる。
// ・Hub の編集画面でも、同じ描き方（renderScreen）を使う。
(function (g) {
  "use strict";
  var RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  var SUIT_NAME = { s: "スペード", h: "ハート", d: "ダイヤ", c: "クラブ" };
  var isJoker = function (c) { return typeof c === "string" && c.indexOf("joker") === 0; };
  var cardOk = function (c) { return c === "joker-red" || c === "joker-black" || (typeof c === "string" && "shdc".indexOf(c[0]) >= 0 && RANKS.indexOf(c.slice(1)) >= 0); };
  var cardValue = function (c) { return isJoker(c) ? 0 : RANKS.indexOf(String(c).slice(1)) + 1; };
  var cardName = function (c) { return isJoker(c) ? "ジョーカー" : (SUIT_NAME[c[0]] || "") + "の" + c.slice(1); };
  var clone = function (v) { return v == null ? v : JSON.parse(JSON.stringify(v)); };
  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  var toNum = function (v) { var n = Number(v); return isFinite(n) ? n : 0; };
  var initOf = function (v) {
    if (v.type === "number") return toNum(v.init);
    if (v.type === "bool") return v.init === true || v.init === "true" || v.init === "はい";
    if (v.type === "cards" || v.type === "list") return Array.isArray(v.init) ? v.init.slice() : [];
    return v.init == null ? "" : String(v.init);
  };
  var show = function (v) {
    if (Array.isArray(v)) return v.map(function (x) { return cardOk(x) ? cardName(x) : String(x); }).join("、");
    if (v === true) return "はい"; if (v === false) return "いいえ";
    return v == null ? "" : String(v);
  };
  var compare = function (a, op, b) {
    if (Array.isArray(a)) a = a.length;
    var na = Number(a), nb = Number(b), num = a !== "" && b !== "" && isFinite(na) && isFinite(nb) && typeof a !== "boolean";
    if (typeof a === "boolean") b = b === true || b === "true" || b === "はい";
    switch (op) {
      case "=": return num ? na === nb : String(a) === String(b);
      case "≠": return num ? na !== nb : String(a) !== String(b);
      case "<": return na < nb; case ">": return na > nb; case "≤": return na <= nb; case "≥": return na >= nb;
    }
    return false;
  };

  // ---------- 描く（遊ぶときも、Hub の編集画面も同じ）----------
  // view = { project, st(みんなの様子), mine(自分の値 { v, ans }), players, me, hostId, design, sel, onUi(part, kind, value), drafts }
  function resolver(view, extra) {
    var p = view.project, st = view.st, byName = {};
    (p.vars || []).forEach(function (v) { byName[v.name] = v; });
    var nameOf = function (id) { var x = (view.players || []).filter(function (q) { return q.id === id; })[0]; return x ? x.name : ""; };
    return function (name) {
      name = String(name).trim();
      if (extra && Object.prototype.hasOwnProperty.call(extra, name)) return extra[name];
      var v = byName[name];
      if (v) return v.scope === "player" ? (view.mine && view.mine.v && v.id in view.mine.v ? view.mine.v[v.id] : initOf(v)) : (st.v && v.id in st.v ? st.v[v.id] : initOf(v));
      switch (name) {
        case "自分の名前": return nameOf(view.me);
        case "自分のyoin": { var meP = (view.players || []).filter(function (q) { return q.id === view.me; })[0]; return meP && meP.yoin != null ? meP.yoin : 0; }
        case "場のyoin": return st.pot || 0;
        case "番の人": return nameOf(st.turn);
        case "ホストの名前": return nameOf(view.hostId);
        case "人数": return (view.players || []).filter(function (q) { return q.connected !== false; }).length;
        case "残り時間": return st.endAt ? Math.max(0, Math.ceil((st.endAt - Date.now()) / 1000)) : 0;
      }
      return "";
    };
  }
  function fill(text, get) { return String(text == null ? "" : text).replace(/\{([^{}]+)\}/g, function (m, n) { return show(get(n)); }); }
  function visible(part, view, get) {
    var s = part.show || {}, st = view.st, who = s.who || "all";
    var answered = function (id) { return !!(st.ans && st.ans[id] && st.ans[id][view.me]); };
    if (who === "host" && view.me !== view.hostId) return false;
    if (who === "notHost" && view.me === view.hostId) return false;
    if (who === "turn" && st.turn !== view.me) return false;
    if (who === "notTurn" && st.turn === view.me) return false;
    if (who === "answered" && !answered(s.part)) return false;
    if (who === "notAnswered" && answered(s.part)) return false;
    if (s.if && s.if.name) { if (!compare(get(s.if.name), s.if.op || "=", fill(s.if.value, get))) return false; }
    return true;
  }
  function cardImg(code, back) { var i = el("img", "pcard" + (code ? "" : " down")); i.src = "cards/" + (code && cardOk(code) ? code : "back-" + (back || "pink")) + ".svg"; i.alt = code ? cardName(code) : "裏のカード"; i.draggable = false; return i; }
  function renderPart(part, view, get) {
    var st = view.st, wrap = el("div", "yp yp-" + part.type + (part.css ? " " + part.css : "")), ui = view.onUi || function () {};
    wrap.setAttribute("data-part", part.id);
    if (part.style) wrap.style.cssText = part.style;
    var mineAns = view.mine && view.mine.ans ? view.mine.ans[part.id] : undefined;
    var done = !!(st.ans && st.ans[part.id] && st.ans[part.id][view.me]);
    switch (part.type) {
      case "text": { var t = el("div", "yt yt-" + (part.kind || "body"), fill(part.text, get)); if (part.align) t.style.textAlign = part.align; wrap.appendChild(t); break; }
      case "button": { var b = el("button", "ybtn" + (part.kind === "ghost" ? " ghost" : ""), fill(part.label || "ボタン", get)); b.type = "button"; b.onclick = function () { ui(part, "press"); }; wrap.appendChild(b); break; }
      case "choices": {
        var box = el("div", "ychoices" + (Number(part.columns) === 2 ? " two" : ""));
        String(part.options || "").split("\n").map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (o, i) {
          var c = el("button", "ychoice" + (done && mineAns && mineAns.i === i ? " on" : ""), fill(o, get)); c.type = "button";
          if (part.once !== false && done) c.disabled = true;
          c.onclick = function () { ui(part, "choose", i); };
          box.appendChild(c);
        });
        wrap.appendChild(box); break;
      }
      case "input": {
        var row = el("div", "yinput"), inp = el("input"), send = el("button", "ybtn small", part.label || "送る"); send.type = "button";
        inp.type = part.kind === "number" ? "number" : "text"; inp.placeholder = fill(part.placeholder || "", get); inp.maxLength = 200;
        if (part.kind === "number") inp.inputMode = "numeric";
        var drafts = view.drafts || {};
        inp.value = done && mineAns ? show(mineAns.v) : drafts[part.id] || "";
        inp.oninput = function () { drafts[part.id] = inp.value; };
        var go = function () { if (inp.value === "") return; ui(part, "input", inp.value); if (part.once === false) { inp.value = ""; drafts[part.id] = ""; } };
        send.onclick = go; inp.onkeydown = function (e) { if (e.key === "Enter") go(); };
        if (part.once !== false && done) { inp.disabled = true; send.disabled = true; }
        row.appendChild(inp); row.appendChild(send); wrap.appendChild(row); break;
      }
      case "image": { if (part.src) { var im = el("img", "yimg"); im.src = part.src; im.alt = part.alt || ""; if (part.width) im.style.width = Math.max(10, Math.min(100, toNum(part.width))) + "%"; wrap.appendChild(im); } else if (view.design) wrap.appendChild(el("div", "yempty", "画像（右で選びます）")); break; }
      case "spacer": wrap.classList.add(part.grow === false ? "fixed" : "grow"); if (part.grow === false) wrap.style.height = Math.max(4, Math.min(200, toNum(part.size) || 16)) + "px"; break;
      case "timer": {
        var bar = el("div", "ytimer"), fillEl = el("i"), lab = el("span");
        bar.appendChild(fillEl); wrap.appendChild(bar); wrap.appendChild(lab);
        wrap.setAttribute("data-timer", "1");
        var total = st.total || 1, left = st.endAt ? Math.max(0, st.endAt - Date.now()) : view.design ? total * 600 : 0;
        fillEl.style.width = Math.min(100, (left / (total * 1000)) * 100) + "%"; lab.textContent = st.endAt || view.design ? "あと " + Math.ceil(left / 1000) + "秒" : "";
        break;
      }
      case "players": case "ranking": {
        var list = el("div", "ylist"), vdef = (view.project.vars || []).filter(function (v) { return v.name === part.value; })[0];
        var rows = (view.players || []).map(function (p) { var val = vdef && st.pub && st.pub[vdef.id] ? st.pub[vdef.id][p.id] : undefined; if (val === undefined && vdef) val = initOf(vdef); return { p: p, val: val }; });
        if (part.type === "ranking") rows.sort(function (a, b) { return (part.order === "asc" ? 1 : -1) * (toNum(Array.isArray(a.val) ? a.val.length : a.val) - toNum(Array.isArray(b.val) ? b.val.length : b.val)); });
        rows.forEach(function (r, i) {
          var it = el("div", "yitem" + (st.turn === r.p.id && part.type === "players" ? " on" : "") + (part.type === "ranking" && i === 0 ? " win" : "") + (r.p.connected === false ? " off" : ""));
          if (part.type === "ranking") it.appendChild(el("b", "yno", String(i + 1)));
          it.appendChild(el("span", "yav", r.p.avatar || "🙂")); it.appendChild(el("span", "ygrow", r.p.name));
          if (part.mark === "answered" && part.part) it.appendChild(el("span", "ysub", st.ans && st.ans[part.part] && st.ans[part.part][r.p.id] ? "✓" : "…"));
          if (part.type === "players" && st.turn === r.p.id) it.appendChild(el("span", "ysub", "番"));
          if (vdef) it.appendChild(el("b", "", Array.isArray(r.val) ? r.val.length + "枚" : show(r.val) + (part.unit || "")));
          list.appendChild(it);
        });
        wrap.appendChild(list); break;
      }
      case "hand": {
        var hv = get(part.value), hand = el("div", "yhand");
        if (!Array.isArray(hv)) hv = [];
        if (view.design && !hv.length) hv = ["sA", "h7", "dQ", "c10", "s3"];
        hv.forEach(function (c) { var bt = el("button", "ycard"); bt.type = "button"; bt.appendChild(cardImg(c)); if (part.pick === false) bt.disabled = true; bt.onclick = function () { ui(part, "card", c); }; hand.appendChild(bt); });
        if (!hv.length) hand.appendChild(el("div", "yempty", "カードはありません"));
        wrap.appendChild(hand); break;
      }
      case "pile": {
        var pv = get(part.value), pile = el("div", "ypile");
        if (!Array.isArray(pv)) pv = [];
        if (view.design && !pv.length) pv = ["h10", "s4", "dK"];
        if (part.face === "all") pv.forEach(function (c) { pile.appendChild(cardImg(c)); });
        else if (pv.length) pile.appendChild(cardImg(part.face === "back" ? null : pv[pv.length - 1], part.back));
        else pile.appendChild(el("div", "yslot"));
        if (part.count !== false) pile.appendChild(el("span", "ysub", pv.length + "枚"));
        wrap.appendChild(pile); break;
      }
    }
    return wrap;
  }
  function renderScreen(root, view, extra) {
    var p = view.project, st = view.st, scr = (p.screens || []).filter(function (s) { return s.id === st.scr; })[0] || (p.screens || [])[0];
    var get = resolver(view, extra), box = el("div", "yscreen");
    root.textContent = "";
    if (!scr) { root.appendChild(el("div", "yempty", "画面がありません")); return; }
    var rowEl = null, rowPer = 0;
    (scr.parts || []).forEach(function (part) {
      var vis = visible(part, view, get);
      if (!vis && !view.design) return;
      var n = renderPart(part, view, get);
      if (view.design) { if (!vis) n.classList.add("yhidden"); if (view.sel === part.id) n.classList.add("ysel"); }
      var per = part.w === "half" ? 2 : part.w === "third" ? 3 : 0;
      if (!per) { rowEl = null; box.appendChild(n); return; }
      if (!rowEl || rowPer !== per || rowEl.children.length >= per) { rowEl = el("div", "yrow"); rowPer = per; box.appendChild(rowEl); }
      rowEl.appendChild(n);
    });
    if (view.design && !(scr.parts || []).length) box.appendChild(el("div", "yempty", "まだ部品がありません。左の「部品を足す」から置きます"));
    root.appendChild(box);
  }
  function applyTheme(p) {
    var t = p.theme || {}, r = document.documentElement.style, set = function (k, v) { if (v) r.setProperty(k, v); else r.removeProperty(k); };
    set("--y-accent", t.accent); set("--y-bg", t.bg); set("--y-ink", t.ink); set("--y-card", t.card);
    set("--y-radius", t.radius != null && t.radius !== "" ? toNum(t.radius) + "px" : ""); set("--y-size", t.size ? toNum(t.size) + "px" : "");
    document.body.style.backgroundImage = t.bgImage ? 'url("' + String(t.bgImage).replace(/["\\\n]/g, "") + '")' : "";
    var s = document.getElementById("y-custom-css"); if (!s) { s = document.createElement("style"); s.id = "y-custom-css"; document.head.appendChild(s); }
    s.textContent = t.css || "";
  }

  // ---------- 遊ぶ ----------
  // スクリプトのファイル（scripts/*.js）は、index.html の中に1つずつ入っている。export default で出したものを覚えておく
  var loaded = {};
  function script(file, body) {
    var exp = {};
    try { body(exp); loaded[file] = exp["default"] && typeof exp["default"] === "object" ? exp["default"] : {}; }
    catch (e) { loaded[file] = {}; console.error("[エンジン] " + file + " の読みこみでエラー: " + (e && e.message ? e.message : e)); }
  }
  // links = { game: "scripts/game.js", parts: { 部品のid: ファイル }, screens: { 画面のid: ファイル } }
  function start(project, setup, links) {
    var root = document.getElementById("yein-engine") || document.body.appendChild(el("div"));
    root.id = "yein-engine"; applyTheme(project);
    links = links || {};
    var S = { game: loaded[links.game] || {}, parts: {}, screens: {}, all: [] };
    Object.keys(links.parts || {}).forEach(function (id) { S.parts[id] = loaded[links.parts[id]] || {}; });
    Object.keys(links.screens || {}).forEach(function (id) { S.screens[id] = loaded[links.screens[id]] || {}; });
    Object.keys(loaded).forEach(function (f) { S.all.push({ file: f, obj: loaded[f] }); });
    g.Yein.connect().then(function (yein) { run(project, setup, yein, root, S); });
  }
  function run(project, setup, yein, root, S) {
    var afterAsync = null; // ホストが入れる: 待つ形（async）の関数が終わったら、もう一度みんなに配る
    var call = function (obj, name, file, a, b) { if (obj && typeof obj[name] === "function") { try { var out = obj[name](a, b); if (out && typeof out.then === "function") out.then(function () { if (afterAsync) afterAsync(); }, function (e) { console.error("[エンジン] " + (file || "スクリプト") + " の " + name + " でエラー: " + (e && e.message ? e.message : e)); if (afterAsync) afterAsync(); }); } catch (e) { console.error("[エンジン] " + (file || "スクリプト") + " の " + name + " でエラー: " + (e && e.message ? e.message : e)); } } };
    var vars = project.vars || [], byName = {}, parts = {}, partByName = {}, screenByName = {};
    vars.forEach(function (v) { byName[v.name] = v; });
    (project.screens || []).forEach(function (s) { screenByName[s.name] = s; (s.parts || []).forEach(function (p) { parts[p.id] = { part: p, screen: s.id }; if (p.name) partByName[p.name] = p; }); });
    var startScreen = (project.screens || []).filter(function (s) { return s.id === project.start; })[0] || (project.screens || [])[0];
    var st = yein.state || null, mine = { v: {}, ans: {} }, drafts = {}, lastDraw = "";
    var view = function () { return { project: project, st: st, mine: mine, players: yein.players, me: yein.me.id, hostId: yein.hostId, drafts: drafts, onUi: function (part, kind, value) { yein.action("ui", { p: part.id, k: kind, v: value }); } }; };
    function draw(force) {
      if (!st) { root.textContent = ""; root.appendChild(el("div", "yempty", "ホストを待っています")); return; }
      var key = JSON.stringify([st, mine, yein.players.map(function (p) { return [p.id, p.connected, p.name]; }), yein.hostId]);
      if (!force && key === lastDraw) return; lastDraw = key;
      var ae = document.activeElement, focusPart = ae && ae.closest ? ae.closest("[data-part]") : null, fid = focusPart && ae.tagName === "INPUT" ? focusPart.getAttribute("data-part") : null;
      renderScreen(root, view());
      drawHooks();
      if (fid) { var again = root.querySelector('[data-part="' + fid + '"] input'); if (again && !again.disabled) { again.focus(); try { again.setSelectionRange(again.value.length, again.value.length); } catch (e) {} } }
    }
    setInterval(function () { // 残り時間は、決まった「終わる時刻」から各自の端末で描く
      if (!st) return;
      var nodes = root.querySelectorAll("[data-timer]"); if (!nodes.length) return;
      var total = st.total || 1, left = st.endAt ? Math.max(0, st.endAt - Date.now()) : 0;
      for (var i = 0; i < nodes.length; i++) { nodes[i].querySelector("i").style.width = Math.min(100, (left / (total * 1000)) * 100) + "%"; nodes[i].querySelector("span").textContent = st.endAt ? "あと " + Math.ceil(left / 1000) + "秒" : ""; }
    }, 200);
    // みんなの端末で動く所: 部品を描いたあとに、その部品のスクリプトの onDraw(el, info) を呼ぶ（動き・音・自分だけの見た目）
    function drawHooks() {
      var get = resolver(view()), info = { value: get, me: yein.me.id, isHost: yein.isHost, players: yein.players, turn: st.turn, screen: st.scr, say: function (t) { toast(t); } };
      Object.keys(S.parts).forEach(function (id) { var n = root.querySelector('[data-part="' + id + '"]'); if (n) call(S.parts[id], "onDraw", "部品のスクリプト", n, info); });
      call(S.screens[st.scr], "onDraw", "画面のスクリプト", root, info); call(S.game, "onDraw", "game.js", root, info);
    }
    var toast = function (text) { try { yein.toast(String(text)); } catch (e) {} };
    var hostResume = null; // ホストが読み込み直したとき: 届いた state が、覚えておいた続きと同じものか確かめる
    yein.on("state", function (s) { if (yein.isHost) { if (hostResume) hostResume(s); return; } st = s; draw(); });
    yein.on("players", function () { draw(true); if (host) host.playersChanged(); });
    yein.on("to", function (m) {
      if (m.name === "pv") { mine = m.data || { v: {}, ans: {} }; draw(); }
      else if (m.name === "say") toast(m.data && m.data.text);
      else if (m.name === "yoin" && m.from === yein.hostId && m.data) { // yoin を場に出す。たのめるのはホストだけ（ほかの人からのたのみは聞かない）
        var rid = m.data.rid, n = Math.floor(Number(m.data.n));
        var done = function (r) { yein.action("yoinDone", { rid: rid, ok: !!(r && r.ok !== false), error: r && r.error ? String(r.error) : "", total: r && r.total, pot: r && r.pot }); };
        if (!(n > 0)) return done({ ok: false, error: "数が正しくありません" });
        try { yein.yoin.stake(n).then(done, function () { done({ ok: false, error: "yoin を出せませんでした" }); }); } catch (e) { done({ ok: false, error: "yoin を出せませんでした" }); }
      }
    });
    yein.on("event", function (m) { if (m.name === "say") toast(m.data && m.data.text); });
    var host = yein.isHost ? makeHost() : null;
    if (!yein.isHost) yein.action("pv?", {}); // 戻ってきたとき、自分の値をもらい直す
    draw(true);

    // ---- ホストだけ: 進行 ----
    function makeHost() {
      var sec = {}; // ホストだけが持つ値（game.secret）。みんなの端末には送らない
      var pv = {}, handlers = [], dirtyShared = false, dirtyPv = {}, running = 0, KEY = "yein-engine-host";
      var ids = function () { return yein.players.filter(function (p) { return p.connected !== false; }).map(function (p) { return p.id; }); };
      var slot = function (id) { if (!pv[id]) { pv[id] = { v: {}, ans: {} }; vars.forEach(function (v) { if (v.scope === "player") pv[id].v[v.id] = initOf(v); }); } return pv[id]; };
      var need = function (name) { var v = byName[String(name)]; if (!v) throw new Error("「" + name + "」という値はありません"); return v; };
      var pid = function (p) { return p && typeof p === "object" ? p.id : p; };
      function fresh() {
        st = { id: Math.random().toString(36).slice(2, 10), scr: startScreen ? startScreen.id : null, v: {}, pub: {}, turn: null, order: ids(), endAt: null, total: 0, ans: {}, over: false };
        vars.forEach(function (v) { if (v.scope !== "player") st.v[v.id] = initOf(v); });
        pv = {}; sec = {}; ids().forEach(slot); dirtyShared = true; ids().forEach(function (id) { dirtyPv[id] = true; });
      }
      // ひとりずつの値のうち「みんなに見せる」ものは、state にも入れる（順位表・人の一覧で使う）
      function publish() { st.pub = {}; vars.forEach(function (v) { if (v.scope === "player" && v.open) { st.pub[v.id] = {}; Object.keys(pv).forEach(function (id) { st.pub[v.id][id] = v.type === "cards" && v.open === "count" ? (pv[id].v[v.id] || []).length : pv[id].v[v.id]; }); } }); }
      function flush() {
        if (running) return;
        publish();
        try { localStorage.setItem(KEY, JSON.stringify({ st: st, pv: pv, sec: sec })); } catch (e) {}
        yein.setState(clone(st)); dirtyShared = false;
        Object.keys(dirtyPv).forEach(function (id) { if (id === yein.me.id) mine = clone(slot(id)); yein.to(id, "pv", clone(slot(id))); });
        dirtyPv = {}; draw();
      }
      function fire(type, ctx) {
        running++;
        try {
          handlers.forEach(function (h) { if (h.type !== type) return; if (h.part && (!ctx.part || (ctx.part.name !== h.part && ctx.part.id !== h.part))) return; if (h.screen && h.screen !== ctx.screen) return; try { h.fn(ctx); } catch (e) { console.error("[エンジン] 「" + type + "」のルールでエラー: " + (e && e.message ? e.message : e)); } });
          (project.rules || []).forEach(function (r) { try { runRule(r, type, ctx); } catch (e) { console.error("[エンジン] ルール「" + (r.name || r.id) + "」でエラー: " + (e && e.message ? e.message : e)); } });
          // スクリプトのファイル: 部品 → 画面 → ゲーム全体 の順に、決まった名前の関数を呼ぶ
          var m = METHOD[type];
          if (m) {
            if (ctx.part) call(S.parts[ctx.part.id], m, "部品「" + (ctx.part.name || ctx.part.id) + "」のスクリプト", api, ctx);
            if (type === "screen") call(S.screens[ctx.screen], "onShow", "画面のスクリプト", api, ctx);
            call(S.game, type === "start" ? "onStart" : type === "timeup" ? "onTimeUp" : type === "turn" ? "onTurn" : type === "screen" ? "onScreen" : m, "game.js", api, ctx);
          }
        } finally { running--; }
      }
      function dispatch(type, ctx) { fire(type, ctx || {}); flush(); }
      var ctxValues = function (ctx) { var x = {}; if (ctx.player) { var q = yein.player(ctx.player); x["押した人"] = q ? q.name : ""; x["その人"] = q ? q.name : ""; } if ("value" in ctx) x["答え"] = ctx.value; if ("index" in ctx) x["答えの番号"] = ctx.index + 1; if (ctx.card) { x["カード"] = ctx.card; x["カードの数"] = cardValue(ctx.card); } return x; };
      // 値を読む（ルールの中）。ひとりずつの値は「きっかけを起こした人」のもの
      function reader(ctx) {
        var extra = ctxValues(ctx), base = resolver({ project: project, st: st, mine: ctx.player ? slot(ctx.player) : { v: {}, ans: {} }, players: yein.players, me: ctx.player || yein.me.id, hostId: yein.hostId }, extra);
        return function (name) { name = String(name).trim(); if (name === "答えた人数") return ctx.part && st.ans[ctx.part.id] ? Object.keys(st.ans[ctx.part.id]).length : 0; return base(name); };
      }
      function value(text, get) {
        if (typeof text !== "string") return text;
        var m = /^\s*\{([^{}]+)\}\s*$/.exec(text); if (m) return get(m[1]);
        var s = fill(text, get); return s !== "" && isFinite(Number(s)) ? Number(s) : s;
      }
      function runRule(r, type, ctx) {
        var on = r.on || {};
        if (on.type !== type) return;
        if (on.part && (!ctx.part || ctx.part.id !== on.part)) return;
        if (on.screen && ctx.screen !== on.screen) return;
        var get = reader(ctx);
        if (!(r.when || []).every(function (c) { return !c.name || compare(get(c.name), c.op || "=", value(c.value, get)); })) return;
        (r.do || []).forEach(function (a) { act(a, ctx, reader(ctx)); });
      }
      function act(a, ctx, get) {
        var v, who = ctx.player;
        switch (a.t) {
          case "set": v = need(a.name); if (v.scope === "player") { if (a.all) api.players().forEach(function (p) { api.of(p.id).set(v.name, value(a.value, get)); }); else if (who) api.of(who).set(v.name, value(a.value, get)); } else api.set(v.name, value(a.value, get)); break;
          case "add": v = need(a.name); if (v.scope === "player") { if (who) api.of(who).add(v.name, toNum(value(a.value, get))); } else api.add(v.name, toNum(value(a.value, get))); break;
          case "show": api.show(a.screen); break;
          case "nextTurn": api.nextTurn(); break;
          case "firstTurn": api.setTurn(a.who === "actor" && who ? who : a.who === "random" ? api.pick(ids()) : ids()[0]); break;
          case "timer": api.timer(toNum(value(a.value, get))); break;
          case "stopTimer": api.stopTimer(); break;
          case "clearAnswers": api.clearAnswers(a.part || null); break;
          case "deck": api.set(a.name, api.shuffle(api.newDeck(toNum(a.jokers)))); break;
          case "deal": api.deal(a.from, a.to, toNum(value(a.value, get))); break;
          case "draw": if (who) api.draw(a.from, who, a.to, toNum(value(a.value, get)) || 1); break;
          case "play": if (who && ctx.card) api.moveCard(who, a.from, ctx.card, a.to); break;
          case "say": api.say(fill(a.text, get)); break;
          case "tell": if (who) api.tell(who, fill(a.text, get)); break;
          case "end": api.end({ by: a.name, order: a.order, title: a.title ? fill(a.title, get) : "" }); break;
          case "call": fire("call:" + a.name, ctx); break;
        }
      }
      var touch = function () { dirtyShared = true; };
      var yoinWait = {}, yoinSeq = 0;
      afterAsync = function () { flush(); };
      var METHOD = { start: "onStart", press: "onPress", choose: "onChoose", input: "onInput", card: "onCard", allAnswered: "onAllAnswered", timeup: "onTimeUp", turn: "onTurn", screen: "onScreen" };
      var api = {
        // ルールと同じ読み方: {値の名前} の入った文を埋める / 値を読む（ひとりずつの値は、きっかけの人のもの）
        read: function (name, e) { return reader(e || {})(name); },
        text: function (template, e) { return fill(template, reader(e || {})); },
        // --- みんなの値 ---
        get: function (name) { var v = need(name); if (v.scope === "player") throw new Error("「" + name + "」は、ひとりずつの値です。game.of(人).get を使います"); return clone(st.v[v.id]); },
        set: function (name, val) { var v = need(name); if (v.scope === "player") throw new Error("「" + name + "」は、ひとりずつの値です。game.of(人).set を使います"); st.v[v.id] = clone(val); touch(); },
        add: function (name, n) { api.set(name, toNum(api.get(name)) + toNum(n)); },
        // --- ひとりずつの値 ---
        of: function (p) { var id = pid(p), s = slot(id); return { get: function (name) { return clone(s.v[need(name).id]); }, set: function (name, val) { s.v[need(name).id] = clone(val); dirtyPv[id] = true; touch(); }, add: function (name, n) { this.set(name, toNum(this.get(name)) + toNum(n)); } }; },
        players: function () { return yein.players.filter(function (p) { return p.connected !== false; }).map(function (p) { return { id: p.id, name: p.name }; }); },
        name: function (p) { var q = yein.player(pid(p)); return q ? q.name : ""; },
        // --- 画面・番・時間 ---
        show: function (name) { var s = screenByName[name] || (project.screens || []).filter(function (x) { return x.id === name; })[0]; if (!s) throw new Error("「" + name + "」という画面はありません"); if (st.scr === s.id) return; st.scr = s.id; touch(); fire("screen", { screen: s.id }); },
        screen: function () { var s = (project.screens || []).filter(function (x) { return x.id === st.scr; })[0]; return s ? s.name : ""; },
        turn: function () { return st.turn; },
        setTurn: function (p) { st.turn = pid(p) || null; if (st.order.indexOf(st.turn) < 0 && st.turn) st.order.push(st.turn); touch(); if (st.turn) fire("turn", { player: st.turn }); },
        nextTurn: function () { var order = st.order.filter(function (id) { return ids().indexOf(id) >= 0; }); if (!order.length) return; var i = order.indexOf(st.turn); api.setTurn(order[(i + 1) % order.length]); },
        timer: function (sec) { sec = Math.max(1, Math.min(3600, toNum(sec))); st.endAt = Date.now() + sec * 1000; st.total = sec; touch(); },
        stopTimer: function () { st.endAt = null; touch(); },
        // --- 答え（選択肢・入力）---
        answers: function (partName) { var p = partByName[partName] || (parts[partName] && parts[partName].part); var out = {}; if (p) Object.keys(pv).forEach(function (id) { if (pv[id].ans[p.id]) out[id] = pv[id].ans[p.id].v; }); return out; },
        clearAnswers: function (partName) { var p = partName ? partByName[partName] || (parts[partName] && parts[partName].part) : null; Object.keys(pv).forEach(function (id) { if (p) delete pv[id].ans[p.id]; else pv[id].ans = {}; dirtyPv[id] = true; }); if (p) delete st.ans[p.id]; else st.ans = {}; touch(); },
        // --- カード ---
        newDeck: function (jokers) { var out = []; "shdc".split("").forEach(function (s) { RANKS.forEach(function (r) { out.push(s + r); }); }); if (jokers >= 1) out.push("joker-red"); if (jokers >= 2) out.push("joker-black"); return out; },
        shuffle: function (list) { var a = (list || []).slice(); for (var i = a.length - 1; i > 0; i--) { var k = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[k]; a[k] = t; } return a; },
        deal: function (from, to, n) { var deck = api.get(from) || []; api.players().forEach(function (p) { var o = api.of(p.id), hand = o.get(to) || []; for (var i = 0; i < n && deck.length; i++) hand.push(deck.pop()); o.set(to, hand); }); api.set(from, deck); },
        draw: function (from, p, to, n) { var deck = api.get(from) || [], o = api.of(p), hand = o.get(to) || [], got = []; for (var i = 0; i < (n || 1) && deck.length; i++) { var c = deck.pop(); hand.push(c); got.push(c); } o.set(to, hand); api.set(from, deck); return got; },
        moveCard: function (p, from, card, to) { var o = api.of(p), hand = o.get(from) || [], i = hand.indexOf(card); if (i < 0) return false; hand.splice(i, 1); o.set(from, hand); var pile = api.get(to) || []; pile.push(card); api.set(to, pile); return true; },
        top: function (name) { var a = api.get(name) || []; return a.length ? a[a.length - 1] : null; },
        cardValue: cardValue, cardSuit: function (c) { return isJoker(c) ? null : String(c)[0]; }, cardName: cardName,
        // --- 知らせる・終える ---
        say: function (text) { yein.event("say", { text: String(text).slice(0, 200) }); },
        tell: function (p, text) { yein.to(pid(p), "say", { text: String(text).slice(0, 200) }); },
        end: function (o) {
          o = o || {}; var v = o.by ? need(o.by) : null, list = yein.players.map(function (p) { var val = v ? (v.scope === "player" ? slot(p.id).v[v.id] : st.v[v.id]) : 0; return { playerId: p.id, n: Array.isArray(val) ? val.length : toNum(val), raw: val }; });
          list.sort(function (a, b) { return (o.order === "asc" ? 1 : -1) * (a.n - b.n); });
          st.over = true; try { localStorage.removeItem(KEY); } catch (e) {}
          yein.end({ title: o.title || (project.name || "") + " 結果", ranking: list.map(function (r) { return { playerId: r.playerId, label: v ? show(Array.isArray(r.raw) ? r.raw.length + "枚" : r.raw) : "" }; }) });
        },
        random: function (n) { return 1 + Math.floor(Math.random() * Math.max(1, toNum(n))); },
        // --- yoin（賭ける）。どれも「await」で待つ。増やせるのは、みんなが場に出した分だけ（yein の決まり）---
        yoin: {
          balance: function (p) { var q = yein.player(pid(p)); return q && q.yoin != null ? q.yoin : null; }, // その人の残高（登録していない人は null）
          stake: function (p, n) { var id = pid(p), rid = ++yoinSeq; return new Promise(function (resolve) { var t = setTimeout(function () { delete yoinWait[rid]; resolve({ ok: false, error: "返事がありませんでした" }); }, 15000); yoinWait[rid] = { from: id, done: function (r) { clearTimeout(t); if (r.ok && typeof r.pot === "number") { st.pot = r.pot; touch(); } resolve(r); } }; yein.to(id, "yoin", { rid: rid, n: Math.floor(toNum(n)) }); }); },
          pot: function () { return yein.yoin.pot().then(function (r) { if (r && typeof r.pot === "number") { st.pot = r.pot; touch(); } return r && r.ok !== false ? r.pot || 0 : 0; }); },
          payout: function (map) { return yein.yoin.payout(map).then(function (r) { if (r && r.ok !== false) { st.pot = typeof r.pot === "number" ? r.pot : 0; touch(); } return r; }); }, // { 人: 数 }。場にある分まで
          refund: function () { return yein.yoin.refund().then(function (r) { if (r && r.ok !== false) { st.pot = 0; touch(); } return r; }); },
        },
        // --- ひみつの値。ホストの画面だけが持つ（山札・伏せたカードなど、のぞかれたくないもの）---
        secret: { get: function (key) { return clone(sec[String(key)]); }, set: function (key, val) { sec[String(key)] = clone(val); touch(); } },
        pick: function (list) { return list && list.length ? list[Math.floor(Math.random() * list.length)] : null; },
        // きっかけ: start / press / choose / input / card / allAnswered / timeup / screen / turn
        on: function (type, a, b) { var fn = typeof a === "function" ? a : b, part = typeof a === "function" ? null : a; if (typeof fn === "function") handlers.push({ type: String(type), part: part || null, fn: fn }); },
        restart: function () { fresh(); fire("start", {}); },
      };
      // 参加者からの操作。届いたものは必ず確かめる
      yein.on("action", function (m) {
        var from = m.from, d = m.data || {};
        if (m.name === "pv?") { if (pv[from]) yein.to(from, "pv", clone(pv[from])); return; }
        if (m.name === "yoinDone") { var w = yoinWait[d.rid]; if (w && w.from === from) { delete yoinWait[d.rid]; w.done({ ok: !!d.ok, error: d.error ? String(d.error).slice(0, 100) : "", total: Number(d.total) || 0, pot: typeof d.pot === "number" ? d.pot : undefined }); } return; }
        if (m.name !== "ui" || !st || st.over) return;
        var info = parts[d.p]; if (!info || info.screen !== st.scr) return;
        var part = info.part, me = slot(from);
        var get = resolver({ project: project, st: st, mine: me, players: yein.players, me: from, hostId: yein.hostId });
        if (!visible(part, { st: st, me: from, hostId: yein.hostId }, get)) return; // 見えていない部品は押せない
        var ctx = { part: part, player: from, screen: st.scr };
        var answer = function (val, extra) { if (part.once !== false) { if (me.ans[part.id]) return false; me.ans[part.id] = extra || { v: val }; if (!st.ans[part.id]) st.ans[part.id] = {}; st.ans[part.id][from] = true; dirtyPv[from] = true; touch(); } return true; };
        if (d.k === "press" && part.type === "button") dispatch("press", ctx);
        else if (d.k === "choose" && part.type === "choices") {
          var opts = String(part.options || "").split("\n").map(function (s) { return s.trim(); }).filter(Boolean), i = Number(d.v);
          if (!(i >= 0 && i < opts.length && Math.floor(i) === i)) return;
          ctx.index = i; ctx.value = fill(opts[i], get);
          if (!answer(ctx.value, { v: ctx.value, i: i })) return;
          fire("choose", ctx); allAnswered(part); flush();
        } else if (d.k === "input" && part.type === "input") {
          var text = String(d.v == null ? "" : d.v).slice(0, 200); if (text === "") return;
          ctx.value = part.kind === "number" ? toNum(text) : text;
          if (!answer(ctx.value)) return;
          fire("input", ctx); allAnswered(part); flush();
        } else if (d.k === "card" && part.type === "hand" && part.pick !== false) {
          var hv = byName[part.value]; if (!hv || hv.scope !== "player" || (me.v[hv.id] || []).indexOf(d.v) < 0) return; // 自分の手にあるカードだけ
          ctx.card = d.v; dispatch("card", ctx);
        }
      });
      function allAnswered(part) { if (part.once === false) return; var a = st.ans[part.id] || {}; if (ids().length && ids().every(function (id) { return a[id]; })) fire("allAnswered", { part: part, screen: st.scr }); }
      setInterval(function () { if (st && st.endAt && !st.over && Date.now() >= st.endAt) { st.endAt = null; touch(); dispatch("timeup", { screen: st.scr }); } }, 250);
      // 始める（ホストが読み込み直したときは、覚えておいた続きから）
      try { if (typeof setup === "function") setup(api); } catch (e) { console.error("[エンジン] スクリプトの準備でエラー: " + (e && e.message ? e.message : e)); }
      S.all.forEach(function (x) { call(x.obj, "setup", x.file, api); }); // どのファイルでも、setup(game) があれば最初に1回呼ぶ（game.on(...) を登録する所）
      var saved = null; try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}
      var begin = function () { hostResume = null; fresh(); dispatch("start", {}); };
      if (saved && saved.st && saved.st.id) {
        // 部屋に残っている state は、読み込みの少しあとに届く。同じ続きなら、そこから再開する
        var timer = setTimeout(begin, 600);
        hostResume = function (s) {
          clearTimeout(timer);
          if (s && s.id === saved.st.id) { hostResume = null; st = saved.st; pv = saved.pv || {}; sec = saved.sec || {}; ids().forEach(slot); mine = clone(slot(yein.me.id)); flush(); }
          else begin();
        };
        if (yein.state) hostResume(yein.state);
      } else begin();
      return { playersChanged: function () { var added = false; ids().forEach(function (id) { if (!pv[id]) { slot(id); dirtyPv[id] = true; added = true; } }); if (added) flush(); } };
    }
  }

  // ---------- Hub の編集画面で描く ----------
  function design(root) {
    var state = { project: null, screen: null, sel: null, as: "host" };
    var players = [{ id: "a", name: "あなた", avatar: "🐱", connected: true }, { id: "b", name: "たろう", avatar: "🐶", connected: true }, { id: "c", name: "はなこ", avatar: "🦊", connected: true }];
    function draw() {
      var p = state.project; if (!p) return;
      applyTheme(p);
      var st = { scr: state.screen, v: {}, pub: {}, turn: state.as === "turn" ? "a" : "b", order: ["a", "b", "c"], endAt: null, total: 30, ans: {} };
      (p.vars || []).forEach(function (v) { if (v.scope !== "player") st.v[v.id] = initOf(v); else if (v.open) { st.pub[v.id] = {}; players.forEach(function (q) { st.pub[v.id][q.id] = initOf(v); }); } });
      renderScreen(root, { project: p, st: st, mine: { v: {}, ans: {} }, players: players, me: "a", hostId: state.as === "guest" ? "b" : "a", design: true, sel: state.sel, drafts: {}, onUi: function () {} });
    }
    root.addEventListener("click", function (e) { var n = e.target.closest ? e.target.closest("[data-part]") : null; e.preventDefault(); e.stopPropagation(); g.parent.postMessage({ yeinDesign: true, select: n ? n.getAttribute("data-part") : null }, "*"); }, true);
    g.addEventListener("message", function (e) { if (e.source !== g.parent || !e.data || !e.data.yeinDesign) return; var d = e.data; if (d.project) state.project = d.project; if ("screen" in d) state.screen = d.screen; if ("sel" in d) state.sel = d.sel; if (d.as) state.as = d.as; draw(); if (d.sel) { var n = root.querySelector(".ysel"); if (n && n.scrollIntoView) n.scrollIntoView({ block: "nearest" }); } });
    // キーボードの操作は Hub に渡す（この中を押したあとでも、Hub のショートカットが効くように）
    g.addEventListener("keydown", function (e) { var k = e.key; if (!(e.ctrlKey || e.metaKey || e.altKey || k === "Delete" || k === "Backspace" || k === "ArrowUp" || k === "ArrowDown" || k === "Escape")) return; e.preventDefault(); g.parent.postMessage({ yeinDesign: true, key: { key: k, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey } }, "*"); });
    g.parent.postMessage({ yeinDesign: true, ready: true }, "*");
  }

  g.YeinEngine = { start: start, script: script, design: design, renderScreen: renderScreen, version: 2 };
})(window);
