//! Tests of exporting a patch and merging it back.

use std::fs;
use std::path::{Path, PathBuf};

use super::super::export::{binary_attributes, non_utf8_files, worktree_export_patch};
use super::super::git::git;
use super::super::merge::{worktree_apply_patch, worktree_check_patch};
use super::super::subagent::{worktree_create, worktree_remove};
use super::{commit_all, lines, tmp_location, tmp_repo};

#[test]
fn export_and_apply_patch_round_trips_changes() {
    let repo = tmp_repo("patch");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("patch");
    let location = Some(loc.to_string_lossy().to_string());
    let wt = worktree_create(ws.clone(), "agent-2".into(), location.clone(), None).unwrap();
    let wt_path = Path::new(&wt);

    fs::write(wt_path.join("a.txt"), "line 1\nline 2\n").unwrap();
    fs::write(wt_path.join("b.txt"), "new file\n").unwrap();

    let patch = worktree_export_patch(ws.clone(), "agent-2".into(), location.clone()).unwrap();
    assert!(patch.contains("b.txt"), "the patch includes the new file");
    assert!(
        patch.contains("line 2"),
        "the patch includes the modification"
    );

    let norm = |p: PathBuf| fs::read_to_string(p).unwrap().replace("\r\n", "\n");

    assert!(!repo.join("b.txt").exists());
    assert_eq!(norm(repo.join("a.txt")), "line 1\n");

    worktree_apply_patch(ws.clone(), patch).unwrap();
    assert!(
        repo.join("b.txt").exists(),
        "b.txt applied to the workspace"
    );
    assert_eq!(norm(repo.join("a.txt")), "line 1\nline 2\n");

    worktree_apply_patch(ws.clone(), "   ".into()).unwrap();

    worktree_remove(
        ws.clone(),
        "agent-2".into(),
        Some(true),
        location.clone(),
        None,
    )
    .unwrap();
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn a_patch_keeps_the_bytes_of_a_file_that_isnt_utf8() {
    let repo = tmp_repo("latin1");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("latin1");
    let location = Some(loc.to_string_lossy().to_string());
    let wt = worktree_create(ws.clone(), "agent-l1".into(), location.clone(), None).unwrap();
    // "café\n" in Latin-1, next to a UTF-8 change.
    let latin1 = b"caf\xe9\n".to_vec();
    fs::write(Path::new(&wt).join("menu.txt"), &latin1).unwrap();
    fs::write(Path::new(&wt).join("a.txt"), "line 1\nline 2\n").unwrap();

    let patch = worktree_export_patch(ws.clone(), "agent-l1".into(), location.clone()).unwrap();
    assert!(!patch.contains('\u{FFFD}'), "{patch}");
    assert!(patch.contains("line 2"), "UTF-8 files stay text: {patch}");
    worktree_apply_patch(ws.clone(), patch).unwrap();
    // Without `\r`: git may check text out with CRLF here (`core.autocrlf`).
    let mut applied = fs::read(repo.join("menu.txt")).unwrap();
    applied.retain(|&b| b != b'\r');
    assert_eq!(applied, latin1);

    let _ = worktree_remove(ws, "agent-l1".into(), Some(true), location, None);
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn finds_the_files_of_a_patch_that_arent_utf8() {
    let mut patch = b"diff --git a/ok.txt b/ok.txt\n--- a/ok.txt\n+++ b/ok.txt\n+fine\n".to_vec();
    patch.extend_from_slice(b"diff --git a/x.txt b/x.txt\n--- /dev/null\n+++ b/x.txt\n+caf\xe9\n");
    patch.extend_from_slice(
        b"diff --git a/gone.txt b/gone.txt\n--- a/gone.txt\n+++ /dev/null\n-\xff\n",
    );
    assert_eq!(non_utf8_files(&patch), ["x.txt", "gone.txt"]);
    assert_eq!(
        binary_attributes(&["a \"b\".txt".into()]),
        "\"/a \\\"b\\\".txt\" -diff\n"
    );
}

#[test]
fn applies_the_patch_over_unrelated_workspace_changes() {
    let repo = tmp_repo("apply-dirty");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("apply-dirty");
    let location = Some(loc.to_string_lossy().to_string());
    fs::write(repo.join("a.txt"), "line 1\nbase\n").unwrap();

    let wt = worktree_create(ws.clone(), "ap-1".into(), location.clone(), None).unwrap();
    let wt_path = Path::new(&wt);
    fs::write(wt_path.join("a.txt"), "line 1\nagent base\n").unwrap();
    let patch = worktree_export_patch(ws.clone(), "ap-1".into(), location.clone()).unwrap();

    // The user keeps working on another file while the agent runs.
    fs::write(repo.join("other.txt"), "from the user\n").unwrap();

    worktree_apply_patch(ws.clone(), patch).unwrap();
    let norm = |p: PathBuf| fs::read_to_string(p).unwrap().replace("\r\n", "\n");
    assert_eq!(norm(repo.join("a.txt")), "line 1\nagent base\n");
    assert_eq!(
        norm(repo.join("other.txt")),
        "from the user\n",
        "unrelated files stay untouched"
    );

    worktree_remove(
        ws.clone(),
        "ap-1".into(),
        Some(true),
        location.clone(),
        None,
    )
    .unwrap();
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn refuses_a_conflicting_patch_without_touching_the_file() {
    let repo = tmp_repo("conflict");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("conflict");
    let location = Some(loc.to_string_lossy().to_string());

    let wt = worktree_create(ws.clone(), "cf-1".into(), location.clone(), None).unwrap();
    fs::write(Path::new(&wt).join("a.txt"), "from the agent\n").unwrap();
    let patch = worktree_export_patch(ws.clone(), "cf-1".into(), location.clone()).unwrap();

    // Same lines edited by the user in the meantime.
    fs::write(repo.join("a.txt"), "from the user\n").unwrap();
    let before = fs::read_to_string(repo.join("a.txt")).unwrap();

    assert!(worktree_apply_patch(ws.clone(), patch).is_err());
    assert_eq!(
        fs::read_to_string(repo.join("a.txt")).unwrap(),
        before,
        "the file isn't partly modified"
    );

    worktree_remove(
        ws.clone(),
        "cf-1".into(),
        Some(true),
        location.clone(),
        None,
    )
    .unwrap();
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn a_conflict_after_a_commit_leaves_no_markers() {
    // `git apply --3way` passed its own --check here and then wrote conflict markers into a.txt.
    let repo = tmp_repo("conflict-committed");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("conflict-committed");
    let location = Some(loc.to_string_lossy().to_string());

    let wt = worktree_create(ws.clone(), "cc-1".into(), location.clone(), None).unwrap();
    fs::write(Path::new(&wt).join("a.txt"), "from the agent\n").unwrap();
    let patch = worktree_export_patch(ws.clone(), "cc-1".into(), location.clone()).unwrap();

    // The user commits the same line while the agent runs: the file matches the index again.
    fs::write(repo.join("a.txt"), "from the user\n").unwrap();
    commit_all(&repo, "user");
    let before = fs::read(repo.join("a.txt")).unwrap();

    let err = worktree_check_patch(ws.clone(), patch.clone()).unwrap_err();
    assert!(err.contains("a.txt"), "{err}");
    assert!(worktree_apply_patch(ws.clone(), patch).is_err());
    assert_eq!(
        fs::read(repo.join("a.txt")).unwrap(),
        before,
        "no conflict markers"
    );
    assert_eq!(
        git(&repo, &["status", "--porcelain"]).unwrap(),
        "",
        "no half-merged files"
    );

    worktree_remove(
        ws.clone(),
        "cc-1".into(),
        Some(true),
        location.clone(),
        None,
    )
    .unwrap();
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn merges_nearby_edits_of_two_agents() {
    let repo = tmp_repo("merge-near");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("merge-near");
    let location = Some(loc.to_string_lossy().to_string());
    fs::write(repo.join("a.txt"), lines(1..=8, |_| None)).unwrap();
    commit_all(&repo, "eight lines");

    // Both agents start from the same project and edit lines two apart, inside each other's context.
    let wt1 = worktree_create(ws.clone(), "mn-1".into(), location.clone(), None).unwrap();
    let wt2 = worktree_create(ws.clone(), "mn-2".into(), location.clone(), None).unwrap();
    fs::write(
        Path::new(&wt1).join("a.txt"),
        lines(1..=8, |i| (i == 3).then_some("three from agent 1")),
    )
    .unwrap();
    fs::write(
        Path::new(&wt2).join("a.txt"),
        lines(1..=8, |i| (i == 5).then_some("five from agent 2")),
    )
    .unwrap();
    let p1 = worktree_export_patch(ws.clone(), "mn-1".into(), location.clone()).unwrap();
    let p2 = worktree_export_patch(ws.clone(), "mn-2".into(), location.clone()).unwrap();

    worktree_apply_patch(ws.clone(), p1).unwrap();
    worktree_check_patch(ws.clone(), p2.clone()).unwrap();
    worktree_apply_patch(ws.clone(), p2).unwrap();
    let a = fs::read_to_string(repo.join("a.txt"))
        .unwrap()
        .replace("\r\n", "\n");
    assert_eq!(
        a,
        lines(1..=8, |i| match i {
            3 => Some("three from agent 1"),
            5 => Some("five from agent 2"),
            _ => None,
        })
    );

    worktree_remove(
        ws.clone(),
        "mn-1".into(),
        Some(true),
        location.clone(),
        None,
    )
    .unwrap();
    worktree_remove(
        ws.clone(),
        "mn-2".into(),
        Some(true),
        location.clone(),
        None,
    )
    .unwrap();
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn every_failed_patch_is_kept_apart() {
    let repo = tmp_repo("kept");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("kept");
    let location = Some(loc.to_string_lossy().to_string());
    let mut patches = Vec::new();
    for id in ["kp-1", "kp-2"] {
        let wt = worktree_create(ws.clone(), id.into(), location.clone(), None).unwrap();
        fs::write(
            Path::new(&wt).join("a.txt"),
            format!("from the agent {id}\n"),
        )
        .unwrap();
        patches.push(worktree_export_patch(ws.clone(), id.into(), location.clone()).unwrap());
    }
    fs::write(repo.join("a.txt"), "from the user\n").unwrap();

    let saved: Vec<String> = patches
        .into_iter()
        .map(|p| {
            let err = worktree_apply_patch(ws.clone(), p).unwrap_err();
            let at = err.find("saved at ").unwrap() + "saved at ".len();
            err[at..]
                .trim_end_matches(" for manual review.")
                .to_string()
        })
        .collect();
    assert_ne!(saved[0], saved[1]);
    for (path, id) in saved.iter().zip(["kp-1", "kp-2"]) {
        assert!(fs::read_to_string(path)
            .unwrap()
            .contains(&format!("from the agent {id}")));
        let _ = fs::remove_file(path);
    }

    for id in ["kp-1", "kp-2"] {
        worktree_remove(ws.clone(), id.into(), Some(true), location.clone(), None).unwrap();
    }
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}
