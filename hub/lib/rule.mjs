// 遊び方ページ（rule.html）を、ブロックの並びから作る。出てくるものは必ず yein の標準の型になる。
// 下書きは <project>/rule.yein.json に置く（リリースには入れない）。
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// 文の中で使える書き方は **太字** だけ。改行は <br>
const inline = (s) => esc(String(s ?? "").trim()).replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
const str = (v, max) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").replace(/\r/g, "").slice(0, max);
const SRC_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*\.(png|jpg|jpeg|webp|gif|svg)$/;
const CARD_RE = /^(?:[shdc](?:A|[2-9]|10|J|Q|K)|joker-red|joker-black|back-pink|back-navy|back-green)$/;
export const BLOCK_TYPES = ["heading", "text", "win", "steps", "point", "tips", "faq", "image", "table", "cards"];

// 受け取った下書きを、決まった形に整える（知らない項目・長すぎるものは落とす）
export function cleanDoc(doc) {
  const out = { lead: str(doc?.lead, 400).trim(), blocks: [] };
  for (const b of Array.isArray(doc?.blocks) ? doc.blocks.slice(0, 200) : []) {
    if (!b || typeof b !== "object") continue;
    switch (b.t) {
      case "heading": out.blocks.push({ t: "heading", text: str(b.text, 60).trim() }); break;
      case "text": case "win": out.blocks.push({ t: b.t, text: str(b.text, 2000) }); break;
      case "point": out.blocks.push({ t: "point", label: str(b.label, 20).trim(), text: str(b.text, 1000) }); break;
      case "steps": out.blocks.push({ t: "steps", items: (Array.isArray(b.items) ? b.items : []).slice(0, 30).map((x) => ({ title: str(x?.title, 80).trim(), text: str(x?.text, 600) })) }); break;
      case "tips": out.blocks.push({ t: "tips", items: (Array.isArray(b.items) ? b.items : []).slice(0, 30).map((x) => str(x, 400)) }); break;
      case "faq": out.blocks.push({ t: "faq", items: (Array.isArray(b.items) ? b.items : []).slice(0, 30).map((x) => ({ q: str(x?.q, 200).trim(), a: str(x?.a, 800) })) }); break;
      case "image": out.blocks.push({ t: "image", src: SRC_RE.test(String(b.src || "")) ? String(b.src) : "", alt: str(b.alt, 120).trim(), caption: str(b.caption, 200).trim() }); break;
      case "table": {
        const cols = Math.max(1, Math.min(6, Array.isArray(b.head) ? b.head.length : 2));
        const row = (r) => Array.from({ length: cols }, (_, i) => str(Array.isArray(r) ? r[i] : "", 200).trim());
        out.blocks.push({ t: "table", head: row(b.head), rows: (Array.isArray(b.rows) ? b.rows : []).slice(0, 40).map(row) }); break;
      }
      case "cards": out.blocks.push({ t: "cards", cards: (Array.isArray(b.cards) ? b.cards : []).filter((c) => CARD_RE.test(String(c))).slice(0, 13), caption: str(b.caption, 200).trim() }); break;
    }
  }
  return out;
}

export function defaultDoc(game) {
  return { lead: game?.description || "", blocks: [
    { t: "heading", text: "勝ち負け" }, { t: "win", text: "**どうなったら勝ちか**を、ここに書きます。" },
    { t: "heading", text: "遊び方" }, { t: "steps", items: [{ title: "最初にすること", text: "ここに説明を書きます。" }, { title: "次にすること", text: "ここに説明を書きます。" }] },
    { t: "heading", text: "コツ" }, { t: "tips", items: ["うまく遊ぶコツを書きます。"] },
  ] };
}

function block(b) {
  switch (b.t) {
    case "text": return b.text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `    <p>${inline(p)}</p>`).join("\n");
    case "win": return b.text.trim() ? `    <div class="win">${inline(b.text)}</div>` : "";
    case "point": return b.text.trim() ? `    <div class="point">${b.label ? `<b>${esc(b.label)}</b>　` : ""}${inline(b.text)}</div>` : "";
    case "steps": { const li = b.items.filter((x) => x.title || x.text.trim()).map((x) => `      <li><b>${esc(x.title)}</b>${x.text.trim() ? `<p>${inline(x.text)}</p>` : ""}</li>`); return li.length ? `    <ol class="steps">\n${li.join("\n")}\n    </ol>` : ""; }
    case "tips": { const li = b.items.filter((x) => x.trim()).map((x) => `      <li>${inline(x)}</li>`); return li.length ? `    <ul class="tips">\n${li.join("\n")}\n    </ul>` : ""; }
    case "faq": { const d = b.items.filter((x) => x.q || x.a.trim()).map((x) => `      <dt>${esc(x.q)}</dt><dd>${inline(x.a)}</dd>`); return d.length ? `    <dl class="faq">\n${d.join("\n")}\n    </dl>` : ""; }
    case "image": return b.src ? `    <figure class="fig"><img src="${esc(b.src)}" alt="${esc(b.alt)}" loading="lazy">${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ""}</figure>` : "";
    case "table": {
      if (!b.rows.length && !b.head.some(Boolean)) return "";
      const head = b.head.some(Boolean) ? `<thead><tr>${b.head.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead>` : "";
      return `    <div class="table-wrap"><table>${head}<tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    }
    case "cards": return b.cards.length ? `    <figure class="fig"><div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:center">${b.cards.map((c) => `<img src="cards/${c}.svg" alt="" style="width:56px;height:auto">`).join("")}</div>${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ""}</figure>` : "";
  }
  return "";
}

// game: game.json の中身。id: ゲームの ID
export function renderRule(game, id, docIn) {
  const doc = cleanDoc(docIn);
  const name = esc(game.name || id), desc = esc(game.description || "");
  const lo = Number(game.minPlayers) || 1, hi = Number(game.maxPlayers) || lo;
  const players = lo === hi ? `${lo}人` : `${lo}〜${hi}人`;
  const tags = (Array.isArray(game.tags) ? game.tags : []).slice(0, 3).map((t) => `<li>#${esc(t)}</li>`).join("");
  const icon = typeof game.iconImage === "string" && SRC_RE.test(game.iconImage) ? `<img src="${esc(game.iconImage)}" alt="" width="96" height="96" style="width:100%;height:100%;display:block;border-radius:22%">` : esc(game.icon || "🎲");
  // 見出しごとに <section> に分ける
  const sections = []; let cur = { title: "", parts: [] };
  for (const b of doc.blocks) {
    if (b.t === "heading") { if (cur.title || cur.parts.length) sections.push(cur); cur = { title: b.text, parts: [] }; continue; }
    const html = block(b); if (html) cur.parts.push(html);
  }
  if (cur.title || cur.parts.length) sections.push(cur);
  const body = sections.filter((s) => s.parts.length).map((s) => `  <section>\n${s.title ? `    <h2>${esc(s.title)}</h2>\n` : ""}${s.parts.join("\n")}\n  </section>`).join("\n\n");
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name}のルール - yein</title>
<meta name="description" content="${desc}">
<link rel="icon" href="/icon.svg?v=2" type="image/svg+xml">
<link rel="stylesheet" href="/rule-base.css">
</head>
<body>
<header class="rh"><a class="back" href="/">yein</a><span class="crumb">› ゲームのルール</span></header>
<main class="rule">
  <div class="hero">
    <div class="icon">${icon}</div>
    <h1>${name}</h1>
    <p class="lead">${inline(doc.lead || game.description || "")}</p>
    <ul class="meta"><li>👥 ${players}</li><li>⏱ 約${Number(game.minutes) || 5}分</li>${tags}</ul>
  </div>

${body}

  <a class="play" href="/r/new?game=${esc(id)}">このゲームで部屋を作る</a>
  <p class="rf">yein ・ <a href="/">トップへ</a></p>
</main>
</body>
</html>
`;
}
