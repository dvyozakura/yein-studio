// yein Hub（Go 版）。Node.js なしで動く、1つの exe。
//
//	yein-hub                 Hub を起動して、アプリの窓を開く（窓を閉じると Hub も終わる）
//	yein-hub --browser       ふだんのブラウザで開く
//	yein-hub --no-open       画面を開かない
//	yein-hub mcp [--home X]  AI から使う入口（MCP。stdio）
//
// 置き場は --home か YEIN_HUB_HOME（無ければ 書類フォルダの yein-projects）。番号は --port か YEIN_HUB_PORT（無ければ 4717）。
package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

const VERSION = "0.3.0"                                                                                     // hub/version.json と同じにする（テストで確かめる）
const defaultUpdateURL = "https://raw.githubusercontent.com/dvyozakura/yein-studio/master/hub/version.json" // 新しい版の知らせ（公開している git の中のファイル）

type args struct {
	flags map[string]string
	rest  []string
}

var valueFlags = map[string]bool{"home": true, "port": true, "lan-addr": true, "update-url": true, "depot-url": true, "dev": true}

func parseArgs(list []string) args {
	a := args{flags: map[string]string{}}
	for i := 0; i < len(list); i++ {
		s := list[i]
		if !strings.HasPrefix(s, "--") {
			a.rest = append(a.rest, s)
			continue
		}
		name := s[2:]
		if eq := strings.Index(name, "="); eq >= 0 {
			a.flags[name[:eq]] = name[eq+1:]
		} else if valueFlags[name] && i+1 < len(list) {
			a.flags[name] = list[i+1]
			i++
		} else {
			a.flags[name] = "1"
		}
	}
	return a
}
func envOr(key, d string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return d
}
func defaultHome() string {
	h, _ := os.UserHomeDir()
	return filepath.Join(h, "Documents", "yein-projects")
}

// ---- アプリの窓 ----
// Hub の画面は、ブラウザのタブではなく「アプリの窓」で開く（アドレスの欄やタブが無い、Hub だけの窓）。
// パソコンに入っている Edge か Chrome の「アプリの窓」の機能を使う（Windows には Edge が初めから入っている）。
// 窓のための設定は、ふだんのブラウザとは別の場所に置く（拡張機能やログインは、まざらない）。
func findAppBrowser() string {
	list := []string{}
	home, _ := os.UserHomeDir()
	switch runtime.GOOS {
	case "windows":
		chrome := []string{}
		for _, root := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LOCALAPPDATA")} {
			if root == "" {
				continue
			}
			list = append(list, filepath.Join(root, "Microsoft", "Edge", "Application", "msedge.exe")) // Edge を先に
			chrome = append(chrome, filepath.Join(root, "Google", "Chrome", "Application", "chrome.exe"))
		}
		list = append(list, chrome...)
	case "darwin":
		for _, app := range []string{"Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"} {
			list = append(list, "/Applications/"+app+".app/Contents/MacOS/"+app, filepath.Join(home, "Applications/"+app+".app/Contents/MacOS/"+app))
		}
	default:
		list = append(list, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge")
	}
	for _, f := range list {
		if isFile(f) {
			return f
		}
	}
	return ""
}
func appDataDir() string {
	home, _ := os.UserHomeDir()
	if runtime.GOOS == "windows" && os.Getenv("LOCALAPPDATA") != "" {
		return filepath.Join(os.Getenv("LOCALAPPDATA"), "yein-hub")
	}
	if runtime.GOOS == "darwin" {
		return filepath.Join(home, "Library", "Application Support", "yein-hub")
	}
	return filepath.Join(home, ".yein-hub")
}

// 窓を開く。開けたら、その窓のプロセスを返す。開けなければ nil
func openAppWindow(url string) *exec.Cmd {
	exe := findAppBrowser()
	if exe == "" {
		return nil
	}
	dir := filepath.Join(appDataDir(), "window")
	if os.MkdirAll(dir, 0o755) != nil {
		return nil
	}
	c := exec.Command(exe, "--app="+url, "--user-data-dir="+dir, "--no-first-run", "--no-default-browser-check", "--window-size=1440,900", "--disable-features=Translate", "--disable-background-mode")
	if c.Start() != nil {
		return nil
	}
	return c
}
func openBrowser(url string) {
	var c *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		c = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		c = exec.Command("open", url)
	default:
		c = exec.Command("xdg-open", url)
	}
	if c.Start() == nil {
		go c.Wait()
	}
}
func alreadyRunning(port int) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", fmt.Sprintf("http://127.0.0.1:%d/api/hub", port), nil)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 1024*1024))
	return parseObj(b).Get("hub") == true
}

// 記録は、画面（コンソール）があればそこへ。無ければ（ふつうに exe をひらいたとき）ファイルへ
var logOut io.Writer = os.Stdout

func say(format string, a ...any) { fmt.Fprintf(logOut, format+"\n", a...) }
func setupLog() {
	if st, err := os.Stdout.Stat(); err == nil && st != nil {
		return // コンソールやパイプにつながっている
	}
	dir := appDataDir()
	os.MkdirAll(dir, 0o755)
	if f, err := os.OpenFile(filepath.Join(dir, "hub.log"), os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644); err == nil {
		logOut = f
	} else {
		logOut = io.Discard
	}
}

func main() {
	a := parseArgs(os.Args[1:])
	home := a.flags["home"]
	if home == "" {
		home = envOr("YEIN_HUB_HOME", defaultHome())
	}
	if abs, err := filepath.Abs(home); err == nil {
		home = abs
	}
	loadEmbedded(a.flags["dev"])
	if len(a.rest) > 0 && a.rest[0] == "mcp" {
		runMcp(home)
		return
	}
	if a.flags["version"] != "" {
		fmt.Println(VERSION)
		return
	}
	setupLog()
	noOpen, useBrowser := a.flags["no-open"] != "", a.flags["browser"] != ""
	want := 4717
	if s := envOr("YEIN_HUB_PORT", ""); s != "" {
		want, _ = strconv.Atoi(s)
	}
	if s, ok := a.flags["port"]; ok {
		n, err := strconv.Atoi(s)
		if err != nil {
			fatal("ポートの番号が正しくありません: " + s)
		}
		want = n
	}
	opt := Options{Home: home, Port: want, Quiet: a.flags["quiet"] != "", DepotURL: a.flags["depot-url"], UpdateURL: a.flags["update-url"]}
	if opt.DepotURL == "" {
		opt.DepotURL = envOr("YEIN_DEPOT_URL", "https://dev.yein.jp")
	}
	if opt.UpdateURL == "" {
		opt.UpdateURL = envOr("YEIN_HUB_UPDATE_URL", defaultUpdateURL)
	}
	if s := a.flags["lan-addr"]; s != "" {
		opt.LanAddresses = strings.Split(s, ",")
	}
	hub, err := startHub(opt)
	if err != nil {
		if want != 0 && !bannedPorts[want] && alreadyRunning(want) { // もう動いている: その Hub の窓を、もう1つ開くだけ
			url := fmt.Sprintf("http://127.0.0.1:%d", want)
			say("yein Hub はもう動いています: %s", url)
			if !noOpen {
				if useBrowser || openAppWindow(url) == nil {
					openBrowser(url)
				} else {
					time.Sleep(1500 * time.Millisecond)
				}
			}
			return
		}
		if bannedPorts[want] {
			fatal(fmt.Sprintf("ポート %d は使えません", want))
		}
		opt.Port = 0 // ほかのソフトが使っていたら、空いている番号で
		if hub, err = startHub(opt); err != nil {
			fatal("yein Hub を起動できませんでした: " + err.Error())
		}
	}
	url := hub.origin
	say("yein Hub %s", VERSION)
	say("  画面:               %s", url)
	say("  プロジェクトの置き場: %s", home)
	if a.flags["print-port"] != "" { // テスト用: 決まった形で番号を知らせる
		fmt.Printf("YEIN_HUB_PORT=%d\n", hub.port)
	}
	var win *exec.Cmd
	var once sync.Once
	done := make(chan struct{})
	stop := func() {
		once.Do(func() {
			if win != nil && win.Process != nil {
				win.Process.Kill()
			}
			go func() { time.Sleep(3 * time.Second); os.Exit(0) }()
			hub.Close()
			close(done)
		})
	}
	if a.flags["no-quit"] == "" {
		hub.onQuit = stop // 画面の「yein Hub を終わる」から
	}
	if !noOpen {
		if !useBrowser {
			win = openAppWindow(url)
		}
		if win != nil {
			hub.appWin = true
			openedAt := time.Now()
			w := win
			// 窓を閉じたら、Hub も終わる。開いてすぐ消えたとき（窓を開けなかった）は、ふだんのブラウザで開き直す
			go func() {
				w.Wait()
				if time.Since(openedAt) < 2500*time.Millisecond {
					hub.appWin = false
					say("  アプリの窓を開けなかったので、ブラウザで開きます")
					openBrowser(url)
					return
				}
				stop()
			}()
			say("  窓を閉じると、yein Hub も終わります")
		} else {
			openBrowser(url)
			say("  止めるときは、画面の「ファイル」→「yein Hub を終わる」を押します")
		}
	}
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	select {
	case <-sig:
		stop()
	case <-done:
	}
}
func fatal(msg string) {
	say("%s", msg)
	fmt.Fprintln(os.Stderr, msg)
	showError(msg)
	os.Exit(1)
}
