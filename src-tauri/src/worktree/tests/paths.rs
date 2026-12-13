//! Tests of the worktree folders and their names.

use std::fs;
use std::path::Path;

use super::super::git::git;
use super::super::paths::{default_worktree_root, lists_worktree, sanitize_id, worktree_path};
use super::super::session::session_worktree_create;
use super::super::subagent::parse_worktree_list;
use super::{tmp_location, tmp_repo};

#[test]
fn a_checkout_git_does_not_list_is_never_deleted() {
    let repo = tmp_repo("unlisted");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("unlisted");
    let location = Some(loc.to_string_lossy().to_string());
    let path = session_worktree_create(
        ws.clone(),
        "lost".into(),
        "Nyxs/lost".into(),
        location.clone(),
        None,
    )
    .unwrap();
    let wip = Path::new(&path).join("wip.txt");
    fs::write(&wip, "uncommitted\n").unwrap();
    // The project lost its record of the worktree; the folder and its work are still there.
    fs::remove_dir_all(repo.join(".git").join("worktrees").join("lost")).unwrap();

    let err = session_worktree_create(
        ws.clone(),
        "lost".into(),
        "Nyxs/lost".into(),
        location,
        None,
    )
    .unwrap_err();
    assert!(err.contains(".git"), "{err}");
    assert_eq!(fs::read_to_string(&wip).unwrap(), "uncommitted\n");
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn a_worktree_is_not_taken_for_another_whose_name_starts_like_it() {
    let repo = tmp_repo("prefix");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("prefix");
    let location = Some(loc.to_string_lossy().to_string());
    session_worktree_create(
        ws.clone(),
        "s-10".into(),
        "Nyxs/s-10".into(),
        location.clone(),
        None,
    )
    .unwrap();
    // A leftover folder of an interrupted run, with no checkout in it.
    let leftover = worktree_path(&ws, "s-1", location.as_deref());
    fs::create_dir_all(&leftover).unwrap();
    fs::write(leftover.join("half.txt"), "x").unwrap();

    let path = session_worktree_create(ws.clone(), "s-1".into(), "Nyxs/s-1".into(), location, None)
        .unwrap();
    assert_eq!(
        git(Path::new(&path), &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap(),
        "Nyxs/s-1"
    );
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn matches_whole_linked_worktree_entries_only() {
    let porcelain = "worktree C:/repo\nHEAD 1\nbranch refs/heads/main\n\nworktree C:/wt/proj/sub-10\nHEAD 2\ndetached\n";
    assert!(lists_worktree(porcelain, "C:/wt/proj/sub-10", false));
    assert!(lists_worktree(porcelain, r"c:\WT\proj\sub-10\", true));
    assert!(!lists_worktree(porcelain, "c:/wt/proj/sub-10", false));
    assert!(!lists_worktree(porcelain, "C:/wt/proj/sub-1", true));
    // The main working tree is never one of Nyxs' worktrees.
    assert!(!lists_worktree(porcelain, "C:/repo", true));

    let listed = parse_worktree_list(
        &format!("{porcelain}\nworktree C:/wt/proj-2/other\nHEAD 3\n"),
        "C:/wt/proj/wt",
        |p| p.to_string(),
        |p| p.to_string(),
    );
    let ids: Vec<&str> = listed.iter().map(|w| w.id.as_str()).collect();
    assert_eq!(
        ids,
        vec!["sub-10"],
        "another project's worktrees aren't listed"
    );
}

#[test]
fn without_a_home_folder_worktrees_go_with_the_projects_data_not_inside_it() {
    std::env::set_var(
        "NYXS_PROJECTS_ROOT",
        std::env::temp_dir().join("nyxs-test-projects"),
    );
    let ws = std::env::temp_dir()
        .join("nyxs-wt-test-no-home")
        .to_string_lossy()
        .to_string();
    let root = default_worktree_root(&ws, None);
    assert_eq!(
        root,
        crate::project_paths::project_feature_dir(&ws, "worktrees").unwrap()
    );
    assert!(!root.starts_with(&ws), "{}", root.display());
    let home = std::env::temp_dir().join("nyxs-wt-test-home");
    assert_eq!(
        default_worktree_root(&ws, Some(home.clone())),
        home.join(".nyxs")
            .join("worktree")
            .join(crate::project_paths::encode_project_path(&ws))
    );
}

#[test]
fn sanitize_id_is_safe() {
    assert_eq!(sanitize_id("agent/../etc"), "agent-etc");
    assert_eq!(sanitize_id("  "), "wt");
    assert_eq!(sanitize_id("ok_1-2"), "ok_1-2");
}
