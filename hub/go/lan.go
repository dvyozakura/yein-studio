// 「スマホで試す」: 同じ Wi-Fi のスマホから、いま試しているプレビューに入れるようにする。
// ・ふだんの Hub は、このパソコンからしか入れない（127.0.0.1）。ここだけ、たのまれたときに別の入口を開く。
// ・入口には、長いランダムの合言葉（QR に入っている）が要る。合言葉なしでは、席にも部屋にも入れない。
// ・出すのは「席のページ」と「いま試しているプロジェクトのファイル」だけ。Hub の API や、ほかのプロジェクトは出さない。
// ・書きかえる頼みは受けない（GET と WebSocket だけ）。止めるか、Hub を閉じると入口も閉じる。
package main

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

const maxPhones = 4

var rePrivate = regexp.MustCompile(`^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)`)
var reLanToken = regexp.MustCompile(`^/([A-Za-z0-9_-]{20,64})/(state)?$`)
var reDevice = regexp.MustCompile(`^[a-z0-9]{12,32}$`)
var reGamePath = regexp.MustCompile(`^/games/([a-z0-9-]+)/(.*)$`)
var reDraftI = regexp.MustCompile(`(?i)\.yein\.json$`)

// このパソコンの、家の中のアドレス（192.168.x.x など）
func systemAddresses() []string {
	out := []string{}
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		if n, ok := a.(*net.IPNet); ok && !n.IP.IsLoopback() {
			if v4 := n.IP.To4(); v4 != nil && rePrivate.MatchString(v4.String()) {
				out = append(out, v4.String())
			}
		}
	}
	sort.Slice(out, func(i, j int) bool {
		a, b := strings.HasPrefix(out[i], "192.168."), strings.HasPrefix(out[j], "192.168.")
		if a != b {
			return a
		}
		return out[i] < out[j]
	})
	return out
}

func phonePage(nonce string) string {
	return strings.ReplaceAll(phonePageTpl, "${nonce}", nonce)
}

const phonePageTpl = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>スマホで試す - yein Hub</title>
<style nonce="${nonce}">
html, body { margin: 0; height: 100%; background: #1c1917; color: #fafaf9; font-family: system-ui, -apple-system, "Hiragino Sans", "Yu Gothic UI", sans-serif; }
iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; background: #fff; }
#msg { position: fixed; inset: 0; display: grid; place-content: center; gap: 8px; padding: 24px; text-align: center; background: #1c1917; }
#msg[hidden] { display: none; }
#msg b { font-size: 18px; } #msg span { font-size: 14px; color: #d6d3d1; line-height: 1.7; }
</style>
</head>
<body>
<iframe id="seat" title="ゲーム" allow="autoplay; fullscreen"></iframe>
<div id="msg" role="status"><b>つないでいます</b><span id="sub"></span></div>
<script nonce="${nonce}">
(function () {
  var t = location.pathname.split("/")[1], frame = document.getElementById("seat"), msg = document.getElementById("msg"), cur = "";
  var d = ""; try { d = localStorage.getItem("yein-hub-phone") || ""; } catch (e) {}
  if (!/^[a-z0-9]{12,32}$/.test(d)) { d = ""; var a = new Uint8Array(12); crypto.getRandomValues(a); for (var i = 0; i < a.length; i++) d += (a[i] % 36).toString(36); try { localStorage.setItem("yein-hub-phone", d); } catch (e) {} }
  function say(title, sub) { msg.hidden = false; msg.firstChild.textContent = title; document.getElementById("sub").textContent = sub || ""; }
  function tick() {
    fetch("/" + t + "/state?d=" + d, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (r) {
      if (!r.ok) { cur = ""; frame.removeAttribute("src"); return say(r.title || "入れません", r.message || ""); }
      var key = r.run + ":" + r.seat;
      if (key !== cur) { cur = key; frame.src = "/play.html?p=" + encodeURIComponent(r.project) + "&seat=" + r.seat + "&seats=" + r.seats + "&run=" + r.run + "&t=" + t; }
      msg.hidden = true;
    }).catch(function () { say("パソコンの Hub につながりません", "同じ Wi-Fi につながっているか、Hub の「スマホで試す」が開いているかを確かめてください。"); });
  }
  setInterval(tick, 2000); tick();
})();
</script>
</body>
</html>
`

type lanRun struct {
	project, run string
	pc, phones   int
}
type Lan struct {
	hub     *Hub
	addrs   []string // テストでは、アドレスを決めて渡せる
	mu      sync.Mutex
	server  *http.Server
	token   string
	port    int
	cur     *lanRun
	devices []string // スマホの目印（来た順）。同じスマホは、やり直しても同じ席
	socks   map[*WS]bool
}

func (l *Lan) addresses() []string {
	if l.addrs != nil {
		return append([]string(nil), l.addrs...)
	}
	return systemAddresses()
}
func (l *Lan) hostOK(host string) bool {
	for _, ip := range l.addresses() {
		if host == fmt.Sprintf("%s:%d", ip, l.port) {
			return true
		}
	}
	return false
}
func randToken(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}
func safeEq(a, b string) bool {
	return len(a) == len(b) && subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

// スマホの席を決める（パソコンの席のうしろ）
func (l *Lan) seatOf(d string) int {
	for i, x := range l.devices {
		if x == d {
			return i
		}
	}
	if len(l.devices) >= 64 {
		return -1
	}
	l.devices = append(l.devices, d)
	return len(l.devices) - 1
}
func (l *Lan) handle(w http.ResponseWriter, r *http.Request) {
	defer func() {
		if e := recover(); e != nil {
			sendText(w, 500, "うまくいきませんでした")
		}
	}()
	host := r.Host
	l.mu.Lock()
	token, cur := l.token, l.cur
	okHost := l.hostOK(host)
	l.mu.Unlock()
	if !okHost {
		sendText(w, 403, "ここには入れません")
		return
	}
	p, err := url.PathUnescape(r.URL.EscapedPath())
	if err != nil {
		sendText(w, 400, "アドレスが正しくありません")
		return
	}
	if p == "/ws" {
		if r.Header.Get("Origin") != "http://"+host || !safeEq(r.URL.Query().Get("t"), token) {
			sendText(w, 403, "つなげません")
			return
		}
		ws, err := wsUpgrade(w, r)
		if err != nil {
			return
		}
		l.mu.Lock()
		l.socks[ws] = true
		l.mu.Unlock()
		// スマホが入れるのは、いま試している部屋の「スマホの席」だけ（パソコンの席の人には、なりすませない）
		l.hub.rooms.serve(ws, func(msg map[string]any) bool {
			l.mu.Lock()
			c := l.cur
			l.mu.Unlock()
			if c == nil || msg["run"] != c.run || msg["project"] != c.project || !isInt(msg["seat"]) {
				return false
			}
			seat := int(msg["seat"].(float64))
			return seat >= c.pc && seat < c.pc+c.phones && msg["playerId"] == cut(fmt.Sprintf("hub%d-%s", seat, c.run), 40)
		})
		l.mu.Lock()
		delete(l.socks, ws)
		l.mu.Unlock()
		return
	}
	if r.Method != "GET" && r.Method != "HEAD" {
		sendText(w, 405, "使えない頼み方です")
		return
	}
	if m := reLanToken.FindStringSubmatch(p); m != nil {
		if !safeEq(m[1], token) {
			sendText(w, 404, "見つかりません")
			return
		}
		if m[2] == "" {
			nonce := randToken(12)
			sendBody(w, 200, []byte(phonePage(nonce)), "text/html; charset=utf-8", map[string]string{"Referrer-Policy": "no-referrer",
				"Content-Security-Policy": "default-src 'none'; script-src 'nonce-" + nonce + "'; style-src 'nonce-" + nonce + "'; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'"})
			return
		}
		d := r.URL.Query().Get("d")
		if !reDevice.MatchString(d) {
			sendJSON(w, obj("ok", false, "title", "入れません", "message", "もう一度、QR を読み取ってください。"), 200)
			return
		}
		if cur == nil {
			sendJSON(w, obj("ok", false, "title", "パソコンで「試す」を押してください", "message", "プレビューが始まると、ここにゲームが出ます。"), 200)
			return
		}
		l.mu.Lock()
		i := l.seatOf(d)
		l.mu.Unlock()
		if i < 0 || i >= cur.phones {
			sendJSON(w, obj("ok", false, "title", "席がいっぱいです", "message", "パソコンの Hub で「スマホの数」を増やしてください。"), 200)
			return
		}
		sendJSON(w, obj("ok", true, "project", cur.project, "run", cur.run, "seat", cur.pc+i, "seats", cur.pc+cur.phones), 200)
		return
	}
	// 席のページ（中身は Hub のものと同じ。合言葉が無いと部屋には入れない）
	if p == "/play.html" {
		serveWeb(w, r, "public/play.html", fileOpts{csp: "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://" + host + "; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"})
		return
	}
	if p == "/play.js" || p == "/play.css" {
		serveWeb(w, r, "public"+p, fileOpts{})
		return
	}
	if p == "/yein-sdk.js" || p == "/yein-assets.js" || p == "/game-base.css" || p == "/rule-base.css" {
		serveWeb(w, r, "runtime"+p, fileOpts{sandboxed: true, sandbox: true})
		return
	}
	// いま試しているプロジェクトのファイルだけ（下書きの *.yein.json は出さない）
	if g := reGamePath.FindStringSubmatch(p); g != nil && cur != nil && g[1] == cur.project && !reDraftI.MatchString(g[2]) {
		if game := l.hub.projects.readGame(g[1]); game != nil {
			rel := g[2]
			if rel == "" {
				rel = "index.html"
				if e, ok := game.Get("entry").(string); ok {
					rel = e
				}
			}
			if fp := l.hub.projects.resolveFile(g[1], rel); fp != "" {
				serveDisk(w, r, fp, fileOpts{sandboxed: true, sandbox: true})
				return
			}
		}
	}
	sendText(w, 404, "見つかりません")
}

func (l *Lan) start() Result {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.server != nil {
		return l.infoLocked()
	}
	if len(l.addresses()) == 0 {
		return fail("このパソコンは、Wi-Fi や家のネットワークにつながっていないようです")
	}
	var ln net.Listener
	for tries := 0; tries < 5 && ln == nil; tries++ {
		x, err := net.Listen("tcp4", "0.0.0.0:0")
		if err != nil {
			break
		}
		if bannedPorts[x.Addr().(*net.TCPAddr).Port] {
			x.Close()
			continue
		}
		ln = x
	}
	if ln == nil {
		return fail("入口を開けませんでした")
	}
	l.token = randToken(24)
	l.port = ln.Addr().(*net.TCPAddr).Port
	l.socks = map[*WS]bool{}
	l.server = &http.Server{Handler: http.HandlerFunc(l.handle), ReadHeaderTimeout: 30 * time.Second}
	go l.server.Serve(ln)
	return l.infoLocked()
}
func (l *Lan) stop() Result {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.server == nil {
		return l.infoLocked()
	}
	for ws := range l.socks {
		ws.Close()
	}
	l.server.Close()
	l.server, l.token, l.port, l.cur, l.devices, l.socks = nil, "", 0, nil, nil, nil
	return l.infoLocked()
}

// Hub の画面から: いま試している部屋を知らせる
func (l *Lan) setRun(b *OMap) Result {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.server == nil {
		return l.infoLocked()
	}
	project, run := jsStr(b.Get("project")), jsStr(b.Get("run"))
	if !b.Has("project") {
		project = ""
	}
	if !b.Has("run") {
		run = ""
	}
	if run == "" || !l.hub.projects.exists(project) || !reRunID.MatchString(run) {
		l.cur = nil
		return l.infoLocked()
	}
	phones := int(numOr(b.Get("phones"), 1))
	if phones < 1 {
		phones = 1
	}
	if phones > maxPhones {
		phones = maxPhones
	}
	pc := int(numOr(b.Get("pc"), 0))
	if pc > 8-phones {
		pc = 8 - phones
	}
	if pc < 0 {
		pc = 0
	}
	l.cur = &lanRun{project, run, pc, phones}
	return l.infoLocked()
}
func (l *Lan) info() Result {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.infoLocked()
}
func (l *Lan) infoLocked() Result {
	addrs := l.addresses()
	if l.server == nil {
		return obj("ok", true, "on", false, "addresses", len(addrs))
	}
	urls := []string{}
	for _, ip := range addrs {
		urls = append(urls, fmt.Sprintf("http://%s:%d/%s/", ip, l.port, l.token))
	}
	var run, project any
	phones := 0
	if l.cur != nil {
		run, project, phones = l.cur.run, l.cur.project, l.cur.phones
	}
	return obj("ok", true, "on", true, "urls", urls, "run", run, "project", project, "phones", phones)
}
