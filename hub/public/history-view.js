// リリース（投稿する版）とバックアップ（この時点に戻す）の画面。どちらも作者の PC の中に残す。
import { h, icon, api, toast, fmtSize } from "/kit.js";

const fmtDate = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
// 押しまちがいを防ぐボタン（確認ダイアログは使わない）。1回目で「もう一度で…」に変わり、3秒で元に戻る
export function armButton(label, armedLabel, run, cls = "btn") {
  let armed = false, timer = null;
  const b = h("button", { class: cls, type: "button" }, label);
  b.addEventListener("click", async () => {
    if (!armed) { armed = true; b.textContent = armedLabel; b.classList.add("armed"); timer = setTimeout(() => { armed = false; b.textContent = label; b.classList.remove("armed"); }, 3000); return; }
    clearTimeout(timer); armed = false; b.textContent = label; b.classList.remove("armed");
    b.disabled = true; try { await run(); } finally { b.disabled = false; }
  });
  return b;
}

export function historyView(root, { id, getProject, onChanged, go }) {
  let depot = null, sending = null;
  let data = null, bump = "patch", note = "", label = "", busy = false, blocked = null;
  const box = h("div", { class: "doc" });
  root.append(box);

  async function refresh() {
    const r = await api("GET", `/projects/${id}/history`);
    if (!r.ok) { box.textContent = ""; box.append(h("p", { class: "doc-note" }, r.error || "読み込めませんでした")); return; }
    data = r; draw();
    api("GET", "/depot").then((d) => { depot = d.ok ? d : null; if (data) draw(); }); // 投稿の様子（倉庫につながらなくても、リリースは使える）
  }
  async function submit(version) {
    if (sending) return; sending = version; draw();
    const r = await api("POST", "/depot/submit", { project: id, version });
    sending = null;
    if (!r.ok) { toast(r.error || "投稿できませんでした", true); if (r.problems?.length) blocked = r.problems; draw(); return; }
    toast(r.published ? `v${version} を yein に出しました（直接公開）` : `v${version} を投稿しました。管理者が確かめるのを待ちます`);
    refresh();
  }
  async function act(method, path, body, done) {
    if (busy) return; busy = true;
    const r = await api(method, `/projects/${id}${path}`, body);
    busy = false;
    if (!r.ok) { blocked = r.problems || null; toast(r.error || "うまくいきませんでした", true); if (blocked) draw(); return; }
    blocked = null; toast(done(r));
    await refresh();
    return r;
  }
  const SUB = { pending: ["審査を待っています", "chip warn"], published: ["掲載されました", "chip ok"], rejected: ["見送り", "chip err"], withdrawn: ["取り下げた", "chip"], replaced: ["出し直した", "chip"] };
  const subOf = (version) => depot?.submissions?.find((x) => x.gameId === id && x.version === version) || null;
  function draw() {
    const project = getProject();
    const errs = project.problems.filter((p) => p.level === "error"), warns = project.problems.filter((p) => p.level === "warn");
    const n = data.next;
    box.textContent = "";
    // ---- リリース ----
    const choices = n.first ? [["patch", "最初のリリース", n.patch, "ここから番号が始まります"]] : [["patch", "小さな直し", n.patch, "まちがいを直した・文を変えた"], ["minor", "機能を足した", n.minor, "新しい要素・ルールを足した"], ["major", "大きな作り直し", n.major, "遊び方が大きく変わった"]];
    if (!choices.some((c) => c[0] === bump)) bump = "patch";
    const noteEl = h("textarea", { class: "input", id: "rel-note", rows: "2", maxlength: "500", placeholder: "例: 2人でも遊べるようにした", oninput: (e) => { note = e.target.value; } }, note);
    const make = h("button", { class: "btn primary big", type: "button", disabled: errs.length > 0, onclick: async () => { const r = await act("POST", "/releases", { bump, note }, (x) => { note = ""; return `リリース v${x.release.version} を作りました`; }); if (r) onChanged(false); } }, `リリース v${n[bump]} を作る`);
    const list = (blocked || errs).filter((p) => p.level === "error");
    box.append(h("section", { class: "doc-sec" },
      h("h2", {}, "リリース"),
      h("p", { class: "doc-lead" }, "リリースは、投稿するための「版」です。番号を付けて、その時点のフォルダを zip にして、このパソコンに残します。"),
      h("div", { class: "pick", role: "radiogroup", "aria-label": "変化の大きさ" }, choices.map(([k, name, ver, hint]) => h("label", {}, h("input", { type: "radio", name: "bump", value: k, checked: bump === k, onchange: () => { bump = k; make.textContent = `リリース v${n[bump]} を作る`; } }), h("span", {}, h("b", {}, name, h("code", { class: "ver" }, "v" + ver)), h("span", {}, hint))))),
      h("div", { class: "field" }, h("label", { for: "rel-note" }, "変えたこと（メモ）"), noteEl),
      list.length ? h("div", { class: "callout bad" }, h("b", {}, "提出前チェックで止まっています。先に直してください"), h("ul", {}, list.map((p) => h("li", {}, p.file ? h("code", {}, p.file) : null, p.file ? " " : null, p.text)))) : warns.length ? h("p", { class: "doc-note" }, icon("warn"), ` 注意が ${warns.length}件あります（右の「提出前チェック」）。リリースは作れます。`) : null,
      h("div", { class: "row" }, make),
      data.releases.length ? h("ul", { class: "hist" }, data.releases.map((r, i) => h("li", {},
        h("div", { class: "hist-main" }, h("b", { class: "ver" }, "v" + r.version), h("span", { class: "hist-meta num" }, `${fmtDate(r.at)}・${r.files}個・${fmtSize(r.bytes)}`), r.note ? h("p", {}, r.note) : null),
        h("div", { class: "hist-acts" },
          subOf(r.version) ? h("span", { class: (SUB[subOf(r.version).status] || ["", "chip"])[1], title: subOf(r.version).adminNote || "" }, (SUB[subOf(r.version).status] || [subOf(r.version).status])[0]) : null,
          depot?.user ? h("button", { class: "btn" + (i === 0 && !subOf(r.version) ? " primary" : ""), type: "button", disabled: !!sending, onclick: () => submit(r.version) }, sending === r.version ? "送っています" : subOf(r.version) ? "もう一度投稿" : "投稿する") : h("button", { class: "btn", type: "button", onclick: () => go("/depot") }, "ログインして投稿"),
          h("a", { class: "btn quiet", href: `/api/projects/${id}/releases/${r.version}/zip`, download: `${id}-v${r.version}.zip` }, "zip を保存"),
          armButton("この版に戻す", "もう一度で戻す", async () => { const x = await act("POST", `/releases/${r.version}/restore`, null, () => `v${r.version} の中身に戻しました（戻す前の状態もバックアップに残っています）`); if (x) onChanged(true); }),
          i === 0 ? armButton("消す", "もう一度で消す", () => act("DELETE", `/releases/${r.version}`, null, () => `v${r.version} を消しました`), "btn quiet") : null)))) : h("p", { class: "doc-note" }, "まだリリースはありません。")));
    // ---- バックアップ ----
    const labelEl = h("input", { class: "input", id: "bk-label", maxlength: "80", placeholder: "例: カードの絵を変える前", value: label, oninput: (e) => { label = e.target.value; } });
    box.append(h("section", { class: "doc-sec" },
      h("h2", {}, "バックアップ"),
      h("p", { class: "doc-lead" }, "いまのフォルダの写しです。プレビューを始めるとき・リリースを作る前・戻す前には、Hub が自動で残します（自動は新しい20個まで）。"),
      h("div", { class: "row", style: "align-items:end" }, h("div", { class: "field", style: "flex:1;min-width:200px" }, h("label", { for: "bk-label" }, "名前（なくてもよい）"), labelEl), h("button", { class: "btn", type: "button", onclick: async () => { await act("POST", "/backups", { label }, () => { label = ""; return "いまの状態を残しました"; }); } }, "いまの状態を残す")),
      data.backups.length ? h("ul", { class: "hist" }, data.backups.map((b) => h("li", {},
        h("div", { class: "hist-main" }, h("b", { class: "num" }, fmtDate(b.at)), b.auto ? h("span", { class: "chip" }, "自動") : null, h("span", { class: "hist-meta num" }, `${b.files}個・${fmtSize(b.bytes)}`), b.label ? h("p", {}, b.label) : null),
        h("div", { class: "hist-acts" },
          armButton("この時点に戻す", "もう一度で戻す", async () => { const x = await act("POST", `/backups/${b.id}/restore`, null, () => "バックアップの中身に戻しました（戻す前の状態も残っています）"); if (x) onChanged(true); }),
          armButton("消す", "もう一度で消す", () => act("DELETE", `/backups/${b.id}`, null, () => "バックアップを消しました"), "btn quiet"))))) : h("p", { class: "doc-note" }, "まだバックアップはありません。")));
    box.append(h("p", { class: "doc-note" }, "リリースとバックアップは、プロジェクトの中の「.yein」フォルダに入ります。ゲームには入りません。"));
  }
  refresh();
  return { refresh };
}
