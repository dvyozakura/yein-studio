// プロジェクト（= yein のゲームのフォルダ）の一覧・新規作成・設定の読み書き。
// プロジェクトは作者の PC の「プロジェクトの置き場」（home）の下に、1ゲーム1フォルダで置く。
package main

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

var idRE = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,39}$`)

func ignoreName(name string) bool {
	return strings.HasPrefix(name, ".") || name == "node_modules" || strings.HasSuffix(name, "~") || name == "Thumbs.db"
}

type Template struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	Hint       string   `json:"hint"`
	MinPlayers int      `json:"minPlayers"`
	MaxPlayers int      `json:"maxPlayers"`
	Engine     bool     `json:"engine,omitempty"`
	Rule       string   `json:"rule,omitempty"`
	Icon       string   `json:"icon,omitempty"`
	Packs      []string `json:"packs,omitempty"`
}
type Author struct {
	Name string `json:"name"`
	ID   string `json:"id"`
}
type Summary struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Icon        string   `json:"icon"`
	IconImage   *string  `json:"iconImage"`
	MinPlayers  int      `json:"minPlayers"`
	MaxPlayers  int      `json:"maxPlayers"`
	Minutes     int      `json:"minutes"`
	Tags        []string `json:"tags"`
	Author      Author   `json:"author"`
	Entry       string   `json:"entry"`
	Mtime       float64  `json:"mtime"`
}
type Detail struct {
	Summary
	Engine     bool       `json:"engine"`
	Dir        string     `json:"dir"`
	Files      []FileInfo `json:"files"`
	Bytes      int64      `json:"bytes"`
	LimitBytes int64      `json:"limitBytes"`
	Problems   []Problem  `json:"problems"`
}

// 返事の形: { ok, error?, ... }
type Result = *OMap

func fail(msg string) Result { return obj("ok", false, "error", msg) }
func okRes(kv ...any) Result { return obj(append([]any{"ok", true}, kv...)...) }
func isOK(r Result) bool     { b, _ := r.Get("ok").(bool); return b }

type Projects struct{ home string }

func (p *Projects) dirOf(id string) string { return filepath.Join(p.home, id) }
func (p *Projects) ensureHome()            { os.MkdirAll(p.home, 0o755) }
func (p *Projects) readGame(id string) *OMap {
	b, err := os.ReadFile(filepath.Join(p.dirOf(id), "game.json"))
	if err != nil {
		return nil
	}
	return parseObj(b)
}
func (p *Projects) exists(id string) bool { return idRE.MatchString(id) && p.readGame(id) != nil }
func authorOf(v any) Author {
	switch a := v.(type) {
	case *OMap:
		return Author{strClean(a.Get("name"), 40), strings.TrimPrefix(strClean(a.Get("id"), 40), "@")}
	case string:
		return Author{"", strings.TrimPrefix(a, "@")}
	}
	return Author{}
}
func cleanTags(v any) []string {
	out := []string{}
	for _, t := range asArr(v) {
		if s := strClean(t, 20); s != "" && len(out) < 3 {
			out = append(out, s)
		}
	}
	return out
}
func firstRunes(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		r = r[:n]
	}
	return string(r)
}
func (p *Projects) summary(id string) *Summary {
	g := p.readGame(id)
	if g == nil {
		return nil
	}
	var mtime float64
	for _, f := range p.walk(id, 400) {
		if f.Mtime > mtime {
			mtime = f.Mtime
		}
	}
	s := &Summary{ID: id, Name: strClean(g.Get("name"), 60), Description: strClean(g.Get("description"), 200), Icon: strClean(g.Get("icon"), 8),
		MinPlayers: clampInt(g.Get("minPlayers"), 1, 16, 2), MaxPlayers: clampInt(g.Get("maxPlayers"), 1, 16, 8), Minutes: clampInt(g.Get("minutes"), 1, 180, 5),
		Tags: cleanTags(g.Get("tags")), Author: authorOf(g.Get("author")), Entry: "index.html", Mtime: mtime}
	if s.Name == "" {
		s.Name = id
	}
	if s.Icon == "" {
		s.Icon = "🎲"
	}
	if ic, ok := g.Get("iconImage").(string); ok {
		s.IconImage = &ic
	}
	if e, ok := g.Get("entry").(string); ok {
		s.Entry = e
	}
	return s
}
func (p *Projects) list() []*Summary {
	p.ensureHome()
	out := []*Summary{}
	ds, _ := os.ReadDir(p.home)
	for _, d := range ds {
		if !d.IsDir() || !idRE.MatchString(d.Name()) {
			continue
		}
		if s := p.summary(d.Name()); s != nil {
			out = append(out, s)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Mtime > out[j].Mtime })
	return out
}

// フォルダの中を全部たどる（フォルダが先、名前の順。かくしファイルとリンクは飛ばす）
func (p *Projects) walk(id string, max int) []FileInfo {
	out := []FileInfo{}
	n := 0
	var rec func(rel string) bool
	rec = func(rel string) bool {
		ds, err := os.ReadDir(filepath.Join(p.dirOf(id), filepath.FromSlash(rel)))
		if err != nil {
			return true
		}
		sort.SliceStable(ds, func(i, j int) bool {
			if ds[i].IsDir() != ds[j].IsDir() {
				return ds[i].IsDir()
			}
			return ds[i].Name() < ds[j].Name()
		})
		for _, d := range ds {
			if ignoreName(d.Name()) || d.Type()&fs.ModeSymlink != 0 {
				continue
			}
			r := d.Name()
			if rel != "" {
				r = rel + "/" + d.Name()
			}
			if d.IsDir() {
				out = append(out, FileInfo{Path: r, Dir: true})
				if !rec(r) {
					return false
				}
			} else {
				st, err := d.Info()
				if err != nil {
					continue
				}
				out = append(out, FileInfo{Path: r, Size: st.Size(), Mtime: mtimeMs(st)})
				n++
				if n >= max {
					return false
				}
			}
		}
		return true
	}
	rec("")
	return out
}
func (p *Projects) files(id string) []FileInfo { return p.walk(id, 2000) }
func (p *Projects) limitOf(id string) int64    { return limitTotalBytes }

var reDraft = regexp.MustCompile(`\.yein\.json$`)

func (p *Projects) problems(id string) []Problem {
	if !exists(p.dirOf(id)) {
		return []Problem{{Level: "error", Text: "フォルダを読めませんでした"}}
	}
	fl := []FileInfo{}
	for _, f := range p.files(id) {
		if !reDraft.MatchString(f.Path) {
			fl = append(fl, f)
		}
	}
	return checkDir(p.dirOf(id), fl, p.limitOf(id))
}
func (p *Projects) detail(id string) *Detail {
	s := p.summary(id)
	if s == nil {
		return nil
	}
	fl := p.files(id)
	var total int64
	for _, f := range fl {
		total += f.Size
	}
	return &Detail{Summary: *s, Engine: exists(filepath.Join(p.dirOf(id), "project.yein.json")), Dir: p.dirOf(id), Files: fl, Bytes: total, LimitBytes: p.limitOf(id), Problems: p.problems(id)}
}

// 設定を整える。b にある項目だけ、prev に上書きする
func cleanSettings(b *OMap, prev *OMap) *OMap {
	g := NewOMap()
	if prev != nil {
		g = prev.Clone()
	}
	if b.Has("name") {
		g.Set("name", strClean(b.Get("name"), 60))
	}
	if b.Has("description") {
		g.Set("description", strClean(b.Get("description"), 200))
	}
	if b.Has("icon") {
		ic := firstRunes(strClean(b.Get("icon"), 16), 4)
		if ic == "" {
			ic = "🎲"
		}
		g.Set("icon", ic)
	}
	if b.Has("minPlayers") {
		g.Set("minPlayers", float64(clampInt(b.Get("minPlayers"), 1, 16, 2)))
	}
	if b.Has("maxPlayers") {
		g.Set("maxPlayers", float64(clampInt(b.Get("maxPlayers"), 1, 16, 8)))
	}
	if jsNum(g.Get("minPlayers")) > jsNum(g.Get("maxPlayers")) {
		g.Set("maxPlayers", g.Get("minPlayers"))
	}
	if b.Has("minutes") {
		g.Set("minutes", float64(clampInt(b.Get("minutes"), 1, 180, 5)))
	}
	if b.Has("tags") && isArr(b.Get("tags")) {
		g.Set("tags", cleanTags(b.Get("tags")))
	}
	if b.Has("author") {
		a := authorOf(b.Get("author"))
		if a.Name != "" || a.ID != "" {
			name := a.Name
			if name == "" {
				name = a.ID
			}
			g.Set("author", obj("name", name, "id", a.ID))
		} else {
			g.Del("author")
		}
	}
	return g
}
func (p *Projects) updateGame(id string, body *OMap) Result {
	prev := p.readGame(id)
	if prev == nil {
		return fail("プロジェクトが見つかりません")
	}
	if body == nil {
		body = NewOMap()
	}
	next := cleanSettings(body, prev)
	if jsStr(next.Get("name")) == "" {
		return fail("ゲームの名前を入れてください")
	}
	writeAtomic(filepath.Join(p.dirOf(id), "game.json"), jsonPretty(next))
	if jsStr(next.Get("name")) != jsStr(prev.Get("name")) {
		p.rebuildEngine(id) // エンジンのゲームは、名前が index.html にも入っている
	}
	return okRes()
}

var reFill = regexp.MustCompile(`\{\{([A-Z]+)\}\}`)

func orVal(b *OMap, key string, d any) any {
	if v := b.Get(key); v != nil {
		return v
	}
	return d
}
func (p *Projects) create(body *OMap) Result {
	p.ensureHome()
	if body == nil {
		body = NewOMap()
	}
	id := strings.ToLower(strings.TrimSpace(jsStr(body.Get("id"))))
	if !idRE.MatchString(id) {
		return obj("ok", false, "field", "id", "error", "ID は英小文字・数字・ハイフンで、2〜40文字にしてください（例: card-battle）")
	}
	if exists(p.dirOf(id)) {
		return obj("ok", false, "field", "id", "error", "同じ ID のプロジェクトがもうあります")
	}
	tpl := templates[len(templates)-1]
	for _, t := range templates {
		if t.ID == jsStr(body.Get("template")) {
			tpl = t
		}
	}
	icon := body.Get("icon")
	if !truthy(icon) {
		icon = "🎲"
	}
	tags := body.Get("tags")
	if !truthy(tags) {
		tags = []any{}
	}
	g := cleanSettings(obj("name", body.Get("name"), "description", body.Get("description"), "icon", icon,
		"minPlayers", orVal(body, "minPlayers", float64(tpl.MinPlayers)), "maxPlayers", orVal(body, "maxPlayers", float64(tpl.MaxPlayers)),
		"minutes", orVal(body, "minutes", float64(5)), "tags", tags, "author", body.Get("author")), nil)
	if jsStr(g.Get("name")) == "" {
		return obj("ok", false, "field", "name", "error", "ゲームの名前を入れてください")
	}
	game := obj("name", g.Get("name"), "description", g.Get("description"), "icon", g.Get("icon"), "minPlayers", g.Get("minPlayers"), "maxPlayers", g.Get("maxPlayers"), "minutes", g.Get("minutes"), "tags", g.Get("tags"))
	if g.Has("author") {
		game.Set("author", g.Get("author"))
	}
	game.Set("entry", "index.html")
	name, desc := jsStr(game.Get("name")), jsStr(game.Get("description"))
	if desc == "" {
		desc = name + "で遊ぼう"
	}
	lo, hi := int(jsNum(game.Get("minPlayers"))), int(jsNum(game.Get("maxPlayers")))
	players := fmt.Sprintf("%d〜%d人", lo, hi)
	if lo == hi {
		players = fmt.Sprintf("%d人", lo)
	}
	tagHTML := ""
	gameTags, _ := game.Get("tags").([]string)
	if gameTags == nil {
		gameTags = []string{}
		game.Set("tags", gameTags)
	}
	for _, t := range gameTags {
		tagHTML += "<li>#" + esc(t) + "</li>"
	}
	vars := map[string]string{"NAME": esc(name), "DESC": esc(desc), "ICON": esc(game.Get("icon")), "ID": id, "MIN": fmt.Sprint(lo), "MAX": fmt.Sprint(hi), "MINUTES": jsStr(game.Get("minutes")), "PLAYERS": players, "TAGS": tagHTML}
	fill := func(s string) string {
		return reFill.ReplaceAllStringFunc(s, func(m string) string {
			if v, ok := vars[m[2:len(m)-2]]; ok {
				return v
			}
			return m
		})
	}
	dir := p.dirOf(id)
	if err := os.Mkdir(dir, 0o755); err != nil {
		return fail("フォルダを作れませんでした")
	}
	err := func() error {
		if err := os.WriteFile(filepath.Join(dir, "game.json"), jsonPretty(game), 0o644); err != nil {
			return err
		}
		st := starters[tpl.ID]
		if tpl.Engine { // エンジンのプロジェクト: 下書き（project.yein.json）から index.html を作る
			if st == nil {
				return fmt.Errorf("見本がありません")
			}
			for name, code := range st.Files { // スクリプトつきの見本は、scripts フォルダも作る
				if err := writeFileMk(relJoin(dir, name), []byte(code)); err != nil {
					return err
				}
			}
			q := func(s string) string { j := jsonStr(s); return j[1 : len(j)-1] }
			raw := strings.ReplaceAll(strings.ReplaceAll(string(st.Project), "{{NAME}}", q(name)), "{{ICON}}", q(jsStr(game.Get("icon"))))
			src, err := parseJSON([]byte(raw))
			if err != nil {
				return err
			}
			if err := writeEngineProject(dir, cleanProject(src), game); err != nil {
				return err
			}
		} else if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte(fill(webText("templates/"+tpl.ID+".html"))), 0o644); err != nil {
			return err
		}
		if st != nil && st.Rule != nil { // 遊び方ページも、ブロックで直せる形で入れる
			doc := cleanDoc(st.Rule)
			os.WriteFile(filepath.Join(dir, "rule.yein.json"), jsonPretty(doc), 0o644)
			os.WriteFile(filepath.Join(dir, "rule.html"), []byte(renderRule(game, id, doc)), 0o644)
		} else {
			rule := tpl.Rule
			if rule == "" {
				rule = tpl.ID
			}
			os.WriteFile(filepath.Join(dir, "rule.html"), []byte(fill(webText("templates/rule."+rule+".html"))), 0o644)
		}
		for _, pack := range tpl.Packs { // ひな形が使う素材
			if _, err := copyPack(pack, filepath.Join(dir, pack)); err != nil {
				return err
			}
		}
		return nil
	}()
	if err != nil {
		os.RemoveAll(dir)
		return fail("作れませんでした（" + err.Error() + "）")
	}
	return okRes("id", id)
}

// ---- エンジンのプロジェクト ----
func (p *Projects) getEngine(id string) *OMap { return readEngineProject(p.dirOf(id)) }
func (p *Projects) setEngine(id string, input any) *OMap {
	proj := cleanProject(input)
	writeEngineProject(p.dirOf(id), proj, p.readGame(id))
	return proj
}
func (p *Projects) rebuildEngine(id string) {
	if e := p.getEngine(id); e != nil {
		writeEngineProject(p.dirOf(id), e, p.readGame(id))
	}
}

// ---- ファイルとフォルダを作る・書く・名前を変える・消す ----
var textExt = []string{"html", "js", "css", "json", "txt", "md", "svg"}
var generated = []string{"index.html", "engine.js", "engine.css"} // エンジンのプロジェクトでは Hub が作るファイル
var reBadSeg = regexp.MustCompile(`[\\:*?"<>|\x00-\x1f]`)

type entryInfo struct{ rel, fp, ext, base string }

// 場所を確かめる。file: 0 = どちらでも / 1 = ファイル（種類を確かめる）
func (p *Projects) entry(id string, relIn any, file bool) (*entryInfo, Result) {
	rel := strings.Trim(strings.ReplaceAll(jsStr(relIn), "\\", "/"), "/")
	segs := strings.Split(rel, "/")
	bad := rel == "" || len([]rune(rel)) > 200 || len(segs) > 8
	for _, s := range segs {
		if s == "" || len([]rune(s)) > 80 || strings.HasPrefix(s, ".") || strings.HasSuffix(s, ".") || strings.HasSuffix(s, " ") || reBadSeg.MatchString(s) || s == "node_modules" {
			bad = true
		}
	}
	if bad {
		return nil, fail(`名前に使えない文字があります（\ : * ? " < > | と、点で始まる名前は使えません）`)
	}
	if reDraft.MatchString(rel) {
		return nil, fail("これは Hub が使うファイルです")
	}
	base := segs[len(segs)-1]
	ext := ""
	if i := strings.LastIndex(base, "."); i >= 0 {
		ext = strings.ToLower(base[i+1:])
	}
	if file && !inList(allowedExt, ext) {
		return nil, fail("ファイルの名前は、終わりを ." + strings.Join(textExt[:4], " .") + " などにしてください（使える種類: " + strings.Join(allowedExt, "・") + "）")
	}
	fp := relJoin(p.dirOf(id), rel)
	if !strings.HasPrefix(fp, p.dirOf(id)+string(filepath.Separator)) {
		return nil, fail("場所が正しくありません")
	}
	return &entryInfo{rel, fp, ext, base}, nil
}
func (p *Projects) locked(id, rel string) bool {
	return rel == "game.json" || (inList(generated, rel) && p.getEngine(id) != nil)
}
func touchesScripts(rel string) bool { return rel == "scripts" || strings.HasPrefix(rel, "scripts/") }
func (p *Projects) createEntry(id string, rel any, dir bool, content string) Result {
	e, bad := p.entry(id, rel, !dir)
	if bad != nil {
		return bad
	}
	if exists(e.fp) {
		return fail("同じ名前のものが、もうあります")
	}
	if dir {
		os.MkdirAll(e.fp, 0o755)
	} else {
		if !inList(textExt, e.ext) {
			return fail("ここから作れるのは、文字のファイル（html・js・css・json・txt・md・svg）だけです。画像や音は、フォルダに入れてください")
		}
		writeFileMk(e.fp, []byte(cut(content, 1024*1024)))
	}
	if touchesScripts(e.rel) {
		p.rebuildEngine(id)
	}
	return okRes("path", e.rel)
}
func (p *Projects) readText(id string, rel any) Result {
	e, bad := p.entry(id, rel, false)
	if bad != nil {
		return bad
	}
	st, err := os.Stat(e.fp)
	if err != nil || !st.Mode().IsRegular() {
		return fail("そのファイルはありません")
	}
	if !inList(textExt, e.ext) {
		return fail("このファイルは、Hub の中では開けません（文字のファイルだけ開けます）")
	}
	if st.Size() > 1024*1024 {
		return fail("大きすぎて開けません（1MB まで）")
	}
	b, _ := os.ReadFile(e.fp)
	return okRes("path", e.rel, "content", string(b), "mtime", mtimeMs(st), "generated", p.locked(id, e.rel) && e.rel != "game.json")
}
func (p *Projects) writeText(id string, rel any, content string) Result {
	e, bad := p.entry(id, rel, true)
	if bad != nil {
		return bad
	}
	if !inList(textExt, e.ext) {
		return fail("このファイルは、Hub の中では書けません")
	}
	if p.locked(id, e.rel) {
		if e.rel == "game.json" {
			return fail("game.json は「ゲームの設定」から変えてください")
		}
		return fail("これは Hub のエンジンが作るファイルです。エンジンの場面か、scripts フォルダのファイルを直してください")
	}
	if !exists(e.fp) {
		return fail("そのファイルはありません")
	}
	if len(content) > 1024*1024 {
		return fail("大きすぎます（1MB まで）")
	}
	writeAtomic(e.fp, []byte(content))
	if touchesScripts(e.rel) {
		p.rebuildEngine(id)
	}
	st, _ := os.Stat(e.fp)
	return okRes("mtime", mtimeMs(st))
}
func eachScripted(proj *OMap, fn func(x *OMap)) {
	for _, s := range asArr(proj.Get("screens")) {
		so := asObj(s)
		if so == nil {
			continue
		}
		fn(so)
		for _, q := range asArr(so.Get("parts")) {
			if qo := asObj(q); qo != nil {
				fn(qo)
			}
		}
	}
}
func (p *Projects) renameEntry(id string, from, to any) Result {
	a, bad := p.entry(id, from, false)
	if bad != nil {
		return bad
	}
	st, err := os.Stat(a.fp)
	if err != nil {
		return fail("それは見つかりません")
	}
	b, bad := p.entry(id, to, st.Mode().IsRegular())
	if bad != nil {
		return bad
	}
	if p.locked(id, a.rel) || p.locked(id, b.rel) {
		return fail("このファイルの名前は変えられません")
	}
	if exists(b.fp) {
		return fail("同じ名前のものが、もうあります")
	}
	os.MkdirAll(filepath.Dir(b.fp), 0o755)
	if err := os.Rename(a.fp, b.fp); err != nil {
		return fail("名前を変えられませんでした")
	}
	if proj := p.getEngine(id); proj != nil && (touchesScripts(a.rel) || touchesScripts(b.rel)) { // 部品や画面に付けたスクリプトなら、付け先も直す
		eachScripted(proj, func(x *OMap) {
			s, _ := x.Get("script").(string)
			if s == a.rel {
				x.Set("script", b.rel)
			} else if s != "" && strings.HasPrefix(s, a.rel+"/") {
				x.Set("script", b.rel+s[len(a.rel):])
			}
		})
		p.setEngine(id, proj)
	}
	return okRes("path", b.rel)
}
func (p *Projects) removeEntry(id string, rel any) Result {
	e, bad := p.entry(id, rel, false)
	if bad != nil {
		return bad
	}
	if p.locked(id, e.rel) {
		return fail("このファイルは消せません")
	}
	if !exists(e.fp) {
		return fail("それは見つかりません")
	}
	os.RemoveAll(e.fp)
	if touchesScripts(e.rel) {
		if proj := p.getEngine(id); proj != nil { // 付けていた部品からも外す
			eachScripted(proj, func(x *OMap) {
				s, _ := x.Get("script").(string)
				if s == e.rel || (s != "" && strings.HasPrefix(s, e.rel+"/")) {
					x.Del("script")
				}
			})
			p.setEngine(id, proj)
		}
	}
	return okRes()
}

// プロジェクトの中のファイルの場所（外へ出る書き方は断る）
func (p *Projects) resolveFile(id, rel string) string {
	if !idRE.MatchString(id) {
		return ""
	}
	base := p.dirOf(id)
	for _, s := range strings.Split(rel, "/") {
		if s == "" || s == "." || s == ".." || strings.Contains(s, "\\") || strings.Contains(s, ":") || strings.HasPrefix(s, ".") {
			return ""
		}
	}
	fp := relJoin(base, rel)
	if fp != base && !strings.HasPrefix(fp, base+string(filepath.Separator)) {
		return ""
	}
	real, err1 := filepath.EvalSymlinks(fp)
	realBase, err2 := filepath.EvalSymlinks(base)
	if err1 == nil && err2 == nil {
		if real != realBase && !strings.HasPrefix(real, realBase+string(filepath.Separator)) {
			return ""
		}
		return fp
	}
	// 本当の場所を調べられなかったとき（Windows の OneDrive のフォルダなど）: 途中にリンクが1つも無いことを確かめる
	cur := base
	for _, seg := range strings.Split(rel, "/") {
		cur = filepath.Join(cur, seg)
		st, err := os.Lstat(cur)
		if err != nil || st.Mode()&os.ModeSymlink != 0 {
			return ""
		}
	}
	return fp
}

// 保存を見張る。変わったら（少しまとめてから）知らせる。返すのは「見はりを止める」関数
func (p *Projects) watch(id string, onChange func(files []string)) func() {
	snap := func() map[string][2]float64 {
		m := map[string][2]float64{}
		for _, f := range p.files(id) {
			if !f.Dir {
				m[f.Path] = [2]float64{float64(f.Size), f.Mtime}
			}
		}
		return m
	}
	stop := make(chan struct{})
	go func() {
		prev := snap()
		pending := map[string]bool{}
		quiet := 0
		t := time.NewTicker(150 * time.Millisecond)
		defer t.Stop()
		for {
			select {
			case <-stop:
				return
			case <-t.C:
			}
			cur := snap()
			changed := false
			for k, v := range cur {
				if pv, ok := prev[k]; !ok || pv != v {
					pending[k] = true
					changed = true
				}
			}
			for k := range prev {
				if _, ok := cur[k]; !ok {
					pending[k] = true
					changed = true
				}
			}
			prev = cur
			if changed {
				quiet = 0
				continue
			}
			if len(pending) > 0 {
				quiet++
				if quiet >= 1 { // 変わったあと、1回ぶん静かなら知らせる
					list := []string{}
					for k := range pending {
						list = append(list, k)
					}
					sort.Strings(list)
					pending = map[string]bool{}
					onChange(list)
				}
			}
		}
	}()
	return func() { close(stop) }
}

// プロジェクトを消す。フォルダは、置き場の中の「.trash」へ動かす（まちがえても、そこから戻せる）
func (p *Projects) trash(id string) Result {
	if !idRE.MatchString(id) || !exists(p.dirOf(id)) {
		return fail("プロジェクトが見つかりません")
	}
	bin := filepath.Join(p.home, ".trash")
	os.MkdirAll(bin, 0o755)
	base := id + "-" + time.Now().Format("20060102-150405")
	name := base
	for n := 2; exists(filepath.Join(bin, name)); n++ {
		name = fmt.Sprintf("%s-%d", base, n)
	}
	var err error
	for i := 0; i < 5; i++ { // Windows では、見はりを止めた直後は動かせないことがある
		if err = os.Rename(p.dirOf(id), filepath.Join(bin, name)); err == nil {
			break
		}
		time.Sleep(120 * time.Millisecond)
	}
	if err != nil {
		if os.IsPermission(err) || strings.Contains(strings.ToLower(err.Error()), "used by another process") || strings.Contains(strings.ToLower(err.Error()), "access is denied") {
			return fail("フォルダを、ほかのソフトが使っています。エディタやエクスプローラーを閉じてから、もう一度ためしてください")
		}
		return fail("消せませんでした")
	}
	return okRes("movedTo", filepath.Join(bin, name), "trash", bin)
}

// game.json の iconImage（アプリアイコンの画像の場所）を書く・外す
func (p *Projects) setIconImage(id string, value string) Result {
	g := p.readGame(id)
	if g == nil {
		return fail("game.json を読めません")
	}
	if value != "" {
		g.Set("iconImage", value)
		writeAtomic(filepath.Join(p.dirOf(id), "game.json"), jsonPretty(g))
		return okRes("iconImage", value)
	}
	g.Del("iconImage")
	writeAtomic(filepath.Join(p.dirOf(id), "game.json"), jsonPretty(g))
	return okRes("iconImage", nil)
}
