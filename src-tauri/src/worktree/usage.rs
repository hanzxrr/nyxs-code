//! What the cleanup in Settings shows about sessions' worktrees.

use std::path::Path;

use serde::Serialize;

use super::git::git;

/// What the cleanup in Settings shows about one session's worktree.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeUsage {
    pub(super) path: String,
    pub(super) exists: bool,
    /// The files' sizes added up, ignored ones (node_modules, build output) included: removing
    /// the worktree frees all of it.
    pub(super) bytes: u64,
    /// Files changed and not committed, untracked ones included (`git status --porcelain`); None
    /// when git couldn't say.
    pub(super) uncommitted: Option<u32>,
}

fn measure_worktree(path: &str) -> WorktreeUsage {
    let dir = Path::new(path);
    if !dir.is_dir() {
        return WorktreeUsage {
            path: path.to_string(),
            exists: false,
            bytes: 0,
            uncommitted: Some(0),
        };
    }
    let bytes = walkdir::WalkDir::new(dir)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| e.metadata().ok())
        .map(|m| m.len())
        .sum();
    let uncommitted = git(dir, &["status", "--porcelain"])
        .ok()
        .map(|out| out.lines().filter(|l| !l.trim().is_empty()).count() as u32);
    WorktreeUsage {
        path: path.to_string(),
        exists: true,
        bytes,
        uncommitted,
    }
}

/// The size and uncommitted changes of sessions' worktrees on this computer, measured side by
/// side (a worktree with node_modules has many files).
#[tauri::command(async)]
pub fn session_worktrees_measure(paths: Vec<String>) -> Vec<WorktreeUsage> {
    std::thread::scope(|s| {
        let jobs: Vec<_> = paths
            .iter()
            .map(|p| s.spawn(move || measure_worktree(p)))
            .collect();
        jobs.into_iter()
            .zip(&paths)
            .map(|(j, p)| {
                j.join().unwrap_or(WorktreeUsage {
                    path: p.clone(),
                    exists: true,
                    bytes: 0,
                    uncommitted: None,
                })
            })
            .collect()
    })
}
