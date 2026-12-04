// 小さな道具: 順番を保つ JSON・文字の整え方・ファイルの書き方。
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// ---- 順番を保つ JSON のオブジェクト（game.json などを書き直しても、項目の並びが変わらないように）----
type OMap struct {
	keys []string
	m    map[string]any
}

func NewOMap() *OMap { return &OMap{m: map[string]any{}} }
func (o *OMap) Get(k string) any {
	if o == nil {
		return nil
	}
	return o.m[k]
}
func (o *OMap) Has(k string) bool {
	if o == nil {
		return false
	}
	_, ok := o.m[k]
	return ok
}
func (o *OMap) Set(k string, v any) *OMap {
	if _, ok := o.m[k]; !ok {
		o.keys = append(o.keys, k)
	}
	o.m[k] = v
	return o
}
func (o *OMap) Del(k string) {
	if _, ok := o.m[k]; !ok {
		return
	}
	delete(o.m, k)
	for i, x := range o.keys {
		if x == k {
			o.keys = append(o.keys[:i], o.keys[i+1:]...)
			break
		}
	}
}
func (o *OMap) Keys() []string { return append([]string(nil), o.keys...) }
func (o *OMap) Clone() *OMap {
	n := NewOMap()
	for _, k := range o.keys {
		n.Set(k, o.m[k])
	}
	return n
}
func (o *OMap) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, k := range o.keys {
		if i > 0 {
			b.WriteByte(',')
		}
		kb, _ := jsonBytes(k)
		b.Write(kb)
		b.WriteByte(':')
		vb, err := jsonBytes(o.m[k])
		if err != nil {
			return nil, err
		}
		b.Write(vb)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

// obj: 順番つきのオブジェクトを手早く作る  obj("ok", true, "id", x)
func obj(kv ...any) *OMap {
	o := NewOMap()
	for i := 0; i+1 < len(kv); i += 2 {
		o.Set(kv[i].(string), kv[i+1])
	}
	return o
}

func jsonBytes(v any) ([]byte, error) {
	var b bytes.Buffer
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	if err := e.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimRight(b.Bytes(), "\n"), nil
}
func jsonStr(v any) string { b, _ := jsonBytes(v); return string(b) }

// JSON.stringify(v, null, 2) + "\n" と同じ形
func jsonPretty(v any) []byte {
	raw, _ := jsonBytes(v)
	var b bytes.Buffer
	if err := json.Indent(&b, raw, "", "  "); err != nil {
		return append(raw, '\n')
	}
	b.WriteByte('\n')
	return b.Bytes()
}

// JSON を読む。オブジェクトは *OMap（順番つき）、配列は []any、数は float64
func parseJSON(data []byte) (any, error) {
	d := json.NewDecoder(bytes.NewReader(data))
	v, err := readValue(d)
	if err != nil {
		return nil, err
	}
	if _, err := d.Token(); err == nil {
		return nil, fmt.Errorf("JSON のあとに、余分な文字があります")
	}
	return v, nil
}
func readValue(d *json.Decoder) (any, error) {
	t, err := d.Token()
	if err != nil {
		return nil, err
	}
	switch x := t.(type) {
	case json.Delim:
		if x == '{' {
			o := NewOMap()
			for d.More() {
				kt, err := d.Token()
				if err != nil {
					return nil, err
				}
				k, _ := kt.(string)
				v, err := readValue(d)
				if err != nil {
					return nil, err
				}
				o.Set(k, v)
			}
			if _, err := d.Token(); err != nil {
				return nil, err
			}
			return o, nil
		}
		if x == '[' {
			arr := []any{}
			for d.More() {
				v, err := readValue(d)
				if err != nil {
					return nil, err
				}
				arr = append(arr, v)
			}
			if _, err := d.Token(); err != nil {
				return nil, err
			}
			return arr, nil
		}
		return nil, fmt.Errorf("JSON の形が正しくありません")
	default:
		return t, nil
	}
}
func parseObj(data []byte) *OMap {
	v, err := parseJSON(data)
	if err != nil {
		return nil
	}
	o, _ := v.(*OMap)
	return o
}
func asObj(v any) *OMap { o, _ := v.(*OMap); return o }
func asArr(v any) []any { a, _ := v.([]any); return a }
func isArr(v any) bool  { _, ok := v.([]any); return ok }

// ---- JavaScript と同じ見方 ----
// String(v ?? "")
func jsStr(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case bool:
		if x {
			return "true"
		}
		return "false"
	case float64:
		if x == math.Trunc(x) && math.Abs(x) < 1e15 {
			return strconv.FormatInt(int64(x), 10)
		}
		return strconv.FormatFloat(x, 'g', -1, 64)
	case []any:
		parts := make([]string, len(x))
		for i, e := range x {
			parts[i] = jsStr(e)
		}
		return strings.Join(parts, ",")
	}
	return "[object Object]"
}

// Number(v)。数にならなければ NaN
func jsNum(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case bool:
		if x {
			return 1
		}
		return 0
	case nil:
		return 0
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return 0
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return math.NaN()
		}
		return f
	}
	return math.NaN()
}
func numOr(v any, d float64) float64 { // Number(v) || d
	n := jsNum(v)
	if math.IsNaN(n) || n == 0 {
		return d
	}
	return n
}
func isInt(v any) bool { f, ok := v.(float64); return ok && f == math.Trunc(f) && !math.IsInf(f, 0) }
func truthy(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case string:
		return x != ""
	case float64:
		return x != 0 && !math.IsNaN(x)
	}
	return true
}
func clampInt(v any, lo, hi, d int) int { // Math.round(Number(v)) を lo〜hi に。数でなければ d
	n := jsNum(v)
	if math.IsNaN(n) || math.IsInf(n, 0) {
		return d
	}
	r := int(math.Floor(n + 0.5))
	if r < lo {
		return lo
	}
	if r > hi {
		return hi
	}
	return r
}
func cut(s string, max int) string { // 文字の数で切る
	r := []rune(s)
	if len(r) > max {
		return string(r[:max])
	}
	return s
}

var reCtrl = regexp.MustCompile(`[\x00-\x1f]`)
var reCtrlKeepNL = regexp.MustCompile(`[\x00-\x08\x0b-\x1f]`)

// 設定用: 見えない文字を空白にして、前後を削って、切る
func strClean(v any, max int) string {
	return cut(strings.TrimSpace(reCtrl.ReplaceAllString(jsStr(v), " ")), max)
}

// 文章用: 改行とタブは残す
func strText(v any, max int) string {
	return cut(strings.ReplaceAll(reCtrlKeepNL.ReplaceAllString(jsStr(v), ""), "\r", ""), max)
}

var htmlEsc = strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;", "'", "&#39;")

func esc(v any) string { return htmlEsc.Replace(jsStr(v)) }
func oneOf(v any, list []string, d string) string {
	s, ok := v.(string)
	if ok {
		for _, x := range list {
			if x == s {
				return s
			}
		}
	}
	return d
}
func inList(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// ---- ファイル ----
func exists(p string) bool { _, err := os.Stat(p); return err == nil }
func isFile(p string) bool { st, err := os.Stat(p); return err == nil && st.Mode().IsRegular() }
func writeAtomic(file string, data []byte) error {
	tmp := file + ".hubtmp~"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, file)
}
func writeFileMk(file string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		return err
	}
	return os.WriteFile(file, data, 0o644)
}
func relJoin(base, rel string) string {
	return filepath.Join(append([]string{base}, strings.Split(rel, "/")...)...)
}
func mtimeMs(st os.FileInfo) float64 { return float64(st.ModTime().UnixNano()) / 1e6 }
