package main

import (
	"testing"
	"time"
)

func TestSendPace(t *testing.T) {
	l := &link{}
	if err := l.takeSendSlot(); err != nil {
		t.Fatalf("first send refused: %v", err)
	}
	if err := l.takeSendSlot(); err == nil {
		t.Fatal("a second send right away went through")
	}
	// Spread out over the minute, the sixth is still too many.
	now := time.Now()
	l.sent = nil
	for i := sendsPerMin; i > 0; i-- {
		l.sent = append(l.sent, now.Add(-time.Duration(i)*10*time.Second))
	}
	if err := l.takeSendSlot(); err == nil {
		t.Fatalf("send number %d in a minute went through", sendsPerMin+1)
	}
	// Once they're more than a minute old, sending works again.
	l.sent = []time.Time{now.Add(-2 * time.Minute)}
	if err := l.takeSendSlot(); err != nil {
		t.Fatalf("send after a quiet minute refused: %v", err)
	}
}
