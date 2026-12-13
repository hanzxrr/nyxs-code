//! The files of each folder for `@` mentions, kept in memory between keystrokes.
//!
//! A folder's list is built once, from `git ls-files` (tracked files plus untracked ones that
//! aren't ignored) in a repository or a walk with the app's ignore rules elsewhere, and kept
//! current by the `fs-change` events of its watcher (`fswatch.rs`). Each keystroke after `@` is a
//! fuzzy search over it here, which returns the best matches with the characters that matched.
//! Nothing goes to disk: rebuilding is cheap, and a stale list on disk would be worse than none.

use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Listener};

/// How long the list of a folder nobody watches is trusted: with no events, a file made since
/// would never show up.
const UNWATCHED_TTL: Duration = Duration::from_secs(10);
/// Folders kept at once: the project, its worktrees, the folders of chats in the background.
const MAX_INDEXES: usize = 8;
/// An event with more changed paths than this (a checkout, an install) rebuilds the list.
const MAX_INCREMENTAL: usize = 500;
const DEFAULT_LIMIT: usize = 50;
const MAX_LIMIT: usize = 200;
/// A remote machine sends its whole list over SSH: past this many files it's cut.
const REMOTE_LIMIT: usize = 200_000;

/// One folder's files: relative path (with `/`) → last change, in ms since the epoch. A remote
/// folder's are ranks (newest highest): its helper sorts by date but doesn't send it.
#[derive(Clone, Default)]
struct Files {
    mtimes: HashMap<String, u64>,
    /// The folder's own `.gitignore` and `.git/info/exclude`, for files that appear later.
    ignore: Option<ignore::gitignore::Gitignore>,
}

#[derive(Default)]
struct Slot {
    files: Option<Arc<Files>>,
    built: Option<Instant>,
    /// Whether a watcher was on when the list was built: changes before it started weren't heard.
    built_watched: bool,
    /// A change came that couldn't be applied to the list in place.
    dirty: bool,
    /// Bumped with each such change, so a build that started before one stays dirty.
    generation: u64,
    used: Option<Instant>,
    /// Held while building: keystrokes during a build wait for it rather than starting another.
    building: Arc<Mutex<()>>,
}

impl Slot {
    fn fresh(&self, watched: bool) -> Option<Arc<Files>> {
        let files = self.files.as_ref()?;
        if self.dirty {
            return None;
        }
        let trusted = (watched && self.built_watched)
            || self.built.is_some_and(|b| b.elapsed() < UNWATCHED_TTL);
        trusted.then(|| files.clone())
    }

    fn invalidate(&mut self) {
        self.dirty = true;
        self.generation += 1;
    }
}

fn slots() -> &'static Mutex<HashMap<String, Slot>> {
    static SLOTS: OnceLock<Mutex<HashMap<String, Slot>>> = OnceLock::new();
    SLOTS.get_or_init(Default::default)
}

/// The same folder, however the app wrote it: `\` or `/`, with or without a trailing one.
fn key(root: &str) -> String {
    let k = root.replace('\\', "/");
    let k = k.strip_prefix("//?/").unwrap_or(&k);
    let k = k.trim_end_matches('/');
    if cfg!(windows) {
        k.to_lowercase()
    } else {
        k.to_string()
    }
}

fn is_watched(k: &str) -> bool {
    crate::fswatch::watched_roots().iter().any(|r| key(r) == k)
}

fn mtime_ms(m: &fs::Metadata) -> u64 {
    m.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64)
}

/// Changes in output folders the walk leaves out never come here: the watcher drops them
/// (`fswatch.rs`).
fn in_ignored_dir(rel: &str) -> bool {
    rel.split('/')
        .any(|c| crate::walk::IGNORED_DIRS.contains(&c))
}

/// The repository's view of the folder, or `None` outside one (or when git isn't there).
fn git_files(root: &str) -> Option<Vec<String>> {
    let mut cmd = Command::new("git");
    cmd.args([
        "-c",
        "core.quotepath=off",
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
    ])
    .current_dir(root)
    .stdin(Stdio::null())
    .stderr(Stdio::null());
    crate::agent::hide_console(&mut cmd);
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    // git lists what it doesn't ignore; the walk also leaves out output folders tagged as a
    // cache, which git would list file by file when nobody ignored them.
    let base = Path::new(root);
    let mut skipped = crate::walk::IgnoredDirs::of(base);
    Some(
        out.stdout
            .split(|b| *b == 0)
            .filter(|s| !s.is_empty())
            .map(|s| String::from_utf8_lossy(s).into_owned())
            .filter(|p| !skipped.skips(base, p))
            .collect(),
    )
}

/// Each listed file's date, read on several threads. Files the index has but the disk doesn't
/// (deleted, not yet staged) and submodules (folders) drop out here.
fn with_mtimes(root: &str, list: Vec<String>) -> HashMap<String, u64> {
    let threads = std::thread::available_parallelism()
        .map_or(4, |n| n.get())
        .min(8);
    let chunk = list.len().div_ceil(threads).max(1);
    let base = Path::new(root);
    std::thread::scope(|s| {
        let parts: Vec<_> = list
            .chunks(chunk)
            .map(|part| {
                s.spawn(move || {
                    part.iter()
                        .filter_map(|p| {
                            let m = fs::metadata(base.join(p)).ok()?;
                            m.is_file().then(|| (p.clone(), mtime_ms(&m)))
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        parts
            .into_iter()
            .flat_map(|h| h.join().unwrap_or_default())
            .collect()
    })
}

fn walk_files(root: &str) -> HashMap<String, u64> {
    crate::walk::project_files(root)
        .map(|entry| {
            let full = entry.path();
            let rel = full.strip_prefix(root).unwrap_or(full);
            let mtime = entry.metadata().map_or(0, |m| mtime_ms(&m));
            (rel.to_string_lossy().replace('\\', "/"), mtime)
        })
        .collect()
}

fn root_ignore(root: &str) -> Option<ignore::gitignore::Gitignore> {
    let mut b = ignore::gitignore::GitignoreBuilder::new(root);
    // A missing file is only an error returned here; the rest still builds.
    let _ = b.add(Path::new(root).join(".gitignore"));
    let git = Path::new(root).join(".git");
    if git.is_dir() {
        let _ = b.add(git.join("info").join("exclude"));
    }
    b.build().ok()
}

fn build(root: &str) -> Result<Files, String> {
    if let Some(r) = crate::remote::parse(root) {
        let v = crate::remote::call(
            &r.host,
            "listFiles",
            serde_json::json!({ "root": r.path, "limit": REMOTE_LIMIT }),
        )?;
        let list: Vec<String> =
            serde_json::from_value(v).map_err(|e| format!("bad file list from {}: {e}", r.host))?;
        let n = list.len() as u64;
        let mtimes = list
            .into_iter()
            .enumerate()
            .map(|(i, p)| (p, n - i as u64))
            .collect();
        return Ok(Files {
            mtimes,
            ignore: None,
        });
    }
    let mtimes = match git_files(root) {
        Some(list) if !list.is_empty() => with_mtimes(root, list),
        _ => walk_files(root),
    };
    Ok(Files {
        mtimes,
        ignore: root_ignore(root),
    })
}

/// The folder's files, from memory when the list is still good, else built again.
fn files_for(root: &str) -> Result<Arc<Files>, String> {
    let k = key(root);
    let watched = is_watched(&k);
    let building = {
        let mut map = slots().lock().unwrap_or_else(|e| e.into_inner());
        let slot = map.entry(k.clone()).or_default();
        slot.used = Some(Instant::now());
        if let Some(f) = slot.fresh(watched) {
            return Ok(f);
        }
        slot.building.clone()
    };
    let _building = building.lock().unwrap_or_else(|e| e.into_inner());
    let generation = {
        let mut map = slots().lock().unwrap_or_else(|e| e.into_inner());
        let slot = map.entry(k.clone()).or_default();
        // Another keystroke built it while this one waited.
        if let Some(f) = slot.fresh(watched) {
            return Ok(f);
        }
        slot.generation
    };
    let started = Instant::now();
    let files = Arc::new(build(root)?);
    log::debug!(
        "file index: {} files in {root} in {:?}",
        files.mtimes.len(),
        started.elapsed()
    );
    let mut map = slots().lock().unwrap_or_else(|e| e.into_inner());
    let slot = map.entry(k.clone()).or_default();
    slot.files = Some(files.clone());
    slot.built = Some(Instant::now());
    slot.built_watched = watched;
    slot.dirty = slot.generation != generation;
    evict(&mut map, &k);
    Ok(files)
}

/// Drops the folders used longest ago past `MAX_INDEXES`, never the one just used.
fn evict(map: &mut HashMap<String, Slot>, keep: &str) {
    while map.len() > MAX_INDEXES {
        let oldest = map
            .iter()
            .filter(|(k, _)| k.as_str() != keep)
            .min_by_key(|(_, s)| s.used)
            .map(|(k, _)| k.clone());
        match oldest {
            Some(k) => map.remove(&k),
            None => break,
        };
    }
}

/// What a changed path does to the list.
enum Change {
    Skip,
    File(String, u64),
    Gone(String),
    Rebuild,
}

/// `path` relative to `root`, with `/`; `None` outside it. On macOS `/var`, `/tmp` and `/etc` are
/// links to `/private/...`, and FSEvents names the real path: `/private/var/x` is under `/var`.
fn rel_under(path: &str, root: &str) -> Option<String> {
    rel_under_with(path, root, cfg!(target_os = "macos"))
}

fn rel_under_with(path: &str, root: &str, private_alias: bool) -> Option<String> {
    let found = rel_under_exact(path, root);
    if found.is_some() || !private_alias {
        return found;
    }
    let p = path.replace('\\', "/");
    let r = root.replace('\\', "/");
    match (p.strip_prefix("/private/"), r.strip_prefix("/private/")) {
        (Some(p), None) => rel_under_exact(&format!("/{p}"), &r),
        (None, Some(r)) => rel_under_exact(&p, &format!("/{r}")),
        _ => None,
    }
}

fn rel_under_exact(path: &str, root: &str) -> Option<String> {
    let p = path.replace('\\', "/");
    let p = p.strip_prefix("//?/").unwrap_or(&p);
    let r = root.replace('\\', "/");
    let r = r.trim_end_matches('/');
    let head = p.get(..r.len())?;
    let same = if cfg!(windows) {
        head.eq_ignore_ascii_case(r)
    } else {
        head == r
    };
    if !same {
        return None;
    }
    let rest = &p[r.len()..];
    if !rest.is_empty() && !rest.starts_with('/') {
        return None;
    }
    Some(rest.trim_start_matches('/').to_string())
}

fn classify(root: &str, path: &str, files: &Files) -> Change {
    let Some(rel) = rel_under(path, root) else {
        return Change::Skip;
    };
    if rel.is_empty() || rel.rsplit('/').next() == Some(".gitignore") {
        return Change::Rebuild;
    }
    if in_ignored_dir(&rel) {
        return Change::Skip;
    }
    match fs::metadata(path) {
        Ok(m) if m.is_file() => {
            let ignored = files
                .ignore
                .as_ref()
                .is_some_and(|g| g.matched_path_or_any_parents(&rel, false).is_ignore());
            if ignored {
                Change::Gone(rel)
            } else {
                Change::File(rel, mtime_ms(&m))
            }
        }
        // A folder with files listed already changed around them (their own events come too);
        // one that's new may hold files no event names.
        Ok(_) => {
            let below = format!("{rel}/");
            if files.mtimes.keys().any(|k| k.starts_with(&below)) {
                Change::Skip
            } else {
                Change::Rebuild
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Change::Gone(rel),
        Err(_) => Change::Skip,
    }
}

fn apply(files: &mut Files, changes: Vec<Change>) {
    for c in changes {
        match c {
            Change::File(rel, mtime) => {
                files.mtimes.insert(rel, mtime);
            }
            Change::Gone(rel) => {
                if files.mtimes.remove(&rel).is_none() {
                    // A folder that went away takes its files.
                    let below = format!("{rel}/");
                    files.mtimes.retain(|k, _| !k.starts_with(&below));
                }
            }
            Change::Skip | Change::Rebuild => {}
        }
    }
}

/// The root of an `fs-change` event and, when the watcher sends them, the paths that changed.
/// The payload is the root as a string, or `{ root, paths }`.
fn parse_change(payload: &str) -> Option<(String, Option<Vec<String>>)> {
    match serde_json::from_str::<Value>(payload).ok()? {
        Value::String(root) => Some((root, None)),
        Value::Object(o) => {
            let root = o
                .get("root")
                .or_else(|| o.get("path"))?
                .as_str()?
                .to_string();
            let paths = o.get("paths").and_then(Value::as_array).map(|a| {
                a.iter()
                    .filter_map(|p| p.as_str().map(str::to_string))
                    .collect::<Vec<_>>()
            });
            Some((root, paths.filter(|p| !p.is_empty())))
        }
        _ => None,
    }
}

fn on_change(root: &str, paths: Option<Vec<String>>) {
    let k = key(root);
    let incremental =
        paths.filter(|p| p.len() <= MAX_INCREMENTAL && !crate::remote::is_remote(root));
    let (paths, files) = {
        let mut map = slots().lock().unwrap_or_else(|e| e.into_inner());
        let Some(slot) = map.get_mut(&k) else { return };
        match (incremental, &slot.files) {
            (Some(paths), Some(files)) if !slot.dirty => (paths, files.clone()),
            _ => return slot.invalidate(),
        }
    };
    // The disk is read with the lock free: a search doesn't wait on it.
    let changes: Vec<Change> = paths.iter().map(|p| classify(root, p, &files)).collect();
    let rebuild = changes.iter().any(|c| matches!(c, Change::Rebuild));
    let mut map = slots().lock().unwrap_or_else(|e| e.into_inner());
    let Some(slot) = map.get_mut(&k) else { return };
    match slot.files.as_mut() {
        Some(current) if !rebuild && Arc::ptr_eq(current, &files) => {
            apply(Arc::make_mut(current), changes)
        }
        _ => slot.invalidate(),
    }
}

/// Keeps the lists current from the watchers' `fs-change` events. Called once at start-up.
pub fn init(app: &AppHandle) {
    app.listen_any("fs-change", |event| {
        if let Some((root, paths)) = parse_change(event.payload()) {
            on_change(&root, paths);
        }
    });
}

/// A file that matches the query, and which of its characters (by position in the path's
/// characters, not bytes) matched.
#[derive(Serialize, Debug, PartialEq)]
pub struct FileMatch {
    pub path: String,
    pub positions: Vec<u32>,
}

fn lower(c: char) -> char {
    if c == '\\' {
        return '/';
    }
    c.to_lowercase().next().unwrap_or(c)
}

/// The query's characters in order from `from`, taking each as early as it comes, scored as the
/// composer always did: runs, the file name and word starts count most.
fn match_from(p: &[char], q: &[char], from: usize, name_start: usize) -> Option<(f64, Vec<u32>)> {
    let mut score = 0.0;
    let mut qi = 0;
    let mut prev: Option<usize> = None;
    let mut positions = Vec::with_capacity(q.len());
    for (i, &c) in p.iter().enumerate().skip(from) {
        if qi == q.len() {
            break;
        }
        if c != q[qi] {
            continue;
        }
        score += 1.0;
        if prev.is_some_and(|pv| pv + 1 == i) {
            score += 5.0;
        }
        if i >= name_start {
            score += 3.0;
        }
        if i == name_start || (i > 0 && matches!(p[i - 1], '/' | '-' | '_' | '.')) {
            score += 4.0;
        }
        prev = Some(i);
        positions.push(i as u32);
        qi += 1;
    }
    (qi == q.len()).then_some((score, positions))
}

fn score(path: &str, q: &[char]) -> Option<(f64, Vec<u32>)> {
    let p: Vec<char> = path.chars().map(lower).collect();
    let name_start = p.iter().rposition(|c| *c == '/').map_or(0, |i| i + 1);
    let anywhere = match_from(&p, q, 0, name_start)?;
    // All in the file name beats the first letters scattered over the folders.
    let in_name = if name_start > 0 {
        match_from(&p, q, name_start, name_start)
    } else {
        None
    };
    let (mut s, positions) = match in_name {
        Some(n) if n.0 >= anywhere.0 => n,
        _ => anywhere,
    };
    s -= p.len() as f64 * 0.05;
    if p[name_start..].starts_with(q) {
        s += 10.0;
    }
    Some((s, positions))
}

fn search(files: &Files, query: &str, limit: usize) -> Vec<FileMatch> {
    let q: Vec<char> = query.chars().map(lower).collect();
    if q.is_empty() {
        let mut all: Vec<(&String, u64)> = files.mtimes.iter().map(|(p, m)| (p, *m)).collect();
        let by_date = |a: &(&String, u64), b: &(&String, u64)| b.1.cmp(&a.1).then(a.0.cmp(b.0));
        if all.len() > limit {
            all.select_nth_unstable_by(limit, by_date);
            all.truncate(limit);
        }
        all.sort_by(by_date);
        return all
            .into_iter()
            .map(|(p, _)| FileMatch {
                path: p.clone(),
                positions: Vec::new(),
            })
            .collect();
    }
    let mut hits: Vec<(f64, u64, &String, Vec<u32>)> = files
        .mtimes
        .iter()
        .filter_map(|(p, m)| score(p, &q).map(|(s, pos)| (s, *m, p, pos)))
        .collect();
    let best = |a: &(f64, u64, &String, Vec<u32>), b: &(f64, u64, &String, Vec<u32>)| {
        b.0.total_cmp(&a.0).then(b.1.cmp(&a.1)).then(a.2.cmp(b.2))
    };
    if hits.len() > limit {
        hits.select_nth_unstable_by(limit, best);
        hits.truncate(limit);
    }
    hits.sort_by(best);
    hits.into_iter()
        .map(|(_, _, p, positions)| FileMatch {
            path: p.clone(),
            positions,
        })
        .collect()
}

/// The folder's files that best match `query` (all of them newest first when it's empty), for
/// the composer's `@` menu.
#[tauri::command(async)]
pub fn file_index_search(
    workspace: String,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<FileMatch>, String> {
    if workspace.is_empty() {
        return Ok(Vec::new());
    }
    crate::agent::confine(&workspace, None)?;
    let files = files_for(&workspace)?;
    let limit = limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    Ok(search(&files, &query, limit))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn files(list: &[(&str, u64)]) -> Files {
        Files {
            mtimes: list.iter().map(|(p, m)| (p.to_string(), *m)).collect(),
            ignore: None,
        }
    }

    fn paths(found: &[FileMatch]) -> Vec<&str> {
        found.iter().map(|m| m.path.as_str()).collect()
    }

    struct TempDir(std::path::PathBuf);

    impl TempDir {
        fn new(tag: &str) -> Self {
            let dir = std::env::temp_dir().join(format!(
                "nyxs-file-index-{tag}-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }

        fn file(&self, rel: &str) -> String {
            let p = self.0.join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(&p, "x").unwrap();
            p.to_string_lossy().to_string()
        }

        fn root(&self) -> String {
            self.0.to_string_lossy().to_string()
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn the_file_name_wins_and_says_which_characters_matched() {
        let f = files(&[
            ("src/components/ChatInput.tsx", 1),
            ("src/lib/chat.ts", 1),
            ("docs/cache-hints.md", 1),
        ]);
        let found = search(&f, "chat", 10);
        assert_eq!(found[0].path, "src/lib/chat.ts");
        assert_eq!(found[0].positions, vec![8, 9, 10, 11]);
        assert_eq!(found[1].path, "src/components/ChatInput.tsx");
    }

    #[test]
    fn letters_in_the_name_beat_the_same_letters_spread_over_folders() {
        let f = files(&[("src/lib/files.rs", 1)]);
        let found = search(&f, "il", 10);
        // The `il` of `files`, not the `i` of `lib` a first-come pass would take.
        assert_eq!(found[0].positions, vec![9, 10]);
    }

    #[test]
    fn positions_count_characters_not_bytes() {
        let f = files(&[("docs/año/índice.md", 1)]);
        let found = search(&f, "índ", 10);
        assert_eq!(found[0].positions, vec![9, 10, 11]);
    }

    #[test]
    fn a_backslash_in_the_query_matches_a_slash() {
        let f = files(&[("src/lib/a.ts", 1), ("src/b.ts", 1)]);
        assert_eq!(paths(&search(&f, "lib\\a", 10)), vec!["src/lib/a.ts"]);
    }

    #[test]
    fn no_query_lists_the_newest_first_up_to_the_limit() {
        let f = files(&[("a", 1), ("b", 3), ("c", 2)]);
        assert_eq!(paths(&search(&f, "", 2)), vec!["b", "c"]);
    }

    #[test]
    fn keeps_only_the_best_up_to_the_limit() {
        let list: Vec<(String, u64)> = (0..300).map(|i| (format!("dir/file{i}.ts"), 1)).collect();
        let f = Files {
            mtimes: list.into_iter().collect(),
            ignore: None,
        };
        assert_eq!(search(&f, "file", 50).len(), 50);
    }

    #[test]
    fn reads_both_shapes_of_the_change_event() {
        assert_eq!(parse_change("\"E:\\\\ws\""), Some(("E:\\ws".into(), None)));
        assert_eq!(
            parse_change(r#"{"root":"/ws","paths":["/ws/a.ts"]}"#),
            Some(("/ws".into(), Some(vec!["/ws/a.ts".into()])))
        );
        assert_eq!(
            parse_change(r#"{"root":"/ws","paths":[]}"#),
            Some(("/ws".into(), None))
        );
    }

    #[test]
    fn only_paths_inside_the_folder_count() {
        assert_eq!(rel_under("/ws/src/a.ts", "/ws/"), Some("src/a.ts".into()));
        assert_eq!(rel_under("/ws2/a.ts", "/ws"), None);
        assert_eq!(rel_under("/ws", "/ws"), Some(String::new()));
        if cfg!(windows) {
            assert_eq!(rel_under(r"E:\WS\a.ts", "e:/ws"), Some("a.ts".into()));
        }
    }

    #[test]
    fn a_macos_private_path_is_under_its_link() {
        let under = |p, r| rel_under_with(p, r, true);
        assert_eq!(
            under("/private/var/ws/a.ts", "/var/ws"),
            Some("a.ts".into())
        );
        assert_eq!(
            under("/var/ws/a.ts", "/private/var/ws/"),
            Some("a.ts".into())
        );
        assert_eq!(
            under("/private/var/ws/a.ts", "/private/var/ws"),
            Some("a.ts".into())
        );
        assert_eq!(under("/private/var/other/a.ts", "/var/ws"), None);
        assert_eq!(
            rel_under_with("/private/var/ws/a.ts", "/var/ws", false),
            None
        );
    }

    #[test]
    fn changes_update_the_list_in_place() {
        let dir = TempDir::new("changes");
        let root = dir.root();
        let kept = dir.file("src/kept.ts");
        fs::write(dir.0.join(".gitignore"), "out/\n").unwrap();
        let mut f = Files {
            mtimes: [
                ("src/kept.ts".to_string(), 1),
                ("old/gone.ts".to_string(), 1),
            ]
            .into_iter()
            .collect(),
            ignore: root_ignore(&root),
        };
        let new = dir.file("src/new.ts");
        let ignored = dir.file("out/build.js");
        let gone = dir.0.join("old").to_string_lossy().to_string();
        let changes = [kept, new, ignored, gone]
            .iter()
            .map(|p| classify(&root, p, &f))
            .collect::<Vec<_>>();
        assert!(!changes.iter().any(|c| matches!(c, Change::Rebuild)));
        apply(&mut f, changes);
        let mut listed: Vec<&str> = f.mtimes.keys().map(String::as_str).collect();
        listed.sort();
        assert_eq!(listed, vec!["src/kept.ts", "src/new.ts"]);
        assert!(f.mtimes["src/kept.ts"] > 1);
    }

    #[test]
    fn a_new_folder_or_gitignore_rebuilds() {
        let dir = TempDir::new("rebuild");
        let root = dir.root();
        let f = files(&[("a.ts", 1)]);
        dir.file("fresh/inside.ts");
        let fresh = dir.0.join("fresh").to_string_lossy().to_string();
        assert!(matches!(classify(&root, &fresh, &f), Change::Rebuild));
        let gi = dir.file(".gitignore");
        assert!(matches!(classify(&root, &gi, &f), Change::Rebuild));
        assert!(matches!(
            classify(&root, &dir.file("node_modules/x/i.js"), &f),
            Change::Skip
        ));
    }

    #[test]
    fn outside_a_repository_the_folder_is_walked() {
        let dir = TempDir::new("walk");
        dir.file("src/a.ts");
        dir.file("node_modules/pkg/index.js");
        let built = build(&dir.root()).unwrap();
        assert!(built.mtimes.contains_key("src/a.ts"));
        assert!(!built.mtimes.keys().any(|k| k.starts_with("node_modules/")));
    }

    #[test]
    fn a_repository_lists_tracked_and_untracked_files_but_not_ignored_ones() {
        let dir = TempDir::new("git");
        let git = |args: &[&str]| {
            Command::new("git")
                .args(args)
                .current_dir(&dir.0)
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        };
        if !git(&["init", "-q"]) {
            return; // No git here: the walk is covered above.
        }
        fs::write(dir.0.join(".gitignore"), "*.log\n").unwrap();
        dir.file("tracked.ts");
        assert!(git(&["add", "tracked.ts", ".gitignore"]));
        dir.file("untracked.ts");
        dir.file("debug.log");
        let built = build(&dir.root()).unwrap();
        let mut listed: Vec<&str> = built.mtimes.keys().map(String::as_str).collect();
        listed.sort();
        assert_eq!(listed, vec![".gitignore", "tracked.ts", "untracked.ts"]);
    }
}
