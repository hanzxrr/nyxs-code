//! Tests of sessions' worktrees, their pool and their size.

use std::fs;
use std::path::Path;

use super::super::git::{git, git_with_config};
use super::super::pool::pooled_worktrees;
use super::super::session::{session_worktree_create, session_worktree_remove};
use super::super::usage::{session_worktrees_measure, WorktreeUsage};
use super::{dir_link, tmp_location, tmp_repo};

#[test]
fn measuring_worktrees_adds_up_their_files_and_counts_uncommitted_ones() {
    let repo = tmp_repo("measure");
    let ws = repo.to_string_lossy().to_string();
    // Its own location, not the user's ~/.nyxs/worktree, so a run before never gets in the way.
    let location = std::env::temp_dir().join("nyxs-wt-test-measure-location");
    let _ = fs::remove_dir_all(&location);
    let path = session_worktree_create(
        ws,
        "calm-heron".into(),
        "Nyxs/calm-heron".into(),
        Some(location.to_string_lossy().to_string()),
        None,
    )
    .unwrap();
    let wt = Path::new(&path);
    let clean = session_worktrees_measure(vec![path.clone()]);
    assert!(clean[0].exists);
    assert_eq!(clean[0].uncommitted, Some(0));
    assert!(clean[0].bytes >= "line 1\n".len() as u64);

    fs::write(wt.join("a.txt"), "changed\n").unwrap();
    fs::write(wt.join("new.txt"), "x".repeat(1000)).unwrap();
    let gone = std::env::temp_dir()
        .join("nyxs-wt-test-not-there")
        .to_string_lossy()
        .to_string();
    let both = session_worktrees_measure(vec![path.clone(), gone.clone()]);
    assert_eq!(both[0].uncommitted, Some(2));
    assert!(both[0].bytes >= clean[0].bytes + 1000);
    assert_eq!(
        both[1],
        WorktreeUsage {
            path: gone,
            exists: false,
            bytes: 0,
            uncommitted: Some(0)
        }
    );
}

#[test]
fn a_clean_session_worktree_let_go_is_reused_by_the_next_session() {
    let repo = tmp_repo("pool");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("pool");
    let location = Some(loc.to_string_lossy().to_string());
    let create = |id: &str| {
        session_worktree_create(
            ws.clone(),
            format!("session-{id}"),
            format!("Nyxs/{id}"),
            location.clone(),
            None,
        )
        .unwrap()
    };
    let commit = |dir: &Path, msg: &str| {
        git(dir, &["add", "-A"]).unwrap();
        git_with_config(
            dir,
            &[
                "user.email=t@t.dev",
                "user.name=Test",
                "commit.gpgsign=false",
            ],
            &["commit", "-q", "-m", msg],
        )
        .unwrap();
    };
    fs::write(
        repo.join(".gitignore"),
        "build/
",
    )
    .unwrap();
    commit(&repo, "ignore build");
    let first = create("one");
    // Ignored output stays with the tree: that's what makes reusing it worth it.
    fs::create_dir_all(Path::new(&first).join("build")).unwrap();
    fs::write(Path::new(&first).join("build").join("out.bin"), "x").unwrap();
    fs::write(
        Path::new(&first).join("one.txt"),
        "1
",
    )
    .unwrap();
    commit(Path::new(&first), "session one");
    session_worktree_remove(ws.clone(), first.clone(), None).unwrap();
    assert!(!Path::new(&first).exists());
    assert_eq!(pooled_worktrees(&repo, location.as_deref()).len(), 1);

    let second = create("two");
    let wt = Path::new(&second);
    assert!(
        wt.join("build").join("out.bin").exists(),
        "the pooled tree was reused"
    );
    assert_eq!(
        git(wt, &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap(),
        "Nyxs/two"
    );
    // From the project's HEAD, not from the first session's commit.
    assert!(!wt.join("one.txt").exists());
    assert!(pooled_worktrees(&repo, location.as_deref()).is_empty());
    // The first session's branch and commit stay.
    assert!(git(&repo, &["rev-parse", "--verify", "refs/heads/Nyxs/one"]).is_ok());

    // One with uncommitted work isn't kept: removing it needs force, as before.
    fs::write(
        wt.join("a.txt"),
        "changed
",
    )
    .unwrap();
    assert!(session_worktree_remove(ws.clone(), second.clone(), None).is_err());
    session_worktree_remove(ws, second.clone(), Some(true)).unwrap();
    assert!(pooled_worktrees(&repo, location.as_deref()).is_empty());
}

#[test]
fn a_session_worktree_has_its_branch_and_the_listed_local_files() {
    let repo = tmp_repo("session");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("session");
    let location = Some(loc.to_string_lossy().to_string());
    fs::write(repo.join(".gitignore"), ".env\nsecret.key\nbuild/\n").unwrap();
    fs::write(repo.join(".worktreeinclude"), ".env\n").unwrap();
    fs::write(repo.join(".env"), "TOKEN=1\n").unwrap();
    fs::write(repo.join("secret.key"), "nope\n").unwrap();
    // Uncommitted work in the project stays out: the session starts from HEAD.
    fs::write(repo.join("a.txt"), "changed\n").unwrap();

    let path = session_worktree_create(
        ws.clone(),
        "brave-otter".into(),
        "Nyxs/brave-otter".into(),
        location.clone(),
        None,
    )
    .unwrap();
    let wt = Path::new(&path);
    assert_eq!(fs::read_to_string(wt.join(".env")).unwrap(), "TOKEN=1\n");
    assert!(
        !wt.join("secret.key").exists(),
        "only files .worktreeinclude lists are copied"
    );
    assert_eq!(
        fs::read_to_string(wt.join("a.txt"))
            .unwrap()
            .replace("\r\n", "\n"),
        "line 1\n"
    );
    assert_eq!(
        git(wt, &["rev-parse", "--abbrev-ref", "HEAD"]).unwrap(),
        "Nyxs/brave-otter"
    );

    // Reopening the session finds the same worktree, with its work.
    fs::write(wt.join("b.txt"), "work\n").unwrap();
    assert_eq!(
        session_worktree_create(
            ws.clone(),
            "brave-otter".into(),
            "Nyxs/brave-otter".into(),
            location.clone(),
            None
        )
        .unwrap(),
        path
    );
    assert!(wt.join("b.txt").exists());

    // Uncommitted work blocks a plain removal; forced, it goes and the branch stays.
    assert!(session_worktree_remove(ws.clone(), path.clone(), None).is_err());
    session_worktree_remove(ws.clone(), path.clone(), Some(true)).unwrap();
    assert!(!wt.exists());
    assert!(git(
        &repo,
        &["rev-parse", "--verify", "refs/heads/Nyxs/brave-otter"]
    )
    .is_ok());
    assert!(
        session_worktree_create(ws, "x".into(), "bad branch name".into(), location, None).is_err()
    );
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn a_session_worktree_starts_from_the_branch_picked_in_the_composer() {
    let repo = tmp_repo("session-base");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("session-base");
    let location = Some(loc.to_string_lossy().to_string());
    git(&repo, &["branch", "feature"]).unwrap();
    let feature = git(&repo, &["rev-parse", "feature"]).unwrap();
    fs::write(repo.join("a.txt"), "on main\n").unwrap();
    git(
        &repo,
        &[
            "-c",
            "user.email=t@t",
            "-c",
            "user.name=Test",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-qam",
            "main moves on",
        ],
    )
    .unwrap();

    let path = session_worktree_create(
        ws.clone(),
        "s-base".into(),
        "Nyxs/s-base".into(),
        location.clone(),
        Some("feature".into()),
    )
    .unwrap();
    assert_eq!(
        git(Path::new(&path), &["rev-parse", "HEAD"]).unwrap(),
        feature
    );
    // Not a branch of the repository: refused, nothing made.
    let err = session_worktree_create(
        ws,
        "s-bad".into(),
        "Nyxs/s-bad".into(),
        location,
        Some("--orphan".into()),
    )
    .unwrap_err();
    assert!(err.contains("isn't a branch"), "{err}");
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}

#[test]
fn reopening_a_session_through_another_spelling_keeps_its_work() {
    let repo = tmp_repo("respell");
    let ws = repo.to_string_lossy().to_string();
    let loc = tmp_location("respell");
    let real = loc.join("real");
    fs::create_dir_all(&real).unwrap();
    let link = loc.join("link");
    dir_link(&real, &link);
    let create = |location: String| {
        session_worktree_create(
            ws.clone(),
            "otter".into(),
            "Nyxs/otter".into(),
            Some(location),
            None,
        )
    };
    let path = create(real.to_string_lossy().into()).unwrap();
    let wip = Path::new(&path).join("wip.txt");
    fs::write(&wip, "uncommitted\n").unwrap();

    // git prints its worktrees canonical: links resolved and, on Windows, the real case.
    let mut spellings = vec![link.to_string_lossy().to_string()];
    if cfg!(windows) {
        spellings.push(real.to_string_lossy().to_uppercase());
    }
    for other in spellings {
        let again = create(other.clone());
        assert!(again.is_ok(), "{other}: {again:?}");
        assert_eq!(
            fs::read_to_string(&wip).ok().as_deref(),
            Some("uncommitted\n"),
            "{other}"
        );
    }
    let _ = fs::remove_dir_all(&loc);
    let _ = fs::remove_dir_all(&repo);
}
