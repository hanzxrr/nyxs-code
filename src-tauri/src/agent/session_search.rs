use std::collections::HashSet;
use std::sync::atomic::AtomicUsize;

use super::vfs;
use super::*;

const SNIPPET_RADIUS: usize = 60;
const MAX_SNIPPETS: usize = 3;
const DEFAULT_LIMIT: usize = 50;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSnippet {
    role: String,
    text: String,
    match_start: usize,
    match_len: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchHit {
    workspace: String,
    session_id: String,
    meta: String,
    modified_at: f64,
    matches: usize,
    title_match: bool,
    snippets: Vec<SessionSnippet>,
}

fn fold(text: &str) -> Vec<char> {
    text.chars()
        .map(|c| c.to_lowercase().next().unwrap_or(c))
        .collect()
}

/// `fold` as text, to look for the folded query in a whole line at once.
fn fold_str(text: &str) -> String {
    text.chars()
        .map(|c| c.to_lowercase().next().unwrap_or(c))
        .collect()
}

fn find_all(haystack: &[char], needle: &[char]) -> Vec<usize> {
    let mut hits = Vec::new();
    if needle.is_empty() || needle.len() > haystack.len() {
        return hits;
    }
    let mut i = 0;
    while i + needle.len() <= haystack.len() {
        if haystack[i..i + needle.len()] == *needle {
            hits.push(i);
            i += needle.len();
        } else {
            i += 1;
        }
    }
    hits
}

fn snippet_around(original: &[char], at: usize, len: usize, role: &str) -> SessionSnippet {
    let start = at.saturating_sub(SNIPPET_RADIUS);
    let end = (at + len + SNIPPET_RADIUS).min(original.len());
    let mut text: String = original[start..end].iter().collect();
    let mut match_start = at - start;
    if start > 0 {
        text.insert(0, '…');
        match_start += 1;
    }
    if end < original.len() {
        text.push('…');
    }
    let text = text.replace(['\n', '\r', '\t'], " ");
    SessionSnippet {
        role: role.to_string(),
        text,
        match_start,
        match_len: len,
    }
}

fn session_title(meta: &str) -> String {
    serde_json::from_str::<serde_json::Value>(meta)
        .ok()
        .and_then(|v| v.get("title").and_then(|t| t.as_str()).map(str::to_string))
        .unwrap_or_default()
}

/// The folder of deleted-session marks, as `sessions.rs` writes it: a marked session is never
/// shown again, here either.
const DELETED_SESSIONS: &str = ".deleted-sessions";

/// What to search for, folded once.
struct Needle {
    chars: Vec<char>,
    text: String,
    /// Whether a line's raw JSON can be checked for the text before parsing it: not when the
    /// text has characters JSON escapes (a quote, a backslash, a control character), whose raw
    /// form differs from the text.
    raw_check: bool,
}

impl Needle {
    fn new(query: &str) -> Self {
        let chars = fold(query);
        let text = fold_str(query);
        let raw_check = !chars
            .iter()
            .any(|&c| c == '"' || c == '\\' || c.is_control());
        Needle {
            chars,
            text,
            raw_check,
        }
    }
}

/// A session that may be searched: not deleted, its transcript there.
struct Candidate {
    workspace: String,
    id: String,
    transcript: String,
    mtime: u64,
}

/// A project's sessions, for a local or an `ssh://` project. With marks that can't be read
/// (other than none at all) no session of the project is offered: one may be deleted.
fn candidates(workspace: &str) -> Vec<Candidate> {
    let Ok(dir) = sessions_dir(workspace) else {
        return Vec::new();
    };
    let Ok(entries) = vfs::read_dir(&dir) else {
        return Vec::new();
    };
    let deleted: HashSet<String> = match vfs::read_dir(&vfs::join(&dir, DELETED_SESSIONS)) {
        Ok(marks) => marks.into_iter().map(|m| m.name).collect(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => HashSet::new(),
        Err(e) => {
            log::warn!("[session search] couldn't read the deleted sessions of {workspace}: {e}");
            return Vec::new();
        }
    };
    entries
        .into_iter()
        .filter(|e| !e.is_dir)
        .filter_map(|e| {
            let id = e.name.strip_suffix(".jsonl")?;
            if deleted.contains(&safe_component(id)) {
                return None;
            }
            Some(Candidate {
                workspace: workspace.to_string(),
                id: id.to_string(),
                transcript: vfs::join(&dir, &e.name),
                mtime: e.mtime,
            })
        })
        .collect()
}

/// `f` over `items` on a few threads, in their order. A slot is `None` only if its call
/// panicked.
fn par_map<T: Sync, R: Send>(items: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<Option<R>> {
    let next = AtomicUsize::new(0);
    let slots: Vec<Mutex<Option<R>>> = items.iter().map(|_| Mutex::new(None)).collect();
    let workers = std::thread::available_parallelism()
        .map_or(4, |n| n.get())
        .min(8)
        .min(items.len());
    std::thread::scope(|s| {
        for _ in 0..workers {
            s.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                let Some(item) = items.get(i) else {
                    break;
                };
                let r = f(item);
                *slots[i].lock().unwrap_or_else(|e| e.into_inner()) = Some(r);
            });
        }
    });
    slots
        .into_iter()
        .map(|m| m.into_inner().unwrap_or_else(|e| e.into_inner()))
        .collect()
}

fn search_session(
    c: &Candidate,
    meta: String,
    title_match: bool,
    needle: &Needle,
) -> Option<SessionSearchHit> {
    let bytes = vfs::read(&c.transcript).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let mut matches = 0;
    let mut snippets = Vec::new();
    for line in text.lines() {
        if line.trim().is_empty() {
            continue;
        }
        // Most lines don't have the text: they're left without parsing their JSON.
        if needle.raw_check && !fold_str(line).contains(&needle.text) {
            continue;
        }
        let Ok(value) = serde_json::from_str::<serde_json::Value>(line) else {
            continue;
        };
        let role = value.get("role").and_then(|r| r.as_str()).unwrap_or("");
        let Some(content) = value.get("content").and_then(|c| c.as_str()) else {
            continue;
        };
        let original: Vec<char> = content.chars().collect();
        let hits = find_all(&fold(content), &needle.chars);
        matches += hits.len();
        for at in hits {
            if snippets.len() >= MAX_SNIPPETS {
                break;
            }
            snippets.push(snippet_around(&original, at, needle.chars.len(), role));
        }
    }
    if matches == 0 && !title_match {
        return None;
    }
    Some(SessionSearchHit {
        workspace: c.workspace.clone(),
        session_id: c.id.clone(),
        meta,
        modified_at: c.mtime as f64,
        matches,
        title_match,
        snippets,
    })
}

/// The search running for each `cancel_key`: a newer one with the same key stops the older
/// (the search box asks again on every keystroke).
fn latest_searches() -> std::sync::MutexGuard<'static, HashMap<String, u64>> {
    static LATEST: OnceLock<Mutex<HashMap<String, u64>>> = OnceLock::new();
    LATEST
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

struct SearchTurn(Option<(String, u64)>);

impl SearchTurn {
    fn begin(key: Option<String>) -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(1);
        SearchTurn(key.map(|k| {
            let n = NEXT.fetch_add(1, Ordering::Relaxed);
            latest_searches().insert(k.clone(), n);
            (k, n)
        }))
    }

    fn superseded(&self) -> bool {
        self.0
            .as_ref()
            .is_some_and(|(k, n)| latest_searches().get(k) != Some(n))
    }
}

/// Title matches first, then the rest, newest first in each. Sessions are searched in that
/// order a few at a time, and the search stops once it has `limit` hits.
fn search_blocking(
    workspaces: Vec<String>,
    needle: &Needle,
    limit: usize,
    turn: &SearchTurn,
) -> Vec<SessionSearchHit> {
    let mut unique = workspaces;
    unique.sort();
    unique.dedup();
    let mut all: Vec<Candidate> = unique
        .iter()
        .filter(|w| !w.is_empty())
        .flat_map(|w| candidates(w))
        .collect();
    all.sort_by_key(|c| std::cmp::Reverse(c.mtime));
    let metas = par_map(&all, |c| {
        if turn.superseded() {
            return String::new();
        }
        session_meta_path(&c.workspace, &c.id)
            .ok()
            .and_then(|p| vfs::read(&p).ok())
            .map(|b| String::from_utf8_lossy(&b).into_owned())
            .unwrap_or_default()
    });
    let mut ordered: Vec<(Candidate, String, bool)> = all
        .into_iter()
        .zip(metas)
        .map(|(c, meta)| {
            let meta = meta.unwrap_or_default();
            let title_match = !find_all(&fold(&session_title(&meta)), &needle.chars).is_empty();
            (c, meta, title_match)
        })
        .collect();
    // Stable: each group stays newest first.
    ordered.sort_by_key(|(_, _, title)| !*title);

    let batch = std::thread::available_parallelism().map_or(4, |n| n.get().min(8)) * 2;
    let mut out = Vec::new();
    let mut rest = ordered.into_iter().peekable();
    while out.len() < limit && rest.peek().is_some() {
        if turn.superseded() {
            return Vec::new();
        }
        let chunk: Vec<(Candidate, String, bool)> = rest.by_ref().take(batch).collect();
        let found = par_map(&chunk, |(c, meta, title)| {
            if turn.superseded() {
                return None;
            }
            search_session(c, meta.clone(), *title, needle)
        });
        out.extend(found.into_iter().flatten().flatten());
    }
    out.truncate(limit);
    out
}

/// `cancel_key`: a later search with the same key stops this one, which then answers nothing.
#[tauri::command]
pub async fn nyxs_search_sessions(
    workspaces: Vec<String>,
    query: String,
    limit: Option<usize>,
    cancel_key: Option<String>,
) -> Result<Vec<SessionSearchHit>, String> {
    let needle = Needle::new(query.trim());
    if needle.chars.is_empty() {
        return Ok(Vec::new());
    }
    let limit = limit.unwrap_or(DEFAULT_LIMIT);
    let turn = SearchTurn::begin(cancel_key);
    tauri::async_runtime::spawn_blocking(move || search_blocking(workspaces, &needle, limit, &turn))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn find_all_is_case_insensitive_and_non_overlapping() {
        let hay = fold("Hola HOLA hola");
        let needle = fold("hola");
        assert_eq!(find_all(&hay, &needle), vec![0, 5, 10]);
        assert_eq!(find_all(&fold("aaaa"), &fold("aa")), vec![0, 2]);
    }

    #[test]
    fn snippet_marks_match_and_ellipsis() {
        let text: Vec<char> = format!("{}needle{}", "x".repeat(100), "y".repeat(100))
            .chars()
            .collect();
        let s = snippet_around(&text, 100, 6, "user");
        assert!(s.text.starts_with('…'));
        assert!(s.text.ends_with('…'));
        let picked: String = s
            .text
            .chars()
            .skip(s.match_start)
            .take(s.match_len)
            .collect();
        assert_eq!(picked, "needle");
    }

    /// A project's sessions folder under the test projects root, removed when dropped.
    struct Sessions(String);

    impl Drop for Sessions {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn sessions(tag: &str) -> (String, Sessions) {
        std::env::set_var(
            "NYXS_PROJECTS_ROOT",
            std::env::temp_dir().join("nyxs-test-projects"),
        );
        let ws = format!(r"C:\nyxs-search-{tag}-{}\App", std::process::id());
        let dir = sessions_dir(&ws).unwrap();
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(Path::new(&dir).join(DELETED_SESSIONS)).unwrap();
        (ws, Sessions(dir))
    }

    fn write_session(dir: &str, id: &str, title: &str, lines: &[(&str, &str)]) {
        let transcript: String = lines
            .iter()
            .map(|(role, content)| {
                format!(
                    "{}\n",
                    serde_json::json!({ "role": role, "content": content })
                )
            })
            .collect();
        fs::write(Path::new(dir).join(format!("{id}.jsonl")), transcript).unwrap();
        fs::write(
            Path::new(dir).join(format!("{id}.meta.json")),
            serde_json::json!({ "title": title }).to_string(),
        )
        .unwrap();
    }

    #[test]
    fn deleted_sessions_are_never_found_and_titles_come_first() {
        let (ws, dir) = sessions("deleted");
        write_session(
            &dir.0,
            "old-title",
            "Deploy notes",
            &[("user", "nothing here")],
        );
        write_session(
            &dir.0,
            "body",
            "Other",
            &[
                ("user", "how do I deploy?"),
                ("assistant", "Run \"deploy\"."),
            ],
        );
        write_session(&dir.0, "gone", "Deploy too", &[("user", "deploy")]);
        fs::write(Path::new(&dir.0).join(DELETED_SESSIONS).join("gone"), b"").unwrap();
        let turn = SearchTurn::begin(None);
        let hits = search_blocking(vec![ws.clone()], &Needle::new("DEPLOY"), 10, &turn);
        let ids: Vec<&str> = hits.iter().map(|h| h.session_id.as_str()).collect();
        assert_eq!(ids, ["old-title", "body"]);
        assert_eq!(hits[1].matches, 2);
        assert_eq!(hits[1].snippets[0].role, "user");
        // A query JSON escapes still finds its text.
        let quoted = search_blocking(vec![ws.clone()], &Needle::new("\"deploy\""), 10, &turn);
        assert_eq!(quoted.len(), 1);
        assert_eq!(quoted[0].session_id, "body");
        assert_eq!(
            search_blocking(vec![ws], &Needle::new("deploy"), 1, &turn).len(),
            1
        );
    }

    #[test]
    fn a_newer_search_with_the_same_key_stops_the_older() {
        let older = SearchTurn::begin(Some("test-key".into()));
        let other = SearchTurn::begin(Some("other-key".into()));
        assert!(!older.superseded());
        let newer = SearchTurn::begin(Some("test-key".into()));
        assert!(older.superseded() && !newer.superseded() && !other.superseded());
    }

    #[test]
    fn handles_multibyte_text() {
        let text: Vec<char> = "Configuración rápida añadida".chars().collect();
        let hits = find_all(&fold("Configuración rápida añadida"), &fold("RÁPIDA"));
        assert_eq!(hits, vec![14]);
        let s = snippet_around(&text, hits[0], 6, "assistant");
        let picked: String = s
            .text
            .chars()
            .skip(s.match_start)
            .take(s.match_len)
            .collect();
        assert_eq!(picked, "rápida");
    }
}
