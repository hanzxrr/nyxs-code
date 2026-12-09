// nyxs-whatsapp links Nyxs to the user's own WhatsApp account as a companion device (like
// WhatsApp Web) and keeps a local copy of their messages so the agent can read them.
//
// Nyxs starts it with `--data <dir>` and talks to it over stdin/stdout, one JSON object per
// line. A request is {"id":1,"method":"chats","params":{...}} and gets back {"id":1,"result":...}
// or {"id":1,"error":"..."}. Lines without an id are events: {"event":"qr","code":"..."} while
// pairing, {"event":"state",...} when the connection changes. Logs go to stderr only, since
// stdout is the protocol.
//
// Mostly it reads. The one thing it sends is a reply the user approved in Nyxs, one at a time,
// only to a chat that already exists here and at a human pace (see send.go): bulk or unsolicited
// messages are what gets an unofficial client's account flagged.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"sync"
)

type request struct {
	ID     int64           `json:"id"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params"`
}

var (
	outMu sync.Mutex
	out   = bufio.NewWriter(os.Stdout)
)

func send(v any) {
	b, err := json.Marshal(v)
	if err != nil {
		logf("marshal: %v", err)
		return
	}
	outMu.Lock()
	defer outMu.Unlock()
	out.Write(b)
	out.WriteByte('\n')
	out.Flush()
}

func emit(event string, fields map[string]any) {
	m := map[string]any{"event": event}
	for k, v := range fields {
		m[k] = v
	}
	send(m)
}

func logf(format string, args ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", args...)
}

func main() {
	dataDir := flag.String("data", "", "folder for the session and the message copy")
	flag.Parse()
	if *dataDir == "" {
		logf("--data is required")
		os.Exit(2)
	}
	if err := os.MkdirAll(*dataDir, 0o700); err != nil {
		logf("data dir: %v", err)
		os.Exit(1)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	msgs, err := openMessageStore(filepath.Join(*dataDir, "messages.db"))
	if err != nil {
		logf("message store: %v", err)
		os.Exit(1)
	}
	defer msgs.Close()

	wa, err := newLink(ctx, filepath.Join(*dataDir, "session.db"), msgs)
	if err != nil {
		logf("session store: %v", err)
		os.Exit(1)
	}
	// A device paired before connects right away, so messages keep arriving while Nyxs is open.
	if wa.paired() {
		go wa.connect(ctx)
	}

	scanner := bufio.NewScanner(os.Stdin)
	scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for scanner.Scan() {
		var req request
		if err := json.Unmarshal(scanner.Bytes(), &req); err != nil {
			logf("bad request: %v", err)
			continue
		}
		// Each request on its own goroutine: a slow one (a group's name from the network)
		// mustn't hold up the next.
		go func(req request) {
			result, err := handle(ctx, wa, msgs, req)
			if err != nil {
				send(map[string]any{"id": req.ID, "error": err.Error()})
				return
			}
			send(map[string]any{"id": req.ID, "result": result})
		}(req)
	}
	// stdin closed: Nyxs quit or stopped us.
	wa.disconnect()
}

func handle(ctx context.Context, wa *link, msgs *messageStore, req request) (any, error) {
	switch req.Method {
	case "status":
		return wa.status(ctx, msgs), nil
	case "connect":
		go wa.connect(ctx)
		return map[string]any{"started": true}, nil
	case "logout":
		if err := wa.logout(ctx); err != nil {
			return nil, err
		}
		if err := msgs.clear(); err != nil {
			return nil, err
		}
		return map[string]any{"ok": true}, nil
	case "chats":
		var p struct {
			Query string `json:"query"`
			Limit int    `json:"limit"`
		}
		_ = json.Unmarshal(req.Params, &p)
		return msgs.chats(p.Query, clamp(p.Limit, 30, 200))
	case "messages":
		var p struct {
			Chat   string `json:"chat"`
			Limit  int    `json:"limit"`
			Before int64  `json:"before"`
		}
		_ = json.Unmarshal(req.Params, &p)
		chat, err := msgs.resolveChat(p.Chat)
		if err != nil {
			return nil, err
		}
		list, err := msgs.messages(chat.JID, clamp(p.Limit, 50, 500), p.Before)
		if err != nil {
			return nil, err
		}
		return map[string]any{"chat": chat, "messages": list}, nil
	case "send":
		var p struct {
			JID  string `json:"jid"`
			Text string `json:"text"`
		}
		_ = json.Unmarshal(req.Params, &p)
		return wa.send(ctx, p.JID, p.Text)
	case "search":
		var p struct {
			Query string `json:"query"`
			Chat  string `json:"chat"`
			Limit int    `json:"limit"`
		}
		_ = json.Unmarshal(req.Params, &p)
		jid := ""
		if p.Chat != "" {
			chat, err := msgs.resolveChat(p.Chat)
			if err != nil {
				return nil, err
			}
			jid = chat.JID
		}
		return msgs.search(p.Query, jid, clamp(p.Limit, 30, 200))
	default:
		return nil, fmt.Errorf("unknown method %q", req.Method)
	}
}

func clamp(v, def, max int) int {
	if v <= 0 {
		return def
	}
	if v > max {
		return max
	}
	return v
}
