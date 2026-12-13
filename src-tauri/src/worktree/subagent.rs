//! The throwaway worktrees of sub-agents, seeded with the user's uncommitted work.

use std::fs;
use std::path::Path;
use std::time::Duration;

use serde::Serialize;

use super::git::{git, git_raw, git_raw_bytes, is_git_repo, repo_root};
use super::paths::{
    data_dir, is_listed_worktree, path_key, remove_leftover, sanitize_id, unique_name,
    worktree_path,
};
use super::remote;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeInfo {
    pub id: String,
    pub path: String,
    pub head: String,
}

/// Replays the workspace's uncommitted work (tracked changes plus untracked files) into a fresh
/// worktree and commits it as the base. A worktree straight from HEAD misses exactly the files the
/// user is working on, and the agent then can't see or extend them. Committing the snapshot also
/// means a later `git diff --cached` there holds only what the agent changed.
fn seed_worktree(workspace: &Path, wt: &Path) -> Result<(), String> {
    // Bytes, not text: a file that isn't UTF-8 decoded lossily would reach the agent with
    // U+FFFD in place of its characters.
    let diff = git_raw_bytes(workspace, &["diff", "--binary", "--no-color", "HEAD"])?;
    if !diff.iter().all(u8::is_ascii_whitespace) {
        // One file per agent: parallel sub-agents seed at the same time, and a shared name let one
        // delete the patch while another was still applying it.
        let patch = data_dir(workspace)?.join(unique_name("worktree-seed", "patch"));
        fs::write(&patch, &diff).map_err(|e| format!("Couldn't write the initial patch: {e}"))?;
        let patch_str = patch.to_string_lossy().to_string();
        let applied = git(
            wt,
            &["apply", "--binary", "--whitespace=nowarn", &patch_str],
        );
        let _ = fs::remove_file(&patch);
        applied?;
    }

    // Untracked files appear in no diff, so copy them over: the agent has to be able to read them.
    let root = repo_root(workspace);
    let others = git_raw(
        workspace,
        &[
            "ls-files",
            "--others",
            "--exclude-standard",
            "--full-name",
            "-z",
        ],
    )?;
    for rel in others.split('\0').filter(|s| !s.is_empty()) {
        let from = root.join(rel);
        if !from.is_file() {
            continue;
        }
        let to = wt.join(rel);
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Couldn't create {parent:?}: {e}"))?;
        }
        fs::copy(&from, &to).map_err(|e| format!("Couldn't copy {rel}: {e}"))?;
    }

    let _ = git(wt, &["add", "-A"]);
    // An empty snapshot is already the base commit, so only commit when there is something to record.
    if git(wt, &["diff", "--cached", "--quiet"]).is_err() {
        // The project's hooks (husky, lint-staged…) would lint the user's whole work in progress on
        // a commit that is ours and never leaves the worktree, and a failing one kept the agent from
        // starting. `.git` is a file in a worktree, so nothing can exist under it: no hooks run.
        let no_hooks = format!(
            "core.hooksPath={}",
            wt.join(".git").join("no-hooks").to_string_lossy()
        );
        git(
            wt,
            &[
                "-c",
                "user.name=Nyxs",
                "-c",
                "user.email=nyxs@local",
                "-c",
                "commit.gpgsign=false",
                "-c",
                &no_hooks,
                "commit",
                "-q",
                "--no-verify",
                "-m",
                "nyxs: workspace snapshot",
            ],
        )?;
    }
    Ok(())
}

/// Sub-agent worktrees left behind by a run that was killed (the app closed mid-task). Their ids are
/// unique per run, so nothing reuses those folders; one older than a day can't belong to a live agent.
pub(super) const STALE_SUBAGENT_WORKTREE: Duration = Duration::from_secs(24 * 60 * 60);

fn prune_stale_subagent_worktrees(
    workspace: &str,
    current: &Path,
    location: &Option<String>,
    branch_prefix: &Option<String>,
) {
    let Some(root) = current.parent() else { return };
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.starts_with("sub-") || path == current || !path.is_dir() {
            continue;
        }
        let stale = entry
            .metadata()
            .and_then(|m| m.created().or_else(|_| m.modified()))
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > STALE_SUBAGENT_WORKTREE);
        if !stale {
            continue;
        }
        let _ = worktree_remove(
            workspace.to_string(),
            name,
            Some(true),
            location.clone(),
            branch_prefix.clone(),
        );
        if path.exists() {
            if let Err(e) = remove_leftover(&path) {
                eprintln!("[worktree] stale sub-agent worktree kept: {e}");
            }
        }
    }
}

// Off the UI thread: seeding copies the working tree, which can take a moment on a big project.
#[tauri::command(async)]
pub fn worktree_create(
    workspace: String,
    id: String,
    location: Option<String>,
    branch_prefix: Option<String>,
) -> Result<String, String> {
    if let Some(r) = crate::remote::parse(&workspace) {
        return remote::create(&r, &id, location.as_deref(), branch_prefix.as_deref());
    }
    if !is_git_repo(&workspace) {
        return Err("The workspace isn't a git repository (worktrees require git).".into());
    }

    if git(Path::new(&workspace), &["rev-parse", "--verify", "HEAD"]).is_err() {
        return Err("The repository has no commits yet; can't create a worktree.".into());
    }
    let path = worktree_path(&workspace, &id, location.as_deref());
    let path_str = path.to_string_lossy().to_string();
    prune_stale_subagent_worktrees(&workspace, &path, &location, &branch_prefix);

    if path.exists() {
        // Left over from an interrupted run: rebuild it rather than hand over a stale tree. Callers
        // pass ids unique to their run, so this never takes the tree of an agent still working. The
        // path is always inside Nyxs's own worktree root, so a folder git no longer knows is ours.
        if is_listed_worktree(Path::new(&workspace), &path) {
            worktree_remove(
                workspace.clone(),
                id.clone(),
                Some(true),
                location.clone(),
                branch_prefix.clone(),
            )?;
        } else {
            remove_leftover(&path)?;
        }
    }

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Couldn't create {parent:?}: {e}"))?;
    }

    let prefix = branch_prefix.as_deref().map(str::trim).unwrap_or("");
    if !prefix.is_empty() {
        let branch = format!("{}{}", prefix, sanitize_id(&id));
        git(
            Path::new(&workspace),
            &["worktree", "add", "-b", &branch, &path_str, "HEAD"],
        )?;
    } else {
        git(
            Path::new(&workspace),
            &["worktree", "add", "--detach", &path_str, "HEAD"],
        )?;
    }

    if let Err(e) = seed_worktree(Path::new(&workspace), &path) {
        let _ = worktree_remove(
            workspace.clone(),
            id.clone(),
            Some(true),
            location.clone(),
            branch_prefix.clone(),
        );
        return Err(e);
    }
    Ok(path_str)
}

#[tauri::command(async)]
pub fn worktree_remove(
    workspace: String,
    id: String,
    force: Option<bool>,
    location: Option<String>,
    branch_prefix: Option<String>,
) -> Result<(), String> {
    if let Some(r) = crate::remote::parse(&workspace) {
        return remote::remove(
            &r,
            &id,
            force.unwrap_or(false),
            location.as_deref(),
            branch_prefix.as_deref(),
        );
    }
    let path = worktree_path(&workspace, &id, location.as_deref());
    let path_str = path.to_string_lossy().to_string();
    if path.exists() {
        let mut args = vec!["worktree", "remove"];
        if force.unwrap_or(false) {
            args.push("--force");
        }
        args.push(&path_str);

        git(Path::new(&workspace), &args)?;
    }

    let _ = git(Path::new(&workspace), &["worktree", "prune"]);

    let prefix = branch_prefix.as_deref().map(str::trim).unwrap_or("");
    if !prefix.is_empty() {
        let branch = format!("{}{}", prefix, sanitize_id(&id));
        let _ = git(Path::new(&workspace), &["branch", "-D", &branch]);
    }
    Ok(())
}

#[tauri::command(async)]
pub fn worktree_list(
    workspace: String,
    location: Option<String>,
) -> Result<Vec<WorktreeInfo>, String> {
    if let Some(r) = crate::remote::parse(&workspace) {
        return remote::list(&r, location.as_deref());
    }
    if !is_git_repo(&workspace) {
        return Ok(Vec::new());
    }
    let porcelain = git(Path::new(&workspace), &["worktree", "list", "--porcelain"])?;
    let managed_root = path_key(&worktree_path(&workspace, "", location.as_deref()));
    Ok(parse_worktree_list(
        &porcelain,
        &managed_root,
        |p| path_key(Path::new(p)),
        |p| p.to_string(),
    ))
}

/// Nyxs' own worktrees in `git worktree list --porcelain`: the ones under `managed_root`
/// (`worktree_path` with an empty id, written as `key` writes each listed path) or an older
/// `.nyxs/worktrees`, each path as `shown`.
pub(super) fn parse_worktree_list(
    porcelain: &str,
    managed_root: &str,
    key: impl Fn(&str) -> String,
    shown: impl Fn(&str) -> String,
) -> Vec<WorktreeInfo> {
    // With the slash, so another project whose folder name starts the same isn't taken for this one.
    let managed_root = format!("{}/", managed_root.trim_end_matches("/wt"));
    let mut out = Vec::new();
    let mut cur_path: Option<String> = None;
    let mut cur_head = String::new();
    let flush = |path: &mut Option<String>, head: &mut String, out: &mut Vec<WorktreeInfo>| {
        if let Some(p) = path.take() {
            let norm = p.replace('\\', "/");
            if norm.contains("/.nyxs/worktrees/") || key(&p).starts_with(&managed_root) {
                let id = norm.rsplit('/').next().unwrap_or("").to_string();
                out.push(WorktreeInfo {
                    id,
                    path: shown(&p),
                    head: std::mem::take(head),
                });
            } else {
                head.clear();
            }
        }
    };
    for line in porcelain.lines() {
        if let Some(p) = line.strip_prefix("worktree ") {
            flush(&mut cur_path, &mut cur_head, &mut out);
            cur_path = Some(p.to_string());
        } else if let Some(h) = line.strip_prefix("HEAD ") {
            cur_head = h.to_string();
        }
    }
    flush(&mut cur_path, &mut cur_head, &mut out);
    out
}
