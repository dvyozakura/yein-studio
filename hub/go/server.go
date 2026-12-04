// Hub のサーバー。このパソコン（127.0.0.1）からだけ入れる。画面（public）・API・プレビューの部屋・ゲームのファイルを出す。
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
)

var bannedPorts = map[int]bool{1001: true, 1002: true, 8789: true, 3000: true, 3001: true, 1111: true} // 本番などが使う番号。Hub は絶対に使わない
var mimeTypes = map[string]string{".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8", ".ico": "image/x-icon"}

const sandboxCSP = "sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-pointer-lock allow-downloads"
const hubCSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"

// プレビューのときだけ、ゲームの先頭に入れる小さな部品。エラーと console を Hub のログへ送る（ゲームのフォルダは書き換えない）
const logTap = `<script>(function(){var P=window.parent;if(!P||P===window)return;function S(l,a){try{var t=[].map.call(a,function(x){if(x instanceof Error)return x.stack||x.message;if(typeof x==="object"){try{return JSON.stringify(x)}catch(e){return String(x)}}return String(x)}).join(" ");P.postMessage({yeinHubLog:true,level:l,text:t.slice(0,2000)},"*")}catch(e){}}["log","info","warn","error"].forEach(function(l){var o=console[l];console[l]=function(){S(l,arguments);return o.apply(console,arguments)}});window.addEventListener("error",function(e){S("error",[(e.message||"エラー")+(e.filename?" ("+(String(e.filename).split("/").pop().split("?")[0]||"index.html")+":"+e.lineno+")":"")])});window.addEventListener("unhandledrejection",function(e){S("error",["Promise: "+(e.reason&&(e.reason.stack||e.reason.message)||e.reason)])})})();</script>`

type Options struct {
	Home, DepotURL, UpdateURL string
	Port                      int
	Quiet                     bool
	LanAddresses              []string
	CanQuit                   bool
}
type sseClient struct {
	ch chan string
}
type sseSet struct {
	clients map[*sseClient]bool
	stop    func()
}
type Hub struct {
	opt      Options
	projects *Projects
	history  *History
	rooms    *Rooms
	depot    *Depot
	lan      *Lan
	server   *http.Server
	ln       net.Listener
	port     int
	origin   string
	mu       sync.Mutex // sse・設定・更新の知らせ
	sse      map[string]*sseSet
	update   *updateCache
	onQuit   func()
	appWin   bool
}

func (h *Hub) settingsFile() string { return filepath.Join(h.opt.Home, ".yein-hub.json") }
func (h *Hub) readSettings() *OMap {
	b, err := os.ReadFile(h.settingsFile())
	if err == nil {
		if o := parseObj(b); o != nil {
			return o
		}
	}
	return NewOMap()
}
func (h *Hub) writeSettings(s *OMap) {
	os.MkdirAll(h.opt.Home, 0o755)
	os.WriteFile(h.settingsFile()+"~", jsonPretty(s), 0o644)
	os.Rename(h.settingsFile()+"~", h.settingsFile())
}
func (h *Hub) publicSettings() *OMap { // 倉庫の合言葉は、画面には渡さない
	s := h.readSettings()
	s.Del("depot")
	return s
}
func (h *Hub) emit(id, event string, data any) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if set := h.sse[id]; set != nil {
		msg := "event: " + event + "\ndata: " + jsonStr(data) + "\n\n"
		for c := range set.clients {
			select {
			case c.ch <- msg:
			default:
			}
		}
	}
}

func startHub(opt Options) (*Hub, error) {
	if opt.Port < 0 || opt.Port > 65535 || bannedPorts[opt.Port] {
		return nil, fmt.Errorf("ポート %d は使えません", opt.Port)
	}
	h := &Hub{opt: opt, sse: map[string]*sseSet{}}
	h.projects = &Projects{home: opt.Home}
	h.history = &History{p: h.projects}
	h.rooms = newRooms(h.projects.exists, func(room *Room, entry *OMap) {
		e := obj("run", room.Run)
		for _, k := range entry.Keys() {
			e.Set(k, entry.Get(k))
		}
		go h.emit(room.GameID, "log", e)
	})
	h.depot = &Depot{hub: h}
	h.lan = &Lan{hub: h, addrs: opt.LanAddresses}
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", opt.Port))
	if err != nil {
		return nil, err
	}
	h.ln = ln
	h.port = ln.Addr().(*net.TCPAddr).Port
	if bannedPorts[h.port] {
		ln.Close()
		return nil, fmt.Errorf("ポート %d は使えません", h.port)
	}
	h.origin = fmt.Sprintf("http://127.0.0.1:%d", h.port)
	h.server = &http.Server{Handler: http.HandlerFunc(h.serve), ReadHeaderTimeout: 30 * time.Second}
	go h.server.Serve(ln)
	return h, nil
}
func (h *Hub) Close() {
	h.rooms.Stop()
	h.lan.stop()
	h.mu.Lock()
	for _, set := range h.sse {
		if set.stop != nil {
			set.stop()
		}
	}
	h.sse = map[string]*sseSet{}
	h.mu.Unlock()
	h.server.Close()
}

// ---- 返事の道具 ----
func sendBody(w http.ResponseWriter, status int, body []byte, typ string, extra map[string]string) {
	hd := w.Header()
	hd.Set("Content-Type", typ)
	hd.Set("Cache-Control", "no-store")
	hd.Set("X-Content-Type-Options", "nosniff")
	for k, v := range extra {
		hd.Set(k, v)
	}
	w.WriteHeader(status)
	w.Write(body)
}
func sendText(w http.ResponseWriter, status int, text string) {
	sendBody(w, status, []byte(text), "text/plain; charset=utf-8", nil)
}
func sendJSON(w http.ResponseWriter, v any, status int) {
	sendBody(w, status, []byte(jsonStr(v)), "application/json; charset=utf-8", nil)
}
func reply(w http.ResponseWriter, r Result) {
	if isOK(r) {
		sendJSON(w, r, 200)
	} else {
		sendJSON(w, r, 400)
	}
}
func readRaw(r *http.Request, max int64) ([]byte, bool) {
	b, err := io.ReadAll(io.LimitReader(r.Body, max+1))
	if err != nil || int64(len(b)) > max {
		return nil, false
	}
	return b, true
}

// 体（JSON のオブジェクト）を読む。読めなければ nil
func readBody(r *http.Request, max int64) *OMap {
	b, ok := readRaw(r, max)
	if !ok {
		return nil
	}
	if len(bytes.TrimSpace(b)) == 0 {
		return NewOMap()
	}
	v, err := parseJSON(b)
	if err != nil {
		return nil
	}
	if o := asObj(v); o != nil {
		return o
	}
	return NewOMap()
}

type fileOpts struct {
	inject    string
	sandboxed bool // ゲームは sandbox の中（出どころが null）なので、自分のファイルを読めるようにする
	sandbox   bool // プロジェクトのページは、直接ひらいても囲いの中で動かす（Hub と同じ出どころにしない）
	csp       string
}

func serveBytes(w http.ResponseWriter, r *http.Request, name string, data []byte, o fileOpts) {
	typ := mimeTypes[strings.ToLower(path.Ext(name))]
	if typ == "" {
		typ = "application/octet-stream"
	}
	hd := map[string]string{}
	if o.sandboxed {
		hd["Access-Control-Allow-Origin"] = "*"
	}
	isHTML := strings.HasPrefix(typ, "text/html")
	if o.sandbox && isHTML {
		hd["Content-Security-Policy"] = sandboxCSP
	}
	if o.csp != "" {
		hd["Content-Security-Policy"] = o.csp
	}
	if o.inject != "" && isHTML {
		re := regexp.MustCompile(`(?i)<head[^>]*>`)
		if loc := re.FindIndex(data); loc != nil {
			data = append(append(append([]byte{}, data[:loc[1]]...), o.inject...), data[loc[1]:]...)
		} else {
			data = append([]byte(o.inject), data...)
		}
	}
	if r.Method == "HEAD" {
		hd["Content-Length"] = fmt.Sprint(len(data))
		sendBody(w, 200, nil, typ, hd)
		return
	}
	sendBody(w, 200, data, typ, hd)
}
func serveDisk(w http.ResponseWriter, r *http.Request, fp string, o fileOpts) {
	if !isFile(fp) {
		sendText(w, 404, "見つかりません")
		return
	}
	data, err := os.ReadFile(fp)
	if err != nil {
		sendText(w, 404, "見つかりません")
		return
	}
	serveBytes(w, r, fp, data, o)
}
func serveWeb(w http.ResponseWriter, r *http.Request, name string, o fileOpts) {
	data, ok := webBytes(name)
	if !ok {
		sendText(w, 404, "見つかりません")
		return
	}
	serveBytes(w, r, name, data, o)
}
func reveal(dir string) bool {
	var c *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		c = exec.Command("explorer.exe", dir)
	case "darwin":
		c = exec.Command("open", dir)
	default:
		c = exec.Command("xdg-open", dir)
	}
	if err := c.Start(); err != nil {
		return runtime.GOOS != "windows" && runtime.GOOS != "darwin" // 試しの環境では、開くものが無くてもよい
	}
	go c.Wait()
	return true
}

// ---- 入口 ----
func (h *Hub) hostOK(r *http.Request) bool {
	return r.Host == fmt.Sprintf("127.0.0.1:%d", h.port) || r.Host == fmt.Sprintf("localhost:%d", h.port)
}
func (h *Hub) serve(w http.ResponseWriter, r *http.Request) {
	defer func() {
		if e := recover(); e != nil {
			if !h.opt.Quiet {
				fmt.Fprintln(os.Stderr, "[hub]", e)
			}
			sendJSON(w, fail("Hub の中でうまくいきませんでした"), 500)
		}
	}()
	if !h.hostOK(r) {
		sendText(w, 403, "この Hub には、このパソコンからだけ入れます")
		return
	}
	p, err := url.PathUnescape(r.URL.EscapedPath())
	if err != nil || strings.Contains(p, "\x00") {
		sendText(w, 400, "アドレスが正しくありません")
		return
	}
	if p == "/ws" {
		// 部屋につなげるのは Hub の画面だけ（プレビュー中のゲームは出どころが null なので入れない）
		if r.Header.Get("Origin") != h.origin {
			sendText(w, 403, "つなげません")
			return
		}
		if ws, err := wsUpgrade(w, r); err == nil {
			h.rooms.serve(ws, nil)
		}
		return
	}
	if strings.HasPrefix(p, "/api/") {
		h.api(w, r, p)
		return
	}
	if r.Method != "GET" && r.Method != "HEAD" {
		sendText(w, 405, "使えない頼み方です")
		return
	}
	// ゲームから読む共通の部品（本番と同じ場所）
	if p == "/yein-sdk.js" || p == "/yein-assets.js" || p == "/game-base.css" || p == "/rule-base.css" {
		serveWeb(w, r, "runtime"+p, fileOpts{sandboxed: true})
		return
	}
	// プロジェクトのファイル（本番と同じ /games/<id>/...）
	if m := regexp.MustCompile(`^/games/([a-z0-9-]+)/(.*)$`).FindStringSubmatch(p); m != nil {
		game := h.projects.readGame(m[1])
		rel := m[2]
		if rel == "" {
			rel = "index.html"
			if e, ok := game.Get("entry").(string); ok {
				rel = e
			}
		}
		fp := ""
		if game != nil {
			fp = h.projects.resolveFile(m[1], rel)
		}
		if fp == "" {
			sendText(w, 404, "見つかりません")
			return
		}
		o := fileOpts{sandboxed: true, sandbox: true}
		if r.URL.Query().Has("hubseat") {
			o.inject = logTap
		}
		serveDisk(w, r, fp, o)
		return
	}
	// エンジンの編集画面で使うもの（画面の見え方を描くページ。囲いの中で動かす）
	if strings.HasPrefix(p, "/hub-engine/") {
		name := p[12:]
		if name != "engine.js" && name != "engine.css" && name != "design.html" && name != "design-boot.js" {
			sendText(w, 404, "見つかりません")
			return
		}
		if name != "design.html" {
			serveWeb(w, r, "engine/"+name, fileOpts{sandboxed: true})
			return
		}
		pid := r.URL.Query().Get("p")
		if !idRE.MatchString(pid) || !h.projects.exists(pid) {
			sendText(w, 404, "見つかりません")
			return
		}
		html := strings.Replace(webText("engine/design.html"), "__BASE__", "/games/"+pid+"/", 1)
		sendBody(w, 200, []byte(html), "text/html; charset=utf-8", map[string]string{"Content-Security-Policy": "sandbox allow-scripts"})
		return
	}
	// 配る素材の見本（Hub の画面で絵を見せる）
	if strings.HasPrefix(p, "/hub-assets/") {
		rel := p[12:]
		if !regexp.MustCompile(`^[A-Za-z0-9./-]+$`).MatchString(rel) || strings.Contains(rel, "..") {
			sendText(w, 404, "見つかりません")
			return
		}
		serveWeb(w, r, "assets/"+rel, fileOpts{})
		return
	}
	// Hub の画面
	rel := strings.TrimPrefix(p, "/")
	if p == "/" || regexp.MustCompile(`^/(p|new|mcp|depot)(/|$)`).MatchString(p) {
		rel = "index.html"
	}
	if strings.Contains(rel, "..") || strings.Contains(rel, "\\") || rel == "" {
		sendText(w, 404, "見つかりません")
		return
	}
	o := fileOpts{}
	if strings.HasSuffix(rel, ".html") {
		o.csp = hubCSP
	}
	serveWeb(w, r, "public/"+rel, o)
}

var reMagicImage = map[string]func(b []byte) bool{
	"webp": func(b []byte) bool { return len(b) >= 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP" },
	"jpg":  func(b []byte) bool { return len(b) >= 2 && b[0] == 0xff && b[1] == 0xd8 },
	"png":  func(b []byte) bool { return len(b) >= 4 && string(b[1:4]) == "PNG" },
	"gif":  func(b []byte) bool { return len(b) >= 3 && string(b[:3]) == "GIF" },
}
var reImgBase = regexp.MustCompile(`[^a-z0-9]+`)

func cleanAuthor(v any) *OMap {
	a := asObj(v)
	return obj("name", cut(strings.TrimSpace(jsStr(a.Get("name"))), 40), "id", cut(strings.TrimPrefix(strings.TrimSpace(jsStr(a.Get("id"))), "@"), 40))
}

func (h *Hub) api(w http.ResponseWriter, r *http.Request, p string) {
	parts := []string{}
	for _, s := range strings.Split(p, "/") {
		if s != "" {
			parts = append(parts, s)
		}
	}
	parts = parts[1:] // "api" を外す
	at := func(i int) string {
		if i < len(parts) {
			return parts[i]
		}
		return ""
	}
	m := r.Method
	q := r.URL.Query()
	notFound := func() { sendJSON(w, fail("見つかりません"), 404) }
	// 書き換える操作は、Hub の画面からの頼みだけ受ける
	org := r.Header.Get("Origin")
	if (m != "GET" && r.Header.Get("X-Yein-Hub") != "1") || (org != "" && org != h.origin) {
		sendJSON(w, fail("Hub の画面からだけ使えます"), 403)
		return
	}
	body := func(max int64) *OMap {
		b := readBody(r, max)
		if b == nil {
			panic("bad body")
		}
		return b
	}
	switch at(0) {
	case "hub":
		if m == "GET" {
			exe, _ := os.Executable()
			sendJSON(w, obj("ok", true, "hub", true, "version", VERSION, "home", h.opt.Home, "platform", platformName(), "templates", templates, "settings", h.publicSettings(), "packs", packNames, "depot", h.depot.state(),
				"appWindow", h.appWin, "canQuit", h.onQuit != nil, "native", true, "node", exe, "mcp", "mcp"), 200) // node・mcp: 「AI とつなぐ」の画面で見せる起動のしかた（この exe に mcp と付けて動かす）
			return
		}
	case "settings":
		if m == "PUT" {
			b := body(256 * 1024)
			cur := h.readSettings()
			if v, ok := b.Get("updateCheck").(bool); ok {
				cur.Set("updateCheck", v)
			}
			if asObj(b.Get("author")) != nil {
				cur.Set("author", cleanAuthor(b.Get("author")))
			}
			h.writeSettings(cur)
			sendJSON(w, okRes("settings", h.publicSettings()), 200)
			return
		}
	case "quit": // Hub を終わる（画面のメニューから）
		if m == "POST" {
			if h.onQuit == nil {
				sendJSON(w, fail("この Hub は、ここからは終われません"), 400)
				return
			}
			sendJSON(w, okRes(), 200)
			go func() { time.Sleep(150 * time.Millisecond); h.onQuit() }()
			return
		}
	case "update": // 新しい版の知らせ
		if m == "GET" {
			sendJSON(w, h.checkUpdate(q.Get("force") == "1"), 200)
			return
		}
	case "lan": // スマホで試す（同じ Wi-Fi のスマホ用に、別の入口を開く）
		if len(parts) == 1 && m == "GET" {
			sendJSON(w, h.lan.info(), 200)
			return
		}
		if m != "POST" {
			notFound()
			return
		}
		switch at(1) {
		case "start":
			reply(w, h.lan.start())
		case "stop":
			sendJSON(w, h.lan.stop(), 200)
		case "run":
			sendJSON(w, h.lan.setRun(body(256*1024)), 200)
		default:
			notFound()
		}
		return
	case "depot": // 倉庫（投稿と審査）
		if len(parts) == 1 && m == "GET" {
			reply(w, h.depot.me())
			return
		}
		if m != "POST" {
			notFound()
			return
		}
		b := body(256 * 1024)
		s := func(k string) string { return jsStr(b.Get(k)) }
		switch at(1) {
		case "login":
			reply(w, h.depot.login(strings.TrimSpace(s("loginId")), s("password"), s("url")))
		case "logout":
			reply(w, h.depot.logout())
		case "submit":
			if pid := s("project"); !idRE.MatchString(pid) || !h.projects.exists(pid) {
				sendJSON(w, fail("プロジェクトが見つかりません"), 404)
			} else {
				reply(w, h.depot.submit(pid, s("version")))
			}
		case "withdraw":
			reply(w, h.depot.withdraw(s("id")))
		case "admin":
			switch at(2) {
			case "overview":
				reply(w, h.depot.overview())
			case "fetch":
				reply(w, h.depot.fetchForReview(s("id")))
			case "decide":
				reply(w, h.depot.decide(s("id"), s("action"), s("note")))
			case "game":
				gs := NewOMap() // 渡された項目だけ送る
				for _, k := range []string{"stage", "limitMB", "owners"} {
					if b.Has(k) {
						gs.Set(k, b.Get(k))
					}
				}
				reply(w, h.depot.gameSettings(s("id"), gs))
			case "unpublish":
				reply(w, h.depot.unpublish(s("id")))
			default:
				notFound()
			}
		default:
			notFound()
		}
		return
	case "home":
		if m == "POST" && at(1) == "reveal" {
			os.MkdirAll(h.opt.Home, 0o755)
			sendJSON(w, obj("ok", reveal(h.opt.Home)), 200)
			return
		}
		if m == "POST" && at(1) == "trash" {
			bin := filepath.Join(h.opt.Home, ".trash")
			os.MkdirAll(bin, 0o755)
			sendJSON(w, obj("ok", reveal(bin)), 200)
			return
		}
	case "projects":
		h.apiProjects(w, r, parts, body)
		return
	}
	notFound()
}

func (h *Hub) apiProjects(w http.ResponseWriter, r *http.Request, parts []string, body func(int64) *OMap) {
	at := func(i int) string {
		if i < len(parts) {
			return parts[i]
		}
		return ""
	}
	m := r.Method
	q := r.URL.Query()
	pr := h.projects
	if len(parts) == 1 && m == "GET" {
		sendJSON(w, okRes("home", pr.home, "projects", pr.list()), 200)
		return
	}
	if len(parts) == 1 && m == "POST" {
		b := body(256 * 1024)
		res := pr.create(b)
		if isOK(res) && asObj(b.Get("author")) != nil {
			cur := h.readSettings()
			cur.Set("author", cleanAuthor(b.Get("author")))
			h.writeSettings(cur)
		}
		reply(w, res)
		return
	}
	id := at(1)
	if !idRE.MatchString(id) || !pr.exists(id) {
		sendJSON(w, fail("プロジェクトが見つかりません"), 404)
		return
	}
	dir := pr.dirOf(id)
	switch {
	case len(parts) == 2 && m == "GET":
		sendJSON(w, okRes("project", pr.detail(id)), 200)
	case len(parts) == 2 && m == "DELETE": // プロジェクトを消す（置き場の .trash へ動かす）。先に、フォルダの見はりを止める
		h.mu.Lock()
		if set := h.sse[id]; set != nil {
			if set.stop != nil {
				set.stop()
			}
			for c := range set.clients {
				close(c.ch)
			}
			delete(h.sse, id)
		}
		h.mu.Unlock()
		reply(w, pr.trash(id))
	case at(2) == "game" && m == "PUT":
		reply(w, pr.updateGame(id, body(256*1024)))
	case at(2) == "reveal" && m == "POST":
		sendJSON(w, obj("ok", reveal(dir)), 200)
	case at(2) == "icon" && m == "POST": // アプリアイコンの画像（画面で正方形の PNG にしてから届く）
		if strings.TrimSpace(strings.Split(r.Header.Get("Content-Type"), ";")[0]) != "image/png" {
			sendJSON(w, fail("PNG の画像だけ受け取れます"), 400)
			return
		}
		buf, ok := readRaw(r, 2*1024*1024)
		if !ok {
			sendJSON(w, fail("画像が大きすぎます（2MB まで）"), 413)
			return
		}
		if len(buf) < 24 || string(buf[:8]) != "\x89PNG\r\n\x1a\n" {
			sendJSON(w, fail("画像として読めませんでした"), 400)
			return
		}
		writeAtomic(filepath.Join(dir, "icon.png"), buf)
		reply(w, pr.setIconImage(id, "icon.png"))
	case at(2) == "icon" && m == "DELETE": // 画像を外す（ファイルは消さない。game.json から書き方を外すだけ）
		reply(w, pr.setIconImage(id, ""))
	case at(2) == "history" && m == "GET":
		sendJSON(w, okRes("next", h.history.nextVersions(id), "releases", h.history.listReleases(id), "backups", h.history.listBackups(id)), 200)
	case at(2) == "releases":
		ver := at(3)
		switch {
		case len(parts) == 3 && m == "POST":
			b := body(256 * 1024)
			reply(w, h.history.createRelease(id, jsStr(b.Get("bump")), jsStr(b.Get("note"))))
		case at(4) == "zip" && m == "GET":
			f := h.history.releaseZipPath(id, ver)
			if f == "" {
				sendJSON(w, fail("そのリリースはありません"), 404)
				return
			}
			data, _ := os.ReadFile(f)
			sendBody(w, 200, data, "application/zip", map[string]string{"Content-Disposition": fmt.Sprintf(`attachment; filename="%s-v%s.zip"`, id, ver)})
		case at(4) == "restore" && m == "POST":
			reply(w, h.history.restoreRelease(id, ver))
		case len(parts) == 4 && m == "DELETE":
			reply(w, h.history.deleteRelease(id, ver))
		default:
			sendJSON(w, fail("見つかりません"), 404)
		}
	case at(2) == "backups":
		name := at(3)
		switch {
		case len(parts) == 3 && m == "POST":
			b := body(256 * 1024)
			if truthy(b.Get("auto")) {
				reply(w, h.history.autoBackup(id, "プレビューの前"))
			} else {
				reply(w, h.history.backup(id, jsStr(b.Get("label")), false, true))
			}
		case at(4) == "restore" && m == "POST":
			reply(w, h.history.restoreBackup(id, name))
		case len(parts) == 4 && m == "DELETE":
			reply(w, h.history.deleteBackup(id, name))
		default:
			sendJSON(w, fail("見つかりません"), 404)
		}
	case at(2) == "files": // ファイルとフォルダ（左の一覧・コードの場面）
		if m == "GET" {
			reply(w, pr.readText(id, q.Get("path")))
			return
		}
		b := body(1200 * 1024)
		switch {
		case m == "POST" && at(3) == "rename":
			reply(w, pr.renameEntry(id, b.Get("from"), b.Get("to")))
		case m == "POST":
			reply(w, pr.createEntry(id, b.Get("path"), truthy(b.Get("dir")), jsStr(b.Get("content"))))
		case m == "PUT":
			reply(w, pr.writeText(id, b.Get("path"), jsStr(b.Get("content"))))
		case m == "DELETE": // 消す前の状態を残す
			h.history.backup(id, "「"+cut(jsStr(b.Get("path")), 40)+"」を消す前", true, false)
			reply(w, pr.removeEntry(id, b.Get("path")))
		default:
			sendJSON(w, fail("見つかりません"), 404)
		}
	case at(2) == "engine": // エンジンのプロジェクト（部品・値・ルール）
		proj := pr.getEngine(id)
		if proj == nil {
			sendJSON(w, fail("これはエンジンのプロジェクトではありません"), 404)
			return
		}
		if m == "GET" {
			sendJSON(w, okRes("project", proj), 200)
		} else if m == "PUT" {
			b := body(2 * 1024 * 1024)
			sendJSON(w, okRes("project", pr.setEngine(id, b.Get("project"))), 200)
		} else {
			sendJSON(w, fail("見つかりません"), 404)
		}
	case at(2) == "packs" && m == "POST": // 素材（トランプなど）を入れる
		b := body(256 * 1024)
		pack := jsStr(b.Get("pack"))
		if _, ok := packNames[pack]; !ok {
			sendJSON(w, fail("その素材はありません"), 400)
			return
		}
		names, err := copyPack(pack, filepath.Join(dir, pack))
		if err != nil {
			sendJSON(w, fail("素材を入れられませんでした"), 400)
			return
		}
		sendJSON(w, okRes("files", len(names), "folder", pack), 200)
	case at(2) == "rule": // 遊び方ページ（ブロックで書く）
		draft := filepath.Join(dir, "rule.yein.json")
		game := pr.readGame(id)
		if m == "GET" {
			var doc any
			if b, err := os.ReadFile(draft); err == nil {
				if o := parseObj(b); o != nil {
					doc = cleanDoc(o)
				}
			}
			var html any
			if b, err := os.ReadFile(filepath.Join(dir, "rule.html")); err == nil {
				html = cut(string(b), 400000)
			}
			sendJSON(w, okRes("doc", doc, "html", html, "fallback", defaultDoc(game), "hasCards", exists(filepath.Join(dir, "cards", "sA.svg"))), 200)
		} else if m == "PUT" {
			b := body(1024 * 1024)
			doc := cleanDoc(asObj(b.Get("doc")))
			if truthy(b.Get("first")) { // 手で書いた rule.html を上書きする前に残す
				h.history.backup(id, "遊び方ページをブロックで書く前", true, false)
			}
			writeAtomic(draft, jsonPretty(doc))
			writeAtomic(filepath.Join(dir, "rule.html"), []byte(renderRule(game, id, doc)))
			sendJSON(w, okRes("doc", doc), 200)
		} else {
			sendJSON(w, fail("見つかりません"), 404)
		}
	case at(2) == "images" && m == "POST": // 画像を入れる（ブラウザで小さくしてから届く）
		ext := map[string]string{"image/webp": "webp", "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif"}[strings.TrimSpace(strings.Split(r.Header.Get("Content-Type"), ";")[0])]
		if ext == "" {
			sendJSON(w, fail("画像（png・jpg・webp・gif）だけ入れられます"), 400)
			return
		}
		buf, ok := readRaw(r, 3*1024*1024)
		if !ok {
			sendJSON(w, fail("画像が大きすぎます（3MB まで）"), 413)
			return
		}
		if !reMagicImage[ext](buf) {
			sendJSON(w, fail("画像として読めませんでした"), 400)
			return
		}
		sub := "rule-img" // img = ゲームの中で使う画像、rule-img = 遊び方ページの画像
		if q.Get("dir") == "img" {
			sub = "img"
		}
		os.MkdirAll(filepath.Join(dir, sub), 0o755)
		raw, _ := url.QueryUnescape(r.Header.Get("X-File-Name"))
		base := strings.ToLower(raw)
		base = regexp.MustCompile(`\.[a-z0-9]+$`).ReplaceAllString(base, "")
		base = cut(strings.Trim(reImgBase.ReplaceAllString(base, "-"), "-"), 32)
		if base == "" {
			base = "image"
		}
		name := base + "." + ext
		for i := 2; exists(filepath.Join(dir, sub, name)); i++ {
			name = fmt.Sprintf("%s-%d.%s", base, i, ext)
		}
		os.WriteFile(filepath.Join(dir, sub, name), buf, 0o644)
		sendJSON(w, okRes("src", sub+"/"+name, "bytes", len(buf)), 200)
	case at(2) == "events" && m == "GET":
		h.events(w, r, id)
	default:
		sendJSON(w, fail("見つかりません"), 404)
	}
}

// 保存の知らせ（SSE）。だれかが見ているあいだだけ、フォルダを見はる
func (h *Hub) events(w http.ResponseWriter, r *http.Request, id string) {
	fl, ok := w.(http.Flusher)
	if !ok {
		sendText(w, 500, "つなげません")
		return
	}
	hd := w.Header()
	hd.Set("Content-Type", "text/event-stream; charset=utf-8")
	hd.Set("Cache-Control", "no-store")
	hd.Set("X-Accel-Buffering", "no")
	w.WriteHeader(200)
	io.WriteString(w, ": ok\n\n")
	fl.Flush()
	c := &sseClient{ch: make(chan string, 64)}
	h.mu.Lock()
	set := h.sse[id]
	if set == nil {
		set = &sseSet{clients: map[*sseClient]bool{}}
		h.sse[id] = set
		set.stop = h.projects.watch(id, func(files []string) {
			// ほかのエディタ（VS Code など）で scripts の中を直したら、エンジンのゲームを作り直す
			scripts, index := false, false
			for _, f := range files {
				if strings.HasPrefix(f, "scripts/") {
					scripts = true
				}
				if f == "index.html" {
					index = true
				}
			}
			if scripts && !index {
				func() { defer func() { recover() }(); h.projects.rebuildEngine(id) }()
			}
			h.emit(id, "change", obj("files", files))
		})
	}
	set.clients[c] = true
	h.mu.Unlock()
	defer func() {
		h.mu.Lock()
		if cur := h.sse[id]; cur == set {
			delete(set.clients, c)
			if len(set.clients) == 0 {
				if set.stop != nil {
					set.stop()
				}
				delete(h.sse, id)
			}
		}
		h.mu.Unlock()
	}()
	ping := time.NewTicker(25 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case msg, ok := <-c.ch:
			if !ok {
				return
			}
			io.WriteString(w, msg)
			fl.Flush()
		case <-ping.C:
			io.WriteString(w, ": ping\n\n")
			fl.Flush()
		}
	}
}

// ---- 新しい版の知らせ ----
// 公開している git のファイルで確かめる。送るものは無い（ファイルを1つ読むだけ）。
// 自動では 6時間に1回まで。設定で止められる。つながらないときは、だまって何も出さない。
type updateCache struct {
	at   time.Time
	data *OMap
}

var updateLinks = map[string]bool{"github.com": true, "dev.yein.jp": true, "yein.jp": true} // 知らせに付ける行き先は、ここだけ
var reVersion = regexp.MustCompile(`^\d{1,4}\.\d{1,4}\.\d{1,4}$`)

func newerVersion(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < 3; i++ {
		xi, yi := int(jsNum(x[i])), int(jsNum(y[i]))
		if xi != yi {
			return xi > yi
		}
	}
	return false
}
func (h *Hub) checkUpdate(force bool) *OMap {
	auto := h.readSettings().Get("updateCheck") != false
	base := func(extra *OMap) *OMap {
		o := obj("ok", true, "current", VERSION, "auto", auto)
		if extra != nil {
			for _, k := range extra.Keys() {
				o.Set(k, extra.Get(k))
			}
		}
		return o
	}
	u := h.opt.UpdateURL
	if u == "" || u == "off" {
		return base(obj("off", true))
	}
	if !force && !auto {
		return base(nil)
	}
	h.mu.Lock()
	cached := h.update
	h.mu.Unlock()
	if !force && cached != nil && time.Since(cached.at) < 6*time.Hour {
		return base(cached.data)
	}
	data := obj("checked", false)
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err == nil {
		req.Header.Set("Accept", "application/json")
		client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		if res, err := client.Do(req); err == nil {
			b, _ := io.ReadAll(io.LimitReader(res.Body, 4000))
			res.Body.Close()
			if j := parseObj(b); res.StatusCode == 200 && j != nil {
				if v, ok := j.Get("version").(string); ok && reVersion.MatchString(v) {
					link := ""
					if pu, err := url.Parse(jsStr(j.Get("url"))); err == nil && pu.Scheme == "https" && updateLinks[pu.Hostname()] {
						link = pu.String()
					}
					data = obj("checked", true, "latest", v, "newer", newerVersion(v, VERSION), "notes", cut(reCtrl.ReplaceAllString(jsStr(j.Get("notes")), " "), 300), "url", link)
				}
			}
		}
	}
	if data.Get("checked") == true {
		h.mu.Lock()
		h.update = &updateCache{time.Now(), data}
		h.mu.Unlock()
	}
	return base(data)
}
func platformName() string {
	switch runtime.GOOS {
	case "windows":
		return "win32"
	}
	return runtime.GOOS
}

var _ = json.Marshal
