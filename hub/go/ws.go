// 小さな WebSocket（サーバー側だけ）。文字のメッセージ・ping/pong・閉じる、に対応する。
package main

import (
	"bufio"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

const wsMaxMessage = 4 * 1024 * 1024

type WS struct {
	conn   net.Conn
	rw     *bufio.ReadWriter
	wmu    sync.Mutex
	closed bool
	alive  bool
	// 部屋の中での持ち主
	room     *Room
	playerID string
}

// HTTP のつなぎを WebSocket に切りかえる
func wsUpgrade(w http.ResponseWriter, r *http.Request) (*WS, error) {
	key := r.Header.Get("Sec-WebSocket-Key")
	if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") || key == "" {
		http.Error(w, "WebSocket で つないでください", http.StatusBadRequest)
		return nil, errors.New("not websocket")
	}
	hj, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "つなげません", http.StatusInternalServerError)
		return nil, errors.New("no hijack")
	}
	conn, rw, err := hj.Hijack()
	if err != nil {
		return nil, err
	}
	sum := sha1.Sum([]byte(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	rw.WriteString("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + base64.StdEncoding.EncodeToString(sum[:]) + "\r\n\r\n")
	if err := rw.Flush(); err != nil {
		conn.Close()
		return nil, err
	}
	conn.SetDeadline(time.Time{})
	return &WS{conn: conn, rw: rw, alive: true}, nil
}
func (c *WS) writeFrame(op byte, data []byte) error {
	c.wmu.Lock()
	defer c.wmu.Unlock()
	if c.closed {
		return errors.New("closed")
	}
	head := []byte{0x80 | op}
	n := len(data)
	switch {
	case n < 126:
		head = append(head, byte(n))
	case n < 65536:
		head = append(head, 126, byte(n>>8), byte(n))
	default:
		b := make([]byte, 9)
		b[0] = 127
		binary.BigEndian.PutUint64(b[1:], uint64(n))
		head = append(head, b...)
	}
	c.conn.SetWriteDeadline(time.Now().Add(15 * time.Second))
	if _, err := c.rw.Write(head); err != nil {
		return err
	}
	if _, err := c.rw.Write(data); err != nil {
		return err
	}
	return c.rw.Flush()
}
func (c *WS) Send(text []byte) { c.writeFrame(1, text) }
func (c *WS) Ping()            { c.writeFrame(9, nil) }
func (c *WS) Close() {
	c.wmu.Lock()
	already := c.closed
	c.closed = true
	c.wmu.Unlock()
	if !already {
		c.conn.Close()
	}
}

// 次の文字のメッセージを読む。閉じられたら error
func (c *WS) Read() ([]byte, error) {
	var msg []byte
	for {
		h := make([]byte, 2)
		if _, err := io.ReadFull(c.rw, h); err != nil {
			return nil, err
		}
		fin, op, masked := h[0]&0x80 != 0, h[0]&0x0f, h[1]&0x80 != 0
		n := uint64(h[1] & 0x7f)
		if n == 126 {
			b := make([]byte, 2)
			if _, err := io.ReadFull(c.rw, b); err != nil {
				return nil, err
			}
			n = uint64(binary.BigEndian.Uint16(b))
		} else if n == 127 {
			b := make([]byte, 8)
			if _, err := io.ReadFull(c.rw, b); err != nil {
				return nil, err
			}
			n = binary.BigEndian.Uint64(b)
		}
		if !masked || n > wsMaxMessage || uint64(len(msg))+n > wsMaxMessage {
			return nil, errors.New("bad frame")
		}
		mask := make([]byte, 4)
		if _, err := io.ReadFull(c.rw, mask); err != nil {
			return nil, err
		}
		data := make([]byte, n)
		if _, err := io.ReadFull(c.rw, data); err != nil {
			return nil, err
		}
		for i := range data {
			data[i] ^= mask[i%4]
		}
		switch op {
		case 8: // 閉じる
			c.writeFrame(8, nil)
			return nil, io.EOF
		case 9: // ping
			c.writeFrame(10, data)
		case 10: // pong
			c.alive = true
		case 0, 1, 2:
			msg = append(msg, data...)
			if fin {
				return msg, nil
			}
		}
	}
}
