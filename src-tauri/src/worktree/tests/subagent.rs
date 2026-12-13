//! Tests of sub-agents' worktrees.

use std::fs;
use std::path::{Path, PathBuf};

use super::super::export::worktree_export_patch;
use super::super::subagent::{worktree_create, worktree_list, worktree_remove};
use super::{tmp_location, tmp_repo};

#[test]
fn create_list_remove_roundtrip() {
    let repo = tmp_repo("roundtrip");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("roundtrip");
    let location = Some(loc.to_string_lossy().to_string());

    let path = worktree_create(ws.clone(), "agent-1".into(), location.clone(), None).unwrap();
    assert!(
        Path::new(&path).join("a.txt").exists(),
        "the worktree copies the tree"
    );

    let listed = worktree_list(ws.clone(), location.clone()).unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, "agent-1");

    let path2 = worktree_create(ws.clone(), "agent-1".into(), location.clone(), None).unwrap();
    assert_eq!(path, path2);

    worktree_remove(
        ws.clone(),
        "agent-1".into(),
        Some(true),
        location.clone(),
        None,
    )
    .unwrap();
    assert!(worktree_list(ws.clone(), location.clone())
        .unwrap()
        .is_empty());

    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn worktree_starts_from_the_uncommitted_work() {
    let repo = tmp_repo("seed");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("seed");
    let location = Some(loc.to_string_lossy().to_string());
    // What the user is working on right now is in no commit: a changed file and a new one.
    fs::write(repo.join("a.txt"), "line 1\nline 2 uncommitted\n").unwrap();
    fs::write(repo.join("new.md"), "content\n").unwrap();

    let wt = worktree_create(ws.clone(), "seed-1".into(), location.clone(), None).unwrap();
    let wt_path = Path::new(&wt);
    let norm = |p: PathBuf| fs::read_to_string(p).unwrap().replace("\r\n", "\n");
    assert_eq!(norm(wt_path.join("a.txt")), "line 1\nline 2 uncommitted\n");
    assert_eq!(norm(wt_path.join("new.md")), "content\n");

    // The agent's patch holds only what the agent did, not the snapshot it started from.
    fs::write(wt_path.join("agent.md"), "from the agent\n").unwrap();
    let patch = worktree_export_patch(ws.clone(), "seed-1".into(), location.clone()).unwrap();
    assert!(patch.contains("agent.md"));
    assert!(
        !patch.contains("a.txt"),
        "the starting state isn't the agent's work"
    );
    assert!(
        !patch.contains("new.md"),
        "neither is the new starting file"
    );

    worktree_remove(
        ws.clone(),
        "seed-1".into(),
        Some(true),
        location.clone(),
        None,
    )
    .unwrap();
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn parallel_agents_all_start_from_the_uncommitted_work() {
    let repo = tmp_repo("parallel-seed");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("parallel-seed");
    let location = Some(loc.to_string_lossy().to_string());
    fs::write(repo.join("a.txt"), "line 1\nuncommitted\n").unwrap();

    let handles: Vec<_> = (0..6)
        .map(|i| {
            let ws = ws.clone();
            let location = location.clone();
            // The app's default branch prefix, so each one also creates its branch at once.
            std::thread::spawn(move || {
                worktree_create(ws, format!("par-{i}"), location, Some("Nyxs".into()))
            })
        })
        .collect();
    let results: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    for (i, r) in results.iter().enumerate() {
        let wt = r
            .as_ref()
            .unwrap_or_else(|e| panic!("agent {i} didn't start: {e}"));
        let a = fs::read_to_string(Path::new(wt).join("a.txt"))
            .unwrap()
            .replace("\r\n", "\n");
        assert_eq!(a, "line 1\nuncommitted\n");
    }

    for i in 0..6 {
        worktree_remove(
            ws.clone(),
            format!("par-{i}"),
            Some(true),
            location.clone(),
            Some("Nyxs".into()),
        )
        .unwrap();
    }
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn the_snapshot_commit_skips_the_projects_hooks() {
    let repo = tmp_repo("hooks");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("hooks");
    let location = Some(loc.to_string_lossy().to_string());
    let hooks = repo.join(".git").join("hooks");
    fs::create_dir_all(&hooks).unwrap();
    fs::write(hooks.join("pre-commit"), "#!/bin/sh\nexit 1\n").unwrap();
    fs::write(hooks.join("commit-msg"), "#!/bin/sh\nexit 1\n").unwrap();
    fs::write(repo.join("a.txt"), "line 1\nuncommitted\n").unwrap();

    worktree_create(ws.clone(), "hk-1".into(), location.clone(), None)
        .expect("a project hook doesn't block the agent");

    worktree_remove(
        ws.clone(),
        "hk-1".into(),
        Some(true),
        location.clone(),
        None,
    )
    .unwrap();
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn create_fails_on_non_git_dir() {
    let dir = std::env::temp_dir().join("nyxs-wt-test-nogit");
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let ws = dir.to_string_lossy().to_string();
    let loc = tmp_location("nogit");
    let location = Some(loc.to_string_lossy().to_string());
    assert!(worktree_create(ws, "x".into(), location, None).is_err());
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&dir);
}
