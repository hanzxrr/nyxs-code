//! The project's history, searchable by its words: what past sessions asked and answered, their
//! titles, goals, summaries and wrap-ups, Claude Code's compaction summaries, the memories saved
//! for the project and its commits. It lives in the keyword database of `code_search.rs` (its
//! `notes` tables) and is built on this PC from files already on it; nothing is sent anywhere.
//!
//! Each note has a kind, a date, the session it comes from and a topic, its stable key: reading a
//! source again (a memory edited, a transcript that grew) replaces its notes instead of adding
//! copies. Claude Code's transcripts only grow, so each sync reads just the lines added since the
//! last one; Nyxs' own are written over while a reply runs, on a rewind or on a merge, so the lines
//! of one that changed are compared with those known and only the new ones are read into notes.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};

use regex::Regex;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::Serialize;
use serde_json::Value;

use crate::code_search;

/// A note longer than this is cut: it is found by its words, and read in full where it lives.
const MAX_NOTE_CHARS: usize = 4000;
const MAX_COMMITS: usize = 2000;
/// A search brings the history up to date first unless its last sync is this recent.
const FRESH_FOR: Duration = Duration::from_secs(20);
/// How many matches are ranked before the best `k` are picked.
const CANDIDATES: i64 = 400;
/// At most this many hits from one session, so one long session doesn't fill the answer.
const PER_SESSION: usize = 3;
/// How long a search of every project goes on bringing their histories up to date.
const ALL_BUDGET: Duration = Duration::from_secs(20);
/// How fast an old note loses its edge over a recent one with the same words.
const RECENCY_DAYS: f64 = 120.0;

/// The kinds of notes, as the search tool's `kind` names them.
pub(crate) const KINDS: &[&str] = &["session", "summary", "message", "memory", "commit"];

fn sql(e: rusqlite::Error) -> String {
    format!("History index: {e}")
}

/// Where the history comes from: Nyxs' sessions of the project, Claude Code's transcripts and its
/// memory folder. Passed in so tests point them at folders of their own.
pub(crate) struct Sources {
    pub nyxs_sessions: Option<PathBuf>,
    pub cli_sessions: Option<PathBuf>,
    pub memory: Option<PathBuf>,
}

impl Sources {
    fn of(workspace: &str) -> Self {
        Sources {
            nyxs_sessions: crate::project_paths::project_data_dir(workspace),
            cli_sessions: crate::cli_sessions::project_dir(workspace),
            memory: crate::agent::claude_memory_dir_for(workspace),
        }
    }
}

struct Note {
    topic: String,
    kind: &'static str,
    title: String,
    /// Milliseconds since 1970.
    at: i64,
    session: String,
    body: String,
}

/// What the last sync read of a source.
#[derive(Default, Clone)]
struct SourceState {
    /// Modification time and size (a file), or the commit HEAD was at (git).
    stamp: String,
    /// How far a transcript was read, up to its last whole line.
    offset: u64,
    /// For a Claude Code transcript: how it was run ("cli" in a terminal), which says whether its
    /// messages are indexed here or from Nyxs' own copy of the session. For a Nyxs one: its lines
    /// (`known_lines`).
    entry: String,
    /// The session's title, for the notes its later lines add.
    title: String,
}

fn states(conn: &Connection) -> Result<HashMap<String, SourceState>, String> {
    let mut stmt = conn
        .prepare("SELECT source, stamp, offset, entry, title FROM note_sources")
        .map_err(sql)?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                SourceState {
                    stamp: r.get(1)?,
                    offset: r.get::<_, i64>(2)? as u64,
                    entry: r.get(3)?,
                    title: r.get(4)?,
                },
            ))
        })
        .map_err(sql)?;
    rows.collect::<Result<_, _>>().map_err(sql)
}

fn save_state(tx: &Transaction, source: &str, s: &SourceState) -> Result<(), String> {
    tx.execute(
        "INSERT OR REPLACE INTO note_sources(source, stamp, offset, entry, title) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![source, s.stamp, s.offset as i64, s.entry, s.title],
    )
    .map(|_| ())
    .map_err(sql)
}

fn drop_source(tx: &Transaction, source: &str) -> Result<(), String> {
    tx.execute(
        "DELETE FROM notes_text WHERE rowid IN (SELECT id FROM notes WHERE source = ?1)",
        [source],
    )
    .map_err(sql)?;
    tx.execute("DELETE FROM notes WHERE source = ?1", [source])
        .map_err(sql)?;
    tx.execute("DELETE FROM note_sources WHERE source = ?1", [source])
        .map_err(sql)?;
    Ok(())
}

fn cut(text: &str, max: usize) -> String {
    match text.char_indices().nth(max) {
        Some((at, _)) => format!("{}…", &text[..at]),
        None => text.to_string(),
    }
}

fn drop_note(tx: &Transaction, topic: &str) -> Result<(), String> {
    let old: Option<i64> = tx
        .query_row("SELECT id FROM notes WHERE topic = ?1", [topic], |r| {
            r.get(0)
        })
        .optional()
        .map_err(sql)?;
    if let Some(id) = old {
        tx.execute("DELETE FROM notes_text WHERE rowid = ?1", [id])
            .map_err(sql)?;
        tx.execute("DELETE FROM notes WHERE id = ?1", [id])
            .map_err(sql)?;
    }
    Ok(())
}

/// Adds a note, in place of the one with the same topic if there is one.
fn put(tx: &Transaction, source: &str, n: Note) -> Result<(), String> {
    drop_note(tx, &n.topic)?;
    let body = cut(n.body.trim(), MAX_NOTE_CHARS);
    tx.execute(
        "INSERT INTO notes(topic, source, kind, title, at, session, body) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![n.topic, source, n.kind, n.title, n.at, n.session, body],
    )
    .map_err(sql)?;
    let id = tx.last_insert_rowid();
    let words = code_search::sub_words(&format!("{} {body}", n.title));
    tx.execute(
        "INSERT INTO notes_text(rowid, title, body, words) VALUES (?1, ?2, ?3, ?4)",
        params![id, n.title, body, words],
    )
    .map_err(sql)?;
    Ok(())
}

fn stamp_of(meta: &fs::Metadata) -> String {
    format!("{}:{}", crate::rag::mtime_nanos(meta), meta.len())
}

fn mtime_ms(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as i64)
}

/// Reads the whole lines a file gained since `state.offset`, handing each to `each`; a file now
/// shorter than that (rewritten) is read again from the start, its old notes gone. A last line
/// still being written is left for the next sync.
fn read_new_lines(
    tx: &Transaction,
    source: &str,
    path: &Path,
    state: &mut SourceState,
    mut each: impl FnMut(&str, u64, &mut SourceState) -> Option<Note>,
) -> Result<bool, String> {
    let Ok(meta) = fs::metadata(path) else {
        return Ok(false);
    };
    let stamp = stamp_of(&meta);
    if state.stamp == stamp {
        return Ok(false);
    }
    if meta.len() < state.offset {
        drop_source(tx, source)?;
        *state = SourceState {
            title: std::mem::take(&mut state.title),
            ..Default::default()
        };
    }
    let file = fs::File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let mut reader = BufReader::with_capacity(1 << 16, file);
    reader
        .seek(SeekFrom::Start(state.offset))
        .map_err(|e| format!("{}: {e}", path.display()))?;
    let mut buf = Vec::new();
    loop {
        buf.clear();
        let n = reader
            .read_until(b'\n', &mut buf)
            .map_err(|e| format!("{}: {e}", path.display()))?;
        if n == 0 || buf.last() != Some(&b'\n') {
            break;
        }
        let at = state.offset;
        state.offset += n as u64;
        if let Ok(line) = std::str::from_utf8(&buf) {
            if let Some(note) = each(line, at, state) {
                put(tx, source, note)?;
            }
        }
    }
    state.stamp = stamp;
    save_state(tx, source, state)?;
    Ok(true)
}

/// Starts what `SourceState::entry` keeps of a Nyxs transcript. One without it was read by a
/// version that took transcripts for files that only grow, and lost the end of the replies it read
/// halfway: it's read whole again, once.
const LINES_MARK: &str = "lines1";

/// The messages of a Nyxs transcript as last read: the hash of each one's line, by its id.
fn known_lines(entry: &str) -> Option<HashMap<String, u64>> {
    let rows = entry.strip_prefix(LINES_MARK)?;
    Some(
        rows.lines()
            .filter_map(|row| {
                let (hash, id) = row.split_once(' ')?;
                Some((id.to_string(), u64::from_str_radix(hash, 16).ok()?))
            })
            .collect(),
    )
}

fn line_hash(line: &[u8]) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    line.hash(&mut h);
    h.finish()
}

fn message_topic(session: &str, message: &str) -> String {
    format!("msg:nyxs:{session}:{message}")
}

/// The note of a Nyxs message, none when it shows no text.
fn message_note(v: &Value, session: &str, id: &str, title: &str) -> Option<Note> {
    let who = match v["role"].as_str()? {
        "user" => "User",
        "assistant" => "Agent",
        _ => return None,
    };
    let text = visible_text(v["content"].as_str()?);
    if text.is_empty() {
        return None;
    }
    Some(Note {
        topic: message_topic(session, id),
        kind: "message",
        title: title.to_string(),
        at: v["createdAt"].as_i64().unwrap_or(0),
        session: session.to_string(),
        body: format!("{who}: {text}"),
    })
}

/// Brings a Nyxs transcript's notes up to date. Any line of it may have changed since the last
/// sync, so its lines are told by their hash: a known one isn't parsed, and one that's gone takes
/// its note along. A last line still being written is left for the next sync.
fn read_session(
    tx: &Transaction,
    source: &str,
    path: &Path,
    session: &str,
    title: &str,
    state: &mut SourceState,
) -> Result<bool, String> {
    let Ok(meta) = fs::metadata(path) else {
        return Ok(false);
    };
    let stamp = stamp_of(&meta);
    let known = known_lines(&state.entry);
    if known.is_some() && state.stamp == stamp {
        return Ok(false);
    }
    if known.is_none() {
        drop_source(tx, source)?;
    }
    let known = known.unwrap_or_default();
    let ids: HashMap<u64, &str> = known.iter().map(|(id, h)| (*h, id.as_str())).collect();
    let read_err = |e: std::io::Error| format!("{}: {e}", path.display());
    let mut reader = BufReader::with_capacity(1 << 16, fs::File::open(path).map_err(read_err)?);
    let mut buf = Vec::new();
    let mut now: HashMap<String, u64> = HashMap::new();
    // Read again here: a message saved twice (v0.8.102 could) counts as its last line says.
    let mut again: HashSet<String> = HashSet::new();
    state.offset = 0;
    loop {
        buf.clear();
        let n = reader.read_until(b'\n', &mut buf).map_err(read_err)?;
        if n == 0 || buf.last() != Some(&b'\n') {
            break;
        }
        state.offset += n as u64;
        let hash = line_hash(&buf);
        if let Some(id) = ids.get(&hash).filter(|id| !again.contains(**id)) {
            now.insert(id.to_string(), hash);
            continue;
        }
        let Ok(v) = serde_json::from_slice::<Value>(&buf) else {
            continue;
        };
        let id = v["id"]
            .as_str()
            .filter(|id| !id.is_empty() && !id.contains(['\n', '\r']))
            .map_or_else(|| format!("{hash:x}"), str::to_string);
        match message_note(&v, session, &id, title) {
            Some(note) => put(tx, source, note)?,
            None => drop_note(tx, &message_topic(session, &id))?,
        }
        now.insert(id.clone(), hash);
        again.insert(id);
    }
    for id in known.keys().filter(|id| !now.contains_key(*id)) {
        drop_note(tx, &message_topic(session, id))?;
    }
    state.entry = LINES_MARK.to_string();
    for (id, hash) in &now {
        state.entry.push_str(&format!("\n{hash:x} {id}"));
    }
    state.title = title.to_string();
    state.stamp = stamp;
    save_state(tx, source, state)?;
    Ok(true)
}

/// What a Nyxs transcript line shows the user: its text without the tool calls, their results
/// and the reasoning, but with each wrap-up's recap.
fn visible_text(content: &str) -> String {
    static TOOL: OnceLock<Regex> = OnceLock::new();
    static HIDDEN: OnceLock<Regex> = OnceLock::new();
    let tool = TOOL.get_or_init(|| Regex::new(r"(?s)⟦TOOL⟧(.*?)⟦/TOOL⟧").expect("valid regex"));
    let hidden = HIDDEN.get_or_init(|| {
        Regex::new(r"(?s)⟦TOOLEND⟧.*?⟦/TOOLEND⟧|⟦REASONING⟧.*?⟦/REASONING⟧|⟦[^⟧]*⟧")
            .expect("valid regex")
    });
    let with_recaps = tool.replace_all(content, |c: &regex::Captures| {
        let parts: Vec<&str> = c[1].split("⟦SEP⟧").collect();
        match (parts.get(1), parts.get(2)) {
            (Some(name), Some(detail)) if name.contains("wrap_up") || *name == "WrapUp" => {
                format!("\nRecap: {detail}\n")
            }
            _ => String::new(),
        }
    });
    let text = hidden.replace_all(&with_recaps, "");
    static BLANKS: OnceLock<Regex> = OnceLock::new();
    let blanks = BLANKS.get_or_init(|| Regex::new(r"\n{3,}").expect("valid regex"));
    blanks.replace_all(text.trim(), "\n\n").to_string()
}

fn title_of(tx: &Transaction, topic: &str) -> String {
    tx.query_row("SELECT title FROM notes WHERE topic = ?1", [topic], |r| {
        r.get(0)
    })
    .optional()
    .ok()
    .flatten()
    .unwrap_or_default()
}

/// Nyxs' sessions of the project: one note per session (title, goal, summary, its last wrap-up)
/// and one per message.
fn nyxs_sessions(
    tx: &Transaction,
    dir: &Path,
    states: &HashMap<String, SourceState>,
    seen: &mut HashSet<String>,
) -> Result<usize, String> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Ok(0);
    };
    let deleted = dir.join(".deleted-sessions");
    let mut changed = 0;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(id) = name.strip_suffix(".meta.json") else {
            continue;
        };
        // Files written around a delete, until the sessions' list removes them (sessions.rs).
        if deleted.join(id).exists() {
            continue;
        }
        let session_topic = format!("session:nyxs:{id}");
        let meta_source = format!("nyxs-meta:{id}");
        seen.insert(meta_source.clone());
        let Ok(file_meta) = entry.metadata() else {
            continue;
        };
        let mut title = title_of(tx, &session_topic);
        let mut state = states.get(&meta_source).cloned().unwrap_or_default();
        let stamp = stamp_of(&file_meta);
        if state.stamp != stamp {
            changed += 1;
            drop_source(tx, &meta_source)?;
            let Ok(raw) = fs::read(entry.path()) else {
                continue;
            };
            let Ok(v) = serde_json::from_slice::<Value>(&raw) else {
                continue;
            };
            title = v["title"].as_str().unwrap_or("").trim().to_string();
            let goal = match &v["goal"] {
                Value::String(s) => s.clone(),
                g => g["text"].as_str().unwrap_or("").to_string(),
            };
            let mut body = Vec::new();
            for (label, text) in [
                ("Goal", goal.as_str()),
                ("Summary", v["summary"].as_str().unwrap_or("")),
                ("Status", v["wrapUp"]["line"].as_str().unwrap_or("")),
            ] {
                if !text.trim().is_empty() {
                    body.push(format!("{label}: {}", text.trim()));
                }
            }
            put(
                tx,
                &meta_source,
                Note {
                    topic: session_topic.clone(),
                    kind: "session",
                    title: title.clone(),
                    at: v["updatedAt"]
                        .as_i64()
                        .unwrap_or_else(|| mtime_ms(&file_meta)),
                    session: id.to_string(),
                    body: body.join("\n"),
                },
            )?;
            state.stamp = stamp;
            save_state(tx, &meta_source, &state)?;
        }

        let source = format!("nyxs:{id}");
        seen.insert(source.clone());
        let mut state = states.get(&source).cloned().unwrap_or_default();
        let transcript = dir.join(format!("{id}.jsonl"));
        let read = read_session(tx, &source, &transcript, id, &title, &mut state)?;
        changed += usize::from(read);
    }
    Ok(changed)
}

/// Milliseconds since 1970 of an RFC 3339 time in UTC (`2026-12-05T03:10:47.123Z`), as Claude
/// Code writes them; 0 for anything else.
fn rfc3339_ms(s: &str) -> i64 {
    let n = |a: usize, b: usize| s.get(a..b).and_then(|x| x.parse::<i64>().ok());
    let (Some(y), Some(mo), Some(d), Some(h), Some(mi), Some(sec)) =
        (n(0, 4), n(5, 7), n(8, 10), n(11, 13), n(14, 16), n(17, 19))
    else {
        return 0;
    };
    let ms = s
        .get(19..)
        .and_then(|rest| rest.strip_prefix('.'))
        .map(|f| {
            f.chars()
                .take_while(char::is_ascii_digit)
                .collect::<String>()
        })
        .and_then(|f| {
            format!("{f:0<3}")
                .get(..3)
                .and_then(|x| x.parse::<i64>().ok())
        })
        .unwrap_or(0);
    // Days from 1970-01-01 to the date (Howard Hinnant's days_from_civil).
    let y = if mo <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * ((mo + 9) % 12) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    ((days * 24 + h) * 60 + mi) * 60_000 + sec * 1000 + ms
}

/// A JSON string field's value read straight from the line, without parsing it all.
fn field<'a>(line: &'a str, name: &str) -> Option<&'a str> {
    let key = format!("\"{name}\":\"");
    let start = line.find(&key)? + key.len();
    let end = line[start..].find('"')? + start;
    Some(&line[start..end])
}

/// A Claude Code transcript's line as a note. Its compaction summaries always count; its
/// messages only for a session run in a terminal ("cli"): one Nyxs ran is in Nyxs' own copy.
fn cli_note(line: &str, at: u64, id: &str, st: &mut SourceState) -> Option<Note> {
    if st.entry.is_empty() {
        if let Some(entry) = field(line, "entrypoint") {
            st.entry = entry.to_string();
        }
    }
    let user = line.contains("\"type\":\"user\"");
    if !user && !line.contains("\"type\":\"assistant\"") {
        return None;
    }
    let summary = line.contains("\"isCompactSummary\":true");
    let terminal = st.entry == "cli";
    // A session's first prompt names it: worth parsing that line even when the rest isn't.
    let wants_title = st.title.is_empty() && user;
    if !summary && !terminal && !wants_title {
        return None;
    }
    // Tool results are most of a transcript's bytes and none of its words worth finding.
    if !summary && line.contains("\"type\":\"tool_result\"") {
        return None;
    }
    let v: Value = serde_json::from_str(line).ok()?;
    if v["isSidechain"].as_bool() == Some(true) {
        return None;
    }
    let time = v["timestamp"].as_str().map_or(0, rfc3339_ms);
    let uuid = v["uuid"]
        .as_str()
        .map_or_else(|| at.to_string(), str::to_string);
    let content = &v["message"]["content"];
    let text = match content {
        Value::String(s) => s.clone(),
        Value::Array(blocks) => blocks
            .iter()
            .filter(|b| b["type"] == "text")
            .filter_map(|b| b["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    };
    if summary {
        return Some(Note {
            topic: format!("summary:cli:{id}:{uuid}"),
            kind: "summary",
            title: st.title.clone(),
            at: time,
            session: id.to_string(),
            body: crate::cli_sessions::clean_user_text(&text),
        });
    }
    if v["isMeta"].as_bool() == Some(true) {
        return None;
    }
    let text = if user {
        crate::cli_sessions::clean_user_text(&text)
    } else {
        text.trim().to_string()
    };
    if text.is_empty() {
        return None;
    }
    if wants_title {
        st.title = cut(text.lines().next().unwrap_or(""), 80);
    }
    if !terminal {
        return None;
    }
    Some(Note {
        topic: format!("msg:cli:{id}:{uuid}"),
        kind: "message",
        title: st.title.clone(),
        at: time,
        session: id.to_string(),
        body: format!("{}: {text}", if user { "User" } else { "Agent" }),
    })
}

/// Claude Code's transcripts of the project (`~/.claude/projects/<project>/<id>.jsonl`).
fn cli_sessions(
    tx: &Transaction,
    dir: &Path,
    states: &HashMap<String, SourceState>,
    seen: &mut HashSet<String>,
) -> Result<usize, String> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Ok(0);
    };
    let mut changed = 0;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(id) = name.strip_suffix(".jsonl") else {
            continue;
        };
        let source = format!("cli:{id}");
        seen.insert(source.clone());
        let mut state = states.get(&source).cloned().unwrap_or_default();
        let read = read_new_lines(tx, &source, &entry.path(), &mut state, |line, at, st| {
            cli_note(line, at, id, st)
        })?;
        changed += usize::from(read);
    }
    Ok(changed)
}

/// A memory file's title (its description, else its name, with its type) and text, without the
/// frontmatter.
fn memory_note(stem: &str, text: &str) -> (String, String) {
    let (fields, body) = crate::agent::memories::frontmatter(text);
    let name = fields
        .get("description")
        .or_else(|| fields.get("name"))
        .cloned()
        .unwrap_or_else(|| stem.to_string());
    let title = match fields.get("type") {
        Some(t) => format!("[{t}] {name}"),
        None => name,
    };
    (title, body.trim().to_string())
}

/// The memories Claude Code keeps for the project, one note each.
fn memories(
    tx: &Transaction,
    dir: &Path,
    states: &HashMap<String, SourceState>,
    seen: &mut HashSet<String>,
) -> Result<usize, String> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Ok(0);
    };
    let mut changed = 0;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(stem) = name.strip_suffix(".md") else {
            continue;
        };
        // The index only lists the others.
        if name.eq_ignore_ascii_case("MEMORY.md") {
            continue;
        }
        let source = format!("memory:{name}");
        seen.insert(source.clone());
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let stamp = stamp_of(&meta);
        if states.get(&source).is_some_and(|s| s.stamp == stamp) {
            continue;
        }
        changed += 1;
        drop_source(tx, &source)?;
        let Ok(text) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let (title, body) = memory_note(stem, &text);
        put(
            tx,
            &source,
            Note {
                topic: format!("memory:{name}"),
                kind: "memory",
                title,
                at: mtime_ms(&meta),
                session: String::new(),
                body,
            },
        )?;
        save_state(
            tx,
            &source,
            &SourceState {
                stamp,
                ..Default::default()
            },
        )?;
    }
    Ok(changed)
}

fn git(workspace: &str, args: &[&str]) -> Option<String> {
    let mut cmd = Command::new("git");
    // Reading the log of the folder the user opened: git's ownership check would refuse a
    // repository created by another user (a clone made as admin, a mounted drive).
    cmd.arg("-c")
        .arg(format!("safe.directory={}", workspace.replace('\\', "/")))
        .arg("-C")
        .arg(workspace)
        .args(args)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    crate::agent::hide_console(&mut cmd);
    let out = cmd.output().ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).to_string())
}

/// The project's last commits, one note each, read again whenever HEAD moves.
fn commits(
    tx: &Transaction,
    workspace: &str,
    states: &HashMap<String, SourceState>,
    seen: &mut HashSet<String>,
) -> Result<usize, String> {
    if !Path::new(workspace).join(".git").exists() {
        return Ok(0);
    }
    let Some(head) = git(workspace, &["rev-parse", "HEAD"]).map(|h| h.trim().to_string()) else {
        return Ok(0);
    };
    let source = "git";
    seen.insert(source.to_string());
    if states.get(source).is_some_and(|s| s.stamp == head) {
        return Ok(0);
    }
    let Some(log) = git(
        workspace,
        &[
            "log",
            &format!("-n{MAX_COMMITS}"),
            "--format=%H%x1f%ct%x1f%s%x1f%b%x1e",
        ],
    ) else {
        return Ok(0);
    };
    drop_source(tx, source)?;
    for record in log.split('\u{1e}') {
        let mut f = record.trim_start_matches('\n').splitn(4, '\u{1f}');
        let (Some(hash), Some(time), Some(subject)) = (f.next(), f.next(), f.next()) else {
            continue;
        };
        if hash.len() < 7 {
            continue;
        }
        let body = f.next().unwrap_or("").trim();
        // A message written through some Windows shells starts with a byte order mark.
        let subject = subject.trim_start_matches('\u{feff}').trim();
        put(
            tx,
            source,
            Note {
                topic: format!("commit:{hash}"),
                kind: "commit",
                title: subject.to_string(),
                at: time.trim().parse::<i64>().unwrap_or(0) * 1000,
                session: hash[..10.min(hash.len())].to_string(),
                body: if body.is_empty() {
                    subject.to_string()
                } else {
                    format!("{subject}\n\n{body}")
                },
            },
        )?;
    }
    save_state(
        tx,
        source,
        &SourceState {
            stamp: head,
            ..Default::default()
        },
    )?;
    Ok(1)
}

static LAST_SYNC: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();

fn last_sync() -> std::sync::MutexGuard<'static, HashMap<String, Instant>> {
    LAST_SYNC
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct HistoryStats {
    pub notes: usize,
    /// Sources read again by this sync.
    pub changed: usize,
}

fn sync_from(workspace: &str, from: &Sources) -> Result<HistoryStats, String> {
    // Two syncs at once would each add the same new lines.
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    let _guard = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let mut conn = code_search::open(workspace)?;
    let before = states(&conn)?;
    let tx = conn.transaction().map_err(sql)?;
    let mut seen = HashSet::new();
    let mut changed = 0;
    if let Some(dir) = &from.nyxs_sessions {
        changed += nyxs_sessions(&tx, dir, &before, &mut seen)?;
    }
    if let Some(dir) = &from.cli_sessions {
        changed += cli_sessions(&tx, dir, &before, &mut seen)?;
    }
    if let Some(dir) = &from.memory {
        changed += memories(&tx, dir, &before, &mut seen)?;
    }
    changed += commits(&tx, workspace, &before, &mut seen)?;
    for gone in before.keys().filter(|s| !seen.contains(*s)) {
        changed += 1;
        drop_source(&tx, gone)?;
    }
    tx.commit().map_err(sql)?;
    let notes: i64 = conn
        .query_row("SELECT count(*) FROM notes", [], |r| r.get(0))
        .map_err(sql)?;
    last_sync().insert(workspace.to_string(), Instant::now());
    Ok(HistoryStats {
        notes: notes as usize,
        changed,
    })
}

/// Brings the project's history up to date. A remote project's sessions, memory and commits are
/// on its machine: it has none here.
pub(crate) fn sync(workspace: &str) -> Result<HistoryStats, String> {
    if crate::remote::is_remote(workspace) {
        return Ok(HistoryStats::default());
    }
    sync_from(workspace, &Sources::of(workspace))
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct HistoryHit {
    pub kind: String,
    /// The session's title, a memory's description or a commit's subject.
    pub title: String,
    /// Milliseconds since 1970.
    pub at: i64,
    /// The session's id, or a commit's short hash.
    pub session: String,
    /// The words around the match.
    pub snippet: String,
    /// 1 for the best hit, lower further down.
    pub score: f32,
}

/// The best `k` hits of a project, best first, with the score of the ranking itself.
fn search_in(
    conn: &Connection,
    query: &str,
    k: usize,
    kind: Option<&str>,
    now_ms: i64,
) -> Result<Vec<HistoryHit>, String> {
    let Some(q) = code_search::match_query(query) else {
        return Ok(Vec::new());
    };
    // The title (a session's, a memory's description) weighs more than the text.
    let mut stmt = conn
        .prepare(
            "SELECT n.kind, n.title, n.at, n.session, n.topic,
                    snippet(notes_text, 1, '', '', '…', 48),
                    bm25(notes_text, 2.0, 1.0, 0.6) AS rank
             FROM notes_text JOIN notes n ON n.id = notes_text.rowid
             WHERE notes_text MATCH ?1 AND (?2 IS NULL OR n.kind = ?2)
             ORDER BY rank LIMIT ?3",
        )
        .map_err(sql)?;
    let rows = stmt
        .query_map(params![q, kind, CANDIDATES], |r| {
            Ok((
                HistoryHit {
                    kind: r.get(0)?,
                    title: r.get(1)?,
                    at: r.get(2)?,
                    session: r.get(3)?,
                    snippet: r.get(5)?,
                    score: -(r.get::<_, f64>(6)? as f32),
                },
                r.get::<_, String>(4)?,
            ))
        })
        .map_err(sql)?;
    let mut hits: Vec<(HistoryHit, String)> = rows.collect::<Result<_, _>>().map_err(sql)?;
    for (h, _) in hits.iter_mut() {
        let age_days = ((now_ms - h.at).max(0) as f64) / 86_400_000.0;
        h.score *= 1.0 + 0.5 * (-age_days / RECENCY_DAYS).exp() as f32;
    }
    hits.sort_by(|a, b| b.0.score.total_cmp(&a.0.score));
    let mut per_session: HashMap<String, usize> = HashMap::new();
    let mut out: Vec<HistoryHit> = Vec::new();
    for (h, topic) in hits {
        let key = if h.session.is_empty() || h.kind == "commit" {
            topic
        } else {
            h.session.clone()
        };
        let n = per_session.entry(key).or_default();
        if *n == PER_SESSION {
            continue;
        }
        *n += 1;
        out.push(h);
        if out.len() == k {
            break;
        }
    }
    Ok(out)
}

/// Scores from 1 for the best hit down, whatever the ranking's own scale.
fn scale_scores<'a>(hits: impl Iterator<Item = &'a mut HistoryHit>) {
    let mut best = None;
    for h in hits {
        let best = *best.get_or_insert(h.score);
        if best > 0.0 {
            h.score /= best;
        }
    }
}

/// Searches the project's history by its words: past sessions, their summaries, memories and
/// commits, recent ones first among equals. `kind` keeps it to one of `KINDS`.
#[tauri::command(async)]
pub fn rag_history_search(
    workspace: String,
    query: String,
    top_k: Option<usize>,
    kind: Option<String>,
) -> Result<Vec<HistoryHit>, String> {
    let k = top_k.unwrap_or(8).clamp(1, 50);
    let kind = known_kind(kind)?;
    if is_stale(&workspace) {
        sync(&workspace)?;
    }
    let mut hits = search_in(
        &code_search::open(&workspace)?,
        &query,
        k,
        kind.as_deref(),
        now_ms(),
    )?;
    scale_scores(hits.iter_mut());
    Ok(hits)
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

fn is_stale(workspace: &str) -> bool {
    last_sync()
        .get(workspace)
        .is_none_or(|t| t.elapsed() > FRESH_FOR)
}

fn known_kind(kind: Option<String>) -> Result<Option<String>, String> {
    let kind = kind.filter(|k| !k.is_empty());
    match &kind {
        Some(k) if !KINDS.contains(&k.as_str()) => Err(format!(
            "Unknown kind {k:?}: use one of {}",
            KINDS.join(", ")
        )),
        _ => Ok(kind),
    }
}

/// A hit in one of several projects.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ProjectHit {
    pub workspace: String,
    #[serde(flatten)]
    pub hit: HistoryHit,
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProjectsHits {
    pub hits: Vec<ProjectHit>,
    /// Projects left out: on another machine, unreadable, or never read yet when time ran out.
    pub skipped: Vec<String>,
}

/// Searches the history of several projects at once, each in its own index. A project's first
/// search reads all its sessions, so past `ALL_BUDGET` the rest are searched as last read.
#[tauri::command(async)]
pub fn rag_history_search_all(
    workspaces: Vec<String>,
    query: String,
    top_k: Option<usize>,
    kind: Option<String>,
) -> Result<ProjectsHits, String> {
    let k = top_k.unwrap_or(8).clamp(1, 50);
    let kind = known_kind(kind)?;
    let start = Instant::now();
    let mut out = ProjectsHits::default();
    for workspace in workspaces {
        if crate::remote::is_remote(&workspace) || !Path::new(&workspace).is_dir() {
            out.skipped.push(workspace);
            continue;
        }
        let found = (|| {
            let in_time = start.elapsed() < ALL_BUDGET;
            if in_time && is_stale(&workspace) {
                sync(&workspace)?;
            }
            let conn = code_search::open(&workspace)?;
            if !in_time && states(&conn)?.is_empty() {
                return Err("not read yet".to_string());
            }
            search_in(&conn, &query, k, kind.as_deref(), now_ms())
        })();
        match found {
            Ok(hits) => out.hits.extend(hits.into_iter().map(|hit| ProjectHit {
                workspace: workspace.clone(),
                hit,
            })),
            Err(e) => {
                log::warn!("[history] {workspace}: {e}");
                out.skipped.push(workspace);
            }
        }
    }
    out.hits.sort_by(|a, b| b.hit.score.total_cmp(&a.hit.score));
    out.hits.truncate(k);
    scale_scores(out.hits.iter_mut().map(|h| &mut h.hit));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A project with its sessions, transcripts and memory in folders of its own.
    struct Fixture {
        ws: PathBuf,
        root: PathBuf,
    }

    impl Fixture {
        fn new(name: &str) -> Self {
            std::env::set_var(
                "NYXS_PROJECTS_ROOT",
                std::env::temp_dir().join("nyxs-test-projects"),
            );
            let root =
                std::env::temp_dir().join(format!("nyxs-history-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&root);
            let ws = root.join("ws");
            for d in ["ws", "nyxs", "cli", "memory"] {
                fs::create_dir_all(root.join(d)).unwrap();
            }
            let f = Fixture { ws, root };
            let _ = fs::remove_dir_all(crate::rag::rag_dir(&f.s()));
            f
        }

        fn s(&self) -> String {
            self.ws.to_string_lossy().to_string()
        }

        fn sources(&self) -> Sources {
            Sources {
                nyxs_sessions: Some(self.root.join("nyxs")),
                cli_sessions: Some(self.root.join("cli")),
                memory: Some(self.root.join("memory")),
            }
        }

        fn write(&self, rel: &str, text: &str) {
            fs::write(self.root.join(rel), text).unwrap();
        }

        fn append(&self, rel: &str, text: &str) {
            use std::io::Write;
            let mut f = fs::OpenOptions::new()
                .append(true)
                .open(self.root.join(rel))
                .unwrap();
            f.write_all(text.as_bytes()).unwrap();
        }

        fn sync(&self) -> HistoryStats {
            sync_from(&self.s(), &self.sources()).unwrap()
        }

        fn search(&self, query: &str, kind: Option<&str>) -> Vec<HistoryHit> {
            self.sync();
            let conn = code_search::open(&self.s()).unwrap();
            search_in(&conn, query, 8, kind, 1_800_000_000_000).unwrap()
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(crate::rag::rag_dir(&self.s()));
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    fn nyxs_line(id: &str, role: &str, content: &str, at: i64) -> String {
        serde_json::json!({ "id": id, "role": role, "content": content, "createdAt": at })
            .to_string()
            + "\n"
    }

    #[test]
    fn finds_nyxs_sessions_by_their_messages_and_summary() {
        let f = Fixture::new("nyxs");
        f.write(
            "nyxs/calm-river.meta.json",
            r#"{"title":"Effort per session","summary":"The effort moved from the app to each chat.","wrapUp":{"line":"Fixed, tests pass"},"updatedAt":1700000000000}"#,
        );
        f.write(
            "nyxs/calm-river.jsonl",
            &(nyxs_line("u1", "user", "changing the effort changes it in another session", 1)
                + &nyxs_line(
                    "a1",
                    "assistant",
                    "Found it.⟦TOOL⟧t1⟦SEP⟧Read⟦SEP⟧src/App.tsx⟦/TOOL⟧⟦TOOLEND⟧t1⟦SEP⟧secret output⟦/TOOLEND⟧ changeEffort now saves on the chat.⟦TOOL⟧t2⟦SEP⟧mcp__nyxs-sessions__wrap_up⟦SEP⟧Effort fixed per chat⟦/TOOL⟧",
                    2,
                )),
        );
        // Its words also find the prompt and the summary; the exact name comes first.
        let hits = f.search("changeEffort", None);
        assert_eq!(hits[0].kind, "message");
        assert!(hits[0].snippet.contains("changeEffort now saves"));
        assert_eq!(hits[0].title, "Effort per session");
        assert_eq!(hits[0].session, "calm-river");
        assert!(
            f.search("secret", None).is_empty(),
            "tool output isn't indexed"
        );
        assert_eq!(
            f.search("fixed per chat", None)[0].kind,
            "message",
            "a wrap-up's recap is"
        );

        let summary = f.search("effort moved", Some("session"));
        assert_eq!(summary.len(), 1);
        assert_eq!(summary[0].title, "Effort per session");
    }

    #[test]
    fn reads_only_what_a_transcript_gained() {
        let f = Fixture::new("append");
        f.write("nyxs/s1.meta.json", r#"{"title":"T"}"#);
        f.write("nyxs/s1.jsonl", &nyxs_line("u1", "user", "alpha words", 1));
        assert_eq!(f.search("alpha", None).len(), 1);
        // A line still being written waits for its newline.
        f.append(
            "nyxs/s1.jsonl",
            r#"{"id":"u2","role":"user","content":"beta"#,
        );
        assert!(f.search("beta", None).is_empty());
        f.append("nyxs/s1.jsonl", "\"}\n");
        assert_eq!(f.search("beta", None).len(), 1);
        assert_eq!(
            f.search("alpha", None).len(),
            1,
            "the old lines aren't added twice"
        );
        // Rewritten shorter: read again from the start.
        f.write("nyxs/s1.jsonl", &nyxs_line("u9", "user", "gamma", 1));
        assert!(f.search("alpha", None).is_empty());
        assert_eq!(f.search("gamma", None).len(), 1);
        // A deleted session leaves.
        fs::remove_file(f.root.join("nyxs/s1.meta.json")).unwrap();
        assert!(f.search("gamma", None).is_empty());
    }

    impl Fixture {
        /// Every note of the sessions' messages: its row, topic and text.
        fn messages(&self) -> Vec<(i64, String, String)> {
            let conn = code_search::open(&self.s()).unwrap();
            let mut stmt = conn
                .prepare("SELECT id, topic, body FROM notes WHERE kind = 'message' ORDER BY topic")
                .unwrap();
            let rows = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .unwrap();
            rows.collect::<Result<_, _>>().unwrap()
        }

        fn bodies(&self) -> Vec<String> {
            self.sync();
            self.messages().into_iter().map(|(_, _, b)| b).collect()
        }
    }

    #[test]
    fn a_reply_indexed_halfway_is_found_whole_once_it_ends() {
        let f = Fixture::new("halfway");
        f.write("nyxs/s1.meta.json", r#"{"title":"T"}"#);
        let asked = nyxs_line("m1", "user", "alpha question", 1);
        let reply = |text: &str| asked.clone() + &nyxs_line("m2", "assistant", text, 2);
        f.write("nyxs/s1.jsonl", &reply(""));
        assert_eq!(f.bodies(), ["User: alpha question"]);
        f.write("nyxs/s1.jsonl", &reply("The walrus"));
        assert_eq!(f.bodies(), ["User: alpha question", "Agent: The walrus"]);
        f.write("nyxs/s1.jsonl", &reply("The walrus needs a zebra lock."));
        assert_eq!(
            f.bodies(),
            [
                "User: alpha question",
                "Agent: The walrus needs a zebra lock."
            ]
        );
        assert_eq!(f.search("zebra", None).len(), 1);
        // And the next message, after a reply that grew.
        f.append("nyxs/s1.jsonl", &nyxs_line("m3", "user", "thanks", 3));
        assert_eq!(f.bodies().len(), 3);
    }

    #[test]
    fn a_message_that_changes_in_place_replaces_its_note_and_no_other() {
        let f = Fixture::new("in-place");
        f.write("nyxs/s1.meta.json", r#"{"title":"T"}"#);
        let with = |middle: &str| {
            nyxs_line("m1", "user", "alpha", 1)
                + &nyxs_line("m2", "user", middle, 2)
                + &nyxs_line("m3", "user", "omega", 3)
        };
        f.write("nyxs/s1.jsonl", &with("walrus"));
        assert_eq!(f.sync().changed, 2);
        let before = f.messages();
        // The same size, another text.
        std::thread::sleep(Duration::from_millis(20));
        f.write("nyxs/s1.jsonl", &with("badger"));
        assert_eq!(f.bodies(), ["User: alpha", "User: badger", "User: omega"]);
        assert!(f.search("walrus", None).is_empty());
        let after = f.messages();
        assert_eq!((&before[0], &before[2]), (&after[0], &after[2]));
        // Nothing new: nothing read.
        assert_eq!(f.sync().changed, 0);
        assert_eq!(f.messages(), after);
    }

    #[test]
    fn a_transcript_that_shrinks_keeps_only_what_is_left_in_it() {
        let f = Fixture::new("shrinks");
        f.write("nyxs/s1.meta.json", r#"{"title":"T"}"#);
        let first = nyxs_line("m1", "user", "alpha", 1);
        f.write(
            "nyxs/s1.jsonl",
            &(first.clone() + &nyxs_line("m2", "assistant", "walrus", 2)),
        );
        assert_eq!(f.bodies().len(), 2);
        // A rewind.
        f.write("nyxs/s1.jsonl", &first);
        assert_eq!(f.bodies(), ["User: alpha"]);
        // One that goes on from there, longer by now than what was read before it.
        f.write(
            "nyxs/s1.jsonl",
            &(first.clone()
                + &nyxs_line("m3", "assistant", "badger", 3)
                + &nyxs_line("m4", "user", "omega", 4)),
        );
        assert_eq!(f.bodies(), ["User: alpha", "Agent: badger", "User: omega"]);
        // And one rewound and gone on from between two syncs, so it never looked shorter.
        let long = "a longer reply ".repeat(20);
        f.write(
            "nyxs/s1.jsonl",
            &(first + &nyxs_line("m5", "assistant", &long, 5)),
        );
        assert_eq!(
            f.bodies(),
            ["User: alpha", &format!("Agent: {}", long.trim())]
        );
    }

    #[test]
    fn a_deleted_session_never_comes_back_to_the_history() {
        let f = Fixture::new("deleted");
        f.write("nyxs/s1.meta.json", r#"{"title":"Walrus"}"#);
        f.write("nyxs/s1.jsonl", &nyxs_line("m1", "user", "walrus", 1));
        assert_eq!(f.search("walrus", None).len(), 2);
        fs::create_dir_all(f.root.join("nyxs/.deleted-sessions")).unwrap();
        fs::write(f.root.join("nyxs/.deleted-sessions/s1"), "").unwrap();
        fs::remove_file(f.root.join("nyxs/s1.meta.json")).unwrap();
        fs::remove_file(f.root.join("nyxs/s1.jsonl")).unwrap();
        assert!(f.search("walrus", None).is_empty());
        // Files written around the delete, which the sessions' list removes later.
        f.write("nyxs/s1.meta.json", r#"{"title":"Walrus"}"#);
        f.write("nyxs/s1.jsonl", &nyxs_line("m1", "user", "walrus", 1));
        assert!(f.search("walrus", None).is_empty());
        // The user takes the delete back.
        fs::remove_file(f.root.join("nyxs/.deleted-sessions/s1")).unwrap();
        assert_eq!(f.search("walrus", None).len(), 2);
    }

    #[test]
    fn a_message_saved_twice_counts_as_its_last_line_says() {
        let f = Fixture::new("twice");
        f.write("nyxs/s1.meta.json", r#"{"title":"T"}"#);
        let twice = |first: &str, last: &str| {
            nyxs_line("m1", "assistant", first, 1) + &nyxs_line("m1", "assistant", last, 1)
        };
        for (first, last) in [("a", "b"), ("c", "b"), ("c", "d"), ("d", "c")] {
            f.write("nyxs/s1.jsonl", &twice(first, last));
            f.append(
                "nyxs/s1.jsonl",
                &format!("{{\"role\":\"{first}{last}\"}}\n"),
            );
            assert_eq!(f.bodies(), [format!("Agent: {last}")]);
        }
    }

    #[test]
    fn an_index_made_before_lines_were_compared_mends_itself_once() {
        let f = Fixture::new("mends");
        f.write("nyxs/s1.meta.json", r#"{"title":"T"}"#);
        f.write(
            "nyxs/s1.jsonl",
            &(nyxs_line("m1", "user", "alpha", 1)
                + &nyxs_line("m2", "assistant", "The walrus needs a lock", 2)
                + &nyxs_line("m3", "user", "omega", 3)),
        );
        f.sync();
        // As 0.9.0 left it: a reply cut, a message missing, the transcript read to its end.
        {
            let conn = code_search::open(&f.s()).unwrap();
            conn.execute_batch(
                "UPDATE notes SET body = 'Agent: The wal' WHERE topic = 'msg:nyxs:s1:m2';
                 DELETE FROM notes_text WHERE rowid IN (SELECT id FROM notes WHERE topic = 'msg:nyxs:s1:m3');
                 DELETE FROM notes WHERE topic = 'msg:nyxs:s1:m3';
                 UPDATE note_sources SET entry = '' WHERE source = 'nyxs:s1';",
            )
            .unwrap();
        }
        assert_eq!(
            f.bodies(),
            [
                "User: alpha",
                "Agent: The walrus needs a lock",
                "User: omega"
            ]
        );
        assert_eq!(f.sync().changed, 0);
    }

    fn cli_line(
        kind: &str,
        entry: &str,
        content: serde_json::Value,
        extra: serde_json::Value,
    ) -> String {
        let mut v = serde_json::json!({
            "type": kind, "entrypoint": entry, "uuid": format!("{kind}-{}", content.to_string().len()),
            "timestamp": "2026-12-05T03:10:47.123Z", "message": { "role": kind, "content": content },
        });
        for (k, x) in extra.as_object().unwrap() {
            v[k] = x.clone();
        }
        v.to_string() + "\n"
    }

    #[test]
    fn takes_claude_codes_summaries_and_its_terminal_sessions() {
        let f = Fixture::new("cli");
        let none = serde_json::json!({});
        // Run by Nyxs: its messages are in Nyxs' own copy, only the summary is new.
        f.write(
            "cli/sdk-run.jsonl",
            &(cli_line(
                "user",
                "sdk-ts",
                serde_json::json!("Rebuild the projects page"),
                none.clone(),
            ) + &cli_line(
                "assistant",
                "sdk-ts",
                serde_json::json!([{ "type": "text", "text": "zebra reply" }]),
                none.clone(),
            ) + &cli_line(
                "user",
                "sdk-ts",
                serde_json::json!("Summary: the import cycle at FULL_CONTEXT_FIELD was broken"),
                serde_json::json!({ "isCompactSummary": true }),
            )),
        );
        // Run in a terminal: its messages count.
        f.write(
            "cli/term.jsonl",
            &(cli_line(
                "user",
                "cli",
                serde_json::json!("why does the walrus fail"),
                none.clone(),
            ) + &cli_line(
                "user",
                "cli",
                serde_json::json!([{ "type": "tool_result", "content": "walrus tool output" }]),
                none.clone(),
            ) + &cli_line(
                "assistant",
                "cli",
                serde_json::json!([{ "type": "text", "text": "The walrus needs a lock." }]),
                none.clone(),
            )),
        );
        let hits = f.search("FULL_CONTEXT_FIELD", None);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].kind, "summary");
        assert_eq!(hits[0].title, "Rebuild the projects page");
        assert_eq!(hits[0].at, 1_796_440_247_123);
        assert!(f.search("zebra", None).is_empty());
        let walrus = f.search("walrus", None);
        assert_eq!(
            walrus.len(),
            2,
            "the prompt and the reply, not the tool result"
        );
        assert!(walrus.iter().all(|h| h.title == "why does the walrus fail"));
    }

    #[test]
    fn keeps_memories_by_their_name_and_type() {
        let f = Fixture::new("memory");
        f.write(
            "memory/MEMORY.md",
            "- [Spanish](respond.md) — index line about zebras\n",
        );
        f.write(
            "memory/respond.md",
            "---\nname: respond-in-spanish\ndescription: Answer in Spanish\nmetadata:\n  type: feedback\n---\n\nThe user reads Spanish only.\n",
        );
        let hits = f.search("Spanish", Some("memory"));
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].title, "[feedback] Answer in Spanish");
        assert!(hits[0].snippet.contains("reads Spanish"));
        assert!(
            f.search("zebras", None).is_empty(),
            "the index isn't a memory"
        );

        f.write(
            "memory/respond.md",
            "---\ndescription: Answer in Catalan\n---\nCatalan.\n",
        );
        assert!(
            f.search("Spanish", None).is_empty(),
            "an edited memory replaces itself"
        );
        assert_eq!(f.search("Catalan", None).len(), 1);
    }

    #[test]
    fn reads_the_projects_commits() {
        let f = Fixture::new("git");
        let run = |args: &[&str]| {
            let ok = Command::new("git")
                .args([
                    "-c",
                    "user.name=t",
                    "-c",
                    "user.email=t@t",
                    "-c",
                    "commit.gpgsign=false",
                ])
                .args(args)
                .current_dir(&f.ws)
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            assert!(ok, "git {args:?}");
        };
        run(&["init", "-q"]);
        fs::write(f.ws.join("a.txt"), "a").unwrap();
        run(&["add", "."]);
        run(&[
            "commit",
            "-q",
            "-m",
            "Break the import cycle",
            "-m",
            "It froze the app at start.",
        ]);
        let hits = f.search("froze", Some("commit"));
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].title, "Break the import cycle");
        assert_eq!(hits[0].session.len(), 10);
        run(&["commit", "-q", "--allow-empty", "-m", "Second walrus"]);
        assert_eq!(
            f.search("walrus", Some("commit")).len(),
            1,
            "HEAD moved: read again"
        );
        assert_eq!(f.search("froze", None).len(), 1);
    }

    #[test]
    fn recent_and_varied_hits_first() {
        let f = Fixture::new("rank");
        f.write("nyxs/old.meta.json", r#"{"title":"Old"}"#);
        f.write("nyxs/new.meta.json", r#"{"title":"New"}"#);
        f.write(
            "nyxs/old.jsonl",
            &nyxs_line("o", "user", "the lock bug", 1_000),
        );
        let many: String = (0..6)
            .map(|i| nyxs_line(&format!("n{i}"), "user", "the lock bug", 1_799_000_000_000))
            .collect();
        f.write("nyxs/new.jsonl", &many);
        let mut hits = f.search("lock bug", None);
        scale_scores(hits.iter_mut());
        assert_eq!(
            hits.iter().filter(|h| h.session == "new").count(),
            PER_SESSION
        );
        assert_eq!(hits[0].session, "new");
        assert_eq!(hits.last().unwrap().session, "old");
        assert!((hits[0].score - 1.0).abs() < 1e-6);
    }

    #[test]
    fn reads_claude_code_times() {
        assert_eq!(rfc3339_ms("1970-01-01T00:00:00Z"), 0);
        assert_eq!(rfc3339_ms("2026-12-05T03:10:47.123Z"), 1_796_440_247_123);
        assert_eq!(rfc3339_ms("2000-02-29T12:00:00.5Z"), 951_825_600_500);
        assert_eq!(rfc3339_ms("nope"), 0);
    }
}
