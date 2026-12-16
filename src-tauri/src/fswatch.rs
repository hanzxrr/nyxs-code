use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, Listener};

use crate::walk::IgnoredDirs;

#[path = "git_state.rs"]
mod git_state;
#[cfg(not(target_os = "linux"))]
use git_state::extra_git_watches;
use git_state::{dirs_below, git_state_dirs, is_git_state, norm, rel_to, GitDirs};

/// What a watcher says: the event (`fs-change` or `git-change`), the project folder, as the
/// app gave it, so each subscriber hears about its own project only, and for `fs-change` what
/// is known of the files.
type Emit = Arc<dyn Fn(&'static str, &str, Files) + Send + Sync>;

#[derive(Debug, Default, PartialEq)]
struct Files {
    /// The paths that changed; `None`: unknown, or too many to list.
    paths: Option<Vec<String>>,
    /// All of them are in folders git ignores: nothing git says of the project changed.
    ignored: bool,
}

/// A burst of changes is reported once it has been quiet this long…
const QUIET: Duration = Duration::from_millis(250);
/// …or this long after it started, if it never goes quiet (a build writing all the time).
const MAX_WAIT: Duration = Duration::from_secs(1);
/// Past this many paths in one report, they aren't listed: the listener reads everything again.
const MAX_PATHS: usize = 1000;
/// The page is sent the paths only up to this many: it only asks whether one file or folder is
/// among them (the video editor's timeline.json, its media folder), and a build's thousand paths
/// a second cost it a JSON parse each time. More reads as "unknown", which is always safe.
const PAGE_MAX_PATHS: usize = 32;

/// The project's paths changed since the last report, without repeats.
#[derive(Default)]
struct Changed {
    paths: Vec<String>,
    seen: std::collections::HashSet<String>,
    overflow: bool,
    /// One of them is outside the folders git ignores.
    matters: bool,
    /// Which folders git leaves out (the project's `.gitignore` files). A build writes in them
    /// for minutes, whatever they're called (`target-test`), and the Git bar read the whole
    /// repository again every second of it.
    ignored: IgnoredDirs,
    /// The project folder as the app gave it and as the system resolves it (`root_forms`).
    roots: Vec<PathBuf>,
}

impl Changed {
    fn of(project: &Path) -> Self {
        let mut roots = vec![project.to_path_buf()];
        if let Ok(real) = fs::canonicalize(project) {
            let real = real.to_string_lossy();
            let real = PathBuf::from(real.strip_prefix(r"\\?\").unwrap_or(&real));
            if !roots.contains(&real) {
                roots.push(real);
            }
        }
        Changed {
            ignored: IgnoredDirs::of(project),
            roots,
            ..Default::default()
        }
    }

    /// Whether `path` is in an output folder the project walk leaves out (`walk::OUTPUT_DIRS`):
    /// its changes aren't the project's, like those in `node_modules` (`is_project_change`).
    fn skips(&mut self, path: &Path) -> bool {
        let Some((root, rel)) = self
            .roots
            .iter()
            .find_map(|r| Some((r.clone(), path.strip_prefix(r).ok()?.to_path_buf())))
        else {
            return false;
        };
        self.ignored.skips(&root, &rel.to_string_lossy())
    }

    fn add(&mut self, path: &Path) {
        self.matters = self.matters || !self.ignored.holds(path);
        if self.overflow {
            return;
        }
        let p = path.to_string_lossy().into_owned();
        if self.seen.insert(p.clone()) {
            self.paths.push(p);
        }
        if self.paths.len() > MAX_PATHS {
            self.overflow = true;
            self.paths.clear();
            self.seen.clear();
        }
    }

    /// What to report: `None` when nothing changed since the last report (its changes came
    /// after the burst's wait but before it was reported, so they went with it), else the paths,
    /// themselves `None` past `MAX_PATHS`.
    fn take(&mut self) -> Option<Files> {
        let overflow = std::mem::take(&mut self.overflow);
        let ignored = !std::mem::take(&mut self.matters);
        self.ignored.forget();
        self.seen.clear();
        let paths = std::mem::take(&mut self.paths);
        if paths.is_empty() && !overflow {
            return None;
        }
        Some(Files {
            paths: (!overflow).then_some(paths),
            ignored,
        })
    }
}

/// The payload the page gets: `fs-change` is `{ root, paths?, ignored? }` (`paths` absolute, only
/// when known and at most `PAGE_MAX_PATHS`; `ignored` only when true); `git-change` is the root
/// alone. The file index gets the whole list in Rust (`file_index::on_fs_change`).
fn payload(event: &str, root: &str, files: &Files) -> serde_json::Value {
    if event != "fs-change" {
        return serde_json::Value::String(root.to_string());
    }
    let mut out = serde_json::json!({ "root": root });
    if let Some(paths) = files.paths.as_ref().filter(|p| p.len() <= PAGE_MAX_PATHS) {
        out["paths"] = paths.clone().into();
    }
    if files.ignored {
        out["ignored"] = true.into();
    }
    out
}

/// One project folder's watcher: the system's file events for a folder on this PC, or the
/// helper's watch on a remote machine.
enum Watch {
    Local(#[allow(dead_code)] Arc<Mutex<RecommendedWatcher>>),
    Remote { host: String, id: String },
}

impl Watch {
    /// A local watcher stops when dropped; a remote one is told to.
    fn stop(self) {
        if let Watch::Remote { host, id } = self {
            stop_remote_watch(host, id);
        }
    }
}

/// Every folder watched, by the path the app gave. Several at once: the project on screen and
/// those of chats working in the background each have their own.
fn watches() -> &'static Mutex<HashMap<String, Watch>> {
    static WATCHES: OnceLock<Mutex<HashMap<String, Watch>>> = OnceLock::new();
    WATCHES.get_or_init(Default::default)
}

/// The folders watched now, as the app gave them: their `fs-change` events can be trusted to
/// say when something in them changed (`file_index.rs`).
pub(crate) fn watched_roots() -> Vec<String> {
    watches()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .keys()
        .cloned()
        .collect()
}

/// Folders whose changes the Files panel doesn't show. Build output (`target`, `dist`…) only
/// when the project walk leaves it out (`Changed::skips`).
fn is_ignored_name(name: &str) -> bool {
    matches!(name, ".git" | "node_modules" | ".next")
}

/// The ways the project folder can show up in the system's events: as the app gave it, and as
/// the system resolves it (macOS reports `/private/var/…` for `/var/…`).
fn root_forms(root: &Path) -> Vec<String> {
    let mut forms = vec![norm(root)];
    if let Ok(real) = fs::canonicalize(root) {
        let real = real.to_string_lossy();
        let real = norm(Path::new(real.strip_prefix(r"\\?\").unwrap_or(&real)));
        if !forms.contains(&real) {
            forms.push(real);
        }
    }
    forms
}

/// Whether a change at `path` is one of the project's files: inside the project and not in a
/// folder the Files panel leaves out. Only the part below the project counts, so a project
/// under `D:\dist\app` or `~/target/x` still has changes; the repository's folders outside it
/// (a linked worktree's) never do.
fn is_project_change(path: &Path, roots: &[String]) -> bool {
    let p = norm(path);
    roots.iter().any(|r| match rel_to(&p, r) {
        Some(rel) => !rel.split('/').any(is_ignored_name),
        None => p == *r,
    })
}

/// Nyxs' own state (the shadow-git snapshots live under `~/.nyxs/projects`): never watched as
/// the project's repository.
fn is_nyxs_state(path: &Path) -> bool {
    let p = norm(path);
    let roots = [
        std::env::var_os("NYXS_PROJECTS_ROOT")
            .filter(|r| !r.is_empty())
            .map(PathBuf::from),
        crate::project_paths::home_dir().map(|h| h.join(".nyxs")),
    ];
    roots.into_iter().flatten().any(|r| {
        let r = norm(&r);
        p == r || rel_to(&p, &r).is_some()
    })
}

/// The repository the project belongs to, unless it is one of Nyxs' own (`is_nyxs_state`).
fn find_git_dirs(project: &Path) -> Option<GitDirs> {
    git_state::find_git_dirs(project)
        .filter(|d| !is_nyxs_state(&d.git_dir) && !is_nyxs_state(&d.common_dir))
}

/// Emits `event` once things settle (`QUIET`), or `MAX_WAIT` after the first change if they
/// never do: a checkout touches many files in a burst, and a build or a log keeps writing.
fn emit_debounced(
    emit: Emit,
    rx: mpsc::Receiver<()>,
    event: &'static str,
    root: String,
    changed: Option<Arc<Mutex<Changed>>>,
) {
    std::thread::spawn(move || {
        while rx.recv().is_ok() {
            let deadline = std::time::Instant::now() + MAX_WAIT;
            loop {
                let left = deadline.saturating_duration_since(std::time::Instant::now());
                if left.is_zero() || rx.recv_timeout(QUIET.min(left)).is_err() {
                    break;
                }
            }
            let files = match &changed {
                Some(c) => match c.lock().unwrap_or_else(|e| e.into_inner()).take() {
                    Some(files) => files,
                    None => continue,
                },
                None => Files::default(),
            };
            emit(event, &root, files);
        }
    });
}

/// Folders inotify isn't asked to watch: those the Files panel leaves out, and the generated
/// ones that can hold tens of thousands of folders (each costs a watch): `node_modules` and the
/// like, and the output folders the project walk leaves out (`target` once git ignores it).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn skip_watching(root: &Path, dir: &Path, ignored: &mut IgnoredDirs) -> bool {
    let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if is_ignored_name(name) || crate::walk::IGNORED_DIRS.contains(&name) {
        return true;
    }
    crate::walk::OUTPUT_DIRS.contains(&name)
        && dir
            .strip_prefix(root)
            .is_ok_and(|rel| ignored.skips(root, &rel.to_string_lossy()))
}

/// The folders to watch one by one where each costs a watch from the user's inotify limit
/// (`fs.inotify.max_user_watches`, Linux): the project's, without `node_modules`, `target` and
/// the like; and the repository's state (its top folders, logs and refs), not its objects.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn linux_watch_dirs(root: &Path, git: Option<&GitDirs>) -> Vec<PathBuf> {
    let ignored = std::cell::RefCell::new(IgnoredDirs::of(root));
    let mut dirs = dirs_below(root, &|d| skip_watching(root, d, &mut ignored.borrow_mut()));
    if let Some(g) = git {
        dirs.extend(git_state_dirs(g));
    }
    dirs.retain(|d| d.is_dir());
    dirs.sort();
    dirs.dedup();
    dirs
}

#[cfg(target_os = "linux")]
fn watch_one(w: &mut RecommendedWatcher, dir: &Path) -> Result<(), String> {
    let out_of_watches = |e: &notify::Error| match &e.kind {
        notify::ErrorKind::MaxFilesWatch => true,
        notify::ErrorKind::Io(io) => io.raw_os_error() == Some(libc::ENOSPC),
        _ => false,
    };
    match w.watch(dir, RecursiveMode::NonRecursive) {
        Err(e) if out_of_watches(&e) => Err(format!(
            "inotify is out of watches ({e}): fs.inotify.max_user_watches is too low for this project"
        )),
        // A folder that disappears while being added is fine.
        _ => Ok(()),
    }
}

/// One watch per folder (see `linux_watch_dirs`), the project's own first: a folder that's gone
/// or can't be read is an error, not a watcher that never says anything.
#[cfg(target_os = "linux")]
fn add_watches(
    w: &mut RecommendedWatcher,
    root: &Path,
    git: Option<&GitDirs>,
) -> Result<(), String> {
    w.watch(root, RecursiveMode::NonRecursive)
        .map_err(|e| format!("watch failed: {e}"))?;
    for dir in linux_watch_dirs(root, git) {
        watch_one(w, &dir)?;
    }
    Ok(())
}

/// One recursive watch, which costs the same whatever the project's size, plus the git folders
/// outside it.
#[cfg(not(target_os = "linux"))]
fn add_watches(
    w: &mut RecommendedWatcher,
    root: &Path,
    git: Option<&GitDirs>,
) -> Result<(), String> {
    w.watch(root, RecursiveMode::Recursive)
        .map_err(|e| format!("watch failed: {e}"))?;
    if let Some(dirs) = git {
        for dir in extra_git_watches(root, dirs) {
            if let Err(e) = w.watch(&dir, RecursiveMode::Recursive) {
                log::warn!("couldn't watch {}: {e}", dir.display());
            }
        }
    }
    Ok(())
}

/// Linux: a folder that appears (made there or renamed into place) gets its watches. Ends with
/// the watcher, whose callback holds the other end of `rx`.
#[cfg(target_os = "linux")]
fn watch_new_dirs(
    watcher: std::sync::Weak<Mutex<RecommendedWatcher>>,
    rx: mpsc::Receiver<PathBuf>,
    root: PathBuf,
    roots: Vec<String>,
    git: Option<GitDirs>,
) {
    std::thread::spawn(move || {
        let refs = git.as_ref().map(|g| norm(&g.common_dir.join("refs")));
        while let Ok(p) = rx.recv() {
            if !p.is_dir() {
                continue;
            }
            let in_refs = refs
                .as_ref()
                .is_some_and(|r| rel_to(&norm(&p), r).is_some());
            // A `.gitignore` may have changed since the last folder: its rules are read again.
            let ignored = std::cell::RefCell::new(IgnoredDirs::of(&root));
            let skip = |d: &Path| skip_watching(&root, d, &mut ignored.borrow_mut());
            let dirs = if in_refs {
                dirs_below(&p, &|_| false)
            } else if is_project_change(&p, &roots) && !skip(&p) {
                dirs_below(&p, &skip)
            } else {
                continue;
            };
            let Some(w) = watcher.upgrade() else { return };
            let mut w = w.lock().unwrap_or_else(|e| e.into_inner());
            for d in dirs {
                if let Err(e) = watch_one(&mut w, &d) {
                    log::warn!("{e}");
                    break;
                }
            }
        }
    });
}

fn start_local_watch(path: &str, emit: Emit) -> Result<Watch, String> {
    let root = Path::new(path);
    let roots = root_forms(root);
    let (tx, rx) = mpsc::channel::<()>();
    let (git_tx, git_rx) = mpsc::channel::<()>();
    // Changes to the repository's state (commits, checkouts, pulls, stashes, also made in an
    // outside terminal) get their own event: the Files panel doesn't care about `.git`.
    let git_dirs = find_git_dirs(root);
    let watched_git = git_dirs.clone();
    let event_roots = roots.clone();
    let (dir_tx, dir_rx) = mpsc::channel::<PathBuf>();
    let changed = Arc::new(Mutex::new(Changed::of(root)));
    let event_changed = changed.clone();

    let watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
        let ev = match res {
            Ok(ev) => ev,
            Err(e) => {
                log::warn!("file watcher: {e}");
                return;
            }
        };
        let mut project = ev
            .paths
            .iter()
            .filter(|p| is_project_change(p, &event_roots))
            .peekable();
        if project.peek().is_some() {
            let mut c = event_changed.lock().unwrap_or_else(|e| e.into_inner());
            let mut any = false;
            for p in project {
                if !c.skips(p) {
                    c.add(p);
                    any = true;
                }
            }
            drop(c);
            if any {
                let _ = tx.send(());
            }
        }
        if let Some(dirs) = &watched_git {
            if ev.paths.iter().any(|p| is_git_state(p, dirs)) {
                let _ = git_tx.send(());
            }
        }
        if cfg!(target_os = "linux")
            && matches!(
                ev.kind,
                notify::EventKind::Create(_)
                    | notify::EventKind::Modify(notify::event::ModifyKind::Name(_))
            )
        {
            for p in ev.paths {
                let _ = dir_tx.send(p);
            }
        }
    })
    .map_err(|e| format!("watcher init failed: {e}"))?;
    let watcher = Arc::new(Mutex::new(watcher));
    add_watches(
        &mut watcher.lock().unwrap_or_else(|e| e.into_inner()),
        root,
        git_dirs.as_ref(),
    )?;
    #[cfg(target_os = "linux")]
    watch_new_dirs(
        Arc::downgrade(&watcher),
        dir_rx,
        root.to_path_buf(),
        roots,
        git_dirs,
    );
    #[cfg(not(target_os = "linux"))]
    drop((dir_rx, roots));

    emit_debounced(
        emit.clone(),
        rx,
        "fs-change",
        path.to_string(),
        Some(changed),
    );
    emit_debounced(emit, git_rx, "git-change", path.to_string(), None);
    Ok(Watch::Local(watcher))
}

/// The helper sends a project's file changes under the watch's id and its repository's ones
/// under this one.
fn git_watch_id(id: &str) -> String {
    format!("{id}:git")
}

fn stop_remote_watch(host: String, id: String) {
    std::thread::spawn(move || {
        if let Some(c) = crate::remote::existing_conn(&host) {
            c.drop_watch(&id);
            c.drop_watch(&git_watch_id(&id));
            let _ = c.call(
                "unwatch",
                serde_json::json!({ "watch": id }),
                Some(Duration::from_secs(5)),
            );
        }
    });
}

/// A remote project: the helper on its machine watches it and says when it changed.
fn start_remote_watch(
    emit: Emit,
    path: &str,
    r: crate::remote::RemotePath,
) -> Result<Watch, String> {
    let conn = crate::remote::conn_for(&r.host).map_err(String::from)?;
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    let id = format!(
        "w{}",
        NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    );
    for (watch_id, event) in [(id.clone(), "fs-change"), (git_watch_id(&id), "git-change")] {
        let (emit, root) = (emit.clone(), path.to_string());
        conn.on_watch(
            &watch_id,
            Arc::new(move || emit(event, &root, Files::default())),
        );
    }
    if let Err(e) = conn.call(
        "watch",
        serde_json::json!({ "watch": id, "root": r.path }),
        Some(Duration::from_secs(20)),
    ) {
        conn.drop_watch(&id);
        conn.drop_watch(&git_watch_id(&id));
        return Err(String::from(e));
    }
    Ok(Watch::Remote { host: r.host, id })
}

/// The machine a `remote-status` event says just connected.
fn connected_host(payload: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(payload).ok()?;
    if v.get("state")?.as_str()? != "connected" {
        return None;
    }
    v.get("host")?.as_str().map(str::to_string)
}

/// After a machine connects again (a suspend, a dropped network), its helper is a new one that
/// knows none of the old watches, and they'd stay silent: each is made again on the new
/// connection. One that the app stopped in the meantime is left stopped.
fn rearm_remote_watches(host: &str, emit: Emit) {
    let stale: Vec<(String, String)> = watches()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .filter_map(|(root, w)| match w {
            Watch::Remote { host: h, id } if h == host => Some((root.clone(), id.clone())),
            _ => None,
        })
        .collect();
    for (root, old_id) in stale {
        let Some(r) = crate::remote::parse(&root) else {
            continue;
        };
        match start_remote_watch(emit.clone(), &root, r) {
            Ok(new) => {
                let mut map = watches().lock().unwrap_or_else(|e| e.into_inner());
                let still =
                    matches!(map.get(&root), Some(Watch::Remote { id, .. }) if *id == old_id);
                if still {
                    // The old watch's helper is gone with its connection: nothing to tell it.
                    map.insert(root, new);
                } else {
                    drop(map);
                    new.stop();
                }
            }
            Err(e) => log::warn!("couldn't watch {root} again after reconnecting: {e}"),
        }
    }
}

fn listen_for_reconnects(app: &AppHandle, emit: Emit) {
    static LISTENING: OnceLock<()> = OnceLock::new();
    if LISTENING.set(()).is_err() {
        return;
    }
    app.listen_any("remote-status", move |event| {
        let Some(host) = connected_host(event.payload()) else {
            return;
        };
        // The event comes while the connection is still being stored: wait for it elsewhere.
        let emit = emit.clone();
        std::thread::spawn(move || rearm_remote_watches(&host, emit));
    });
}

/// Watches the project folder `path` (on this PC or `ssh://`), alongside any other already
/// watched. Started again for the same folder (the app retrying), the old watch is replaced.
#[tauri::command(async)]
pub fn fs_watch_start(app: AppHandle, path: String) -> Result<(), String> {
    let emit: Emit = {
        let app = app.clone();
        Arc::new(move |event, root, files| {
            let _ = app.emit(event, payload(event, root, &files));
            // After the page has its event: the index may read the disk for each path.
            if event == "fs-change" {
                crate::file_index::on_fs_change(root, files.paths.as_deref());
            }
        })
    };
    listen_for_reconnects(&app, emit.clone());
    let old = watches()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&path);
    if let Some(old) = old {
        old.stop();
    }
    let watch = match crate::remote::parse(&path) {
        Some(r) => start_remote_watch(emit, &path, r)?,
        None => start_local_watch(&path, emit)?,
    };
    let old = watches()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(path, watch);
    if let Some(old) = old {
        old.stop();
    }
    Ok(())
}

/// Stops watching the folder `path`, or every folder when none is given.
#[tauri::command]
pub fn fs_watch_stop(path: Option<String>) -> Result<(), String> {
    let stopped: Vec<Watch> = {
        let mut map = watches().lock().unwrap_or_else(|e| e.into_inner());
        match path {
            Some(p) => map.remove(&p).into_iter().collect(),
            None => map.drain().map(|(_, w)| w).collect(),
        }
    };
    for w in stopped {
        w.stop();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "nyxs-fswatch-{tag}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn finds_the_repository_from_the_project_or_a_parent() {
        let repo = temp_dir("repo");
        fs::create_dir_all(repo.join(".git")).unwrap();
        fs::create_dir_all(repo.join("app")).unwrap();
        let expected = GitDirs {
            git_dir: repo.join(".git"),
            common_dir: repo.join(".git"),
        };
        assert_eq!(find_git_dirs(&repo), Some(expected.clone()));
        assert_eq!(find_git_dirs(&repo.join("app")), Some(expected.clone()));
        // Inside the project the main watch already sees `.git`; from a subfolder it doesn't.
        assert!(git_state::extra_git_watches(&repo, &expected).is_empty());
        assert_eq!(
            git_state::extra_git_watches(&repo.join("app"), &expected),
            [repo.join(".git")]
        );
        let _ = fs::remove_dir_all(&repo);
    }

    #[test]
    fn follows_a_linked_worktree_to_its_git_folders() {
        let base = temp_dir("worktree");
        let main = base.join("main");
        let wt_git = main.join(".git").join("worktrees").join("feature");
        fs::create_dir_all(&wt_git).unwrap();
        fs::write(wt_git.join("commondir"), "../..\n").unwrap();
        let wt = base.join("feature");
        fs::create_dir_all(&wt).unwrap();
        fs::write(
            wt.join(".git"),
            format!("gitdir: {}\n", wt_git.to_string_lossy().replace('\\', "/")),
        )
        .unwrap();

        let dirs = find_git_dirs(&wt).unwrap();
        assert_eq!(norm(&dirs.git_dir), norm(&wt_git));
        assert_eq!(norm(&dirs.common_dir), norm(&main.join(".git")));
        // The worktree's own folder sits inside the common one: one watch covers both.
        let extra: Vec<String> = git_state::extra_git_watches(&wt, &dirs)
            .iter()
            .map(|d| norm(d))
            .collect();
        assert_eq!(extra, [norm(&main.join(".git"))]);

        assert!(is_git_state(&wt_git.join("HEAD"), &dirs));
        assert!(is_git_state(&main.join(".git/refs/heads/feature"), &dirs));
        // Another worktree's checkout isn't this project's.
        assert!(!is_git_state(
            &main.join(".git/worktrees/other/HEAD"),
            &dirs
        ));
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn only_state_files_count_as_a_git_change() {
        let git = PathBuf::from(if cfg!(windows) {
            r"C:\p\.git"
        } else {
            "/p/.git"
        });
        let dirs = GitDirs {
            git_dir: git.clone(),
            common_dir: git.clone(),
        };
        for yes in [
            "HEAD",
            "index",
            "packed-refs",
            "FETCH_HEAD",
            "ORIG_HEAD",
            "logs/HEAD",
            "refs/heads/main",
            "refs/stash",
            "logs/refs/stash",
            "reftable/tables.list",
        ] {
            assert!(is_git_state(&git.join(yes), &dirs), "{yes}");
        }
        for no in [
            "objects/ab/cdef",
            "index.lock",
            "refs/heads/main.lock",
            "config",
            "worktrees/other/HEAD",
        ] {
            assert!(!is_git_state(&git.join(no), &dirs), "{no}");
        }
        assert!(!is_git_state(
            &git.with_file_name("src").join("HEAD"),
            &dirs
        ));
    }

    #[test]
    fn nyxs_own_snapshot_repositories_are_not_the_project() {
        let home = crate::project_paths::home_dir().unwrap();
        assert!(is_nyxs_state(
            &home
                .join(".nyxs")
                .join("projects")
                .join("D--app")
                .join("snapshots")
        ));
        assert!(!is_nyxs_state(&home.join("code").join("app").join(".git")));
    }

    fn git(dir: &Path, args: &[&str]) {
        let ok = std::process::Command::new("git")
            .args([
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "-c",
                "commit.gpgsign=false",
            ])
            .args(args)
            .current_dir(dir)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        assert!(ok, "git {args:?} failed");
    }

    #[test]
    fn a_real_commit_and_checkout_are_seen() {
        // The real path: macOS's temp dir is a symlink (/var → /private/var) and FSEvents reports
        // the resolved one, which wouldn't match the git dirs found under the symlinked path.
        // Only there: on Windows canonicalize adds a \\?\ prefix that git doesn't need.
        let repo = temp_dir("live");
        let repo = if cfg!(target_os = "macos") {
            fs::canonicalize(&repo).unwrap()
        } else {
            repo
        };
        git(&repo, &["init", "-q", "-b", "main"]);
        git(&repo, &["commit", "-q", "--allow-empty", "-m", "one"]);
        let dirs = find_git_dirs(&repo).unwrap();
        let (tx, rx) = mpsc::channel::<PathBuf>();
        let watched = dirs.clone();
        let mut watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
            if let Ok(ev) = res {
                for p in ev.paths.into_iter().filter(|p| is_git_state(p, &watched)) {
                    let _ = tx.send(p);
                }
            }
        })
        .unwrap();
        watcher.watch(&repo, RecursiveMode::Recursive).unwrap();
        std::thread::sleep(Duration::from_millis(200));

        for args in [
            &["commit", "-q", "--allow-empty", "-m", "two"][..],
            &["checkout", "-q", "-b", "other"][..],
        ] {
            while rx.try_recv().is_ok() {}
            git(&repo, args);
            assert!(
                rx.recv_timeout(Duration::from_secs(5)).is_ok(),
                "no git change seen for {args:?}"
            );
        }
        drop(watcher);
        let _ = fs::remove_dir_all(&repo);
    }

    /// What a watcher emits, as (event, root), into a channel.
    fn recorder() -> (Emit, mpsc::Receiver<(String, String)>) {
        let (tx, rx) = mpsc::channel();
        let tx = Mutex::new(tx);
        let emit: Emit = Arc::new(move |event, root, _files| {
            let _ = tx
                .lock()
                .unwrap()
                .send((event.to_string(), root.to_string()));
        });
        (emit, rx)
    }

    #[test]
    fn a_change_names_its_paths_once_and_not_too_many() {
        let mut c = Changed::default();
        assert_eq!(c.take(), None, "nothing to report");
        c.add(Path::new("/p/a.ts"));
        c.add(Path::new("/p/a.ts"));
        c.add(Path::new("/p/b.ts"));
        let some = |paths: &[&str]| Files {
            paths: Some(paths.iter().map(|p| p.to_string()).collect()),
            ignored: false,
        };
        assert_eq!(c.take(), Some(some(&["/p/a.ts", "/p/b.ts"])));
        assert_eq!(c.take(), None);
        for i in 0..=MAX_PATHS {
            c.add(Path::new(&format!("/p/{i}.ts")));
        }
        assert_eq!(
            c.take(),
            Some(Files::default()),
            "too many: listed as unknown"
        );
        assert_eq!(
            payload("fs-change", "/p", &some(&["/p/a.ts"])),
            serde_json::json!({ "root": "/p", "paths": ["/p/a.ts"] })
        );
        assert_eq!(
            payload("fs-change", "/p", &Files::default()),
            serde_json::json!({ "root": "/p" })
        );
        assert_eq!(
            payload("git-change", "/p", &Files::default()),
            serde_json::json!("/p")
        );
    }

    #[test]
    fn the_page_gets_a_few_paths_and_never_a_build_full() {
        let root = if cfg!(windows) {
            r"C:\Users\me\code\app"
        } else {
            "/home/me/code/app"
        };
        let burst = |n: usize| Files {
            paths: Some(
                (0..n)
                    .map(|i| {
                        Path::new(root)
                            .join("target")
                            .join("debug")
                            .join("deps")
                            .join(format!("libsomething-{i:016x}.rmeta"))
                            .to_string_lossy()
                            .into_owned()
                    })
                    .collect(),
            ),
            ignored: false,
        };
        let bytes = |v: serde_json::Value| v.to_string().len();
        let full = burst(MAX_PATHS);
        let before = bytes(serde_json::json!({ "root": root, "paths": full.paths }));
        let after = bytes(payload("fs-change", root, &full));
        eprintln!(
            "fs-change payload for a {MAX_PATHS}-file burst: {before} bytes before, {after} after"
        );
        assert_eq!(after, bytes(serde_json::json!({ "root": root })));
        // A small change still names its paths: the video editor asks whether timeline.json is one.
        let few = burst(PAGE_MAX_PATHS);
        assert_eq!(
            payload("fs-change", root, &few)["paths"]
                .as_array()
                .map(Vec::len),
            Some(PAGE_MAX_PATHS)
        );
    }

    #[test]
    fn says_when_only_folders_git_ignores_changed() {
        let repo = temp_dir("ignored");
        let app = repo.join("app");
        for d in [".git", "app/src", "app/target-test/debug", "app/kept"] {
            fs::create_dir_all(repo.join(d)).unwrap();
        }
        fs::write(repo.join(".gitignore"), "app/target-*\nkept/\n").unwrap();
        fs::write(app.join(".gitignore"), "!kept/\n*.log\n").unwrap();
        let mut c = Changed::of(&app);
        let mut ignored = |paths: &[PathBuf]| {
            for p in paths {
                c.add(p);
            }
            c.take().unwrap().ignored
        };
        let built = app.join("target-test").join("debug").join("a.o");
        assert!(ignored(&[built.clone(), app.join("target-test")]));
        assert!(!ignored(&[built.clone(), app.join("src").join("a.ts")]));
        // A closer .gitignore brought the folder back.
        assert!(!ignored(&[app.join("kept").join("a.ts")]));
        // Ignored by a file rule, but git may have it all the same.
        assert!(!ignored(&[app.join("a.log")]));
        assert!(!ignored(&[app.join(".gitignore")]));
        let many: Vec<PathBuf> = (0..=MAX_PATHS)
            .map(|i| built.with_file_name(format!("{i}.o")))
            .collect();
        assert!(ignored(&many), "too many to list, and still ignored");
        // The rules are read again after each report.
        fs::write(repo.join(".gitignore"), "").unwrap();
        assert!(!ignored(&[built]));
        assert_eq!(
            payload(
                "fs-change",
                "/p",
                &Files {
                    paths: None,
                    ignored: true
                }
            ),
            serde_json::json!({ "root": "/p", "ignored": true })
        );
        let _ = fs::remove_dir_all(&repo);
    }

    #[test]
    fn changes_in_output_folders_count_only_where_the_walk_goes() {
        let repo = temp_dir("output");
        for d in [".git", "src/app/build", "web/dist", "target/debug"] {
            fs::create_dir_all(repo.join(d)).unwrap();
        }
        fs::write(repo.join("web").join(".gitignore"), "dist/\n").unwrap();
        fs::write(repo.join("target").join("CACHEDIR.TAG"), "Signature\n").unwrap();
        let mut c = Changed::of(&repo);
        assert!(!c.skips(&repo.join("src/app/build/page.tsx")));
        assert!(c.skips(&repo.join("web/dist/bundle.js")));
        assert!(c.skips(&repo.join("target/debug/out.o")));
        assert!(!c.skips(&repo.join("web/src/a.ts")));
        // Outside the project nothing is decided here.
        assert!(!c.skips(&repo.with_file_name("elsewhere").join("dist/x.js")));
        let _ = fs::remove_dir_all(&repo);
    }

    #[test]
    fn changes_that_never_stop_are_still_reported() {
        let (tx, rx) = mpsc::channel();
        let (emit, got) = recorder();
        emit_debounced(emit, rx, "git-change", "/p".into(), None);
        let started = std::time::Instant::now();
        let mut reported = None;
        // A change every 100 ms: never quiet for 250 ms.
        while started.elapsed() < MAX_WAIT * 3 {
            let _ = tx.send(());
            std::thread::sleep(Duration::from_millis(100));
            if let Ok(r) = got.try_recv() {
                reported = Some((r, started.elapsed()));
                break;
            }
        }
        let ((event, _), after) = reported.expect("reported while changes went on");
        assert_eq!(event, "git-change");
        assert!(after < MAX_WAIT * 2, "{after:?}");
    }

    /// The next file change reported, skipping any other event.
    fn next_change(rx: &mpsc::Receiver<(String, String)>, wait: Duration) -> Option<String> {
        let until = std::time::Instant::now() + wait;
        loop {
            let left = until.checked_duration_since(std::time::Instant::now())?;
            match rx.recv_timeout(left) {
                Ok((event, root)) if event == "fs-change" => return Some(root),
                Ok(_) => continue,
                Err(_) => return None,
            }
        }
    }

    #[test]
    fn each_folder_has_its_own_watcher_and_says_which_it_is() {
        let base = temp_dir("roots");
        let base = if cfg!(target_os = "macos") {
            fs::canonicalize(&base).unwrap()
        } else {
            base
        };
        // The first project sits under a folder named like an ignored one.
        let on_screen = base.join("dist").join("app");
        let background = base.join("other");
        fs::create_dir_all(on_screen.join("src")).unwrap();
        fs::create_dir_all(&background).unwrap();
        let (a, b) = (
            on_screen.to_string_lossy().to_string(),
            background.to_string_lossy().to_string(),
        );
        let (emit, rx) = recorder();
        let watch_a = start_local_watch(&a, emit.clone()).unwrap();
        let watch_b = start_local_watch(&b, emit).unwrap();
        // macOS' FSEvents can report the folders' creation late, after the watchers start; those
        // would pass for the writes below.
        std::thread::sleep(Duration::from_millis(400));
        while rx.try_recv().is_ok() {}

        fs::write(on_screen.join("src").join("a.ts"), "x").unwrap();
        assert_eq!(
            next_change(&rx, Duration::from_secs(5)).as_deref(),
            Some(a.as_str())
        );
        fs::write(background.join("b.ts"), "x").unwrap();
        // FSEvents may report a.ts's write a second time, late; skip those.
        let until = std::time::Instant::now() + Duration::from_secs(5);
        let mut from_b = None;
        while let Some(left) = until.checked_duration_since(std::time::Instant::now()) {
            match next_change(&rx, left) {
                Some(root) if root == a => continue,
                other => {
                    from_b = other;
                    break;
                }
            }
        }
        assert_eq!(from_b.as_deref(), Some(b.as_str()));

        // Stopping the background one leaves the one on screen watched.
        drop(watch_b);
        std::thread::sleep(Duration::from_millis(400));
        while rx.try_recv().is_ok() {}
        fs::write(background.join("b.ts"), "y").unwrap();
        fs::write(on_screen.join("src").join("a.ts"), "y").unwrap();
        assert_eq!(
            next_change(&rx, Duration::from_secs(5)).as_deref(),
            Some(a.as_str())
        );
        assert_eq!(next_change(&rx, Duration::from_millis(800)), None);
        drop(watch_a);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn only_the_part_below_the_project_decides_what_is_ignored() {
        let root = PathBuf::from(if cfg!(windows) {
            r"D:\dist\app"
        } else {
            "/home/me/target/x"
        });
        let roots = vec![norm(&root)];
        assert!(is_project_change(&root.join("src").join("a.ts"), &roots));
        assert!(is_project_change(&root, &roots));
        for ignored in ["node_modules", ".next", ".git"] {
            assert!(
                !is_project_change(&root.join(ignored).join("x.js"), &roots),
                "{ignored}"
            );
        }
        // A linked worktree's git folders, outside the project.
        assert!(!is_project_change(
            &root.with_file_name("main").join("a.ts"),
            &roots
        ));
    }

    #[test]
    fn inotify_watches_skip_generated_folders_and_git_objects() {
        let p = temp_dir("plan");
        for d in [
            "src/deep",
            "src/app/build",
            "node_modules/react/lib",
            "target/debug/deps",
            "build/out",
            ".git/objects/ab",
            ".git/refs/heads/feature",
            ".git/refs/tags",
            ".git/logs/refs",
        ] {
            fs::create_dir_all(p.join(d)).unwrap();
        }
        // Output folders follow git and cache tags; `src/app/build` is code.
        fs::write(p.join(".gitignore"), "/build/\n").unwrap();
        fs::write(p.join("target").join("CACHEDIR.TAG"), "Signature\n").unwrap();
        let git = find_git_dirs(&p).unwrap();
        let mut got: Vec<String> = linux_watch_dirs(&p, Some(&git))
            .iter()
            .map(|d| rel_to(&norm(d), &norm(&p)).unwrap_or_default())
            .collect();
        got.sort();
        let want = [
            "",
            ".git",
            ".git/logs",
            ".git/refs",
            ".git/refs/heads",
            ".git/refs/heads/feature",
            ".git/refs/tags",
            "src",
            "src/app",
            "src/app/build",
            "src/deep",
        ];
        assert_eq!(got, want);
        let _ = fs::remove_dir_all(&p);
    }

    #[test]
    fn a_machine_that_connects_again_is_told_apart() {
        assert_eq!(
            connected_host(r#"{"host":"vps","state":"connected","info":{}}"#).as_deref(),
            Some("vps")
        );
        for other in [
            r#"{"host":"vps","state":"disconnected"}"#,
            r#"{"host":"vps","state":"connecting"}"#,
            "not json",
        ] {
            assert_eq!(connected_host(other), None, "{other}");
        }
        assert_eq!(git_watch_id("w3"), "w3:git");
    }
}
