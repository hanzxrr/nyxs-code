//! Tests of the repository's worktree lock.

use std::fs;
use std::time::Duration;

use super::super::git::git;
use super::super::lock::{repo_lock_key, worktree_git_lock};
use super::tmp_repo;

#[test]
fn worktree_lock_is_per_repo_and_lists_share_it() {
    let held = || "lock-test-a".to_string();
    let write = worktree_git_lock(&["worktree", "add"], held).unwrap();
    // Another repository doesn't wait.
    let other = worktree_git_lock(&["worktree", "add"], || "lock-test-b".to_string());
    assert!(other.is_some());
    let waiter = std::thread::spawn(move || {
        let _list = worktree_git_lock(&["worktree", "list"], held);
        std::time::Instant::now()
    });
    std::thread::sleep(Duration::from_millis(100));
    let released = std::time::Instant::now();
    drop(write);
    assert!(waiter.join().unwrap() >= released);
    // Two lists hold it together.
    let a = worktree_git_lock(&["worktree", "list"], held);
    let b = std::thread::spawn(move || worktree_git_lock(&["worktree", "list"], held).is_some());
    assert!(b.join().unwrap());
    drop(a);
    assert!(worktree_git_lock(&["status"], held).is_none());
}

#[test]
fn repo_lock_key_is_shared_by_a_subfolder_and_a_linked_worktree() {
    let repo = tmp_repo("lockkey");
    fs::create_dir_all(repo.join("sub")).unwrap();
    let linked = std::env::temp_dir().join("nyxs-wt-test-lockkey-linked");
    let _ = fs::remove_dir_all(&linked);
    git(
        &repo,
        &[
            "worktree",
            "add",
            "--detach",
            &linked.to_string_lossy(),
            "HEAD",
        ],
    )
    .unwrap();
    let key = repo_lock_key(&repo);
    assert_eq!(repo_lock_key(&repo.join("sub")), key);
    assert_eq!(repo_lock_key(&linked), key);
    let _ = git(
        &repo,
        &["worktree", "remove", "--force", &linked.to_string_lossy()],
    );
    let _ = fs::remove_dir_all(&repo);
}
