// yein Hub の MCP サーバー（AI から Hub を道具として使うための入口）。
//
//	Claude・Gemini・ChatGPT などの AI アプリが、この exe を子プロセスとして起動して使う（stdio・1行に1つの JSON-RPC）。
//	yein-hub mcp --home <プロジェクトの置き場>   （--home が無ければ YEIN_HUB_HOME、それも無ければ書類フォルダの yein-projects）
//	Hub の画面を開いていなくても動く。同じ「プロジェクトの置き場」を見るので、作ったものは Hub の一覧にすぐ出る。
//
// できること: プロジェクトを作る・読む・ファイルを書く・設定を変える・素材を入れる・遊び方ページを書く・チェック・リリース
// できないこと: 投稿（人が Hub の画面で押す）・プロジェクトの外のファイル・server.mjs などの実行ファイル
package main

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

var mcpWritable = []string{"html", "js", "css", "json", "txt", "md", "svg"}

const mcpMaxWrite, mcpMaxRead = 1024 * 1024, 512 * 1024

type Mcp struct {
	home     string
	projects *Projects
	history  *History
	backedUp map[string]bool // この起動で、もう写しを取ったプロジェクト
}

func newMcp(home string) *Mcp {
	p := &Projects{home: home}
	return &Mcp{home: home, projects: p, history: &History{p: p}, backedUp: map[string]bool{}}
}
func isoTime(ms any) string {
	return time.UnixMilli(int64(jsNum(ms))).UTC().Format("2006-01-02T15:04:05.000Z")
}
func (m *Mcp) need(a *OMap) (string, error) {
	id, _ := a.Get("id").(string)
	if !idRE.MatchString(id) || !m.projects.exists(id) {
		return "", fmt.Errorf("プロジェクト「%s」が見つかりません。list_projects で確かめてください", jsStr(a.Get("id")))
	}
	return id, nil
}
func (m *Mcp) safeBackup(id string) {
	if m.backedUp[id] {
		return
	}
	m.backedUp[id] = true
	func() { defer func() { recover() }(); m.history.backup(id, "AI が書きかえる前", true, false) }()
}
func (m *Mcp) fileOf(id string, relIn any) (rel, fp string, err error) {
	rel = strings.TrimPrefix(jsStr(relIn), "./")
	if relIn == nil {
		rel = ""
	}
	bad := rel == "" || len([]rune(rel)) > 200 || strings.Contains(rel, "\\")
	for _, s := range strings.Split(rel, "/") {
		if s == "" || s == "." || s == ".." || strings.HasPrefix(s, ".") || strings.Contains(s, ":") {
			bad = true
		}
	}
	if bad {
		return "", "", errors.New("ファイルの場所が正しくありません（プロジェクトの中の、ふつうの名前だけ使えます）")
	}
	return rel, relJoin(m.projects.dirOf(id), rel), nil
}
func (m *Mcp) settings(d *Detail) *OMap {
	return obj("name", d.Name, "description", d.Description, "icon", d.Icon, "minPlayers", d.MinPlayers, "maxPlayers", d.MaxPlayers, "minutes", d.Minutes, "tags", d.Tags, "author", d.Author)
}
func (m *Mcp) view(id string) *OMap {
	d := m.projects.detail(id)
	files := []*OMap{}
	for _, f := range d.Files {
		if !f.Dir {
			files = append(files, obj("path", f.Path, "bytes", f.Size))
		}
	}
	rels := []*OMap{}
	for _, r := range m.history.listReleases(id) {
		rels = append(rels, obj("version", r.Get("version"), "note", r.Get("note"), "at", isoTime(r.Get("at"))))
	}
	return obj("id", d.ID, "folder", d.Dir, "settings", m.settings(d), "files", files, "totalBytes", d.Bytes, "limitBytes", d.LimitBytes, "problems", d.Problems, "nextRelease", m.history.nextVersions(id), "releases", rels)
}
func resErr(r Result) error { return errors.New(jsStr(r.Get("error"))) }

// 道具を動かす。返すのは、文字か、JSON にするもの
func (m *Mcp) run(name string, a *OMap) (any, error) {
	pr := m.projects
	switch name {
	case "get_guide":
		return mcpData.GuidePrefix + webText("runtime/yein-game-guide.md"), nil
	case "list_projects":
		list := []*OMap{}
		for _, p := range pr.list() {
			list = append(list, obj("id", p.ID, "name", p.Name, "description", p.Description, "players", fmt.Sprintf("%d-%d", p.MinPlayers, p.MaxPlayers), "updated", isoTime(p.Mtime)))
		}
		return obj("home", m.home, "projects", list), nil
	case "list_templates":
		return templates, nil
	case "create_project":
		r := pr.create(a)
		if !isOK(r) {
			return nil, resErr(r)
		}
		id := jsStr(r.Get("id"))
		m.backedUp[id] = true
		return m.view(id), nil
	}
	id, err := m.need(a)
	if err != nil {
		return nil, err
	}
	dir := pr.dirOf(id)
	switch name {
	case "get_project":
		return m.view(id), nil
	case "update_settings":
		m.safeBackup(id)
		rest := a.Clone()
		rest.Del("id")
		if r := pr.updateGame(id, rest); !isOK(r) {
			return nil, resErr(r)
		}
		return m.settings(pr.detail(id)), nil
	case "read_file":
		rel, fp, err := m.fileOf(id, a.Get("path"))
		if err != nil {
			return nil, err
		}
		st, e := os.Stat(fp)
		if e != nil || !st.Mode().IsRegular() {
			return nil, fmt.Errorf("%s はありません", rel)
		}
		if st.Size() > mcpMaxRead {
			return nil, fmt.Errorf("%s は大きすぎて読めません（%d バイト）", rel, st.Size())
		}
		buf, _ := os.ReadFile(fp)
		if bytes.IndexByte(buf, 0) >= 0 {
			return nil, fmt.Errorf("%s は文字のファイルではありません", rel)
		}
		return string(buf), nil
	case "write_file":
		rel, fp, err := m.fileOf(id, a.Get("path"))
		if err != nil {
			return nil, err
		}
		base := rel[strings.LastIndex(rel, "/")+1:]
		ext := ""
		if i := strings.LastIndex(base, "."); i >= 0 {
			ext = strings.ToLower(base[i+1:])
		}
		if base == "server.mjs" || !inList(mcpWritable, ext) {
			shown := ext
			if shown == "" {
				shown = "拡張子なし"
			}
			return nil, fmt.Errorf("この種類のファイルは書けません（.%s）。書けるのは %s です", shown, strings.Join(mcpWritable, "・"))
		}
		if reDraft.MatchString(rel) {
			return nil, errors.New("これは Hub の下書きです。遊び方ページは set_rule_page を使ってください")
		}
		content := ""
		if a.Get("content") != nil {
			content = jsStr(a.Get("content"))
		}
		if len(content) > mcpMaxWrite {
			return nil, errors.New("大きすぎます（1MB まで）")
		}
		if rel == "game.json" {
			v, e := parseJSON([]byte(content))
			if e != nil {
				return nil, errors.New("game.json の書き方が正しくありません: " + e.Error())
			}
			g := asObj(v)
			if g == nil || !g.Has("name") || !truthy(g.Get("name")) || strings.TrimSpace(jsStr(g.Get("name"))) == "" {
				return nil, errors.New("game.json には name が必要です")
			}
		}
		engine := pr.getEngine(id) != nil
		if engine && inList(generated, rel) {
			return nil, fmt.Errorf("%s は Hub のエンジンが作るファイルです。動きは scripts フォルダの .js（例: scripts/game.js）に書き、画面や部品は set_engine_project で変えてください", rel)
		}
		m.safeBackup(id)
		os.MkdirAll(filepath.Dir(fp), 0o755)
		if e := writeAtomic(fp, []byte(content)); e != nil {
			return nil, errors.New("書けませんでした")
		}
		if engine && strings.HasPrefix(rel, "scripts/") { // スクリプトを書いたら、ゲームを作り直す
			pr.rebuildEngine(id)
		}
		return obj("written", rel, "bytes", len(content), "problems", pr.problems(id)), nil
	case "delete_file":
		rel, fp, err := m.fileOf(id, a.Get("path"))
		if err != nil {
			return nil, err
		}
		if rel == "game.json" {
			return nil, errors.New("game.json は消せません")
		}
		if !isFile(fp) {
			return nil, fmt.Errorf("%s はありません", rel)
		}
		m.safeBackup(id)
		os.Remove(fp)
		return obj("deleted", rel), nil
	case "run_checks":
		p := pr.problems(id)
		return obj("ok", !hasError(p), "problems", p), nil
	case "add_assets":
		pack, _ := a.Get("pack").(string)
		if _, ok := packNames[pack]; !ok {
			return nil, errors.New("その素材はありません")
		}
		names, e := copyPack(pack, filepath.Join(dir, pack))
		if e != nil {
			return nil, errors.New("素材を入れられませんでした")
		}
		return obj("folder", pack, "files", names), nil
	case "get_rule_page":
		var doc *OMap
		if b, e := os.ReadFile(filepath.Join(dir, "rule.yein.json")); e == nil {
			if o := parseObj(b); o != nil {
				doc = cleanDoc(o)
			}
		}
		has := doc != nil
		if doc == nil {
			doc = defaultDoc(pr.readGame(id))
		}
		return obj("hasDraft", has, "doc", doc, "blockTypes", blockTypes), nil
	case "set_rule_page":
		m.safeBackup(id)
		doc := cleanDoc(asObj(a.Get("doc")))
		writeAtomic(filepath.Join(dir, "rule.yein.json"), jsonPretty(doc))
		writeAtomic(filepath.Join(dir, "rule.html"), []byte(renderRule(pr.readGame(id), id, doc)))
		only := []Problem{}
		for _, p := range pr.problems(id) {
			if p.File == "rule.html" {
				only = append(only, p)
			}
		}
		return obj("blocks", len(asArr(doc.Get("blocks"))), "problems", only), nil
	case "get_engine_project":
		p := pr.getEngine(id)
		if p == nil {
			return nil, errors.New("これはエンジンのプロジェクトではありません（index.html を read_file / write_file で直します）")
		}
		return p, nil
	case "set_engine_project":
		if pr.getEngine(id) == nil {
			return nil, errors.New("これはエンジンのプロジェクトではありません")
		}
		m.safeBackup(id)
		p := pr.setEngine(id, a.Get("project"))
		screens := []*OMap{}
		for _, x := range asArr(p.Get("screens")) {
			s := asObj(x)
			screens = append(screens, obj("id", s.Get("id"), "name", s.Get("name"), "parts", len(asArr(s.Get("parts")))))
		}
		return obj("screens", screens, "vars", len(asArr(p.Get("vars"))), "rules", len(asArr(p.Get("rules"))), "problems", pr.problems(id)), nil
	case "create_release":
		bump, _ := a.Get("bump").(string)
		note := ""
		if s, ok := a.Get("note").(string); ok {
			note = s
		}
		r := m.history.createRelease(id, bump, note)
		if !isOK(r) {
			msg := jsStr(r.Get("error"))
			if ps, ok := r.Get("problems").([]Problem); ok {
				for _, p := range ps {
					if p.Level == "error" {
						f := ""
						if p.File != "" {
							f = p.File + ": "
						}
						msg += "\n- " + f + p.Text
					}
				}
			}
			return nil, errors.New(msg)
		}
		return r.Get("release"), nil
	}
	return nil, errors.New("知らない道具です: " + name)
}

func (m *Mcp) handle(msg *OMap) *OMap {
	id := msg.Get("id")
	method, _ := msg.Get("method").(string)
	params := asObj(msg.Get("params"))
	reply := func(result any) *OMap { return obj("jsonrpc", "2.0", "id", id, "result", result) }
	failRPC := func(code int, message string) *OMap {
		return obj("jsonrpc", "2.0", "id", id, "error", obj("code", code, "message", message))
	}
	if method == "initialize" {
		pv, ok := params.Get("protocolVersion").(string)
		if !ok {
			pv = "2024-11-05"
		}
		return reply(obj("protocolVersion", pv, "capabilities", obj("tools", NewOMap()), "serverInfo", obj("name", "yein-hub", "version", VERSION), "instructions", mcpData.Instructions))
	}
	if !msg.Has("id") { // 知らせ（notifications/…）には返事をしない
		return nil
	}
	switch method {
	case "ping":
		return reply(NewOMap())
	case "tools/list":
		return reply(obj("tools", mcpData.Tools))
	case "tools/call":
		name, _ := params.Get("name").(string)
		known := false
		for _, t := range mcpData.Tools {
			if t.Name == name {
				known = true
			}
		}
		if !known {
			return failRPC(-32602, "知らない道具です: "+jsStr(params.Get("name")))
		}
		args := asObj(params.Get("arguments"))
		if args == nil {
			args = NewOMap()
		}
		var out any
		var err error
		func() {
			defer func() {
				if e := recover(); e != nil {
					err = fmt.Errorf("%v", e)
				}
			}()
			out, err = m.run(name, args)
		}()
		if err != nil {
			return reply(obj("content", []any{obj("type", "text", "text", err.Error())}, "isError", true))
		}
		text, ok := out.(string)
		if !ok {
			text = strings.TrimRight(string(jsonPretty(out)), "\n")
		}
		return reply(obj("content", []any{obj("type", "text", "text", text)}))
	case "resources/list":
		return reply(obj("resources", []any{}))
	case "prompts/list":
		return reply(obj("prompts", []any{}))
	}
	return failRPC(-32601, "知らない頼みです: "+method)
}

func runMcp(home string) {
	m := newMcp(home)
	fmt.Fprintf(os.Stderr, "yein Hub MCP %s  置き場: %s\n", VERSION, home)
	rd := bufio.NewReaderSize(os.Stdin, 1024*1024)
	out := bufio.NewWriter(os.Stdout)
	write := func(v any) { out.WriteString(jsonStr(v)); out.WriteString("\n"); out.Flush() }
	for {
		line, err := rd.ReadBytes('\n')
		if len(bytes.TrimSpace(line)) > 0 {
			v, perr := parseJSON(line)
			if perr != nil {
				write(obj("jsonrpc", "2.0", "id", nil, "error", obj("code", -32700, "message", "JSON として読めません")))
			} else {
				list := asArr(v)
				if list == nil {
					list = []any{v}
				}
				for _, x := range list {
					if o := asObj(x); o != nil {
						if res := m.handle(o); res != nil {
							write(res)
						}
					}
				}
			}
		}
		if err != nil {
			if err != io.EOF {
				os.Exit(1)
			}
			return
		}
	}
}
