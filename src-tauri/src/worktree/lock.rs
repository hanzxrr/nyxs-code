//! The lock around `git worktree …`: git doesn't guard its worktree records against itself.

use std::fs;
use std::path::Path;

/// Who holds a repository's worktree lock: any number of readers or one writer.
#[derive(Default)]
struct RepoLock {
    readers: usize,
    writer: bool,
}

/// Per-repository locks around `git worktree …`, keyed by the repository's common git dir.
/// Git doesn't guard its worktree records against itself: an `add` or `prune` reads every
/// `.git/worktrees/*/commondir`, so parallel agents starting at once failed on the folder
/// another `add` had only half written. `list` only reads, so lists run together; everything
/// else waits for the others in the same repository. Other repositories never wait. Only the
/// git call waits; seeding the new tree still runs in parallel.
static WORKTREE_LOCKS: std::sync::Mutex<Option<std::collections::HashMap<String, RepoLock>>> =
    std::sync::Mutex::new(None);

static WORKTREE_FREED: std::sync::Condvar = std::sync::Condvar::new();

pub(crate) struct WorktreeGuard {
    key: String,
    write: bool,
}

impl Drop for WorktreeGuard {
    fn drop(&mut self) {
        let mut locks = WORKTREE_LOCKS.lock().unwrap_or_else(|e| e.into_inner());
        let map = locks.get_or_insert_with(Default::default);
        if let Some(lock) = map.get_mut(&self.key) {
            if self.write {
                lock.writer = false;
            } else {
                lock.readers = lock.readers.saturating_sub(1);
            }
            if !lock.writer && lock.readers == 0 {
                map.remove(&self.key);
            }
        }
        WORKTREE_FREED.notify_all();
    }
}

/// Takes the repository's lock (its key from `key`) for a `git worktree <args…>` call; `None`
/// for any other git command.
pub(crate) fn worktree_git_lock(
    args: &[&str],
    key: impl FnOnce() -> String,
) -> Option<WorktreeGuard> {
    if args.first() != Some(&"worktree") {
        return None;
    }
    let key = key();
    let write = args.get(1) != Some(&"list");
    let mut locks = WORKTREE_LOCKS.lock().unwrap_or_else(|e| e.into_inner());
    loop {
        let lock = locks
            .get_or_insert_with(Default::default)
            .entry(key.clone())
            .or_default();
        let free = if write {
            !lock.writer && lock.readers == 0
        } else {
            !lock.writer
        };
        if free {
            if write {
                lock.writer = true;
            } else {
                lock.readers += 1;
            }
            return Some(WorktreeGuard { key, write });
        }
        locks = WORKTREE_FREED
            .wait(locks)
            .unwrap_or_else(|e| e.into_inner());
    }
}

/// The common git dir of the repository `cwd` is in, read from the files (no git process), as
/// the key of its worktree lock. A linked worktree or a subfolder gives the same key as the main
/// checkout; outside a repository it's `cwd` itself.
pub(super) fn repo_lock_key(cwd: &Path) -> String {
    let start = fs::canonicalize(cwd).unwrap_or_else(|_| cwd.to_path_buf());
    for dir in start.ancestors() {
        let dotgit = dir.join(".git");
        if dotgit.is_dir() {
            return dotgit.to_string_lossy().into_owned();
        }
        if dotgit.is_file() {
            let Some(gitdir) = fs::read_to_string(&dotgit).ok().and_then(|t| {
                t.lines()
                    .find_map(|l| l.strip_prefix("gitdir:"))
                    .map(|p| dir.join(p.trim()))
            }) else {
                break;
            };
            let common = fs::read_to_string(gitdir.join("commondir"))
                .map(|c| gitdir.join(c.trim()))
                .unwrap_or(gitdir);
            let common = fs::canonicalize(&common).unwrap_or(common);
            return common.to_string_lossy().into_owned();
        }
    }
    start.to_string_lossy().into_owned()
}
