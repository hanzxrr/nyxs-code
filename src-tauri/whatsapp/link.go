package main

import (
	"context"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/skip2/go-qrcode"
	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/proto/waCompanionReg"
	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	"go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
	waLog "go.mau.fi/whatsmeow/util/log"
	"google.golang.org/protobuf/proto"
)

// link is the companion device: the whatsmeow client and what it saves into the message store.
type link struct {
	client *whatsmeow.Client
	msgs   *messageStore

	mu           sync.Mutex
	connecting   bool
	countsQueued bool
	names        map[string]string
	sent         []time.Time // when the replies of the last minute went out (send.go)
}

func init() {
	// What the phone shows under Linked devices.
	store.DeviceProps.Os = proto.String("Nyxs")
	store.DeviceProps.PlatformType = waCompanionReg.DeviceProps_DESKTOP.Enum()
	// The most history the phone agrees to send when it pairs, so older chats can be read too.
	store.DeviceProps.RequireFullSync = proto.Bool(true)
}

func newLink(ctx context.Context, sessionPath string, msgs *messageStore) (*link, error) {
	container, err := sqlstore.New(ctx, "sqlite", "file:"+sessionPath+"?_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)", stderrLog("store"))
	if err != nil {
		return nil, err
	}
	device, err := container.GetFirstDevice(ctx)
	if err != nil {
		return nil, err
	}
	l := &link{msgs: msgs, names: map[string]string{}}
	l.client = whatsmeow.NewClient(device, stderrLog("client"))
	l.client.AddEventHandler(l.onEvent)
	return l, nil
}

func (l *link) paired() bool { return l.client.Store.ID != nil }

func (l *link) phone() string {
	if id := l.client.Store.ID; id != nil {
		return "+" + id.User
	}
	return ""
}

func (l *link) status(ctx context.Context, msgs *messageStore) map[string]any {
	chats, messages := msgs.counts()
	l.mu.Lock()
	connecting := l.connecting
	l.mu.Unlock()
	return map[string]any{
		"paired":     l.paired(),
		"connected":  l.client.IsConnected() && l.client.IsLoggedIn(),
		"connecting": connecting,
		"phone":      l.phone(),
		"name":       l.client.Store.PushName,
		"chats":      chats,
		"messages":   messages,
	}
}

// connect opens the connection, pairing with a QR code first if this device isn't linked yet.
// The codes go out as "qr" events; the user scans the latest one.
func (l *link) connect(ctx context.Context) {
	l.mu.Lock()
	if l.connecting || l.client.IsConnected() {
		l.mu.Unlock()
		return
	}
	l.connecting = true
	l.mu.Unlock()
	defer func() {
		l.mu.Lock()
		l.connecting = false
		l.mu.Unlock()
	}()

	if l.paired() {
		// Offline at start (no network yet, the laptop just woke): keep trying on our own, since
		// whatsmeow only reconnects by itself once a first connection has been made.
		delay := 2 * time.Second
		for {
			emit("state", map[string]any{"state": "connecting"})
			err := l.client.Connect()
			if err == nil || l.client.IsConnected() {
				return
			}
			emit("state", map[string]any{"state": "disconnected", "error": err.Error()})
			select {
			case <-ctx.Done():
				return
			case <-time.After(delay):
			}
			if !l.paired() {
				return
			}
			delay = min(delay*2, 2*time.Minute)
		}
	}
	qr, err := l.client.GetQRChannel(ctx)
	if err != nil {
		emit("state", map[string]any{"state": "disconnected", "error": err.Error()})
		return
	}
	if err := l.client.Connect(); err != nil {
		emit("state", map[string]any{"state": "disconnected", "error": err.Error()})
		return
	}
	emit("state", map[string]any{"state": "pairing"})
	for item := range qr {
		switch item.Event {
		case "code":
			emit("qr", map[string]any{"code": item.Code, "timeout": int(item.Timeout.Seconds()), "matrix": qrMatrix(item.Code)})
		case "success":
			// The "connected" state follows from the Connected event.
		case "timeout":
			l.client.Disconnect()
			emit("state", map[string]any{"state": "qr_timeout"})
		default:
			msg := item.Event
			if item.Error != nil {
				msg = item.Error.Error()
			}
			l.client.Disconnect()
			emit("state", map[string]any{"state": "disconnected", "error": msg})
		}
	}
}

// qrMatrix is the pairing code's modules, one string of 0s and 1s per row, quiet zone included,
// for the page to draw as an SVG. Not a PNG: one scaled to fit the page by a fraction smears
// modules into uneven widths, which a phone's camera app forgives and WhatsApp's scanner doesn't.
// Low error correction, like WhatsApp Web's own code: the fewest, largest modules.
func qrMatrix(code string) []string {
	q, err := qrcode.New(code, qrcode.Low)
	if err != nil {
		logf("qr: %v", err)
		return nil
	}
	bitmap := q.Bitmap()
	rows := make([]string, len(bitmap))
	for y, row := range bitmap {
		b := make([]byte, len(row))
		for x, dark := range row {
			b[x] = '0'
			if dark {
				b[x] = '1'
			}
		}
		rows[y] = string(b)
	}
	return rows
}

func (l *link) disconnect() { l.client.Disconnect() }

func (l *link) logout(ctx context.Context) error {
	if !l.paired() {
		return nil
	}
	if l.client.IsConnected() {
		if err := l.client.Logout(ctx); err != nil {
			// Unlinked from the phone already, or offline: forget the device here anyway.
			logf("logout: %v", err)
		} else {
			emit("state", map[string]any{"state": "logged_out"})
			return nil
		}
	}
	l.client.Disconnect()
	if err := l.client.Store.Delete(ctx); err != nil {
		return err
	}
	emit("state", map[string]any{"state": "logged_out"})
	return nil
}

func (l *link) onEvent(evt any) {
	ctx := context.Background()
	switch e := evt.(type) {
	case *events.Connected:
		emit("state", map[string]any{"state": "connected", "phone": l.phone(), "name": l.client.Store.PushName})
		go l.fillNames(ctx)
	case *events.PairSuccess:
		emit("state", map[string]any{"state": "paired", "phone": "+" + e.ID.User})
	case *events.LoggedOut:
		_ = l.msgs.clear()
		emit("state", map[string]any{"state": "logged_out"})
	case *events.Disconnected:
		emit("state", map[string]any{"state": "disconnected"})
	case *events.StreamReplaced:
		emit("state", map[string]any{"state": "disconnected", "error": "WhatsApp was opened with this session somewhere else"})
	case *events.Message:
		if l.saveEvent(ctx, e) {
			l.countsChanged()
		}
	case *events.HistorySync:
		l.saveHistory(ctx, e)
	}
}

func (l *link) saveHistory(ctx context.Context, e *events.HistorySync) {
	saved := 0
	for _, conv := range e.Data.GetConversations() {
		chat, err := types.ParseJID(conv.GetID())
		if err != nil || skipChat(chat) {
			continue
		}
		var last time.Time
		for _, hm := range conv.GetMessages() {
			web := hm.GetMessage()
			if web == nil {
				continue
			}
			parsed, err := l.client.ParseWebMessage(chat, web)
			if err != nil {
				continue
			}
			if !l.saveEvent(ctx, parsed) {
				continue
			}
			saved++
			if parsed.Info.Timestamp.After(last) {
				last = parsed.Info.Timestamp
			}
		}
		if ts := conv.GetConversationTimestamp(); ts > 0 {
			if t := time.Unix(int64(ts), 0); t.After(last) {
				last = t
			}
		}
		_ = l.msgs.upsertChat(chat.String(), conv.GetName(), chat.Server == types.GroupServer, last)
	}
	l.countsChanged()
	if saved > 0 {
		go l.fillNames(ctx)
	}
}

// countsChanged tells the page how many chats and messages are copied, live, but at most twice a
// second: a history sync or a busy group saves hundreds in a row.
func (l *link) countsChanged() {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.countsQueued {
		return
	}
	l.countsQueued = true
	time.AfterFunc(500*time.Millisecond, func() {
		l.mu.Lock()
		l.countsQueued = false
		l.mu.Unlock()
		chats, messages := l.msgs.counts()
		emit("sync", map[string]any{"chats": chats, "messages": messages})
	})
}

// saveEvent stores one message. False when it carries nothing to read (reactions, receipts,
// protocol messages other than edits).
func (l *link) saveEvent(ctx context.Context, e *events.Message) bool {
	chat := e.Info.Chat
	if skipChat(chat) || e.Message == nil {
		return false
	}
	msg := e.Message
	id := e.Info.ID
	if p := msg.GetProtocolMessage(); p != nil {
		// An edit replaces the text of the message it points at.
		if p.GetType() != waE2E.ProtocolMessage_MESSAGE_EDIT || p.GetEditedMessage() == nil {
			return false
		}
		msg = p.GetEditedMessage()
		id = p.GetKey().GetID()
	}
	text, media := content(msg)
	if text == "" && media == "" {
		return false
	}
	sender := "me"
	if !e.Info.IsFromMe {
		sender = l.personName(ctx, e.Info.Sender, e.Info.PushName)
	}
	err := l.msgs.saveMessage(Message{
		ID:      id,
		ChatJID: chat.String(),
		Sender:  sender,
		FromMe:  e.Info.IsFromMe,
		Time:    e.Info.Timestamp.Unix(),
		Text:    text,
		Media:   media,
	})
	if err != nil {
		logf("save message: %v", err)
		return false
	}
	name := ""
	if chat.Server != types.GroupServer && !e.Info.IsFromMe {
		name = l.personName(ctx, chat, e.Info.PushName)
	}
	_ = l.msgs.upsertChat(chat.String(), name, chat.Server == types.GroupServer, e.Info.Timestamp)
	return true
}

// content is what a message says, and what it carries when it isn't only text.
func content(m *waE2E.Message) (text, media string) {
	switch {
	case m.GetConversation() != "":
		return m.GetConversation(), ""
	case m.GetExtendedTextMessage() != nil:
		return m.GetExtendedTextMessage().GetText(), ""
	case m.GetImageMessage() != nil:
		return m.GetImageMessage().GetCaption(), "image"
	case m.GetVideoMessage() != nil:
		return m.GetVideoMessage().GetCaption(), "video"
	case m.GetAudioMessage() != nil:
		if m.GetAudioMessage().GetPTT() {
			return "", "voice note"
		}
		return "", "audio"
	case m.GetDocumentMessage() != nil:
		d := m.GetDocumentMessage()
		return strings.TrimSpace(d.GetCaption()), "document: " + d.GetFileName()
	case m.GetStickerMessage() != nil:
		return "", "sticker"
	case m.GetLocationMessage() != nil:
		loc := m.GetLocationMessage()
		return strings.TrimSpace(loc.GetName() + " " + loc.GetAddress()), fmt.Sprintf("location %.5f,%.5f", loc.GetDegreesLatitude(), loc.GetDegreesLongitude())
	case m.GetContactMessage() != nil:
		return m.GetContactMessage().GetDisplayName(), "contact"
	case m.GetPollCreationMessage() != nil:
		return m.GetPollCreationMessage().GetName(), "poll"
	}
	return "", ""
}

// skipChat leaves out what isn't a conversation: status updates, channels, broadcasts.
func skipChat(j types.JID) bool {
	return j.IsEmpty() || j.Server == types.BroadcastServer || j.Server == types.NewsletterServer || j.User == "status"
}

// personName is how the user knows someone: their name in the phone's contacts, else the name
// they gave themselves, else their number.
func (l *link) personName(ctx context.Context, j types.JID, pushName string) string {
	key := j.ToNonAD().String()
	l.mu.Lock()
	cached, ok := l.names[key]
	l.mu.Unlock()
	if ok && cached != "" {
		return cached
	}
	pn := j.ToNonAD()
	if pn.Server == types.HiddenUserServer && l.client.Store.LIDs != nil {
		if mapped, err := l.client.Store.LIDs.GetPNForLID(ctx, pn); err == nil && !mapped.IsEmpty() {
			pn = mapped
		}
	}
	name := ""
	if c, err := l.client.Store.Contacts.GetContact(ctx, pn); err == nil && c.Found {
		for _, n := range []string{c.FullName, c.FirstName, c.BusinessName, c.PushName} {
			if n != "" {
				name = n
				break
			}
		}
	}
	if name == "" {
		name = pushName
	}
	if pn.Server == types.DefaultUserServer {
		if name == "" {
			name = "+" + pn.User
		} else {
			name = name + " (+" + pn.User + ")"
		}
	}
	if name == "" {
		name = pn.User
	}
	l.mu.Lock()
	l.names[key] = name
	l.mu.Unlock()
	return name
}

// fillNames names the chats that arrived without one: contacts from the phone's address book,
// groups from WhatsApp.
func (l *link) fillNames(ctx context.Context) {
	jids, err := l.msgs.chatNamesMissing()
	if err != nil {
		return
	}
	for _, s := range jids {
		j, err := types.ParseJID(s)
		if err != nil {
			continue
		}
		name := ""
		if j.Server == types.GroupServer {
			if !l.client.IsConnected() {
				continue
			}
			info, err := l.client.GetGroupInfo(ctx, j)
			if err != nil {
				continue
			}
			name = info.Name
		} else {
			name = l.personName(ctx, j, "")
		}
		if name != "" {
			_ = l.msgs.setChatName(s, name)
		}
	}
}

type stderrLogger struct{ module string }

func stderrLog(module string) waLog.Logger { return stderrLogger{module} }

func (s stderrLogger) Warnf(msg string, args ...any)  { s.write("WARN", msg, args...) }
func (s stderrLogger) Errorf(msg string, args ...any) { s.write("ERROR", msg, args...) }
func (s stderrLogger) Infof(msg string, args ...any)  {}
func (s stderrLogger) Debugf(msg string, args ...any) {}
func (s stderrLogger) Sub(module string) waLog.Logger {
	return stderrLogger{s.module + "/" + module}
}

func (s stderrLogger) write(level, msg string, args ...any) {
	fmt.Fprintf(os.Stderr, "%s [%s] %s\n", level, s.module, fmt.Sprintf(msg, args...))
}
