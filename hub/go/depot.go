// Hub から倉庫（dev.yein.jp）へつなぐ所。ログインの合言葉は Hub の設定ファイルに置く（パスワードは置かない）。
// 投稿は、リリースの zip を小分けにして送る。管理者は、審査する投稿を自分の Hub にダウンロードして遊ぶ。
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

type Depot struct{ hub *Hub }
type depotConf struct {
	url, token, login string
	admin             bool
}

func (d *Depot) conf() depotConf {
	s := asObj(d.hub.readSettings().Get("depot"))
	u := d.hub.opt.DepotURL
	if v, ok := s.Get("url").(string); ok && v != "" {
		u = v
	}
	c := depotConf{url: strings.TrimRight(u, "/"), admin: truthy(s.Get("admin"))}
	c.token, _ = s.Get("token").(string)
	c.login, _ = s.Get("login").(string)
	return c
}
func (d *Depot) setConf(kv ...any) {
	s := d.hub.readSettings()
	dep := asObj(s.Get("depot"))
	if dep == nil {
		dep = NewOMap()
	}
	for i := 0; i+1 < len(kv); i += 2 {
		dep.Set(kv[i].(string), kv[i+1])
	}
	s.Set("depot", dep)
	d.hub.writeSettings(s)
}

type depotCall struct {
	body    any    // JSON で送るもの
	raw     []byte // そのまま送るもの
	noToken bool
	timeout time.Duration
}

// 返すもの: 返事（ok・error が入る）、HTTP の番号（つながらなければ 0）、JSON でない返事の中身
func (d *Depot) call(method, p string, o depotCall) (*OMap, int, []byte) {
	c := d.conf()
	token := c.token
	if o.noToken {
		token = ""
	}
	if o.timeout == 0 {
		o.timeout = 30 * time.Second
	}
	offline := obj("ok", false, "error", "倉庫につながりません。インターネットにつながっているか、少し待ってから、もう一度ためしてください")
	var rd io.Reader
	if o.raw != nil {
		rd = bytes.NewReader(o.raw)
	} else if o.body != nil {
		rd = strings.NewReader(jsonStr(o.body))
	}
	ctx, cancel := context.WithTimeout(context.Background(), o.timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, c.url+p, rd)
	if err != nil {
		return offline, 0, nil
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if o.body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return offline, 0, nil
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 1200*1024*1024))
	if err != nil {
		return offline, 0, nil
	}
	if strings.Contains(res.Header.Get("Content-Type"), "json") {
		if res.StatusCode == 401 && token != "" {
			d.setConf("token", nil)
		}
		if j := parseObj(data); j != nil {
			return j, res.StatusCode, nil
		}
		return obj("ok", false, "error", "返事を読めませんでした"), res.StatusCode, nil
	}
	ok := res.StatusCode >= 200 && res.StatusCode < 300
	if ok {
		return obj("ok", true), res.StatusCode, data
	}
	return obj("ok", false, "error", fmt.Sprintf("倉庫がエラーを返しました（%d）", res.StatusCode)), res.StatusCode, nil
}
func errOf(r *OMap, d string) string {
	if s, ok := r.Get("error").(string); ok && s != "" {
		return s
	}
	return d
}
func (d *Depot) state() *OMap {
	c := d.conf()
	var user any
	if c.token != "" {
		var login any
		if c.login != "" {
			login = c.login
		}
		user = obj("loginId", login, "admin", c.admin)
	}
	return obj("url", c.url, "user", user)
}
func (d *Depot) withState(kv ...any) Result {
	st := d.state()
	r := obj("ok", true, "url", st.Get("url"), "user", st.Get("user"))
	for i := 0; i+1 < len(kv); i += 2 {
		r.Set(kv[i].(string), kv[i+1])
	}
	return r
}
func (d *Depot) login(loginID, password, rawURL string) Result {
	if rawURL != "" {
		u, err := url.Parse(rawURL)
		if err != nil || u.Host == "" {
			return fail("倉庫の場所が正しくありません")
		}
		if u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost")) {
			return fail("倉庫の場所は https:// で始まるものにしてください")
		}
		d.setConf("url", u.Scheme+"://"+u.Host, "token", nil)
	}
	r, _, _ := d.call("POST", "/api/login", depotCall{body: obj("loginId", loginID, "password", password), noToken: true})
	if !isOK(r) {
		return fail(errOf(r, "ログインできませんでした"))
	}
	user := asObj(r.Get("user"))
	d.setConf("token", r.Get("token"), "login", user.Get("loginId"), "admin", truthy(user.Get("admin")))
	return d.withState()
}
func (d *Depot) logout() Result {
	if d.conf().token != "" {
		d.call("POST", "/api/logout", depotCall{})
	}
	d.setConf("token", nil, "login", nil, "admin", false)
	return d.withState()
}
func (d *Depot) me() Result {
	if d.conf().token == "" {
		return d.withState("games", []any{}, "submissions", []any{})
	}
	r, status, _ := d.call("GET", "/api/me", depotCall{})
	if status == 401 {
		return d.withState("games", []any{}, "submissions", []any{}, "expired", true)
	}
	if !isOK(r) {
		return r
	}
	user := asObj(r.Get("user"))
	d.setConf("login", user.Get("loginId"), "admin", truthy(user.Get("admin")))
	return d.withState("games", r.Get("games"), "submissions", r.Get("submissions"), "canPublish", r.Get("canPublish"))
}

// リリースを投稿する（小分けで送る。途中で順番がずれたら、倉庫の言う所から続ける）
func (d *Depot) submit(id, version string) Result {
	if d.conf().token == "" {
		return obj("ok", false, "error", "先に、yein のアカウントでログインしてください", "needLogin", true)
	}
	file := d.hub.history.releaseZipPath(id, version)
	if file == "" {
		return fail("そのリリースが見つかりません")
	}
	note := ""
	for _, r := range d.hub.history.listReleases(id) {
		if jsStr(r.Get("version")) == version {
			note, _ = r.Get("note").(string)
		}
	}
	buf, err := os.ReadFile(file)
	if err != nil {
		return fail("そのリリースが見つかりません")
	}
	sum := sha256.Sum256(buf)
	start, status, _ := d.call("POST", "/api/uploads", depotCall{body: obj("gameId", id, "version", version, "note", note, "bytes", len(buf), "sha256", hex.EncodeToString(sum[:]))})
	if !isOK(start) {
		return obj("ok", false, "error", start.Get("error"), "needLogin", status == 401)
	}
	size := int(numOr(start.Get("chunkBytes"), 8*1024*1024))
	if size > 8*1024*1024 {
		size = 8 * 1024 * 1024
	}
	if size < 64*1024 {
		size = 64 * 1024
	}
	upID := jsStr(start.Get("uploadId"))
	n, tries := 0, 0
	for n*size < len(buf) {
		end := (n + 1) * size
		if end > len(buf) {
			end = len(buf)
		}
		r, st, _ := d.call("PUT", fmt.Sprintf("/api/uploads/%s/chunks?n=%d", upID, n), depotCall{raw: buf[n*size : end], timeout: 120 * time.Second})
		if isOK(r) && isInt(r.Get("next")) {
			n, tries = int(r.Get("next").(float64)), 0
			continue
		}
		if st == 409 && isInt(r.Get("next")) {
			n = int(r.Get("next").(float64))
			continue
		}
		if st == 0 { // 回線が切れたら、少し待ってやり直す
			if tries++; tries <= 3 {
				time.Sleep(time.Duration(800*tries) * time.Millisecond)
				continue
			}
		}
		return fail(errOf(r, "送れませんでした"))
	}
	done, _, _ := d.call("POST", "/api/uploads/"+upID+"/finish", depotCall{timeout: 120 * time.Second})
	if !isOK(done) {
		problems := done.Get("problems")
		if problems == nil {
			problems = []any{}
		}
		return obj("ok", false, "error", done.Get("error"), "problems", problems)
	}
	return okRes("submission", done.Get("submission"), "published", truthy(done.Get("published")))
}
func (d *Depot) simple(method, p string, o depotCall) Result {
	r, _, _ := d.call(method, p, o)
	return r
}
func (d *Depot) withdraw(subID string) Result {
	return d.simple("POST", "/api/submissions/"+url.PathEscape(subID)+"/withdraw", depotCall{})
}

// ---- 管理者 ----
func (d *Depot) overview() Result { return d.simple("GET", "/api/admin/overview", depotCall{}) }

var reTailHyphen = regexp.MustCompile(`-+$`)

func reviewID(gameID string) string {
	return reTailHyphen.ReplaceAllString(cut("review-"+gameID, 40), "")
}
func findPending(ov *OMap, subID string) *OMap {
	for _, s := range asArr(ov.Get("pending")) {
		if o := asObj(s); o != nil && jsStr(o.Get("id")) == subID {
			return o
		}
	}
	return nil
}

// 審査する投稿を、自分の Hub にダウンロードして開く（プロジェクト「review-<ID>」になる。遊ぶのは囲いの中）
func (d *Depot) fetchForReview(subID string) Result {
	ov := d.overview()
	if !isOK(ov) {
		return ov
	}
	sub := findPending(ov, subID)
	if sub == nil {
		return fail("その投稿は、もう待っていません")
	}
	r, _, buf := d.call("GET", "/api/admin/submissions/"+url.PathEscape(subID)+"/zip", depotCall{timeout: 300 * time.Second})
	if !isOK(r) || buf == nil {
		return fail(errOf(r, "ダウンロードできませんでした"))
	}
	entries, err := unzip(buf, 5000, 1100*1024*1024)
	if err != nil {
		return fail("zip を開けませんでした（" + err.Error() + "）")
	}
	files := []FileInfo{}
	byName := map[string][]byte{}
	for _, e := range entries {
		for _, seg := range strings.Split(e.Name, "/") {
			if strings.HasPrefix(seg, ".") {
				return fail("zip の中に、使えない名前があります")
			}
		}
		files = append(files, FileInfo{Path: e.Name, Size: int64(len(e.Data))})
		byName[e.Name] = e.Data
	}
	// Hub に入れる前にも、もう一度確かめる
	problems := checkProject(files, func(p string) ([]byte, bool) { b, ok := byName[p]; return b, ok }, limitTotalBytes)
	if hasError(problems) {
		return obj("ok", false, "error", "チェックで止まったので、開きませんでした", "problems", problems)
	}
	pid := reviewID(jsStr(sub.Get("gameId")))
	dir := d.hub.projects.dirOf(pid)
	os.RemoveAll(dir)
	os.MkdirAll(dir, 0o755)
	for _, e := range entries {
		fp := relJoin(dir, e.Name)
		if !strings.HasPrefix(fp, dir+string(filepath.Separator)) {
			continue
		}
		writeFileMk(fp, e.Data)
	}
	return okRes("project", pid, "submission", sub, "problems", problems)
}
func (d *Depot) decide(subID, action, note string) Result {
	ov := d.overview()
	var sub *OMap
	if isOK(ov) {
		sub = findPending(ov, subID)
	}
	r := d.simple("POST", "/api/admin/submissions/"+url.PathEscape(subID)+"/decide", depotCall{body: obj("action", action, "note", note), timeout: 300 * time.Second})
	if isOK(r) && sub != nil { // 決めたら、試した写しは消す
		os.RemoveAll(d.hub.projects.dirOf(reviewID(jsStr(sub.Get("gameId")))))
	}
	return r
}
func (d *Depot) gameSettings(gameID string, body *OMap) Result {
	return d.simple("POST", "/api/admin/games/"+url.PathEscape(gameID), depotCall{body: body})
}
func (d *Depot) unpublish(gameID string) Result {
	return d.simple("POST", "/api/admin/games/"+url.PathEscape(gameID)+"/unpublish", depotCall{})
}
