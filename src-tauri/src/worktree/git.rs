//! Running git in a local repository or worktree.

use std::path::{Path, PathBuf};
use std::process::Command;

use super::lock::{repo_lock_key, worktree_git_lock};
use super::remote;

fn hide_console(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = cmd;
}

pub(super) fn git(cwd: &Path, args: &[&str]) -> Result<String, String> {
    let _serial = worktree_git_lock(args, || repo_lock_key(cwd));
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(cwd).args(args);
    hide_console(&mut cmd);
    let out = cmd.output().map_err(|e| format!("Couldn't run git: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if stderr.is_empty() {
            format!(
                "git {} failed (exit code {:?})",
                args.join(" "),
                out.status.code()
            )
        } else {
            stderr
        })
    }
}

pub(super) fn git_raw(cwd: &Path, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(cwd).args(args);
    hide_console(&mut cmd);
    let out = cmd.output().map_err(|e| format!("Couldn't run git: {e}"))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if stderr.is_empty() {
            format!("git {} failed", args.join(" "))
        } else {
            stderr
        })
    }
}

/// Exit code and raw stdout: file contents aren't always UTF-8, and `merge-file` reports conflicts
/// through its exit code.
pub(super) fn git_bytes(cwd: &Path, args: &[&str]) -> Result<(i32, Vec<u8>), String> {
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(cwd).args(args);
    hide_console(&mut cmd);
    let out = cmd.output().map_err(|e| format!("Couldn't run git: {e}"))?;
    Ok((out.status.code().unwrap_or(-1), out.stdout))
}

/// `git_raw` without decoding: a patch of a file that isn't UTF-8 must keep its bytes, or
/// applying it would write U+FFFD over them.
pub(super) fn git_raw_bytes(cwd: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(cwd).args(args);
    hide_console(&mut cmd);
    let out = cmd.output().map_err(|e| format!("Couldn't run git: {e}"))?;
    if out.status.success() {
        Ok(out.stdout)
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if stderr.is_empty() {
            format!("git {} failed", args.join(" "))
        } else {
            stderr
        })
    }
}

/// The repository root: patches and `--full-name` paths are relative to it, not to a workspace
/// opened on a subfolder.
pub(super) fn repo_root(workspace: &Path) -> PathBuf {
    git(workspace, &["rev-parse", "--show-toplevel"])
        .map(PathBuf::from)
        .unwrap_or_else(|_| workspace.to_path_buf())
}

#[cfg(test)]
pub(super) fn git_with_config(
    cwd: &Path,
    config: &[&str],
    args: &[&str],
) -> Result<String, String> {
    let mut full: Vec<&str> = Vec::with_capacity(config.len() * 2 + args.len());
    for c in config {
        full.push("-c");
        full.push(c);
    }
    full.extend_from_slice(args);
    git(cwd, &full)
}

pub(super) fn is_git_repo(workspace: &str) -> bool {
    git(
        Path::new(workspace),
        &["rev-parse", "--is-inside-work-tree"],
    )
    .map(|s| s == "true")
    .unwrap_or(false)
}

#[tauri::command(async)]
pub fn worktree_supported(workspace: String) -> bool {
    if let Some(r) = crate::remote::parse(&workspace) {
        return remote::supported(&r);
    }
    is_git_repo(&workspace)
        && git(Path::new(&workspace), &["rev-parse", "--verify", "HEAD"]).is_ok()
}
