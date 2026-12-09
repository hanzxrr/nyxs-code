package main

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"go.mau.fi/whatsmeow/proto/waE2E"
	"go.mau.fi/whatsmeow/types"
	"google.golang.org/protobuf/proto"
)

// The limits on sending, kept here and not only in the app so no caller can get around them: a
// person replying, not a bot. WhatsApp flags accounts that send fast, in bulk or to strangers.
const (
	minSendGap    = 3 * time.Second
	sendsPerMin   = 5
	maxReplyRunes = 4096
)

// send delivers one text reply to a chat already in the local copy (never a new number), after
// the user approved it in Nyxs.
func (l *link) send(ctx context.Context, jid, text string) (map[string]any, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil, errors.New("the reply is empty")
	}
	if utf8.RuneCountInString(text) > maxReplyRunes {
		return nil, fmt.Errorf("the reply is longer than %d characters", maxReplyRunes)
	}
	to, err := types.ParseJID(jid)
	if err != nil || skipChat(to) {
		return nil, errors.New("not a chat that can be answered")
	}
	if !l.msgs.hasChat(to.String()) {
		return nil, errors.New("only chats that already exist on this computer can be answered, not new numbers")
	}
	if !l.client.IsConnected() || !l.client.IsLoggedIn() {
		return nil, errors.New("WhatsApp isn't connected right now; try again in a moment")
	}
	if err := l.takeSendSlot(); err != nil {
		return nil, err
	}
	resp, err := l.client.SendMessage(ctx, to, &waE2E.Message{Conversation: proto.String(text)})
	if err != nil {
		return nil, fmt.Errorf("WhatsApp didn't take the message: %w", err)
	}
	// The phone doesn't echo what this device sends, so the copy records it itself.
	_ = l.msgs.saveMessage(Message{ID: resp.ID, ChatJID: to.String(), Sender: "me", FromMe: true, Time: resp.Timestamp.Unix(), Text: text})
	_ = l.msgs.upsertChat(to.String(), "", to.Server == types.GroupServer, resp.Timestamp)
	l.countsChanged()
	return map[string]any{"id": resp.ID, "time": resp.Timestamp.Unix()}, nil
}

// takeSendSlot enforces the pace: a few seconds between messages and a few per minute.
func (l *link) takeSendSlot() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	kept := l.sent[:0]
	for _, t := range l.sent {
		if now.Sub(t) < time.Minute {
			kept = append(kept, t)
		}
	}
	l.sent = kept
	if n := len(l.sent); n > 0 && now.Sub(l.sent[n-1]) < minSendGap {
		return fmt.Errorf("wait %d seconds between messages", int(minSendGap.Seconds()))
	}
	if len(l.sent) >= sendsPerMin {
		return fmt.Errorf("at most %d messages a minute; wait a little", sendsPerMin)
	}
	l.sent = append(l.sent, now)
	return nil
}
