// exe の中に入れてあるもの: Hub の画面（public）・ゲームが読む部品（runtime）・エンジン（engine）・ひな形（templates）・素材（assets）・見本のデータ（data）。
// ビルドの前に、build.sh が hub/ の下からここの web/ に写す。
package main

import (
	"embed"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

//go:embed all:web
var webEmbed embed.FS

//go:embed data
var dataEmbed embed.FS

var web fs.FS // public/ runtime/ engine/ templates/ assets/

type Starter struct {
	Project json.RawMessage
	Files   map[string]string
	Rule    *OMap
}
type McpTool struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	InputSchema json.RawMessage `json:"inputSchema"`
}

var (
	templates []Template
	starters  map[string]*Starter
	mcpData   struct {
		Tools        []McpTool `json:"tools"`
		Instructions string    `json:"instructions"`
		GuidePrefix  string    `json:"guidePrefix"`
	}
)

// devDir: 開発のとき、exe の中のものの代わりに、このフォルダ（hub/）の public などを使う（素材 assets だけは exe の中のもの）
func loadEmbedded(devDir string) {
	sub, _ := fs.Sub(webEmbed, "web")
	web = sub
	if devDir != "" {
		web = devFS{disk: os.DirFS(devDir), emb: sub}
	}
	must := func(name string, v any) {
		b, err := dataEmbed.ReadFile("data/" + name)
		if err == nil {
			err = json.Unmarshal(b, v)
		}
		if err != nil {
			panic("中のデータを読めません: " + name + ": " + err.Error())
		}
	}
	must("templates.json", &templates)
	loadStarters()
	must("mcp.json", &mcpData)

}

type devFS struct{ disk, emb fs.FS }

func (d devFS) Open(name string) (fs.File, error) {
	if !strings.HasPrefix(name, "assets") {
		if f, err := d.disk.Open(name); err == nil {
			return f, nil
		}
	}
	return d.emb.Open(name)
}

func webBytes(name string) ([]byte, bool) { b, err := fs.ReadFile(web, name); return b, err == nil }
func webText(name string) string          { b, _ := fs.ReadFile(web, name); return string(b) }

var packNames = map[string]string{"cards": "トランプ", "dice": "サイコロ", "chips": "チップ"}

// 素材（トランプなど）を、プロジェクトのフォルダへ写す。返すのは、写したファイルの名前
func copyPack(pack, to string) ([]string, error) {
	ents, err := fs.ReadDir(web, "assets/"+pack)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(to, 0o755); err != nil {
		return nil, err
	}
	names := []string{}
	for _, e := range ents {
		if e.IsDir() || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		b, err := fs.ReadFile(web, "assets/"+pack+"/"+e.Name())
		if err != nil {
			return nil, err
		}
		if err := os.WriteFile(filepath.Join(to, e.Name()), b, 0o644); err != nil {
			return nil, err
		}
		names = append(names, e.Name())
	}
	return names, nil
}

func readWebDir(dir string) ([]string, error) {
	ents, err := fs.ReadDir(web, dir)
	if err != nil {
		return nil, err
	}
	names := []string{}
	for _, e := range ents {
		if !e.IsDir() {
			names = append(names, e.Name())
		}
	}
	return names, nil
}

// 見本（エンジンのひな形）を読む。data/starters/<ひな形の ID>/ の中:
//
//	project.json（画面・部品・値。{{NAME}} と {{ICON}} が、作るときに入れかわる）・rule.json（遊び方ページ。無くてもよい）・files/（scripts/game.js など、そのまま写すファイル）
func loadStarters() {
	starters = map[string]*Starter{}
	ents, err := dataEmbed.ReadDir("data/starters")
	if err != nil {
		panic("中のデータを読めません: starters")
	}
	for _, e := range ents {
		if !e.IsDir() {
			continue
		}
		base := "data/starters/" + e.Name()
		proj, err := dataEmbed.ReadFile(base + "/project.json")
		if err != nil {
			panic("中のデータを読めません: " + base + "/project.json")
		}
		st := &Starter{Project: proj, Files: map[string]string{}}
		if b, err := dataEmbed.ReadFile(base + "/rule.json"); err == nil {
			st.Rule = parseObj(b)
		}
		fs.WalkDir(dataEmbed, base+"/files", func(p string, d fs.DirEntry, err error) error {
			if err == nil && !d.IsDir() {
				if b, e2 := dataEmbed.ReadFile(p); e2 == nil {
					st.Files[strings.TrimPrefix(p, base+"/files/")] = string(b)
				}
			}
			return nil
		})
		starters[e.Name()] = st
	}
}
