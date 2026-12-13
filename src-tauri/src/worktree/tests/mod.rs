//! What the worktree tests share: temporary repositories, folders and commits.

mod lock;
mod patch;
mod paths;
mod session;
mod subagent;

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use super::git::{git, git_with_config};

fn tmp_repo(name: &str) -> PathBuf {
    std::env::set_var(
        "NYXS_PROJECTS_ROOT",
        std::env::temp_dir().join("nyxs-test-projects"),
    );
    let dir = std::env::temp_dir().join(format!("nyxs-wt-test-{name}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    git(&dir, &["init", "-q", "-b", "main"]).unwrap();
    fs::write(dir.join("a.txt"), "line 1\n").unwrap();
    git(&dir, &["add", "-A"]).unwrap();
    git_with_config(
        &dir,
        &[
            "user.email=t@t.dev",
            "user.name=Test",
            "commit.gpgsign=false",
        ],
        &["commit", "-q", "-m", "init"],
    )
    .unwrap();
    dir
}

/// A folder for the test's worktrees, so they stay out of the real `~/.nyxs/worktree`.
fn tmp_location(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("nyxs-wt-loc-{name}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// `link` pointing at the folder `target`: a junction on Windows (no admin rights needed).
fn dir_link(target: &Path, link: &Path) {
    #[cfg(windows)]
    {
        let out = Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(link)
            .arg(target)
            .output()
            .unwrap();
        assert!(out.status.success(), "{out:?}");
    }
    #[cfg(unix)]
    std::os::unix::fs::symlink(target, link).unwrap();
}

fn commit_all(repo: &Path, msg: &str) {
    git(repo, &["add", "-A"]).unwrap();
    git_with_config(
        repo,
        &[
            "user.email=t@t.dev",
            "user.name=Test",
            "commit.gpgsign=false",
        ],
        &["commit", "-q", "-m", msg],
    )
    .unwrap();
}

fn lines(
    range: std::ops::RangeInclusive<u32>,
    edit: impl Fn(u32) -> Option<&'static str>,
) -> String {
    range
        .map(|i| {
            format!(
                "{}\n",
                edit(i).map_or_else(|| format!("line {i}"), str::to_string)
            )
        })
        .collect()
}
