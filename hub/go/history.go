// リリース（v1.0.0 のような、投稿する版）と、バックアップ（「この時点に戻す」ための写し）。
// どちらも作者の PC の、プロジェクトの中の .yein フォルダに zip で置く。サーバーには預けない。
//
//	<project>/.yein/releases/v1.2.0.zip + index.json
//	<project>/.yein/backups/<日時>.zip   + index.json
//
// .yein はゲームの一部ではない（配らない・リリースに入れない・一覧に出さない）。
package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

const (
	keepAutoBackups   = 20
	keepManualBackups = 40
	autoGapMs         = 10 * 60 * 1000
)

var reVer = regexp.MustCompile(`^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$`)

// ---- zip ----
type zipEntry struct {
	Name  string
	Data  []byte
	Mtime float64 // ms（0 なら今）
	Mode  os.FileMode
}

func safeZipName(name string) bool {
	if name == "" || len(name) > 300 || strings.Contains(name, "\\") || strings.Contains(name, "\x00") || strings.HasPrefix(name, "/") || regexp.MustCompile(`^[A-Za-z]:`).MatchString(name) {
		return false
	}
	for _, p := range strings.Split(name, "/") {
		if p == "" || p == "." || p == ".." {
			return false
		}
	}
	return true
}
func zipFiles(entries []zipEntry) ([]byte, error) {
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	for _, e := range entries {
		if !safeZipName(e.Name) {
			return nil, fmt.Errorf("zip に入れられない名前です: %s", e.Name)
		}
		h := &zip.FileHeader{Name: e.Name, Method: zip.Deflate}
		if e.Mtime > 0 {
			h.Modified = time.UnixMilli(int64(e.Mtime))
		} else {
			h.Modified = time.Now()
		}
		if e.Mode != 0 {
			h.SetMode(e.Mode)
		}
		f, err := w.CreateHeader(h)
		if err != nil {
			return nil, err
		}
		if _, err := f.Write(e.Data); err != nil {
			return nil, err
		}
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// 開く。名前と大きさを確かめながら（外へ出る名前・リンク・大きすぎるものは断る）
func unzip(data []byte, maxFiles int, maxBytes int64) ([]zipEntry, error) {
	if maxFiles == 0 {
		maxFiles = 5000
	}
	if maxBytes == 0 {
		maxBytes = 1100 * 1024 * 1024
	}
	r, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, fmt.Errorf("zip として読めません")
	}
	if len(r.File) > maxFiles {
		return nil, fmt.Errorf("ファイルの数が多すぎます")
	}
	out := []zipEntry{}
	var total int64
	for _, f := range r.File {
		if strings.HasSuffix(f.Name, "/") {
			continue // フォルダだけの行
		}
		if !safeZipName(f.Name) {
			return nil, fmt.Errorf("zip の中に、使えない名前があります: %s", cut(f.Name, 80))
		}
		if f.Mode()&os.ModeSymlink != 0 {
			return nil, fmt.Errorf("zip の中に、リンクがあります: %s", cut(f.Name, 80))
		}
		total += int64(f.UncompressedSize64)
		if total > maxBytes {
			return nil, fmt.Errorf("開いたあとの大きさが上限を超えます")
		}
		if f.Method != zip.Store && f.Method != zip.Deflate {
			return nil, fmt.Errorf("この zip のちぢめ方には対応していません")
		}
		rc, err := f.Open()
		if err != nil {
			return nil, fmt.Errorf("zip がこわれています")
		}
		b, err := io.ReadAll(io.LimitReader(rc, int64(f.UncompressedSize64)+1))
		rc.Close()
		if err != nil || uint64(len(b)) != f.UncompressedSize64 {
			return nil, fmt.Errorf("zip の中身がこわれています: %s", cut(f.Name, 80))
		}
		out = append(out, zipEntry{Name: f.Name, Data: b})
	}
	return out, nil
}

// ---- リリースとバックアップ ----
type History struct{ p *Projects }

func (h *History) metaDir(id, kind string) string { return filepath.Join(h.p.dirOf(id), ".yein", kind) }
func (h *History) readIndex(id, kind string) []*OMap {
	b, err := os.ReadFile(filepath.Join(h.metaDir(id, kind), "index.json"))
	if err != nil {
		return []*OMap{}
	}
	v, _ := parseJSON(b)
	out := []*OMap{}
	for _, x := range asArr(v) {
		if o := asObj(x); o != nil {
			out = append(out, o)
		}
	}
	return out
}
func (h *History) writeIndex(id, kind string, list []*OMap) {
	os.MkdirAll(h.metaDir(id, kind), 0o755)
	f := filepath.Join(h.metaDir(id, kind), "index.json")
	if list == nil {
		list = []*OMap{}
	}
	os.WriteFile(f+"~", jsonPretty(list), 0o644)
	os.Rename(f+"~", f)
}
func (h *History) filesOf(id string) []FileInfo {
	out := []FileInfo{}
	for _, f := range h.p.files(id) {
		if !f.Dir {
			out = append(out, f)
		}
	}
	return out
}
func (h *History) readAll(id string, files []FileInfo) []zipEntry {
	out := []zipEntry{}
	for _, f := range files {
		b, err := os.ReadFile(relJoin(h.p.dirOf(id), f.Path))
		if err == nil {
			out = append(out, zipEntry{Name: f.Path, Data: b, Mtime: f.Mtime})
		}
	}
	return out
}
func signature(files []FileInfo) string {
	parts := make([]string, len(files))
	for i, f := range files {
		parts[i] = fmt.Sprintf("%s\n%d\n%d", f.Path, f.Size, int64(math.Round(f.Mtime)))
	}
	s := sha1.Sum([]byte(strings.Join(parts, "\n")))
	return hex.EncodeToString(s[:])
}
func reversed(list []*OMap) []*OMap {
	out := make([]*OMap, len(list))
	for i, x := range list {
		out[len(list)-1-i] = x
	}
	return out
}
func nowMs() float64 { return float64(time.Now().UnixMilli()) }

func (h *History) nextVersions(id string) *OMap {
	list := h.readIndex(id, "releases")
	last := ""
	if len(list) > 0 {
		last = jsStr(list[len(list)-1].Get("version"))
	}
	m := reVer.FindStringSubmatch(last)
	if m == nil {
		return obj("first", true, "last", nil, "major", "1.0.0", "minor", "1.0.0", "patch", "1.0.0")
	}
	a, b, c := int(jsNum(m[1])), int(jsNum(m[2])), int(jsNum(m[3]))
	return obj("first", false, "last", last, "major", fmt.Sprintf("%d.0.0", a+1), "minor", fmt.Sprintf("%d.%d.0", a, b+1), "patch", fmt.Sprintf("%d.%d.%d", a, b, c+1))
}
func (h *History) listReleases(id string) []*OMap { return reversed(h.readIndex(id, "releases")) }
func (h *History) createRelease(id string, bump string, note string) Result {
	if bump == "" {
		bump = "patch"
	}
	if bump != "major" && bump != "minor" && bump != "patch" {
		return fail("変化の大きさを選んでください")
	}
	ship := []FileInfo{}
	for _, f := range h.filesOf(id) {
		if !reDraft.MatchString(f.Path) {
			ship = append(ship, f)
		}
	}
	problems := checkDir(h.p.dirOf(id), ship, h.p.limitOf(id))
	if hasError(problems) {
		return obj("ok", false, "error", "提出前チェックで止まりました。先に直してください", "problems", problems)
	}
	version := jsStr(h.nextVersions(id).Get(bump))
	list := h.readIndex(id, "releases")
	for _, r := range list {
		if jsStr(r.Get("version")) == version {
			return fail("同じ番号のリリースがもうあります")
		}
	}
	h.backup(id, "リリース v"+version+" の前", true, false)
	z, err := zipFiles(h.readAll(id, ship))
	if err != nil {
		return fail("zip を作れませんでした")
	}
	os.MkdirAll(h.metaDir(id, "releases"), 0o755)
	os.WriteFile(filepath.Join(h.metaDir(id, "releases"), "v"+version+".zip"), z, 0o644)
	var total int64
	for _, f := range ship {
		total += f.Size
	}
	sum := sha256.Sum256(z)
	rel := obj("version", version, "bump", bump, "note", cut(strings.TrimSpace(strings.ReplaceAll(note, "\r", "")), 500), "at", nowMs(), "files", len(ship), "bytes", total, "zipBytes", len(z), "sha256", hex.EncodeToString(sum[:]), "warnings", len(problems))
	h.writeIndex(id, "releases", append(list, rel))
	return okRes("release", rel)
}
func (h *History) releaseZipPath(id, version string) string {
	if !reVer.MatchString(version) {
		return ""
	}
	found := false
	for _, r := range h.readIndex(id, "releases") {
		if jsStr(r.Get("version")) == version {
			found = true
		}
	}
	f := filepath.Join(h.metaDir(id, "releases"), "v"+version+".zip")
	if !found || !exists(f) {
		return ""
	}
	return f
}
func (h *History) deleteRelease(id, version string) Result {
	list := h.readIndex(id, "releases")
	found := false
	for _, r := range list {
		if jsStr(r.Get("version")) == version {
			found = true
		}
	}
	if !found {
		return fail("そのリリースはありません")
	}
	if jsStr(list[len(list)-1].Get("version")) != version {
		return fail("消せるのは、いちばん新しいリリースだけです（番号が飛ばないように）")
	}
	os.Remove(filepath.Join(h.metaDir(id, "releases"), "v"+version+".zip"))
	h.writeIndex(id, "releases", list[:len(list)-1])
	return okRes()
}
func (h *History) listBackups(id string) []*OMap { return reversed(h.readIndex(id, "backups")) }
func (h *History) backup(id, label string, auto, force bool) Result {
	files := h.filesOf(id)
	if len(files) == 0 {
		return fail("残すファイルがありません")
	}
	sig := signature(files)
	list := h.readIndex(id, "backups")
	if !force && len(list) > 0 && jsStr(list[len(list)-1].Get("sig")) == sig {
		return okRes("skipped", true, "backup", list[len(list)-1]) // 前の写しから変わっていない
	}
	at := time.Now()
	name := at.Format("20060102-150405")
	for dup := true; dup; {
		dup = false
		for _, b := range list {
			if jsStr(b.Get("id")) == name {
				dup = true
				name += "x"
			}
		}
	}
	z, err := zipFiles(h.readAll(id, files))
	if err != nil {
		return fail("写しを作れませんでした")
	}
	os.MkdirAll(h.metaDir(id, "backups"), 0o755)
	os.WriteFile(filepath.Join(h.metaDir(id, "backups"), name+".zip"), z, 0o644)
	var total int64
	for _, f := range files {
		total += f.Size
	}
	b := obj("id", name, "at", float64(at.UnixMilli()), "label", cut(strings.TrimSpace(label), 80), "auto", auto, "files", len(files), "bytes", total, "zipBytes", len(z), "sig", sig)
	list = append(list, b)
	// 古いものを消す（自動は直近 20、手動は直近 40）
	var autos, manuals []*OMap
	for _, x := range list {
		if x.Get("auto") == true {
			autos = append(autos, x)
		} else {
			manuals = append(manuals, x)
		}
	}
	drop := map[*OMap]bool{}
	if len(autos) > keepAutoBackups {
		for _, x := range autos[:len(autos)-keepAutoBackups] {
			drop[x] = true
		}
	}
	if len(manuals) > keepManualBackups {
		for _, x := range manuals[:len(manuals)-keepManualBackups] {
			drop[x] = true
		}
	}
	kept := []*OMap{}
	for _, x := range list {
		if drop[x] {
			os.Remove(filepath.Join(h.metaDir(id, "backups"), jsStr(x.Get("id"))+".zip"))
		} else {
			kept = append(kept, x)
		}
	}
	h.writeIndex(id, "backups", kept)
	return okRes("backup", b)
}

// プレビューを始めるときなどに呼ぶ。変わっていて、前の自動の写しから時間がたっていれば残す
func (h *History) autoBackup(id, label string) Result {
	list := h.readIndex(id, "backups")
	if len(list) > 0 {
		last := list[len(list)-1]
		if last.Get("auto") == true && nowMs()-jsNum(last.Get("at")) < autoGapMs {
			return okRes("skipped", true)
		}
	}
	return h.backup(id, label, true, false)
}

// zip の中身で、プロジェクトのフォルダを置きかえる（.yein と、かくしファイルはそのまま）
func (h *History) replaceWith(id, zipPath, why string) Result {
	data, err := os.ReadFile(zipPath)
	var entries []zipEntry
	if err == nil {
		entries, err = unzip(data, 0, 0)
	}
	if err != nil {
		return fail("写しを開けませんでした（" + err.Error() + "）")
	}
	hasGame := false
	keep := map[string]bool{}
	for _, e := range entries {
		if e.Name == "game.json" {
			hasGame = true
		}
		for _, p := range strings.Split(e.Name, "/") {
			if strings.HasPrefix(p, ".") {
				return fail("写しの中に、使えない名前があります")
			}
		}
		keep[e.Name] = true
	}
	if !hasGame {
		return fail("写しの中に game.json がありません")
	}
	if saved := h.backup(id, why, true, false); !isOK(saved) { // 戻す前の状態も残す（やり直せるように）
		return saved
	}
	dir := h.p.dirOf(id)
	for _, f := range h.filesOf(id) {
		if !keep[f.Path] {
			os.Remove(relJoin(dir, f.Path))
		}
	}
	for _, e := range entries {
		writeFileMk(relJoin(dir, e.Name), e.Data)
	}
	// 空になったフォルダを片づける
	dirs := []string{}
	for _, f := range h.p.files(id) {
		if f.Dir {
			dirs = append(dirs, f.Path)
		}
	}
	sort.Slice(dirs, func(i, j int) bool { return len(dirs[i]) > len(dirs[j]) })
	for _, d := range dirs {
		os.Remove(relJoin(dir, d)) // 空のときだけ消える
	}
	return okRes("files", len(entries))
}
func (h *History) restoreBackup(id, name string) Result {
	for _, b := range h.readIndex(id, "backups") {
		if jsStr(b.Get("id")) == name {
			f := filepath.Join(h.metaDir(id, "backups"), name+".zip")
			if exists(f) {
				return h.replaceWith(id, f, "バックアップに戻す前")
			}
		}
	}
	return fail("そのバックアップはありません")
}
func (h *History) restoreRelease(id, version string) Result {
	f := h.releaseZipPath(id, version)
	if f == "" {
		return fail("そのリリースはありません")
	}
	// リリースには下書き（*.yein.json）が入っていないので、今あるものは残す
	type draft struct {
		p    string
		data []byte
	}
	drafts := []draft{}
	for _, x := range h.filesOf(id) {
		if reDraft.MatchString(x.Path) {
			if b, err := os.ReadFile(relJoin(h.p.dirOf(id), x.Path)); err == nil {
				drafts = append(drafts, draft{x.Path, b})
			}
		}
	}
	r := h.replaceWith(id, f, "リリース v"+version+" に戻す前")
	if isOK(r) {
		for _, d := range drafts {
			writeFileMk(relJoin(h.p.dirOf(id), d.p), d.data)
		}
	}
	return r
}
func (h *History) deleteBackup(id, name string) Result {
	list := h.readIndex(id, "backups")
	kept := []*OMap{}
	found := false
	for _, x := range list {
		if jsStr(x.Get("id")) == name {
			found = true
		} else {
			kept = append(kept, x)
		}
	}
	if !found {
		return fail("そのバックアップはありません")
	}
	if regexp.MustCompile(`^[0-9x-]+$`).MatchString(name) {
		os.Remove(filepath.Join(h.metaDir(id, "backups"), name+".zip"))
	}
	h.writeIndex(id, "backups", kept)
	return okRes()
}
