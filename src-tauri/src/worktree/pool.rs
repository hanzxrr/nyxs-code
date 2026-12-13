//! Clean worktrees kept for a project's next sessions.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use super::git::git;
use super::paths::{is_listed_worktree, remove_leftover, unique_name, worktree_path};

/// How many clean worktrees a project keeps for its next sessions, and for how long.
const WORKTREE_POOL_MAX: usize = 2;

const WORKTREE_POOL_TTL: Duration = Duration::from_secs(7 * 24 * 60 * 60);

const POOL_PREFIX: &str = "pool-";

/// One pool change at a time, so two sessions starting together don't take the same worktree.
static WORKTREE_POOL: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// The project's pooled worktrees (folders `pool-*` beside the sessions' that git lists), the
/// newest first, after removing those kept longer than `WORKTREE_POOL_TTL`.
pub(super) fn pooled_worktrees(ws: &Path, location: Option<&str>) -> Vec<PathBuf> {
    let probe = worktree_path(&ws.to_string_lossy(), "probe", location);
    let Some(root) = probe.parent() else {
        return Vec::new();
    };
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    let mut found: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !entry.file_name().to_string_lossy().starts_with(POOL_PREFIX) || !path.is_dir() {
            continue;
        }
        // Its `.git` file was touched when it was pooled (`pool_worktree`).
        let at = fs::metadata(path.join(".git"))
            .and_then(|m| m.modified())
            .unwrap_or(std::time::UNIX_EPOCH);
        if at.elapsed().is_ok_and(|age| age > WORKTREE_POOL_TTL) {
            drop_worktree(ws, &path);
            continue;
        }
        found.push((at, path));
    }
    found.sort_by_key(|f| std::cmp::Reverse(f.0));
    found
        .into_iter()
        .map(|(_, p)| p)
        .filter(|p| is_listed_worktree(ws, p))
        .collect()
}

fn drop_worktree(ws: &Path, path: &Path) {
    let path_str = path.to_string_lossy().to_string();
    if git(ws, &["worktree", "remove", "--force", &path_str]).is_err() && path.exists() {
        let _ = remove_leftover(path);
    }
}

/// Moves a pooled worktree to `path` and checks out `branch` there: the existing branch, or a
/// new one from `base`. False (with nothing left half done) when there's none or it didn't go.
pub(super) fn take_pooled_worktree(
    ws: &Path,
    path: &Path,
    branch: &str,
    base: Option<&str>,
    location: Option<&str>,
) -> bool {
    // The base as the project means it: in the pooled tree `HEAD` is the last session's commit.
    let base = match base {
        Some(b) => match git(ws, &["rev-parse", "--verify", &format!("{b}^{{commit}}")]) {
            Ok(commit) => Some(commit),
            Err(_) => return false,
        },
        None => None,
    };
    let _pool = WORKTREE_POOL.lock().unwrap_or_else(|e| e.into_inner());
    let path_str = path.to_string_lossy().to_string();
    for pooled in pooled_worktrees(ws, location) {
        let from = pooled.to_string_lossy().to_string();
        if git(ws, &["worktree", "move", &from, &path_str]).is_err() {
            drop_worktree(ws, &pooled);
            continue;
        }
        // Forced: the tree is ours and was clean when pooled, so nothing of a user's is lost.
        let switched = match &base {
            None => git(path, &["checkout", "--force", branch]),
            Some(base) => git(path, &["checkout", "--force", "-b", branch, base]),
        };
        if switched.is_ok() {
            return true;
        }
        drop_worktree(ws, path);
    }
    false
}

/// Keeps a session's worktree for a later session instead of removing it, when it has nothing
/// uncommitted (untracked files included; ignored ones like node_modules stay, which is the
/// point) and the pool has room. Its branch is let go (detached), so it stays as it was.
pub(super) fn pool_worktree(ws: &Path, path: &Path) -> bool {
    let name = path.file_name().map(|n| n.to_string_lossy().to_string());
    if !name.is_some_and(|n| n.starts_with("session-")) {
        return false;
    }
    let clean = git(path, &["status", "--porcelain"]).is_ok_and(|out| out.trim().is_empty());
    if !clean {
        return false;
    }
    let _pool = WORKTREE_POOL.lock().unwrap_or_else(|e| e.into_inner());
    let Some(root) = path.parent() else {
        return false;
    };
    let kept = fs::read_dir(root)
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| e.file_name().to_string_lossy().starts_with(POOL_PREFIX))
                .count()
        })
        .unwrap_or(0);
    if kept >= WORKTREE_POOL_MAX || git(path, &["checkout", "--detach"]).is_err() {
        return false;
    }
    let to = root.join(format!(
        "{POOL_PREFIX}{}",
        unique_name("wt", "d").replace('.', "-")
    ));
    let to_str = to.to_string_lossy().to_string();
    let from = path.to_string_lossy().to_string();
    if git(ws, &["worktree", "move", &from, &to_str]).is_err() {
        return false;
    }
    // The pool's age counts from now (`pooled_worktrees`), not from when the session began.
    let _ = fs::File::options()
        .write(true)
        .open(to.join(".git"))
        .and_then(|f| f.set_modified(std::time::SystemTime::now()));
    true
}
