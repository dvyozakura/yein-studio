// 投稿と審査の画面。倉庫（dev.yein.jp）に、yein のアカウントでログインして使う。
// 作者: 投稿の様子を見る・取り下げる。管理者: 待っている投稿を自分の Hub にダウンロードして遊び、掲載か見送りを決める。
import { h, icon, api, toast, fmtSize } from "/kit.js";
import { armButton } from "/history-view.js";

const fmtDate = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
export const STATUS = { pending: ["審査を待っています", "chip warn"], published: ["掲載されました", "chip ok"], rejected: ["見送り", "chip err"], withdrawn: ["取り下げた", "chip"], replaced: ["出し直した", "chip"] };
export const statusChip = (s) => h("span", { class: (STATUS[s.status] || ["", "chip"])[1] }, s.status === "published" && s.direct ? "直接公開されました" : (STATUS[s.status] || [s.status])[0]);

// ログインの入力（投稿の画面と、リリースの場面の両方で使う）
export function loginForm(onDone) {
  const idEl = h("input", { class: "input", id: "dp-id", autocomplete: "username", autocapitalize: "off", spellcheck: "false", maxlength: "40" });
  const pwEl = h("input", { class: "input", id: "dp-pw", type: "password", autocomplete: "current-password", maxlength: "200" });
  const err = h("p", { class: "err", role: "alert", hidden: true, style: "color:var(--danger);font-weight:700;font-size:12.5px" });
  const btn = h("button", { class: "btn primary", type: "submit" }, "ログイン");
  const form = h("form", { class: "login-form", novalidate: true }, h("div", { class: "two" }, h("div", { class: "field" }, h("label", { for: "dp-id" }, "yein の ID"), idEl), h("div", { class: "field" }, h("label", { for: "dp-pw" }, "パスワード"), pwEl)), err, h("div", { class: "row" }, btn), h("p", { class: "doc-note" }, "yein.jp のアカウントと同じものです。パスワードは、確かめるために yein へ送るだけで、Hub にも倉庫にも残しません。"));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!idEl.value.trim() || !pwEl.value) { err.textContent = "ID とパスワードを入れてください"; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = "確かめています";
    const r = await api("POST", "/depot/login", { loginId: idEl.value.trim(), password: pwEl.value });
    btn.disabled = false; btn.textContent = "ログイン"; pwEl.value = "";
    if (!r.ok) { err.textContent = r.error || "ログインできませんでした"; err.hidden = false; return; }
    onDone(r);
  });
  return form;
}

export function depotView(root, { go }) {
  let me = null, admin = null, dead = false;
  const notes = new Map();
  const box = h("div", { class: "doc", style: "max-width:860px;margin:0 auto;padding:36px 28px 64px" });
  root.append(h("div", { class: "page" }, box));
  async function load() {
    me = await api("GET", "/depot");
    admin = me.ok && me.user?.admin ? await api("POST", "/depot/admin/overview") : null;
    if (!dead) draw();
  }
  const act = async (path, body, done) => { const r = await api("POST", path, body); if (!r.ok) { toast(r.error || "うまくいきませんでした", true); return null; } if (done) toast(done); await load(); return r; };
  function subRow(s, extra) {
    return h("li", {}, h("div", { class: "hist-main" }, h("span", { class: "tile small", "aria-hidden": "true" }, s.icon), h("b", {}, s.name), h("code", { class: "ver" }, `${s.gameId} v${s.version}`), statusChip(s), h("span", { class: "hist-meta num" }, `${fmtDate(s.at)}・${s.files}個・${fmtSize(s.bytes)}${extra?.by ? "・" + s.by : ""}`), s.note ? h("p", {}, s.note) : null, s.adminNote ? h("p", {}, h("b", {}, "管理者から: "), s.adminNote) : null, extra?.warn && s.warnings.length ? h("details", { class: "more", style: "flex-basis:100%;border:0;padding:0" }, h("summary", {}, `チェックの注意 ${s.warnings.length}件`), h("ul", { class: "plain", style: "font-size:12.5px;color:var(--ink-2)" }, s.warnings.map((w) => h("li", {}, w)))) : null), extra?.acts || null);
  }
  function draw() {
    box.textContent = "";
    box.append(h("section", { class: "doc-sec" }, h("h1", { style: "font-size:22px" }, "投稿と審査"), h("p", { class: "doc-lead" }, "作ったゲームを yein に出す所です。投稿するのは「リリース」（プロジェクトを開いて、まん中の「リリース」の場面で作ります）。管理者が遊んで確かめてから、yein に並びます。")));
    if (!me.ok) { box.append(h("div", { class: "callout bad" }, h("b", {}, "yein開発ポータルの様子を読めませんでした"), h("p", {}, me.error || ""), h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: load }, icon("refresh"), "もう一度")))); return; }
    // ---- アカウント ----
    box.append(h("section", { class: "doc-sec" }, h("h2", {}, "アカウント"),
      me.user ? h("div", { class: "row" }, h("span", {}, h("b", {}, me.user.loginId), " としてログイン中", me.user.admin ? h("span", { class: "chip host", style: "margin-left:8px" }, "管理者") : null), h("span", { style: "flex:1" }), h("button", { class: "btn quiet", type: "button", onclick: () => act("/depot/logout", {}, "ログアウトしました") }, "ログアウト")) : [me.expired ? h("p", { class: "doc-note" }, "ログインの期限が切れました。もう一度ログインしてください。") : null, loginForm(() => { toast("ログインしました"); load(); })],
      h("p", { class: "doc-note" }, "yein開発ポータルの場所: ", h("code", {}, me.url))));
    if (!me.user) return;
    // ---- 自分の投稿 ----
    box.append(h("section", { class: "doc-sec" }, h("h2", {}, "自分の投稿"),
      me.submissions.length ? h("ul", { class: "hist" }, me.submissions.map((s) => subRow(s, { acts: s.status === "pending" ? h("div", { class: "hist-acts" }, armButton("取り下げる", "もう一度で取り下げる", () => act("/depot/withdraw", { id: s.id }, "取り下げました"), "btn quiet")) : null }))) : h("p", { class: "doc-note" }, "まだ投稿はありません。プロジェクトを開いて「リリース」の場面から投稿できます。"),
      me.games.length ? h("p", { class: "doc-note" }, "あなたのゲーム: ", me.games.map((g) => `${g.id}（${g.stage === "direct" ? "直接公開" : "審査あり"}・上限 ${Math.round(g.limitBytes / 1048576)}MB${g.live ? "・いま v" + g.live.version : ""}）`).join("、")) : null));
    if (!admin) return;
    // ---- 審査（管理者）----
    if (!admin.ok) { box.append(h("div", { class: "callout bad" }, h("b", {}, "審査の一覧を読めませんでした"), h("p", {}, admin.error || ""))); return; }
    const pend = admin.pending.map((s) => {
      const note = h("input", { class: "input", placeholder: "作者へのメモ（なくてもよい）", maxlength: "500", value: notes.get(s.id) || "", "aria-label": "作者へのメモ", oninput: (e) => notes.set(s.id, e.target.value) });
      const tryBtn = h("button", { class: "btn primary", type: "button", onclick: async () => { tryBtn.disabled = true; tryBtn.textContent = "ダウンロードしています"; const r = await api("POST", "/depot/admin/fetch", { id: s.id }); tryBtn.disabled = false; tryBtn.textContent = "ダウンロードして試す"; if (!r.ok) return toast(r.error || "ダウンロードできませんでした", true); go("/p/" + r.project); } }, "ダウンロードして試す");
      return subRow(s, { by: true, warn: true, acts: h("div", { class: "review-acts" }, note, h("div", { class: "hist-acts" }, tryBtn, armButton("掲載する", "もう一度で yein に掲載", () => act("/depot/admin/decide", { id: s.id, action: "publish", note: notes.get(s.id) || "" }, `${s.name} を掲載しました`)), armButton("見送る", "もう一度で見送る", () => act("/depot/admin/decide", { id: s.id, action: "reject", note: notes.get(s.id) || "" }, "見送りました"), "btn quiet"))) });
    });
    box.append(h("section", { class: "doc-sec" }, h("h2", {}, "審査（管理者）"),
      h("p", { class: "doc-lead" }, "「ダウンロードして試す」で、この Hub にプロジェクト（review-…）として入り、ふつうのプレビューで遊べます。ゲームは囲いの中で動きます。決めたら、試した写しは消えます。"),
      admin.canPublish ? null : h("div", { class: "callout bad" }, h("b", {}, "yein開発ポータルに YEIN_GAMES_DIR が決まっていないので、掲載はできません")),
      pend.length ? h("ul", { class: "hist review" }, pend) : h("p", { class: "doc-note" }, "待っている投稿はありません。")));
    // ---- ゲームごとの設定 ----
    const games = admin.games.map((g) => {
      const stage = h("select", { class: "input", "aria-label": "段階", style: "width:auto" }, [["review", "審査あり"], ["direct", "直接公開"]].map(([v, n]) => h("option", { value: v, selected: g.stage === v }, n)));
      const mb = h("input", { class: "input", type: "number", min: "1", max: "1024", value: Math.round(g.limitBytes / 1048576), style: "width:86px", "aria-label": "容量の上限（MB）" });
      const owners = h("input", { class: "input", value: g.owners.join(", "), "aria-label": "作者（yein の ID。コンマで区切る）", style: "min-width:140px;flex:1" });
      return h("li", {}, h("div", { class: "hist-main" }, h("code", { class: "ver" }, g.id), h("span", { class: "hist-meta" }, g.live ? `いま v${g.live.version}（${fmtDate(g.live.at)}）` : "まだ掲載していない")), h("div", { class: "review-acts" }, h("div", { class: "row", style: "gap:6px" }, stage, mb, h("span", {}, "MB"), owners), h("div", { class: "hist-acts" }, h("button", { class: "btn", type: "button", onclick: () => act("/depot/admin/game", { id: g.id, stage: stage.value, limitMB: Number(mb.value) || 100, owners: owners.value.split(/[,、\s]+/).filter(Boolean) }, "設定を変えました") }, "この設定にする"), g.live ? armButton("yein から外す", "もう一度で yein から外す", () => act("/depot/admin/unpublish", { id: g.id }, `${g.id} を yein から外しました`), "btn quiet") : null)));
    });
    box.append(h("section", { class: "doc-sec" }, h("h2", {}, "ゲームごとの設定（管理者）"), h("p", { class: "doc-lead" }, "「直接公開」にすると、そのゲームの更新は、チェックを通ればそのまま yein に出ます（新しいゲームと、yoin を使うゲームは、いつも審査あり）。容量は 1GB（1024MB）まで上げられます。"), games.length ? h("ul", { class: "hist review" }, games) : h("p", { class: "doc-note" }, "まだゲームはありません。")));
    box.append(h("section", { class: "doc-sec" }, h("h2", {}, "記録"), admin.log.length ? h("ul", { class: "plain log-plain" }, admin.log.slice(0, 30).map((l) => h("li", {}, h("span", { class: "num" }, fmtDate(l.at)), " ", h("b", {}, l.who), " ", l.what, " ", l.detail))) : h("p", { class: "doc-note" }, "まだ記録はありません。")));
  }
  box.append(h("p", { class: "loading" }, "yein開発ポータルの様子を読み込んでいます"));
  load();
  return { destroy() { dead = true; } };
}
