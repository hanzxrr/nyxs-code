//! Where Nyxs' worktrees live, and matching those folders with the ones git lists.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use super::git::git;

/// A file name nobody else is using: parallel sub-agents create and merge back at the same time,
/// and another Nyxs may have the same project open.
pub(super) fn unique_name(stem: &str, ext: &str) -> String {
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let n = SEQ.fetch_add(1, Ordering::Relaxed);
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("{stem}-{}-{ms}-{n}.{ext}", std::process::id())
}

pub(super) fn data_dir(workspace: &Path) -> Result<PathBuf, String> {
    let ws = workspace.to_string_lossy();
    let dir = crate::project_paths::project_data_dir(ws.as_ref())
        .unwrap_or_else(|| workspace.join(".nyxs"));
    fs::create_dir_all(&dir).map_err(|e| format!("Couldn't create {dir:?}: {e}"))?;
    Ok(dir)
}

pub(super) fn sanitize_id(id: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for c in id.chars() {
        if c.is_ascii_alphanumeric() || c == '_' {
            out.push(c);
            prev_dash = false;
        } else if !prev_dash {
            out.push('-');
            prev_dash = true;
        }
    }
    let trimmed = out.trim_matches('-');
    if trimmed.is_empty() {
        "wt".to_string()
    } else {
        trimmed.to_string()
    }
}

pub(super) fn worktree_path(workspace: &str, id: &str, location: Option<&str>) -> PathBuf {
    let project = crate::project_paths::encode_project_path(workspace);
    if let Some(base) = location.map(str::trim).filter(|s| !s.is_empty()) {
        let base_path =
            if let Some(rest) = base.strip_prefix("~/").or_else(|| base.strip_prefix("~\\")) {
                crate::project_paths::home_dir()
                    .map(|h| h.join(rest))
                    .unwrap_or_else(|| PathBuf::from(base))
            } else {
                PathBuf::from(base)
            };
        return base_path.join(&project).join(sanitize_id(id));
    }
    default_worktree_root(workspace, crate::project_paths::home_dir()).join(sanitize_id(id))
}

/// A project's worktree folder when Settings names no location: `~/.nyxs/worktree/<project>`,
/// without the data folder's hash since git knows each worktree by its absolute path. Without a
/// home folder they go with the project's data, never inside the project.
pub(super) fn default_worktree_root(workspace: &str, home: Option<PathBuf>) -> PathBuf {
    let project = crate::project_paths::encode_project_path(workspace);
    if let Some(home) = home {
        return home.join(".nyxs").join("worktree").join(project);
    }
    crate::project_paths::project_feature_dir(workspace, "worktrees")
        .unwrap_or_else(|| std::env::temp_dir().join("nyxs-worktree").join(project))
}

/// The linked worktrees in `git worktree list --porcelain`, without the main working tree (always
/// listed first): that one is never Nyxs' to rebuild or clean up.
fn linked_worktrees(porcelain: &str) -> impl Iterator<Item = &str> {
    porcelain
        .lines()
        .filter_map(|l| l.strip_prefix("worktree "))
        .skip(1)
}

fn path_text(path: &str, windows: bool) -> String {
    let s = path.replace('\\', "/");
    let s = s.trim_end_matches('/');
    if windows {
        s.to_lowercase()
    } else {
        s.to_string()
    }
}

/// Whether `path` is one of the linked worktrees git lists, as a whole entry: a substring match
/// took `sub-1` for `sub-10`. Both sides are compared as text, so `path` must already be written
/// the way git prints it (canonical); on Windows the case doesn't count.
pub(super) fn lists_worktree(porcelain: &str, path: &str, windows: bool) -> bool {
    let want = path_text(path, windows);
    linked_worktrees(porcelain).any(|p| path_text(p, windows) == want)
}

/// A local path as `git worktree list` prints it: canonical (junctions and links resolved, the
/// real case), with forward slashes. Of a path that doesn't exist yet, its deepest existing folder
/// is resolved and the rest appended.
pub(super) fn path_key(path: &Path) -> String {
    let mut base = path.to_path_buf();
    let mut rest = Vec::new();
    let real = loop {
        if let Ok(real) = fs::canonicalize(&base) {
            break rest.iter().rev().fold(real, |acc: PathBuf, c| acc.join(c));
        }
        match (base.file_name().map(|n| n.to_os_string()), base.parent()) {
            (Some(name), Some(parent)) => {
                rest.push(name);
                base = parent.to_path_buf();
            }
            _ => break path.to_path_buf(),
        }
    };
    let s = real.to_string_lossy();
    let s = match s.strip_prefix(r"\\?\UNC\") {
        Some(unc) => format!(r"\\{unc}"),
        None => s.strip_prefix(r"\\?\").unwrap_or(&s).to_string(),
    };
    path_text(&s, cfg!(windows))
}

/// Whether the project's git lists the folder `path` as one of its linked worktrees.
pub(super) fn is_listed_worktree(workspace: &Path, path: &Path) -> bool {
    let Ok(porcelain) = git(workspace, &["worktree", "list", "--porcelain"]) else {
        return false;
    };
    let key = path_key(path);
    let listed = linked_worktrees(&porcelain).any(|p| path_key(Path::new(p)) == key);
    listed
}

/// Deletes a leftover folder in Nyxs' worktree root that git doesn't list as a worktree. One that
/// still holds a `.git` is a checkout git didn't match (a path written another way, a lost
/// record) and may hold uncommitted work, so it is never deleted.
pub(super) fn remove_leftover(path: &Path) -> Result<(), String> {
    if fs::symlink_metadata(path.join(".git")).is_ok() {
        return Err(format!(
            "{} holds a git checkout (.git) that the project doesn't list as one of its worktrees, so it was left as it is. Move it or delete it by hand.",
            path.to_string_lossy()
        ));
    }
    fs::remove_dir_all(path)
        .map_err(|e| format!("Couldn't clean up {}: {e}", path.to_string_lossy()))
}
