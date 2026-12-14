//! The project's keyword index, and the search that mixes it with the semantic one (`rag.rs`).
//!
//! The keyword index is an SQLite FTS5 table of the same chunks `rag.rs` cuts, built on this PC
//! from the files themselves: nothing leaves the machine, so it needs neither the Nyxs service
//! nor the user's consent, and it finds the exact names (`normalizeProject`, `rag_search`) that
//! vectors miss. `code_search` ranks the chunks by each index and fuses both lists by reciprocal
//! rank, so a chunk near the top of both comes first.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use rusqlite::{params, Connection};
use serde::Serialize;

use crate::rag::{self, Chunk, Ranked};

const DB_FILE: &str = "keywords.db";
/// Bumped when the tables change or files are cut another way (`chunker`): an index of another
/// version is rebuilt from scratch.
const SCHEMA_VERSION: i32 = 3;
/// How much each column counts: the text as written, the words inside its identifiers, and the
/// names the chunk defines, so the definition of `normalizeProject` comes before its uses.
const BM25_WEIGHTS: &str = "1.0, 0.6, 4.0";
/// A test's share of the score, unless the query is about tests: tests name everything they
/// cover and would otherwise crowd out the code itself.
const TEST_WEIGHT: f32 = 0.5;
/// A search brings the index up to date first unless the last sync of the project is this
/// recent, so an agent searching several times in a row doesn't walk the project each time.
const FRESH_FOR: Duration = Duration::from_secs(20);
/// How many chunks each index puts forward for the fusion.
const CANDIDATES: usize = 60;
/// Reciprocal rank fusion's constant: the usual 60 keeps the first places from outweighing
/// agreement between the two lists.
const RRF_K: f32 = 60.0;
/// Neighbouring chunks that both match are shown as one passage up to this many lines.
const MAX_MERGED_LINES: usize = 100;

/// Words that say nothing about the code: left out of the keyword query when it has others.
const STOP_WORDS: &[&str] = &[
    "a", "an", "and", "are", "as", "at", "be", "by", "code", "do", "does", "file", "files", "find",
    "for", "from", "how", "in", "is", "it", "of", "on", "or", "that", "the", "this", "to", "use",
    "used", "uses", "what", "when", "where", "which", "why", "with", "al", "como", "cómo", "con",
    "de", "del", "donde", "dónde", "el", "en", "es", "la", "las", "lo", "los", "para", "por",
    "que", "qué", "se", "un", "una", "y",
];

fn sql(e: rusqlite::Error) -> String {
    format!("Keyword index: {e}")
}

fn db_path(workspace: &str) -> PathBuf {
    rag::rag_dir(workspace).join(DB_FILE)
}

fn open_db(path: &Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.busy_timeout(Duration::from_secs(10))?;
    let version: i32 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    if version != SCHEMA_VERSION {
        // `notes` and `note_sources` are the project's history (history_index.rs).
        conn.execute_batch(&format!(
            "DROP TABLE IF EXISTS chunks;
             DROP TABLE IF EXISTS pieces;
             DROP TABLE IF EXISTS files;
             DROP TABLE IF EXISTS notes_text;
             DROP TABLE IF EXISTS notes;
             DROP TABLE IF EXISTS note_sources;
             CREATE TABLE files(path TEXT PRIMARY KEY, mtime INTEGER NOT NULL, size INTEGER NOT NULL);
             CREATE TABLE pieces(id INTEGER PRIMARY KEY, path TEXT NOT NULL,
                                 start_line INTEGER NOT NULL, end_line INTEGER NOT NULL);
             CREATE INDEX pieces_path ON pieces(path);
             CREATE VIRTUAL TABLE chunks USING fts5(body, words, defs, tokenize = \"unicode61 tokenchars '_'\");
             CREATE TABLE notes(id INTEGER PRIMARY KEY, topic TEXT NOT NULL UNIQUE, source TEXT NOT NULL,
                                kind TEXT NOT NULL, title TEXT NOT NULL, at INTEGER NOT NULL,
                                session TEXT NOT NULL, body TEXT NOT NULL);
             CREATE INDEX notes_source ON notes(source);
             CREATE VIRTUAL TABLE notes_text USING fts5(title, body, words, tokenize = \"unicode61 tokenchars '_'\");
             CREATE TABLE note_sources(source TEXT PRIMARY KEY, stamp TEXT NOT NULL, offset INTEGER NOT NULL,
                                       entry TEXT NOT NULL, title TEXT NOT NULL);
             PRAGMA user_version = {SCHEMA_VERSION};"
        ))?;
    }
    conn.pragma_update_and_check(None, "journal_mode", "WAL", |_| Ok(()))?;
    Ok(conn)
}

/// The project's keyword index. It is a cache rebuilt from the files, so one that can't be
/// opened (damaged, another version's) is deleted and started again.
pub(crate) fn open(workspace: &str) -> Result<Connection, String> {
    let path = db_path(workspace);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    }
    match open_db(&path) {
        Ok(conn) => Ok(conn),
        Err(e) => {
            log::warn!("[code-search] {}: {e}; rebuilding it", path.display());
            for suffix in ["", "-wal", "-shm"] {
                let _ = fs::remove_file(format!("{}{suffix}", path.display()));
            }
            open_db(&path).map_err(sql)
        }
    }
}

/// An identifier cut into its words: `normalizeProject` → normalize, Project; `rag_search` →
/// rag, search; `HTTPServer2` → HTTP, Server, 2.
fn split_ident(ident: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    for piece in ident.split('_').filter(|p| !p.is_empty()) {
        let chars: Vec<(usize, char)> = piece.char_indices().collect();
        let mut start = 0;
        for i in 1..chars.len() {
            let (at, c) = chars[i];
            let prev = chars[i - 1].1;
            let next = chars.get(i + 1).map(|x| x.1);
            let boundary = (prev.is_lowercase() && c.is_uppercase())
                || (prev.is_uppercase()
                    && c.is_uppercase()
                    && next.is_some_and(char::is_lowercase))
                || (prev.is_ascii_digit() != c.is_ascii_digit());
            if boundary {
                parts.push(&piece[start..at]);
                start = at;
            }
        }
        parts.push(&piece[start..]);
    }
    parts
}

fn identifiers(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| !(c.is_alphanumeric() || c == '_'))
        .filter(|s| !s.is_empty())
}

/// The words inside the identifiers of a chunk, for the `words` column: with them "normalize
/// project" finds `normalizeProject`, which `body` holds as one word.
pub(crate) fn sub_words(text: &str) -> String {
    let mut out = String::new();
    for ident in identifiers(text) {
        let parts = split_ident(ident);
        if parts.len() < 2 {
            continue;
        }
        for p in parts {
            out.push_str(p);
            out.push(' ');
        }
    }
    out
}

/// The words of a file's path, for every chunk of it: "chat store" finds `src/lib/chatStore.ts`.
fn path_words(rel: &str) -> String {
    let mut out = String::new();
    for ident in identifiers(rel) {
        out.push_str(ident);
        out.push(' ');
        let parts = split_ident(ident);
        if parts.len() > 1 {
            for p in parts {
                out.push_str(p);
                out.push(' ');
            }
        }
    }
    out
}

/// The names a chunk defines (`chunker::defined_names`), with their words.
fn definitions(text: &str) -> String {
    let mut out = String::new();
    for name in crate::chunker::defined_names(text) {
        out.push_str(name);
        out.push(' ');
        let parts = split_ident(name);
        if parts.len() > 1 {
            for p in parts {
                out.push_str(p);
                out.push(' ');
            }
        }
    }
    out
}

/// A test file, by the usual names and folders.
fn is_test_path(rel: &str) -> bool {
    let lower = rel.to_lowercase();
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    lower.contains("__tests__/")
        || lower.starts_with("tests/")
        || lower.contains("/tests/")
        || lower.starts_with("test/")
        || lower.contains("/test/")
        || name.contains(".test.")
        || name.contains(".spec.")
        || name.contains("_test.")
        || name.starts_with("test_")
}

/// The FTS5 query for what the agent asked: any of its words, whole identifiers and their parts,
/// each quoted so nothing in it reads as query syntax. None when it has no word at all.
pub(crate) fn match_query(query: &str) -> Option<String> {
    let mut terms: Vec<String> = Vec::new();
    let mut push = |t: String| {
        if !terms.contains(&t) {
            terms.push(t);
        }
    };
    for ident in identifiers(query) {
        push(ident.to_lowercase());
        let parts = split_ident(ident);
        if parts.len() > 1 {
            for p in parts {
                push(p.to_lowercase());
            }
        }
    }
    let telling: Vec<&String> = terms
        .iter()
        .filter(|t| t.chars().count() > 1 && !STOP_WORDS.contains(&t.as_str()))
        .collect();
    let chosen: Vec<&String> = if telling.is_empty() {
        terms.iter().collect()
    } else {
        telling
    };
    if chosen.is_empty() {
        return None;
    }
    Some(
        chosen
            .iter()
            .take(32)
            .map(|t| format!("\"{t}\""))
            .collect::<Vec<_>>()
            .join(" OR "),
    )
}

/// What a sync found of one file.
enum Seen {
    /// As the index already has it.
    Unchanged(String),
    /// New or changed since: its text (None for a binary or non-UTF-8 file, kept with no chunks).
    Changed {
        rel: String,
        mtime: u64,
        size: u64,
        text: Option<String>,
    },
}

fn local_files(
    workspace: &str,
    max_bytes: u64,
    known: &HashMap<String, (u64, u64)>,
) -> Result<Vec<Seen>, String> {
    let root = Path::new(workspace);
    if !root.is_dir() {
        return Err(format!("The workspace doesn't exist: {workspace}"));
    }
    let mut out = Vec::new();
    for entry in crate::walk::project_files(root) {
        let path = entry.path();
        if rag::has_ignored_ext(path) || crate::walk::is_secret_file(path) {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let (mtime, size) = (rag::mtime_nanos(&meta), meta.len());
        if size == 0 || size > max_bytes {
            continue;
        }
        let rel = path
            .strip_prefix(root)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        if known.get(&rel) == Some(&(mtime, size)) {
            out.push(Seen::Unchanged(rel));
            continue;
        }
        let Ok(bytes) = fs::read(path) else {
            continue;
        };
        let text = (!rag::looks_binary(&bytes))
            .then(|| String::from_utf8(bytes).ok())
            .flatten();
        out.push(Seen::Changed {
            rel,
            mtime,
            size,
            text,
        });
    }
    Ok(out)
}

/// A remote project's files, from its helper: the same walk `rag.rs` asks for, which leaves the
/// secrets out and sends only the text of files that changed since `known`.
fn remote_files(
    r: &crate::remote::RemotePath,
    max_bytes: u64,
    known: &HashMap<String, (u64, u64)>,
) -> Result<Vec<Seen>, String> {
    let root = format!("{}/", r.path.trim_end_matches('/'));
    let offered: Vec<serde_json::Value> = known
        .iter()
        .map(|(rel, (mtime, size))| {
            serde_json::json!({ "path": format!("{root}{rel}"), "mtime": mtime, "size": size })
        })
        .collect();
    let files = crate::remote::call_with(
        &r.host,
        "walkText",
        serde_json::json!({ "root": r.path, "maxFile": max_bytes, "known": offered }),
        Some(Duration::from_secs(300)),
    )
    .map_err(String::from)?;
    let mut out = Vec::new();
    for f in files.as_array().map_or(&[][..], |v| v.as_slice()) {
        let Some(path) = f["path"].as_str() else {
            continue;
        };
        let rel = path.strip_prefix(&root).unwrap_or(path).to_string();
        if f["unchanged"].as_bool() == Some(true) {
            if known.contains_key(&rel) {
                out.push(Seen::Unchanged(rel));
            }
            continue;
        }
        let Some(text) = f["text"].as_str() else {
            continue;
        };
        if text.is_empty() || rag::has_ignored_ext(Path::new(path)) {
            continue;
        }
        let binary = rag::looks_binary(text.as_bytes());
        out.push(Seen::Changed {
            rel,
            // A helper that sends no stamps has every file sent again, which only costs time.
            mtime: f["mtime"].as_u64().unwrap_or(0),
            size: f["size"].as_u64().unwrap_or(0),
            text: (!binary).then(|| text.to_string()),
        });
    }
    Ok(out)
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct KeywordStats {
    pub files: usize,
    pub chunks: usize,
    /// Files read again by this sync (new, changed or deleted).
    pub changed: usize,
}

static LAST_SYNC: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();

fn last_sync() -> std::sync::MutexGuard<'static, HashMap<String, Instant>> {
    LAST_SYNC
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// Brings the keyword index up to the project's files: only files whose size or modification
/// time changed are read and cut again, and deleted ones leave.
fn sync(workspace: &str, max_bytes: u64) -> Result<KeywordStats, String> {
    // Two syncs of a project at once would each insert the same new chunks.
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    let _guard = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    let mut conn = open(workspace)?;
    let known: HashMap<String, (u64, u64)> = {
        let mut stmt = conn
            .prepare("SELECT path, mtime, size FROM files")
            .map_err(sql)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    (r.get::<_, i64>(1)? as u64, r.get::<_, i64>(2)? as u64),
                ))
            })
            .map_err(sql)?;
        rows.collect::<Result<_, _>>().map_err(sql)?
    };
    let found = match crate::remote::parse(workspace) {
        Some(r) => remote_files(&r, max_bytes, &known)?,
        None => local_files(workspace, max_bytes, &known)?,
    };

    let tx = conn.transaction().map_err(sql)?;
    let mut seen: HashSet<String> = HashSet::with_capacity(found.len());
    let mut changed = 0;
    {
        let mut drop_chunks = tx
            .prepare("DELETE FROM chunks WHERE rowid IN (SELECT id FROM pieces WHERE path = ?1)")
            .map_err(sql)?;
        let mut drop_pieces = tx
            .prepare("DELETE FROM pieces WHERE path = ?1")
            .map_err(sql)?;
        let mut drop_file = tx
            .prepare("DELETE FROM files WHERE path = ?1")
            .map_err(sql)?;
        let mut add_piece = tx
            .prepare("INSERT INTO pieces(path, start_line, end_line) VALUES (?1, ?2, ?3)")
            .map_err(sql)?;
        let mut add_chunk = tx
            .prepare("INSERT INTO chunks(rowid, body, words, defs) VALUES (?1, ?2, ?3, ?4)")
            .map_err(sql)?;
        let mut add_file = tx
            .prepare("INSERT OR REPLACE INTO files(path, mtime, size) VALUES (?1, ?2, ?3)")
            .map_err(sql)?;
        let mut forget = |rel: &str| -> Result<(), String> {
            drop_chunks.execute([rel]).map_err(sql)?;
            drop_pieces.execute([rel]).map_err(sql)?;
            Ok(())
        };
        for f in found {
            match f {
                Seen::Unchanged(rel) => {
                    seen.insert(rel);
                }
                Seen::Changed {
                    rel,
                    mtime,
                    size,
                    text,
                } => {
                    if !seen.insert(rel.clone()) {
                        continue;
                    }
                    changed += 1;
                    if known.contains_key(&rel) {
                        forget(&rel)?;
                    }
                    let mut chunks: Vec<Chunk> = Vec::new();
                    if let Some(text) = text {
                        rag::chunk_file(&rel, &text, &mut chunks);
                    }
                    let in_path = path_words(&rel);
                    for c in &chunks {
                        add_piece
                            .execute(params![rel, c.start_line as i64, c.end_line as i64])
                            .map_err(sql)?;
                        let id = tx.last_insert_rowid();
                        add_chunk
                            .execute(params![
                                id,
                                c.text,
                                format!("{in_path}{}", sub_words(&c.text)),
                                definitions(&c.text)
                            ])
                            .map_err(sql)?;
                    }
                    add_file
                        .execute(params![rel, mtime as i64, size as i64])
                        .map_err(sql)?;
                }
            }
        }
        for rel in known.keys().filter(|k| !seen.contains(*k)) {
            changed += 1;
            forget(rel)?;
            drop_file.execute([rel]).map_err(sql)?;
        }
    }
    tx.commit().map_err(sql)?;
    let chunks: i64 = conn
        .query_row("SELECT count(*) FROM pieces", [], |r| r.get(0))
        .map_err(sql)?;
    last_sync().insert(workspace.to_string(), Instant::now());
    Ok(KeywordStats {
        files: seen.len(),
        chunks: chunks as usize,
        changed,
    })
}

/// Brings the project's keyword index up to date, and its history (`history_index`), both built
/// on this PC: nothing is sent anywhere. A failure in the history leaves the code index done.
#[tauri::command(async)]
pub fn rag_keywords_sync(
    workspace: String,
    max_file_bytes: Option<u64>,
) -> Result<KeywordStats, String> {
    let stats = sync(
        &workspace,
        max_file_bytes.unwrap_or(rag::DEFAULT_MAX_FILE_BYTES),
    )?;
    if let Err(e) = crate::history_index::sync(&workspace) {
        log::warn!("[history] {e}");
    }
    Ok(stats)
}

/// Which paths a search may return: everything, a folder or file (`src/lib`), or a glob
/// (`*.tsx`, `src/**/*.rs`). Letter case counts only off Windows.
struct PathFilter {
    prefix: Option<String>,
    glob: Option<globset::GlobMatcher>,
}

impl PathFilter {
    fn new(path: Option<&str>) -> Result<Self, String> {
        let p = path
            .map(|p| p.trim().replace('\\', "/"))
            .map(|p| p.trim_start_matches("./").trim_end_matches('/').to_string())
            .filter(|p| !p.is_empty() && p != ".");
        let Some(p) = p else {
            return Ok(PathFilter {
                prefix: None,
                glob: None,
            });
        };
        if p.contains(['*', '?', '[', '{']) {
            let glob = globset::GlobBuilder::new(&p)
                .case_insensitive(cfg!(windows))
                .build()
                .map_err(|e| format!("Invalid path pattern {p:?}: {e}"))?;
            return Ok(PathFilter {
                prefix: None,
                glob: Some(glob.compile_matcher()),
            });
        }
        Ok(PathFilter {
            prefix: Some(if cfg!(windows) { p.to_lowercase() } else { p }),
            glob: None,
        })
    }

    fn keeps(&self, rel: &str) -> bool {
        if let Some(g) = &self.glob {
            return g.is_match(rel);
        }
        let Some(prefix) = &self.prefix else {
            return true;
        };
        let rel = if cfg!(windows) {
            rel.to_lowercase()
        } else {
            rel.to_string()
        };
        rel == *prefix || rel.starts_with(&format!("{prefix}/"))
    }
}

/// The `n` chunks that best match the query's words, best first.
fn keyword_ranked(
    conn: &Connection,
    query: &str,
    n: usize,
    filter: &PathFilter,
) -> Result<Vec<Ranked>, String> {
    let Some(q) = match_query(query) else {
        return Ok(Vec::new());
    };
    let mut stmt = conn
        .prepare(&format!(
            "SELECT p.path, p.start_line, p.end_line, bm25(chunks, {BM25_WEIGHTS}) AS rank
             FROM chunks JOIN pieces p ON p.id = chunks.rowid
             WHERE chunks MATCH ?1 ORDER BY rank LIMIT ?2"
        ))
        .map_err(sql)?;
    // With a path filter, more rows are read so enough of them are left after it.
    let limit = if filter.prefix.is_some() || filter.glob.is_some() {
        2000
    } else {
        n
    };
    let rows = stmt
        .query_map(params![q, limit as i64], |r| {
            Ok(Ranked {
                path: r.get(0)?,
                start_line: r.get::<_, i64>(1)? as usize,
                end_line: r.get::<_, i64>(2)? as usize,
                score: -(r.get::<_, f64>(3)? as f32),
            })
        })
        .map_err(sql)?;
    let mut out = Vec::new();
    for row in rows {
        let r = row.map_err(sql)?;
        if filter.keeps(&r.path) {
            out.push(r);
            if out.len() == n {
                break;
            }
        }
    }
    Ok(out)
}

/// Which index found a hit.
const BY_WORDS: u8 = 1;
const BY_MEANING: u8 = 2;

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub start_line: usize,
    pub end_line: usize,
    /// 1 for a chunk first in both lists, lower further down.
    pub score: f32,
    /// "both", "keywords" or "meaning".
    pub via: &'static str,
    pub snippet: String,
}

struct Fused {
    path: String,
    start_line: usize,
    end_line: usize,
    score: f32,
    via: u8,
}

/// Both lists in one by reciprocal rank, best first; chunks that overlap or touch in a file
/// become one passage (up to `MAX_MERGED_LINES`), and the first `k` passages are kept. A path
/// `demote` picks counts `TEST_WEIGHT` of its rank.
fn fuse(lists: &[(&[Ranked], u8)], k: usize, demote: impl Fn(&str) -> bool) -> Vec<Fused> {
    let mut by_place: HashMap<(String, usize), Fused> = HashMap::new();
    for (list, via) in lists {
        for (rank, r) in list.iter().enumerate() {
            let weight = if demote(&r.path) { TEST_WEIGHT } else { 1.0 };
            let f = by_place
                .entry((r.path.clone(), r.start_line))
                .or_insert_with(|| Fused {
                    path: r.path.clone(),
                    start_line: r.start_line,
                    end_line: r.end_line,
                    score: 0.0,
                    via: 0,
                });
            f.score += weight / (RRF_K + rank as f32 + 1.0);
            f.via |= via;
        }
    }
    let mut all: Vec<Fused> = by_place.into_values().collect();
    all.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| a.path.cmp(&b.path))
            .then(a.start_line.cmp(&b.start_line))
    });
    let best = 2.0 / (RRF_K + 1.0);
    let mut out: Vec<Fused> = Vec::new();
    for f in all {
        let near = out.iter_mut().find(|o| {
            o.path == f.path && f.start_line <= o.end_line + 1 && o.start_line <= f.end_line + 1
        });
        if let Some(o) = near {
            let start = o.start_line.min(f.start_line);
            let end = o.end_line.max(f.end_line);
            if end + 1 - start <= MAX_MERGED_LINES {
                o.start_line = start;
                o.end_line = end;
                o.via |= f.via;
            }
            continue;
        }
        if out.len() == k {
            continue;
        }
        out.push(Fused {
            score: f.score / best,
            ..f
        });
    }
    out
}

/// Searches the project by its words and, given the query's `vector`, by meaning too, and
/// returns the best `top_k` passages. The keyword index is brought up to date first when its
/// last sync is older than `FRESH_FOR`. A vector of another size than the semantic index's
/// (its model changed) is left out rather than failing the search.
#[tauri::command(async)]
pub fn rag_code_search(
    workspace: String,
    query: String,
    vector: Option<Vec<f32>>,
    top_k: Option<usize>,
    path: Option<String>,
    max_file_bytes: Option<u64>,
) -> Result<Vec<SearchHit>, String> {
    let k = top_k.unwrap_or(8).clamp(1, 50);
    let filter = PathFilter::new(path.as_deref())?;
    let stale = last_sync()
        .get(&workspace)
        .is_none_or(|t| t.elapsed() > FRESH_FOR);
    if stale {
        sync(
            &workspace,
            max_file_bytes.unwrap_or(rag::DEFAULT_MAX_FILE_BYTES),
        )?;
    }
    let by_words = keyword_ranked(&open(&workspace)?, &query, CANDIDATES, &filter)?;
    let by_meaning = match vector {
        Some(v) => rag::vector_ranked(&workspace, v, CANDIDATES, |p| filter.keeps(p))
            .unwrap_or_else(|e| {
                log::warn!("[code-search] {e}");
                Vec::new()
            }),
        None => Vec::new(),
    };
    let about_tests = query.to_lowercase().contains("test");
    let fused = fuse(
        &[(&by_words, BY_WORDS), (&by_meaning, BY_MEANING)],
        k,
        |p| !about_tests && is_test_path(p),
    );
    let ranked: Vec<Ranked> = fused
        .iter()
        .map(|f| Ranked {
            path: f.path.clone(),
            start_line: f.start_line,
            end_line: f.end_line,
            score: f.score,
        })
        .collect();
    let snippets = rag::snippets_for(&workspace, &ranked);
    Ok(fused
        .into_iter()
        .zip(snippets)
        .map(|(f, snippet)| SearchHit {
            path: f.path,
            start_line: f.start_line,
            end_line: f.end_line,
            score: f.score,
            via: match f.via {
                v if v == BY_WORDS | BY_MEANING => "both",
                BY_WORDS => "keywords",
                _ => "meaning",
            },
            snippet,
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A project folder of its own, with its index state under a temporary projects root.
    struct Ws(PathBuf);

    impl Ws {
        fn new(name: &str) -> Self {
            std::env::set_var(
                "NYXS_PROJECTS_ROOT",
                std::env::temp_dir().join("nyxs-test-projects"),
            );
            let dir = std::env::temp_dir().join(format!("nyxs-code-search-{name}"));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            let ws = Ws(dir);
            let _ = fs::remove_dir_all(rag::rag_dir(&ws.s()));
            ws
        }

        fn s(&self) -> String {
            self.0.to_string_lossy().to_string()
        }

        fn write(&self, rel: &str, text: &str) {
            let p = self.0.join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        }
    }

    impl Drop for Ws {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(rag::rag_dir(&self.s()));
            let _ = fs::remove_dir_all(&self.0);
            last_sync().remove(&self.s());
        }
    }

    fn search(ws: &Ws, query: &str, path: Option<&str>) -> Vec<SearchHit> {
        last_sync().remove(&ws.s());
        rag_code_search(
            ws.s(),
            query.into(),
            None,
            Some(5),
            path.map(String::from),
            None,
        )
        .unwrap()
    }

    #[test]
    fn splits_identifiers_into_words() {
        assert_eq!(split_ident("normalizeProject"), ["normalize", "Project"]);
        assert_eq!(split_ident("rag_search"), ["rag", "search"]);
        assert_eq!(split_ident("HTTPServer2"), ["HTTP", "Server", "2"]);
        assert_eq!(split_ident("plain"), ["plain"]);
        assert_eq!(
            sub_words("let x = normalizeProject(a)"),
            "normalize Project "
        );
    }

    #[test]
    fn query_keeps_telling_words_quoted() {
        assert_eq!(
            match_query("where is normalizeProject").unwrap(),
            "\"normalizeproject\" OR \"normalize\" OR \"project\""
        );
        // Only stop words: they are what there is to search.
        assert_eq!(match_query("where is").unwrap(), "\"where\" OR \"is\"");
        assert_eq!(match_query("\"; DROP -- *"), Some("\"drop\"".into()));
        assert_eq!(match_query("¿?"), None);
    }

    #[test]
    fn finds_exact_names_and_their_words() {
        let ws = Ws::new("names");
        ws.write(
            "src/projects.ts",
            "export function normalizeProject(p) {\n  return p;\n}\n",
        );
        ws.write("src/other.ts", "const project = 1;\nconst other = 2;\n");
        ws.write("src/rag.rs", "pub fn rag_search() {}\n");

        let hits = search(&ws, "normalizeProject", None);
        assert_eq!(hits[0].path, "src/projects.ts");
        assert_eq!(hits[0].via, "keywords");
        assert!(hits[0].snippet.contains("normalizeProject"));

        // Its words find it too, ahead of a file with only one of them.
        let hits = search(&ws, "normalize project", None);
        assert_eq!(hits[0].path, "src/projects.ts");

        let hits = search(&ws, "rag_search", None);
        assert_eq!(hits[0].path, "src/rag.rs");
        let hits = search(&ws, "search", None);
        assert_eq!(hits[0].path, "src/rag.rs");
    }

    #[test]
    fn reads_what_a_chunk_defines() {
        let text = "export function normalizeProject(p) {}\npub(crate) fn rag_dir() {}\nclass Store {}\nexport const MAX_SIZE = 1;\n  const local = 2;\ndef load_it():\n";
        assert_eq!(
            definitions(text),
            "normalizeProject normalize Project rag_dir rag dir Store MAX_SIZE MAX SIZE load_it load it "
        );
        assert!(is_test_path("src/lib/__tests__/a.test.ts"));
        assert!(is_test_path("tests/e2e.rs"));
        assert!(is_test_path("pkg/thing_test.go"));
        assert!(!is_test_path("src/lib/testing.ts"));
        assert!(!is_test_path("src/contest/a.ts"));
    }

    #[test]
    fn puts_the_definition_before_uses_and_tests() {
        let ws = Ws::new("defs");
        let uses = "normalizeProject(a);\nnormalizeProject(b);\nnormalizeProject(c);\n";
        ws.write("src/__tests__/store.test.ts", uses);
        ws.write("src/app.ts", uses);
        ws.write(
            "src/store.ts",
            "import x from 'y';\n\nexport function normalizeProject(p) {\n  return p;\n}\n",
        );
        let hits = search(&ws, "normalizeProject", None);
        assert_eq!(hits[0].path, "src/store.ts");
        assert_eq!(hits.last().unwrap().path, "src/__tests__/store.test.ts");
        // Asked about tests, they aren't held back: the same text scores the same.
        let hits = search(&ws, "normalizeProject test", None);
        let score = |p: &str| hits.iter().find(|h| h.path == p).unwrap().score;
        assert!((score("src/__tests__/store.test.ts") - score("src/app.ts")).abs() < 0.02);
    }

    #[test]
    fn follows_changed_and_deleted_files() {
        let ws = Ws::new("sync");
        ws.write("a.ts", "const alpha = 1;\n");
        ws.write("b.ts", "const beta = 2;\n");
        let first = sync(&ws.s(), rag::DEFAULT_MAX_FILE_BYTES).unwrap();
        assert_eq!(first.files, 2);
        assert_eq!(first.changed, 2);

        let again = sync(&ws.s(), rag::DEFAULT_MAX_FILE_BYTES).unwrap();
        assert_eq!(again.changed, 0, "unchanged files aren't read again");

        ws.write("a.ts", "const gamma = 3;\nconst more = 4;\n");
        fs::remove_file(ws.0.join("b.ts")).unwrap();
        let after = sync(&ws.s(), rag::DEFAULT_MAX_FILE_BYTES).unwrap();
        assert_eq!(after.files, 1);
        assert_eq!(after.changed, 2);
        assert!(search(&ws, "alpha", None).is_empty());
        assert!(search(&ws, "beta", None).is_empty());
        assert_eq!(search(&ws, "gamma", None)[0].path, "a.ts");
    }

    #[test]
    fn leaves_secrets_and_binaries_out() {
        let ws = Ws::new("secrets");
        ws.write(".env", "API_TOKEN=hunter2\n");
        ws.write("data.bin", "hunter2\0\0");
        ws.write("ok.ts", "const visible = 1;\n");
        assert!(search(&ws, "hunter2", None).is_empty());
        assert_eq!(search(&ws, "visible", None).len(), 1);
    }

    #[test]
    fn filters_by_folder_or_glob() {
        let ws = Ws::new("filter");
        ws.write("src/a.ts", "const needle = 1;\n");
        ws.write("src/b.rs", "const needle: u8 = 1;\n");
        ws.write("docs/c.md", "needle\n");
        assert_eq!(search(&ws, "needle", None).len(), 3);
        let only_src = search(&ws, "needle", Some("src/"));
        assert_eq!(only_src.len(), 2);
        assert!(only_src.iter().all(|h| h.path.starts_with("src/")));
        let rust = search(&ws, "needle", Some("*.rs"));
        assert_eq!(rust.len(), 1);
        assert_eq!(rust[0].path, "src/b.rs");
        assert!(
            search(&ws, "needle", Some("sr")).is_empty(),
            "a prefix is a whole folder"
        );
    }

    fn ranked(path: &str, start: usize, end: usize) -> Ranked {
        Ranked {
            path: path.into(),
            start_line: start,
            end_line: end,
            score: 0.0,
        }
    }

    #[test]
    fn fusion_puts_agreement_first_and_merges_neighbours() {
        let words = [
            ranked("a.ts", 1, 50),
            ranked("b.ts", 1, 50),
            ranked("a.ts", 41, 90),
        ];
        let meaning = [ranked("b.ts", 1, 50), ranked("c.ts", 1, 50)];
        let fused = fuse(&[(&words, BY_WORDS), (&meaning, BY_MEANING)], 5, |_| false);
        assert_eq!(fused[0].path, "b.ts");
        assert_eq!(fused[0].via, BY_WORDS | BY_MEANING);
        assert!((fused[0].score - (1.0 / 61.0 + 1.0 / 62.0) / (2.0 / 61.0)).abs() < 1e-6);
        // a.ts's two overlapping chunks are one passage.
        let a: Vec<&Fused> = fused.iter().filter(|f| f.path == "a.ts").collect();
        assert_eq!(a.len(), 1);
        assert_eq!((a[0].start_line, a[0].end_line), (1, 90));
        assert_eq!(fused.len(), 3);
    }

    /// The semantic index leaves lock files out (rag.rs); their packages are still found by name.
    #[test]
    fn finds_a_package_in_the_lock_file_by_its_name() {
        let ws = Ws::new("lock");
        ws.write("a.ts", "export const a = 1;\n");
        ws.write(
            "package-lock.json",
            "{ \"packages\": { \"node_modules/leftpadish\": { \"version\": \"1.2.3\" } } }\n",
        );
        let semantic = rag::collect_chunks(&ws.s(), None, "m").unwrap();
        let hits = search(&ws, "leftpadish", None);
        assert!(semantic.iter().all(|c| c.path == "a.ts"));
        assert_eq!(hits[0].path, "package-lock.json");
    }

    #[test]
    fn mixes_in_the_semantic_index() {
        let ws = Ws::new("hybrid");
        ws.write("auth.rs", "fn login() {}\n");
        ws.write("math.rs", "fn add() {}\n");
        let chunks = rag::collect_chunks(&ws.s(), None, "m").unwrap();
        let vector = |p: &str| {
            if p == "auth.rs" {
                vec![1.0, 0.0]
            } else {
                vec![0.0, 1.0]
            }
        };
        let entries = chunks
            .iter()
            .map(|c| rag::StoredInput {
                hash: c.hash.clone(),
                vector: vector(&c.path),
            })
            .collect();
        let places: Vec<rag::ChunkRef> = chunks.iter().map(Into::into).collect();
        rag::save(&ws.s(), "m", entries, &places).unwrap();

        // No word of the query is in auth.rs: only its meaning finds it.
        last_sync().remove(&ws.s());
        let hits = rag_code_search(
            ws.s(),
            "sign in".into(),
            Some(vec![0.9, 0.1]),
            Some(1),
            None,
            None,
        )
        .unwrap();
        assert_eq!(hits[0].path, "auth.rs");
        assert_eq!(hits[0].via, "meaning");

        let hits = rag_code_search(
            ws.s(),
            "login".into(),
            Some(vec![0.9, 0.1]),
            Some(1),
            None,
            None,
        )
        .unwrap();
        assert_eq!(hits[0].via, "both");
        assert!((hits[0].score - 1.0).abs() < 1e-6);

        // A vector of another size is left out instead of failing the search.
        let hits = rag_code_search(
            ws.s(),
            "login".into(),
            Some(vec![1.0, 0.0, 0.0]),
            Some(1),
            None,
            None,
        )
        .unwrap();
        assert_eq!(hits[0].via, "keywords");
    }
}
