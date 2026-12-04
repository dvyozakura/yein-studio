// エンジンのプロジェクト（project.yein.json）を整えて、ふつうの yein のゲーム（index.html + engine.js + engine.css）にする。
// project.yein.json は Hub だけが使う下書き（リリースには入れない）。ビルドした index.html が、投稿されるゲーム本体。
package main

import (
	"bytes"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

var (
	partTypes  = []string{"text", "button", "choices", "input", "image", "spacer", "timer", "players", "ranking", "hand", "pile"}
	varTypes   = []string{"number", "text", "bool", "cards", "list"}
	triggers   = []string{"start", "press", "choose", "input", "card", "allAnswered", "timeup", "screen", "turn"}
	actions    = []string{"set", "add", "show", "nextTurn", "firstTurn", "timer", "stopTimer", "clearAnswers", "deck", "deal", "draw", "play", "say", "tell", "end", "call"}
	ops        = []string{"=", "≠", "<", ">", "≤", "≥"}
	reID       = regexp.MustCompile(`^[A-Za-z0-9_-]{1,24}$`)
	reColor    = regexp.MustCompile(`^#[0-9a-fA-F]{3,8}$`)
	reScript   = regexp.MustCompile(`^scripts/[^/\\:*?"<>|.\x00-\x1f]{1,60}\.js$`) // scripts フォルダの直下の .js（日本語の名前でもよい）
	reBrace    = regexp.MustCompile(`[{}]`)
	reCssName  = regexp.MustCompile(`[^A-Za-z0-9_ -]`)
	reAngle    = regexp.MustCompile(`[<>]`)
	reEndStyle = regexp.MustCompile(`(?i)</style`)
	idSeq      int64
)

func newID(p string) string {
	t := strconv.FormatInt(time.Now().UnixMilli(), 36)
	if len(t) > 4 {
		t = t[len(t)-4:]
	}
	return p + t + strconv.FormatInt(atomic.AddInt64(&idSeq, 1)-1, 36)
}
func idOf(v any, fallback string) string {
	if s := jsStr(v); truthy(v) && reID.MatchString(s) {
		return s
	}
	return fallback
}
func clampF(n, lo, hi float64) float64 { return math.Max(lo, math.Min(hi, n)) }
func notFalse(v any) bool              { b, ok := v.(bool); return !(ok && !b) }

// 受け取った下書きを、決まった形に整える（知らない項目・長すぎるものは落とす）
func cleanProject(input any) *OMap {
	src := asObj(input)
	out := obj("engine", float64(1))
	vars, screens, rules := []any{}, []any{}, []any{}
	names := map[string]bool{}
	for _, raw := range limitArr(src.Get("vars"), 100) {
		v := asObj(raw)
		name := reBrace.ReplaceAllString(strings.TrimSpace(strText(v.Get("name"), 30)), "")
		if name == "" || names[name] {
			continue
		}
		names[name] = true
		typ := oneOf(v.Get("type"), varTypes, "number")
		var init any
		switch typ {
		case "number":
			init = numOr(v.Get("init"), 0)
		case "bool":
			init = v.Get("init") == true || v.Get("init") == "true"
		case "cards", "list":
			list := []any{}
			for _, x := range limitArr(v.Get("init"), 200) {
				list = append(list, strText(x, 100))
			}
			init = list
		default:
			init = strText(v.Get("init"), 500)
		}
		scope := "shared"
		if v.Get("scope") == "player" {
			scope = "player"
		}
		o := obj("id", idOf(v.Get("id"), newID("v")), "name", name, "scope", scope, "type", typ, "init", init)
		if scope == "player" && truthy(v.Get("open")) {
			if v.Get("open") == "count" {
				o.Set("open", "count")
			} else {
				o.Set("open", true)
			}
		}
		vars = append(vars, o)
	}
	cleanShow := func(raw any) *OMap {
		s := asObj(raw)
		if s == nil {
			return nil
		}
		o := obj("who", oneOf(s.Get("who"), []string{"all", "host", "notHost", "turn", "notTurn", "answered", "notAnswered"}, "all"))
		if truthy(s.Get("part")) {
			o.Set("part", idOf(s.Get("part"), ""))
		}
		if f := asObj(s.Get("if")); f != nil && truthy(f.Get("name")) {
			o.Set("if", obj("name", strText(f.Get("name"), 30), "op", oneOf(f.Get("op"), ops, "="), "value", strText(f.Get("value"), 200)))
		}
		if o.Get("who") == "all" && !o.Has("if") {
			return nil
		}
		return o
	}
	ids := map[string]bool{}
	uniq := func(id any, p string) string {
		x := idOf(id, newID(p))
		for ids[x] {
			x = newID(p)
		}
		ids[x] = true
		return x
	}
	for _, raw := range limitArr(src.Get("screens"), 40) {
		s := asObj(raw)
		name := strings.TrimSpace(strText(s.Get("name"), 30))
		if name == "" {
			name = "画面"
		}
		scr := obj("id", uniq(s.Get("id"), "s"), "name", name, "parts", []any{})
		parts := []any{}
		if sc := jsStr(s.Get("script")); reScript.MatchString(sc) {
			scr.Set("script", sc)
		}
		for _, rawP := range limitArr(s.Get("parts"), 60) {
			p := asObj(rawP)
			typ, _ := p.Get("type").(string)
			if p == nil || !inList(partTypes, typ) {
				continue
			}
			q := obj("id", uniq(p.Get("id"), "p"), "type", typ, "name", strings.TrimSpace(strText(p.Get("name"), 30)))
			if sc := jsStr(p.Get("script")); reScript.MatchString(sc) {
				q.Set("script", sc)
			}
			if sh := cleanShow(p.Get("show")); sh != nil {
				q.Set("show", sh)
			}
			if truthy(p.Get("css")) {
				q.Set("css", reCssName.ReplaceAllString(strText(p.Get("css"), 80), ""))
			}
			if truthy(p.Get("style")) {
				q.Set("style", reAngle.ReplaceAllString(strText(p.Get("style"), 600), ""))
			}
			if w := p.Get("w"); w == "half" || w == "third" {
				q.Set("w", w) // 横に並べる（半分・3分の1）
			}
			switch typ {
			case "text":
				q.Set("text", strText(p.Get("text"), 1000)).Set("kind", oneOf(p.Get("kind"), []string{"title", "body", "small", "big", "center", "box"}, "body"))
				if a, _ := p.Get("align").(string); a == "left" || a == "center" || a == "right" {
					q.Set("align", a)
				}
			case "button":
				q.Set("label", strText(p.Get("label"), 60)).Set("kind", oneOf(p.Get("kind"), []string{"primary", "ghost"}, "primary"))
			case "choices":
				cols := float64(1)
				if jsNum(p.Get("columns")) == 2 {
					cols = 2
				}
				q.Set("options", strText(p.Get("options"), 2000)).Set("once", notFalse(p.Get("once"))).Set("columns", cols)
			case "input":
				label := strText(p.Get("label"), 20)
				if label == "" {
					label = "送る"
				}
				q.Set("placeholder", strText(p.Get("placeholder"), 80)).Set("kind", oneOf(p.Get("kind"), []string{"text", "number"}, "text")).Set("label", label).Set("once", notFalse(p.Get("once")))
			case "image":
				srcS := jsStr(p.Get("src"))
				if !reSrc.MatchString(srcS) {
					srcS = ""
				}
				q.Set("src", srcS).Set("alt", strText(p.Get("alt"), 120)).Set("width", clampF(numOr(p.Get("width"), 100), 10, 100))
			case "spacer":
				q.Set("grow", notFalse(p.Get("grow"))).Set("size", clampF(numOr(p.Get("size"), 16), 4, 200))
			case "players", "ranking":
				q.Set("value", strText(p.Get("value"), 30)).Set("unit", strText(p.Get("unit"), 8))
				if typ == "ranking" {
					order := "desc"
					if p.Get("order") == "asc" {
						order = "asc"
					}
					q.Set("order", order)
				} else {
					mark := ""
					if p.Get("mark") == "answered" {
						mark = "answered"
					}
					q.Set("mark", mark)
					if truthy(p.Get("part")) {
						q.Set("part", idOf(p.Get("part"), ""))
					}
				}
			case "hand":
				q.Set("value", strText(p.Get("value"), 30)).Set("pick", notFalse(p.Get("pick")))
			case "pile":
				q.Set("value", strText(p.Get("value"), 30)).Set("face", oneOf(p.Get("face"), []string{"top", "back", "all"}, "top")).Set("back", oneOf(p.Get("back"), []string{"pink", "navy", "green"}, "pink")).Set("count", notFalse(p.Get("count")))
			}
			parts = append(parts, q)
		}
		scr.Set("parts", parts)
		screens = append(screens, scr)
	}
	if len(screens) == 0 {
		screens = append(screens, obj("id", uniq(nil, "s"), "name", "はじめの画面", "parts", []any{}))
	}
	start := screens[0].(*OMap).Get("id")
	for _, s := range screens {
		if s.(*OMap).Get("id") == src.Get("start") {
			start = src.Get("start")
		}
	}
	for _, raw := range limitArr(src.Get("rules"), 200) {
		r := asObj(raw)
		if r == nil {
			continue
		}
		ron := asObj(r.Get("on"))
		on := obj("type", oneOf(ron.Get("type"), triggers, "start"))
		if truthy(ron.Get("part")) {
			on.Set("part", idOf(ron.Get("part"), ""))
		}
		if truthy(ron.Get("screen")) {
			on.Set("screen", idOf(ron.Get("screen"), ""))
		}
		when, do := []any{}, []any{}
		for _, rc := range limitArr(r.Get("when"), 10) {
			if c := asObj(rc); c != nil && truthy(c.Get("name")) {
				when = append(when, obj("name", strText(c.Get("name"), 30), "op", oneOf(c.Get("op"), ops, "="), "value", strText(c.Get("value"), 200)))
			}
		}
		for _, ra := range limitArr(r.Get("do"), 40) {
			a := asObj(ra)
			t, _ := a.Get("t").(string)
			if a == nil || !inList(actions, t) {
				continue
			}
			x := obj("t", t)
			for _, k := range []string{"name", "from", "to"} {
				if a.Get(k) != nil {
					x.Set(k, strText(a.Get(k), 30))
				}
			}
			for _, k := range []string{"value", "text", "title"} {
				if a.Get(k) != nil {
					x.Set(k, strText(a.Get(k), 300))
				}
			}
			if a.Get("screen") != nil {
				x.Set("screen", strText(a.Get("screen"), 30))
			}
			if a.Get("part") != nil {
				x.Set("part", strText(a.Get("part"), 30))
			}
			if t == "firstTurn" {
				x.Set("who", oneOf(a.Get("who"), []string{"first", "actor", "random"}, "first"))
			}
			if t == "end" {
				order := "desc"
				if a.Get("order") == "asc" {
					order = "asc"
				}
				x.Set("order", order)
			}
			if t == "deck" {
				x.Set("jokers", clampF(numOr(a.Get("jokers"), 0), 0, 2))
			}
			if t == "set" && truthy(a.Get("all")) {
				x.Set("all", true)
			}
			do = append(do, x)
		}
		rules = append(rules, obj("id", idOf(r.Get("id"), newID("r")), "name", strings.TrimSpace(strText(r.Get("name"), 40)), "on", on, "when", when, "do", do))
	}
	theme := NewOMap()
	t := asObj(src.Get("theme"))
	for _, k := range []string{"accent", "bg", "ink", "card"} {
		if c := jsStr(t.Get(k)); truthy(t.Get(k)) && reColor.MatchString(c) {
			theme.Set(k, c)
		}
	}
	if t.Has("radius") && t.Get("radius") != "" && t.Get("radius") != nil {
		theme.Set("radius", clampF(numOr(t.Get("radius"), 0), 0, 40))
	}
	if truthy(t.Get("size")) {
		theme.Set("size", clampF(numOr(t.Get("size"), 16), 12, 24))
	}
	if bg := jsStr(t.Get("bgImage")); reSrc.MatchString(bg) {
		theme.Set("bgImage", bg)
	}
	if truthy(t.Get("css")) {
		theme.Set("css", reEndStyle.ReplaceAllString(strText(t.Get("css"), 50000), ""))
	}
	out.Set("vars", vars).Set("screens", screens).Set("start", start).Set("rules", rules).Set("script", strText(src.Get("script"), 200000)).Set("theme", theme)
	return out
}

func usesCards(p *OMap) bool {
	for _, s := range asArr(p.Get("screens")) {
		for _, x := range asArr(asObj(s).Get("parts")) {
			if t := asObj(x).Get("type"); t == "hand" || t == "pile" {
				return true
			}
		}
	}
	for _, v := range asArr(p.Get("vars")) {
		if asObj(v).Get("type") == "cards" {
			return true
		}
	}
	return false
}

// <script> の中に安全に入れる
var reEndScript = regexp.MustCompile(`(?i)</(script)`)

func inScript(s string) string {
	s = reEndScript.ReplaceAllString(s, `<\/$1`)
	s = strings.ReplaceAll(s, "<!--", `<\!--`)
	s = strings.ReplaceAll(s, " ", ` `)
	return strings.ReplaceAll(s, " ", ` `)
}

type scriptFile struct{ file, code string }

// scripts フォルダのファイルを読む
func readScripts(dir string) []scriptFile {
	out := []scriptFile{}
	ents, _ := os.ReadDir(filepath.Join(dir, "scripts"))
	names := []string{}
	for _, e := range ents {
		names = append(names, e.Name())
	}
	sort.Strings(names)
	for _, n := range names {
		file := "scripts/" + n
		if !reScript.MatchString(file) {
			continue
		}
		st, err := os.Stat(filepath.Join(dir, "scripts", n))
		if err != nil || !st.Mode().IsRegular() || st.Size() > 512*1024 {
			continue
		}
		b, err := os.ReadFile(filepath.Join(dir, "scripts", n))
		if err == nil {
			out = append(out, scriptFile{file, string(b)})
		}
	}
	return out
}

var reExportDefault = regexp.MustCompile(`(?m)^(\s*)export\s+default\b`)
var reNonASCII = regexp.MustCompile(`[^\x20-\x7e]`)

// スクリプトの「export default」を、エンジンに渡す形に直す（ファイルどうしの import は使えない）
func wrapScript(s scriptFile) string {
	code := s.code
	if loc := reExportDefault.FindStringSubmatchIndex(code); loc != nil { // 最初の1つだけ
		code = code[:loc[0]] + code[loc[2]:loc[3]] + "exports.default =" + code[loc[1]:]
	}
	return "<script>\nYeinEngine.script(" + jsonStr(s.file) + ", function (exports) {\n" + inScript(code) + "\n});\n//# sourceURL=" + reNonASCII.ReplaceAllString(s.file, "_") + "\n</script>"
}

func buildIndex(project *OMap, game *OMap, scripts []scriptFile) string {
	name := jsStr(game.Get("name"))
	data := obj("name", name, "vars", project.Get("vars"), "screens", project.Get("screens"), "start", project.Get("start"), "rules", project.Get("rules"), "theme", project.Get("theme"))
	has := map[string]bool{}
	wrapped := []string{}
	for _, s := range scripts {
		has[s.file] = true
		wrapped = append(wrapped, wrapScript(s))
	}
	var gameLink any
	if has["scripts/game.js"] {
		gameLink = "scripts/game.js"
	}
	partLinks, screenLinks := NewOMap(), NewOMap()
	for _, rs := range asArr(project.Get("screens")) {
		s := asObj(rs)
		if sc, _ := s.Get("script").(string); sc != "" && has[sc] {
			screenLinks.Set(jsStr(s.Get("id")), sc)
		}
		for _, rp := range asArr(s.Get("parts")) {
			p := asObj(rp)
			if sc, _ := p.Get("script").(string); sc != "" && has[sc] {
				partLinks.Set(jsStr(p.Get("id")), sc)
			}
		}
	}
	links := obj("game", gameLink, "parts", partLinks, "screens", screenLinks)
	return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>` + esc(name) + `</title>
<!-- このファイルは yein Hub のエンジンが作りました。直接書きかえても、Hub で保存すると上書きされます。もとは project.yein.json と scripts フォルダです。 -->
<link rel="stylesheet" href="engine.css">
</head>
<body>
<div id="yein-engine"></div>
<script src="/yein-sdk.js"></script>
<script src="engine.js"></script>
` + strings.Join(wrapped, "\n") + `
<script>
YeinEngine.start(` + inScript(jsonStr(data)) + `, function (game) {
` + inScript(jsStr(project.Get("script"))) + `
}, ` + inScript(jsonStr(links)) + `);
</script>
</body>
</html>
`
}

// プロジェクトのフォルダに書き出す（下書き・index.html・engine.js・engine.css。トランプを使うなら cards も）
func writeEngineProject(dir string, project *OMap, game *OMap) error {
	put := func(name string, data []byte) error { // 同じ中身なら書かない（むだにプレビューをやり直さない）
		f := filepath.Join(dir, name)
		if old, err := os.ReadFile(f); err == nil && bytes.Equal(old, data) {
			return nil
		}
		return writeAtomic(f, data)
	}
	if err := put("project.yein.json", jsonPretty(project)); err != nil {
		return err
	}
	if err := put("index.html", []byte(buildIndex(project, game, readScripts(dir)))); err != nil {
		return err
	}
	for _, f := range []string{"engine.js", "engine.css"} {
		if b, ok := webBytes("engine/" + f); ok {
			if old, err := os.ReadFile(filepath.Join(dir, f)); err != nil || !bytes.Equal(old, b) {
				os.WriteFile(filepath.Join(dir, f), b, 0o644)
			}
		}
	}
	if usesCards(project) && !exists(filepath.Join(dir, "cards", "sA.svg")) {
		os.MkdirAll(filepath.Join(dir, "cards"), 0o755)
		if es, err := readWebDir("assets/cards"); err == nil {
			for _, n := range es {
				if strings.HasSuffix(n, ".svg") {
					if b, ok := webBytes("assets/cards/" + n); ok {
						os.WriteFile(filepath.Join(dir, "cards", n), b, 0o644)
					}
				}
			}
		}
	}
	return nil
}
func readEngineProject(dir string) *OMap {
	b, err := os.ReadFile(filepath.Join(dir, "project.yein.json"))
	if err != nil {
		return nil
	}
	j := parseObj(b)
	if j == nil || !truthy(j.Get("engine")) {
		return nil
	}
	return cleanProject(j)
}
