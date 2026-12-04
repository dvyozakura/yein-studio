// 遊び方ページ（rule.html）を、ブロックの並びから作る。出てくるものは必ず yein の標準の型になる。
// 下書きは <project>/rule.yein.json に置く（リリースには入れない）。
package main

import (
	"fmt"
	"regexp"
	"strings"
)

var (
	reBold     = regexp.MustCompile(`\*\*([^*\n]+)\*\*`)
	reSrc      = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*(/[A-Za-z0-9][A-Za-z0-9._-]*)*\.(png|jpg|jpeg|webp|gif|svg)$`)
	reCard     = regexp.MustCompile(`^(?:[shdc](?:A|[2-9]|10|J|Q|K)|joker-red|joker-black|back-pink|back-navy|back-green)$`)
	reParas    = regexp.MustCompile(`\n\s*\n`)
	blockTypes = []string{"heading", "text", "win", "steps", "point", "tips", "faq", "image", "table", "cards"}
)

// 文の中で使える書き方は **太字** だけ。改行は <br>
func inline(s string) string {
	return strings.ReplaceAll(reBold.ReplaceAllString(esc(strings.TrimSpace(s)), "<b>$1</b>"), "\n", "<br>")
}
func limitArr(v any, n int) []any {
	a := asArr(v)
	if len(a) > n {
		a = a[:n]
	}
	return a
}

// 受け取った下書きを、決まった形に整える（知らない項目・長すぎるものは落とす）
func cleanDoc(doc *OMap) *OMap {
	blocks := []any{}
	for _, raw := range limitArr(doc.Get("blocks"), 200) {
		b := asObj(raw)
		if b == nil {
			continue
		}
		t := jsStr(b.Get("t"))
		switch t {
		case "heading":
			blocks = append(blocks, obj("t", t, "text", strings.TrimSpace(strText(b.Get("text"), 60))))
		case "text", "win":
			blocks = append(blocks, obj("t", t, "text", strText(b.Get("text"), 2000)))
		case "point":
			blocks = append(blocks, obj("t", t, "label", strings.TrimSpace(strText(b.Get("label"), 20)), "text", strText(b.Get("text"), 1000)))
		case "steps":
			items := []any{}
			for _, x := range limitArr(b.Get("items"), 30) {
				xo := asObj(x)
				items = append(items, obj("title", strings.TrimSpace(strText(xo.Get("title"), 80)), "text", strText(xo.Get("text"), 600)))
			}
			blocks = append(blocks, obj("t", t, "items", items))
		case "tips":
			items := []any{}
			for _, x := range limitArr(b.Get("items"), 30) {
				items = append(items, strText(x, 400))
			}
			blocks = append(blocks, obj("t", t, "items", items))
		case "faq":
			items := []any{}
			for _, x := range limitArr(b.Get("items"), 30) {
				xo := asObj(x)
				items = append(items, obj("q", strings.TrimSpace(strText(xo.Get("q"), 200)), "a", strText(xo.Get("a"), 800)))
			}
			blocks = append(blocks, obj("t", t, "items", items))
		case "image":
			src := jsStr(b.Get("src"))
			if !reSrc.MatchString(src) {
				src = ""
			}
			blocks = append(blocks, obj("t", t, "src", src, "alt", strings.TrimSpace(strText(b.Get("alt"), 120)), "caption", strings.TrimSpace(strText(b.Get("caption"), 200))))
		case "table":
			cols := 2
			if isArr(b.Get("head")) {
				cols = len(asArr(b.Get("head")))
			}
			if cols < 1 {
				cols = 1
			}
			if cols > 6 {
				cols = 6
			}
			row := func(r any) []any {
				out := make([]any, cols)
				a := asArr(r)
				for i := range out {
					var c any
					if i < len(a) {
						c = a[i]
					}
					out[i] = strings.TrimSpace(strText(c, 200))
				}
				return out
			}
			rows := []any{}
			for _, r := range limitArr(b.Get("rows"), 40) {
				rows = append(rows, row(r))
			}
			blocks = append(blocks, obj("t", t, "head", row(b.Get("head")), "rows", rows))
		case "cards":
			cards := []any{}
			for _, c := range asArr(b.Get("cards")) {
				if reCard.MatchString(jsStr(c)) && len(cards) < 13 {
					cards = append(cards, jsStr(c))
				}
			}
			blocks = append(blocks, obj("t", t, "cards", cards, "caption", strings.TrimSpace(strText(b.Get("caption"), 200))))
		}
	}
	return obj("lead", strings.TrimSpace(strText(doc.Get("lead"), 400)), "blocks", blocks)
}
func defaultDoc(game *OMap) *OMap {
	return obj("lead", jsStr(game.Get("description")), "blocks", []any{
		obj("t", "heading", "text", "勝ち負け"), obj("t", "win", "text", "**どうなったら勝ちか**を、ここに書きます。"),
		obj("t", "heading", "text", "遊び方"), obj("t", "steps", "items", []any{obj("title", "最初にすること", "text", "ここに説明を書きます。"), obj("title", "次にすること", "text", "ここに説明を書きます。")}),
		obj("t", "heading", "text", "コツ"), obj("t", "tips", "items", []any{"うまく遊ぶコツを書きます。"}),
	})
}
func blockHTML(b *OMap) string {
	text := jsStr(b.Get("text"))
	caption := func() string {
		if c := jsStr(b.Get("caption")); c != "" {
			return "<figcaption>" + esc(c) + "</figcaption>"
		}
		return ""
	}
	switch jsStr(b.Get("t")) {
	case "text":
		out := []string{}
		for _, p := range reParas.Split(text, -1) {
			if p = strings.TrimSpace(p); p != "" {
				out = append(out, "    <p>"+inline(p)+"</p>")
			}
		}
		return strings.Join(out, "\n")
	case "win":
		if strings.TrimSpace(text) != "" {
			return `    <div class="win">` + inline(text) + "</div>"
		}
	case "point":
		if strings.TrimSpace(text) != "" {
			label := ""
			if l := jsStr(b.Get("label")); l != "" {
				label = "<b>" + esc(l) + "</b>　"
			}
			return `    <div class="point">` + label + inline(text) + "</div>"
		}
	case "steps":
		li := []string{}
		for _, x := range asArr(b.Get("items")) {
			xo := asObj(x)
			title, tx := jsStr(xo.Get("title")), jsStr(xo.Get("text"))
			if title == "" && strings.TrimSpace(tx) == "" {
				continue
			}
			p := ""
			if strings.TrimSpace(tx) != "" {
				p = "<p>" + inline(tx) + "</p>"
			}
			li = append(li, "      <li><b>"+esc(title)+"</b>"+p+"</li>")
		}
		if len(li) > 0 {
			return "    <ol class=\"steps\">\n" + strings.Join(li, "\n") + "\n    </ol>"
		}
	case "tips":
		li := []string{}
		for _, x := range asArr(b.Get("items")) {
			if s := jsStr(x); strings.TrimSpace(s) != "" {
				li = append(li, "      <li>"+inline(s)+"</li>")
			}
		}
		if len(li) > 0 {
			return "    <ul class=\"tips\">\n" + strings.Join(li, "\n") + "\n    </ul>"
		}
	case "faq":
		d := []string{}
		for _, x := range asArr(b.Get("items")) {
			xo := asObj(x)
			q, a := jsStr(xo.Get("q")), jsStr(xo.Get("a"))
			if q == "" && strings.TrimSpace(a) == "" {
				continue
			}
			d = append(d, "      <dt>"+esc(q)+"</dt><dd>"+inline(a)+"</dd>")
		}
		if len(d) > 0 {
			return "    <dl class=\"faq\">\n" + strings.Join(d, "\n") + "\n    </dl>"
		}
	case "image":
		if src := jsStr(b.Get("src")); src != "" {
			return `    <figure class="fig"><img src="` + esc(src) + `" alt="` + esc(b.Get("alt")) + `" loading="lazy">` + caption() + "</figure>"
		}
	case "table":
		head, rows := asArr(b.Get("head")), asArr(b.Get("rows"))
		anyHead := false
		for _, c := range head {
			if jsStr(c) != "" {
				anyHead = true
			}
		}
		if len(rows) == 0 && !anyHead {
			return ""
		}
		h := ""
		if anyHead {
			h = "<thead><tr>"
			for _, c := range head {
				h += "<th>" + esc(c) + "</th>"
			}
			h += "</tr></thead>"
		}
		body := ""
		for _, r := range rows {
			body += "<tr>"
			for _, c := range asArr(r) {
				body += "<td>" + inline(jsStr(c)) + "</td>"
			}
			body += "</tr>"
		}
		return `    <div class="table-wrap"><table>` + h + "<tbody>" + body + "</tbody></table></div>"
	case "cards":
		cards := asArr(b.Get("cards"))
		if len(cards) > 0 {
			imgs := ""
			for _, c := range cards {
				imgs += `<img src="cards/` + jsStr(c) + `.svg" alt="" style="width:56px;height:auto">`
			}
			return `    <figure class="fig"><div style="display:flex;flex-wrap:wrap;gap:6px;justify-content:center">` + imgs + "</div>" + caption() + "</figure>"
		}
	}
	return ""
}

// game: game.json の中身。id: ゲームの ID
func renderRule(game *OMap, id string, docIn *OMap) string {
	doc := cleanDoc(docIn)
	name := jsStr(game.Get("name"))
	if name == "" {
		name = id
	}
	name = esc(name)
	lo := int(numOr(game.Get("minPlayers"), 1))
	hi := int(numOr(game.Get("maxPlayers"), float64(lo)))
	players := fmt.Sprintf("%d〜%d人", lo, hi)
	if lo == hi {
		players = fmt.Sprintf("%d人", lo)
	}
	tags := ""
	for i, t := range toStrings(game.Get("tags")) {
		if i < 3 {
			tags += "<li>#" + esc(t) + "</li>"
		}
	}
	icon := jsStr(game.Get("icon"))
	if icon == "" {
		icon = "🎲"
	}
	icon = esc(icon)
	if ic, ok := game.Get("iconImage").(string); ok && reSrc.MatchString(ic) {
		icon = `<img src="` + esc(ic) + `" alt="" width="96" height="96" style="width:100%;height:100%;display:block;border-radius:22%">`
	}
	type section struct {
		title string
		parts []string
	}
	var secs []section
	cur := section{}
	for _, raw := range asArr(doc.Get("blocks")) {
		b := asObj(raw)
		if jsStr(b.Get("t")) == "heading" {
			if cur.title != "" || len(cur.parts) > 0 {
				secs = append(secs, cur)
			}
			cur = section{title: jsStr(b.Get("text"))}
			continue
		}
		if h := blockHTML(b); h != "" {
			cur.parts = append(cur.parts, h)
		}
	}
	if cur.title != "" || len(cur.parts) > 0 {
		secs = append(secs, cur)
	}
	bodies := []string{}
	for _, s := range secs {
		if len(s.parts) == 0 {
			continue
		}
		h2 := ""
		if s.title != "" {
			h2 = "    <h2>" + esc(s.title) + "</h2>\n"
		}
		bodies = append(bodies, "  <section>\n"+h2+strings.Join(s.parts, "\n")+"\n  </section>")
	}
	lead := jsStr(doc.Get("lead"))
	if lead == "" {
		lead = jsStr(game.Get("description"))
	}
	return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>` + name + `のルール - yein</title>
<meta name="description" content="` + esc(game.Get("description")) + `">
<link rel="icon" href="/icon.svg?v=2" type="image/svg+xml">
<link rel="stylesheet" href="/rule-base.css">
</head>
<body>
<header class="rh"><a class="back" href="/">yein</a><span class="crumb">› ゲームのルール</span></header>
<main class="rule">
  <div class="hero">
    <div class="icon">` + icon + `</div>
    <h1>` + name + `</h1>
    <p class="lead">` + inline(lead) + `</p>
    <ul class="meta"><li>👥 ` + players + `</li><li>⏱ 約` + fmt.Sprint(int(numOr(game.Get("minutes"), 5))) + `分</li>` + tags + `</ul>
  </div>

` + strings.Join(bodies, "\n\n") + `

  <a class="play" href="/r/new?game=` + esc(id) + `">このゲームで部屋を作る</a>
  <p class="rf">yein ・ <a href="/">トップへ</a></p>
</main>
</body>
</html>
`
}

// 文字の並び（[]any でも []string でも）
func toStrings(v any) []string {
	switch a := v.(type) {
	case []string:
		return a
	case []any:
		out := make([]string, 0, len(a))
		for _, x := range a {
			out = append(out, jsStr(x))
		}
		return out
	}
	return nil
}
