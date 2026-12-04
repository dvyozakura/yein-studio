// プレビュー用の部屋（本番 yein の server.js の部屋の中継と同じ決まり）。
// ・ホストの画面がゲームを進め、ここは中継だけする。切れた人は playerId だけで同じ人として戻れる。
// ・ちがう所: 部屋は「プレビュー1回ぶん（run）」ごとに作り、席がそろったら自動でゲームを始める。
// ・yoin とセーブは、試すための仮のもの（メモリの中だけ。Hub を閉じると消える）。
package main

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"math"
	mrand "math/rand"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	maxStateBytes = 1024 * 1024
	maxSeats      = 8
	msgPerSec     = 60
	msgBurst      = 180
	saveBytes     = 64 * 1024
	startYoin     = 1000
	codeChars     = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
)

var reRunID = regexp.MustCompile(`^[A-Za-z0-9_-]{6,40}$`)

type Player struct {
	ID, Name, Avatar string
	Seat             int
	Sockets          map[*WS]bool
	JoinedAt         float64
	Yoin             int
	Save             map[string]any
}
type Room struct {
	Run, Code, GameID string
	Seats             int
	HostID            string
	Phase             string
	GameState         json.RawMessage
	Seed              any
	Players           map[string]*Player
	Started           int
	LastResults       any
	Stakes            map[string]int
	Pot               int
	CreatedAt         float64
}
type Rooms struct {
	mu       sync.Mutex
	rooms    map[string]*Room
	findGame func(id string) bool
	log      func(room *Room, entry *OMap)
	stop     chan struct{}
}

func newRooms(findGame func(string) bool, log func(*Room, *OMap)) *Rooms {
	r := &Rooms{rooms: map[string]*Room{}, findGame: findGame, log: log, stop: make(chan struct{})}
	go func() {
		t := time.NewTicker(time.Minute)
		defer t.Stop()
		for {
			select {
			case <-r.stop:
				return
			case <-t.C:
				r.mu.Lock()
				for run, room := range r.rooms {
					if len(room.online()) == 0 && nowMs()-room.CreatedAt > 60000 {
						delete(r.rooms, run)
					}
				}
				r.mu.Unlock()
			}
		}
	}()
	return r
}
func (r *Rooms) Stop() { close(r.stop) }

func wsSend(c *WS, msg any) { c.Send([]byte(jsonStr(msg))) }
func (room *Room) broadcast(msg any, except string) {
	b := []byte(jsonStr(msg))
	for _, p := range room.Players {
		if p.ID == except && except != "" {
			continue
		}
		for s := range p.Sockets {
			s.Send(b)
		}
	}
}
func (room *Room) sendTo(id string, msg any) {
	if p := room.Players[id]; p != nil {
		b := []byte(jsonStr(msg))
		for s := range p.Sockets {
			s.Send(b)
		}
	}
}
func (room *Room) sorted() []*Player {
	out := []*Player{}
	for _, p := range room.Players {
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Seat < out[j].Seat })
	return out
}
func (room *Room) online() []*Player {
	out := []*Player{}
	for _, p := range room.Players {
		if len(p.Sockets) > 0 {
			out = append(out, p)
		}
	}
	return out
}
func (room *Room) public() *OMap {
	players := []any{}
	for _, p := range room.sorted() {
		players = append(players, obj("id", p.ID, "name", p.Name, "avatar", p.Avatar, "connected", len(p.Sockets) > 0, "joinedAt", p.JoinedAt, "hasAccount", true, "yoin", p.Yoin, "title", nil))
	}
	var host any
	if room.HostID != "" {
		host = room.HostID
	}
	return obj("code", room.Code, "hostId", host, "phase", room.Phase, "gameId", room.GameID, "mode", "normal", "rush", nil, "players", players)
}
func (room *Room) push() { room.broadcast(obj("type", "room", "room", room.public()), "") }

// 場に出したまま残った yoin は、出した人に返す
func (room *Room) returnPot() {
	for id, n := range room.Stakes {
		if p := room.Players[id]; p != nil {
			p.Yoin += n
		}
	}
	room.Stakes = map[string]int{}
	room.Pot = 0
}
func (r *Rooms) startGame(room *Room) {
	room.returnPot()
	room.Phase = "playing"
	room.GameState = nil
	room.Seed = float64(mrand.Int31())
	room.Started++
	r.log(room, obj("kind", "start", "text", fmt.Sprintf("ゲームを始めました（%d人）", len(room.online()))))
	room.push()
}
func cloneAny(v any) any {
	b, _ := json.Marshal(v)
	var out any
	json.Unmarshal(b, &out)
	return out
}
func plainInt(v any) (int, bool) {
	f, ok := v.(float64)
	if !ok || f != math.Trunc(f) || math.IsInf(f, 0) {
		return 0, false
	}
	return int(f), true
}

// セーブと yoin（試し用）
func (r *Rooms) acct(room *Room, p *Player, isHost bool, msg map[string]any) *OMap {
	if room.Phase != "playing" {
		return fail("ゲーム中だけ使えます")
	}
	op, _ := msg["op"].(string)
	switch op {
	case "save.get":
		return okRes("value", cloneAny(p.Save))
	case "save.set":
		v, ok := msg["value"].(map[string]any)
		if !ok {
			return fail("セーブはオブジェクトで渡してね")
		}
		if len(jsonStr(v)) > saveBytes {
			return fail("セーブが大きすぎます（64KBまで）")
		}
		p.Save, _ = cloneAny(v).(map[string]any)
		return okRes()
	case "save.add":
		key := jsStr(msg["path"])
		n := jsNum(msg["n"])
		if _, isNum := msg["n"].(float64); key == "" || !isNum || math.IsNaN(n) || math.IsInf(n, 0) {
			return fail("足す場所と数を渡してね")
		}
		parts := strings.Split(key, ".")
		o := p.Save
		for _, k := range parts[:len(parts)-1] {
			next, ok := o[k].(map[string]any)
			if !ok {
				next = map[string]any{}
				o[k] = next
			}
			o = next
		}
		last := parts[len(parts)-1]
		o[last] = numOr(o[last], 0) + n
		return okRes("value", o[last])
	case "yoin.balance":
		return okRes("balance", p.Yoin)
	case "yoin.add":
		n, ok := plainInt(msg["n"])
		if !ok || n > 0 {
			return obj("ok", false, "error", "ゲームから yoin を増やすことはできません", "balance", p.Yoin)
		}
		if p.Yoin+n < 0 {
			return obj("ok", false, "error", "yoin が足りません", "balance", p.Yoin)
		}
		p.Yoin += n
		room.push()
		return okRes("balance", p.Yoin)
	case "yoin.stake":
		n, ok := plainInt(msg["n"])
		if !ok || n <= 0 {
			return fail("賭ける数が正しくありません")
		}
		if p.Yoin < n {
			return obj("ok", false, "error", "yoin が足りません", "balance", p.Yoin)
		}
		p.Yoin -= n
		room.Stakes[p.ID] += n
		room.Pot += n
		room.sendTo(room.HostID, obj("type", "game", "kind", "stake", "from", p.ID, "amount", n, "total", room.Stakes[p.ID], "pot", room.Pot))
		room.push()
		return okRes("balance", p.Yoin, "total", room.Stakes[p.ID], "pot", room.Pot)
	case "yoin.pot":
		total := 0
		stakes := map[string]int{}
		for k, v := range room.Stakes {
			total += v
			stakes[k] = v
		}
		return okRes("pot", room.Pot, "total", total, "stakes", stakes)
	case "yoin.payout":
		if !isHost {
			return fail("配れるのはホストだけです")
		}
		m, ok := msg["map"].(map[string]any)
		if !ok {
			return fail("配り方が正しくありません")
		}
		sum := 0
		for id, v := range m {
			n, ok := plainInt(v)
			if room.Players[id] == nil || !ok || n < 0 {
				return fail("配り方が正しくありません")
			}
			sum += n
		}
		if sum > room.Pot {
			return obj("ok", false, "error", "場にある分より多くは配れません", "pot", room.Pot)
		}
		if truthy(msg["bonus"]) {
			return fail("ボーナスは、本番で許可されたゲームだけ使えます（プレビューでは試せません）")
		}
		for id, v := range m {
			n, _ := plainInt(v)
			room.Players[id].Yoin += n
		}
		room.Pot -= sum
		if room.Pot == 0 {
			room.Stakes = map[string]int{}
		}
		room.push()
		return okRes("paid", m, "pot", room.Pot)
	case "yoin.refund":
		if !isHost {
			return fail("返せるのはホストだけです")
		}
		room.returnPot()
		room.push()
		return okRes()
	}
	if strings.HasPrefix(op, "ach.") {
		return fail("実績はプレビューでは試せません")
	}
	return fail("知らない頼みです")
}

func cleanPlayerName(v any) string {
	s := cut(strings.TrimSpace(reCtrl.ReplaceAllString(jsStr(v), "")), 16)
	if s == "" {
		return "ななし"
	}
	return s
}
func randCode() string {
	b := make([]byte, 4)
	rand.Read(b)
	out := ""
	for _, x := range b {
		out += string(codeChars[int(x)%len(codeChars)])
	}
	return out
}
func (r *Rooms) join(ws *WS, msg map[string]any) {
	bad := func() {
		wsSend(ws, obj("type", "error", "error", "bad_join", "message", "プレビューを始められませんでした"))
	}
	run, _ := msg["run"].(string)
	project := jsStr(msg["project"])
	seat, okSeat := plainInt(msg["seat"])
	pid, _ := msg["playerId"].(string)
	if !reRunID.MatchString(run) || !r.findGame(project) || !okSeat || seat < 0 || seat >= maxSeats || !reRunID.MatchString(pid) {
		bad()
		return
	}
	room := r.rooms[run]
	if room == nil {
		seats := int(numOr(msg["seats"], 1))
		if seats < 1 {
			seats = 1
		}
		if seats > maxSeats {
			seats = maxSeats
		}
		room = &Room{Run: run, Code: randCode(), GameID: project, Seats: seats, Phase: "lobby", Players: map[string]*Player{}, Stakes: map[string]int{}, CreatedAt: nowMs()}
		r.rooms[run] = room
	}
	if room.GameID != project {
		bad()
		return
	}
	p := room.Players[pid]
	known := p != nil
	if p == nil {
		if room.Phase != "lobby" {
			wsSend(ws, obj("type", "error", "error", "playing", "message", "ゲーム中です"))
			return
		}
		avatar := firstRunes(jsStr(msg["avatar"]), 4)
		if avatar == "" {
			avatar = "🙂"
		}
		p = &Player{ID: pid, Seat: seat, Name: cleanPlayerName(msg["name"]), Avatar: avatar, Sockets: map[*WS]bool{}, JoinedAt: room.CreatedAt + float64(seat), Yoin: startYoin, Save: map[string]any{}}
		room.Players[pid] = p
	}
	p.Sockets[ws] = true
	ws.room, ws.playerID = room, p.ID
	// ホストは 1番目の席（席0）。先にほかの席がつながっても、始まる前なら席0に渡す
	if room.HostID == "" || (room.Phase == "lobby" && room.Started == 0) {
		room.HostID = room.sorted()[0].ID
	}
	wsSend(ws, obj("type", "joined", "playerId", p.ID, "room", room.public(), "seed", room.Seed, "lastResults", room.LastResults))
	if room.Phase == "playing" {
		wsSend(ws, obj("type", "game", "kind", "state", "state", rawOrNull(room.GameState)))
		room.broadcast(obj("type", "game", "kind", "players", "event", "reconnect", "playerId", p.ID), p.ID)
		if known {
			r.log(room, obj("kind", "net", "seat", p.Seat, "text", p.Name+" が戻ってきました"))
		}
	}
	room.push()
	if room.Phase == "lobby" && room.Started == 0 && len(room.Players) >= room.Seats && len(room.online()) >= room.Seats {
		r.startGame(room)
	}
}
func rawOrNull(r json.RawMessage) any {
	if len(r) == 0 {
		return nil
	}
	return r
}

func (r *Rooms) handle(ws *WS, raw []byte, msg map[string]any) {
	typ, _ := msg["type"].(string)
	if typ == "hubJoin" {
		r.join(ws, msg)
		return
	}
	room, me := ws.room, ws.playerID
	if room == nil || me == "" {
		wsSend(ws, obj("type", "error", "error", "not_in_room"))
		return
	}
	isHost := room.HostID == me
	p := room.Players[me]
	switch typ {
	case "start":
		if isHost && room.Phase == "lobby" {
			r.startGame(room)
		}
	case "end":
		if !isHost || room.Phase != "playing" {
			return
		}
		room.returnPot()
		room.Phase = "lobby"
		room.GameState = nil
		room.LastResults = nil
		if res, ok := msg["results"].(map[string]any); ok {
			out := map[string]any{"gameId": room.GameID, "at": nowMs()}
			for k, v := range res {
				out[k] = v
			}
			room.LastResults = out
		}
		r.log(room, obj("kind", "end", "text", "ゲームが終わりました（yein.end）"))
		room.broadcast(obj("type", "ended", "results", room.LastResults), "")
		room.push()
	case "acct":
		wsSend(ws, obj("type", "acctResult", "id", msg["id"], "value", r.acct(room, p, isHost, msg)))
	case "game":
		if room.Phase != "playing" {
			return
		}
		// 中身（state・data）は、手を加えずにそのまま渡す
		var m struct {
			Kind     string          `json:"kind"`
			State    json.RawMessage `json:"state"`
			Patch    json.RawMessage `json:"patch"`
			Name     json.RawMessage `json:"name"`
			Data     json.RawMessage `json:"data"`
			PlayerID string          `json:"playerId"`
		}
		json.Unmarshal(raw, &m)
		switch m.Kind {
		case "state", "patch":
			if !isHost {
				return
			}
			next := m.State
			if m.Kind == "patch" {
				merged := map[string]json.RawMessage{}
				json.Unmarshal(room.GameState, &merged)
				add := map[string]json.RawMessage{}
				json.Unmarshal(m.Patch, &add)
				for k, v := range add {
					merged[k] = v
				}
				next, _ = json.Marshal(merged)
			}
			if string(next) == "null" {
				next = nil
			}
			if len(next) > maxStateBytes {
				r.log(room, obj("kind", "error", "seat", p.Seat, "text", fmt.Sprintf("state が大きすぎます（%dKB。上限は 1MB）", len(next)/1024)))
				wsSend(ws, obj("type", "error", "error", "state_too_big", "message", "state が大きすぎます"))
				return
			}
			room.GameState = next
			room.broadcast(obj("type", "game", "kind", "state", "state", rawOrNull(next)), me)
		case "action":
			room.sendTo(room.HostID, obj("type", "game", "kind", "action", "from", me, "name", rawOrNull(m.Name), "data", rawOrNull(m.Data)))
		case "event":
			room.broadcast(obj("type", "game", "kind", "event", "from", me, "name", rawOrNull(m.Name), "data", rawOrNull(m.Data)), "")
		case "to":
			room.sendTo(m.PlayerID, obj("type", "game", "kind", "to", "from", me, "name", rawOrNull(m.Name), "data", rawOrNull(m.Data)))
		case "sync":
			wsSend(ws, obj("type", "game", "kind", "state", "state", rawOrNull(room.GameState)))
		}
	default:
		wsSend(ws, obj("type", "error", "error", "unknown_type", "message", jsStr(msg["type"])))
	}
}

// つながった WebSocket を、閉じるまで受け持つ。guard: 入ってよい部屋・席かを確かめる（スマホからの入口で使う）
func (r *Rooms) serve(ws *WS, guard func(msg map[string]any) bool) {
	tokens, last := float64(msgBurst), time.Now()
	var warnedAt time.Time
	defer func() {
		ws.Close()
		r.mu.Lock()
		defer r.mu.Unlock()
		room := ws.room
		if room == nil {
			return
		}
		p := room.Players[ws.playerID]
		if p != nil {
			delete(p.Sockets, ws)
		}
		if len(room.online()) == 0 {
			delete(r.rooms, room.Run)
			return
		}
		if p != nil && len(p.Sockets) == 0 {
			r.log(room, obj("kind", "net", "seat", p.Seat, "text", p.Name+" の接続が切れました"))
			room.broadcast(obj("type", "game", "kind", "players", "event", "disconnect", "playerId", ws.playerID), "")
		}
		room.push()
	}()
	for {
		raw, err := ws.Read()
		if err != nil {
			return
		}
		now := time.Now()
		tokens = math.Min(msgBurst, tokens+now.Sub(last).Seconds()*msgPerSec)
		last = now
		if tokens < 1 { // 本番と同じ上限。超えた分は捨てて、ログで知らせる
			r.mu.Lock()
			if room := ws.room; room != nil && now.Sub(warnedAt) > 3*time.Second {
				warnedAt = now
				seat := -1
				if p := room.Players[ws.playerID]; p != nil {
					seat = p.Seat
				}
				r.log(room, obj("kind", "error", "seat", seat, "text", "送る回数が多すぎます（1秒に平均60回まで）。超えた分は本番でも捨てられます"))
			}
			r.mu.Unlock()
			continue
		}
		tokens--
		var msg map[string]any
		if json.Unmarshal(raw, &msg) != nil || msg == nil {
			continue
		}
		if guard != nil && msg["type"] == "hubJoin" && !guard(msg) {
			wsSend(ws, obj("type", "error", "error", "bad_join", "message", "この席には入れません"))
			continue
		}
		func() {
			r.mu.Lock()
			defer r.mu.Unlock()
			defer func() { recover() }()
			r.handle(ws, raw, msg)
		}()
	}
}
