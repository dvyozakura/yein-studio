// 提出前チェック。Hub の画面・リリース作成・MCP が同じものを使う。
// 返すのは [{ level: "error" | "warn", text, file? }]。error があるとリリースを作れない。
package main

import (
	"fmt"
	"os"
	"regexp"
	"strings"
)

var allowedExt = []string{"html", "js", "css", "json", "png", "jpg", "jpeg", "webp", "gif", "svg", "mp3", "ogg", "wav", "woff2", "woff", "ttf", "txt", "md"}

const (
	limitTotalBytes = 100 * 1024 * 1024
	limitFiles      = 2000
	limitScanBytes  = 2 * 1024 * 1024
)

type Problem struct {
	Level string `json:"level"`
	Text  string `json:"text"`
	File  string `json:"file,omitempty"`
}
type FileInfo struct {
	Path  string  `json:"path"`
	Dir   bool    `json:"dir"`
	Size  int64   `json:"size"`
	Mtime float64 `json:"mtime"`
}

func mb(n int64) string { return fmt.Sprintf("%.1fMB", float64(n)/1024/1024) }
func extOf(p string) string {
	base := p[strings.LastIndex(p, "/")+1:]
	if i := strings.LastIndex(base, "."); i >= 0 {
		return strings.ToLower(base[i+1:])
	}
	return ""
}

var (
	reSdk      = regexp.MustCompile(`/yein-sdk\.js`)
	reOkURL    = regexp.MustCompile("https?://(www\\.w3\\.org|yein\\.jp)\\b[^\\s\"'`)]*")
	reOutside  = regexp.MustCompile("(?:src|href)\\s*=\\s*[\"']?\\s*(?:https?:)?//|url\\(\\s*[\"']?\\s*(?:https?:)?//|@import\\s+[\"']?\\s*(?:https?:)?//|\\b(?:fetch|WebSocket|EventSource|importScripts|import)\\s*\\(\\s*[\"'`](?:https?|wss?)://|\\bfrom\\s+[\"'](?:https?:)?//")
	reComment  = regexp.MustCompile("(^|[^:\"'`\\\\])//[^\\n]*")
	reDialog   = regexp.MustCompile(`(?:^|[^\w.$])(?:window\.)?(?:alert|confirm|prompt)\s*\(`)
	reYeinAPI  = regexp.MustCompile(`\byein\.api\s*\(`)
	ruleNeeded = []struct {
		re   *regexp.Regexp
		name string
	}{
		{regexp.MustCompile(`/rule-base\.css`), "/rule-base.css の読み込み"},
		{regexp.MustCompile(`class="rh"`), "上の帯（header.rh）"},
		{regexp.MustCompile(`<main class="rule"`), "本文の枠（main.rule）"},
		{regexp.MustCompile(`class="hero"`), "見出しの部分（.hero）"},
		{regexp.MustCompile(`class="play"`), "「このゲームで部屋を作る」ボタン（a.play）"},
	}
)

// files: フォルダは入れない。read(path) → 中身（読めなければ nil, false）
func checkProject(files []FileInfo, read func(string) ([]byte, bool), limitBytes int64) []Problem {
	out := []Problem{}
	add := func(level, text, file string) { out = append(out, Problem{level, text, file}) }
	has := func(p string) bool {
		for _, f := range files {
			if f.Path == p {
				return true
			}
		}
		return false
	}
	var g *OMap
	if !has("game.json") {
		add("error", "game.json がありません", "")
	} else {
		b, _ := read("game.json")
		v, err := parseJSON(b)
		if err == nil {
			g = asObj(v)
		}
		if g == nil {
			msg := "形が正しくありません"
			if err != nil {
				msg = cut(err.Error(), 80)
			}
			add("error", "game.json の書き方が正しくありません（"+msg+"）", "game.json")
		}
	}
	entry := "index.html"
	if g != nil {
		if strClean(g.Get("name"), 60) == "" {
			add("error", "ゲームの名前がありません", "game.json")
		}
		if strClean(g.Get("description"), 200) == "" {
			add("warn", "一言の説明がありません（ロビーの一覧に出ます）", "game.json")
		}
		if strClean(g.Get("icon"), 8) == "" {
			add("warn", "アイコンの絵文字がありません", "game.json")
		}
		lo, hi := jsNum(g.Get("minPlayers")), jsNum(g.Get("maxPlayers"))
		if !isInt(lo) || !isInt(hi) || lo < 1 || hi > 16 || lo > hi {
			add("error", "人数が正しくありません（1〜16人、少ないほう ≦ 多いほう）", "game.json")
		}
		if e, ok := g.Get("entry").(string); ok && e != "" {
			entry = e
		}
		okAuthor := false
		switch a := g.Get("author").(type) {
		case *OMap:
			okAuthor = strClean(a.Get("name"), 40) != "" || strClean(a.Get("id"), 40) != ""
		case string:
			okAuthor = a != ""
		}
		if !okAuthor {
			add("warn", "作者が入っていません", "game.json")
		}
		if ic, ok := g.Get("iconImage").(string); ok && ic != "" && !has(ic) {
			add("warn", "アイコンの画像（"+ic+"）が見つかりません", "game.json")
		}
	}
	var total int64
	for _, f := range files {
		total += f.Size
		base := f.Path[strings.LastIndex(f.Path, "/")+1:]
		ext := extOf(f.Path)
		if base == "server.mjs" {
			add("error", "server.mjs は投稿できません（サーバーで動くプログラムは受け付けていません）", f.Path)
		} else if !inList(allowedExt, ext) {
			if ext == "" {
				ext = "拡張子なし"
			}
			add("error", "この種類のファイルは投稿できません（."+ext+"）", f.Path)
		}
	}
	if total > limitBytes {
		add("error", "大きさが上限を超えています（"+mb(total)+" / 上限 "+mb(limitBytes)+"）", "")
	} else if float64(total) > float64(limitBytes)*0.8 {
		add("warn", "大きさが上限に近づいています（"+mb(total)+" / 上限 "+mb(limitBytes)+"）", "")
	}
	if len(files) > limitFiles {
		add("warn", fmt.Sprintf("ファイルが多すぎます（%d個）。使っていないものを消してください", len(files)), "")
	}
	text := func(p string) (string, bool) {
		b, ok := read(p)
		if !ok || len(b) > limitScanBytes {
			return "", false
		}
		return string(b), true
	}
	if !has(entry) {
		add("error", "ゲーム本体（"+entry+"）がありません", "")
	} else if t, ok := text(entry); ok && !reSdk.MatchString(t) {
		add("warn", entry+" が /yein-sdk.js を読み込んでいません", entry)
	}
	if !has("rule.html") {
		add("warn", "遊び方ページ（rule.html）がありません", "")
	} else if t, ok := text("rule.html"); ok {
		miss := []string{}
		for _, n := range ruleNeeded {
			if !n.re.MatchString(t) {
				miss = append(miss, n.name)
			}
		}
		if len(miss) > 0 {
			add("warn", "rule.html が標準の型とちがいます。足りないもの: "+strings.Join(miss, "、"), "rule.html")
		}
	}
	var urls, dialogs, apis []string
	for _, f := range files {
		ext := extOf(f.Path)
		if ext != "html" && ext != "js" && ext != "css" {
			continue
		}
		t, ok := text(f.Path)
		if !ok {
			continue
		}
		if reOutside.MatchString(reOkURL.ReplaceAllString(t, "")) {
			urls = append(urls, f.Path)
		}
		if ext != "css" && reDialog.MatchString(reComment.ReplaceAllString(t, "$1")) {
			dialogs = append(dialogs, f.Path)
		}
		if ext != "css" && reYeinAPI.MatchString(t) {
			apis = append(apis, f.Path)
		}
	}
	for _, p := range urls {
		add("warn", "外のサイトを読み込む・通信する書き方があります（素材はフォルダの中に入れ、外へは通信しないでください）", p)
	}
	for _, p := range dialogs {
		add("warn", "alert / confirm / prompt を使っています（yein の中では出ない・ボタンが押せなくなる端末があります）", p)
	}
	for _, p := range apis {
		add("warn", "yein.api（専用API）を使っています。投稿するゲームでは server.mjs が使えないので、動きません", p)
	}
	return out
}

// フォルダから
func checkDir(dir string, files []FileInfo, limitBytes int64) []Problem {
	only := []FileInfo{}
	for _, f := range files {
		if !f.Dir {
			only = append(only, f)
		}
	}
	return checkProject(only, func(p string) ([]byte, bool) {
		b, err := os.ReadFile(relJoin(dir, p))
		return b, err == nil
	}, limitBytes)
}
func hasError(ps []Problem) bool {
	for _, p := range ps {
		if p.Level == "error" {
			return true
		}
	}
	return false
}
