package main

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

// messageStore is the local copy of the user's chats and messages: what WhatsApp sends to a
// linked device (the history sync when it pairs, then each new message), so reading doesn't
// depend on the phone being online.
type messageStore struct {
	db *sql.DB
}

type Chat struct {
	JID         string `json:"jid"`
	Name        string `json:"name"`
	IsGroup     bool   `json:"is_group"`
	LastMessage int64  `json:"last_message"`
	Preview     string `json:"preview,omitempty"`
}

type Message struct {
	ID       string `json:"id"`
	ChatJID  string `json:"chat_jid"`
	ChatName string `json:"chat_name,omitempty"`
	Sender   string `json:"sender"`
	FromMe   bool   `json:"from_me"`
	Time     int64  `json:"time"`
	Text     string `json:"text"`
	Media    string `json:"media,omitempty"`
}

const schema = `
CREATE TABLE IF NOT EXISTS chats (
	jid TEXT PRIMARY KEY,
	name TEXT NOT NULL DEFAULT '',
	is_group INTEGER NOT NULL DEFAULT 0,
	last_message INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS messages (
	chat_jid TEXT NOT NULL,
	id TEXT NOT NULL,
	sender TEXT NOT NULL DEFAULT '',
	from_me INTEGER NOT NULL DEFAULT 0,
	time INTEGER NOT NULL,
	text TEXT NOT NULL DEFAULT '',
	media TEXT NOT NULL DEFAULT '',
	PRIMARY KEY (chat_jid, id)
);
CREATE INDEX IF NOT EXISTS messages_by_time ON messages (chat_jid, time);
`

func openMessageStore(path string) (*messageStore, error) {
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)")
	if err != nil {
		return nil, err
	}
	// One writer at a time: SQLite's own rule, and it keeps busy errors away.
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, err
	}
	return &messageStore{db: db}, nil
}

func (s *messageStore) Close() error { return s.db.Close() }

func (s *messageStore) clear() error {
	_, err := s.db.Exec(`DELETE FROM messages; DELETE FROM chats;`)
	return err
}

// upsertChat records a chat. An empty name never replaces a known one, and the last message
// time only moves forward (history arrives in any order).
func (s *messageStore) upsertChat(jid, name string, isGroup bool, last time.Time) error {
	_, err := s.db.Exec(`
INSERT INTO chats (jid, name, is_group, last_message) VALUES (?, ?, ?, ?)
ON CONFLICT(jid) DO UPDATE SET
	name = CASE WHEN excluded.name != '' THEN excluded.name ELSE chats.name END,
	is_group = excluded.is_group,
	last_message = MAX(chats.last_message, excluded.last_message)`,
		jid, name, isGroup, last.Unix())
	return err
}

func (s *messageStore) saveMessage(m Message) error {
	_, err := s.db.Exec(`
INSERT INTO messages (chat_jid, id, sender, from_me, time, text, media) VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(chat_jid, id) DO UPDATE SET text = excluded.text, media = excluded.media, sender = excluded.sender`,
		m.ChatJID, m.ID, m.Sender, m.FromMe, m.Time, m.Text, m.Media)
	return err
}

func (s *messageStore) chatNamesMissing() ([]string, error) {
	rows, err := s.db.Query(`SELECT jid FROM chats WHERE name = ''`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var jid string
		if err := rows.Scan(&jid); err != nil {
			return nil, err
		}
		out = append(out, jid)
	}
	return out, rows.Err()
}

func (s *messageStore) hasChat(jid string) bool {
	var n int
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM chats WHERE jid = ?`, jid).Scan(&n)
	return n > 0
}

func (s *messageStore) setChatName(jid, name string) error {
	_, err := s.db.Exec(`UPDATE chats SET name = ? WHERE jid = ?`, name, jid)
	return err
}

func (s *messageStore) counts() (chats, messages int) {
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM chats`).Scan(&chats)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM messages`).Scan(&messages)
	return
}

func (s *messageStore) chats(query string, limit int) ([]Chat, error) {
	q := `
SELECT c.jid, c.name, c.is_group, c.last_message,
	COALESCE((SELECT CASE WHEN m.text != '' THEN m.text ELSE '[' || m.media || ']' END
		FROM messages m WHERE m.chat_jid = c.jid ORDER BY m.time DESC LIMIT 1), '')
FROM chats c`
	args := []any{}
	if query = strings.TrimSpace(query); query != "" {
		q += ` WHERE c.name LIKE ? ESCAPE '\' OR c.jid LIKE ? ESCAPE '\'`
		like := "%" + escapeLike(query) + "%"
		args = append(args, like, like)
	}
	q += ` ORDER BY c.last_message DESC LIMIT ?`
	args = append(args, limit)
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Chat{}
	for rows.Next() {
		var c Chat
		if err := rows.Scan(&c.JID, &c.Name, &c.IsGroup, &c.LastMessage, &c.Preview); err != nil {
			return nil, err
		}
		c.Preview = shorten(c.Preview, 120)
		out = append(out, c)
	}
	return out, rows.Err()
}

// resolveChat finds a chat by its JID, a phone number, or its name (exact first, then the most
// recent whose name contains the words).
func (s *messageStore) resolveChat(ref string) (Chat, error) {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return Chat{}, errors.New("which chat? Pass its name or JID (see list_chats)")
	}
	scan := func(row *sql.Row) (Chat, error) {
		var c Chat
		err := row.Scan(&c.JID, &c.Name, &c.IsGroup, &c.LastMessage)
		return c, err
	}
	const cols = `SELECT jid, name, is_group, last_message FROM chats `
	if c, err := scan(s.db.QueryRow(cols+`WHERE jid = ?`, ref)); err == nil {
		return c, nil
	}
	if digits := onlyDigits(ref); len(digits) >= 6 {
		if c, err := scan(s.db.QueryRow(cols+`WHERE jid LIKE ? ORDER BY last_message DESC LIMIT 1`, digits+"@%")); err == nil {
			return c, nil
		}
	}
	if c, err := scan(s.db.QueryRow(cols+`WHERE name = ? COLLATE NOCASE ORDER BY last_message DESC LIMIT 1`, ref)); err == nil {
		return c, nil
	}
	like := "%" + escapeLike(ref) + "%"
	if c, err := scan(s.db.QueryRow(cols+`WHERE name LIKE ? ESCAPE '\' ORDER BY last_message DESC LIMIT 1`, like)); err == nil {
		return c, nil
	}
	return Chat{}, fmt.Errorf("no chat matches %q (see list_chats)", ref)
}

// messages returns up to limit messages of a chat before `before` (unix seconds, 0 = now),
// oldest first so they read as a conversation.
func (s *messageStore) messages(jid string, limit int, before int64) ([]Message, error) {
	if before <= 0 {
		before = 1 << 62
	}
	rows, err := s.db.Query(`
SELECT id, chat_jid, sender, from_me, time, text, media FROM (
	SELECT * FROM messages WHERE chat_jid = ? AND time < ? ORDER BY time DESC LIMIT ?
) ORDER BY time ASC`, jid, before, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Message{}
	for rows.Next() {
		var m Message
		if err := rows.Scan(&m.ID, &m.ChatJID, &m.Sender, &m.FromMe, &m.Time, &m.Text, &m.Media); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *messageStore) search(query, jid string, limit int) ([]Message, error) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, errors.New("search needs a query")
	}
	q := `
SELECT m.id, m.chat_jid, COALESCE(c.name, ''), m.sender, m.from_me, m.time, m.text, m.media
FROM messages m LEFT JOIN chats c ON c.jid = m.chat_jid
WHERE m.text LIKE ? ESCAPE '\'`
	args := []any{"%" + escapeLike(query) + "%"}
	if jid != "" {
		q += ` AND m.chat_jid = ?`
		args = append(args, jid)
	}
	q += ` ORDER BY m.time DESC LIMIT ?`
	args = append(args, limit)
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Message{}
	for rows.Next() {
		var m Message
		if err := rows.Scan(&m.ID, &m.ChatJID, &m.ChatName, &m.Sender, &m.FromMe, &m.Time, &m.Text, &m.Media); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func escapeLike(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

func onlyDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		} else if r != '+' && r != ' ' && r != '-' && r != '(' && r != ')' {
			return ""
		}
	}
	return b.String()
}

func shorten(s string, n int) string {
	s = strings.Join(strings.Fields(s), " ")
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n]) + "…"
}
