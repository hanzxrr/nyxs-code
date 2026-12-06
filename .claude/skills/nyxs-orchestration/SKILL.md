---
name: nyxs-orchestration
description: How to work alongside other Nyxs sessions on the same checkout and repos, and how to hand work to a new session. Use when orchestrating several sessions, creating a session for a task (create_session), committing or pushing while other sessions may be editing E:\optimicer or E:\nyxs-backend, or before a release.
---

# Several sessions, one checkout

The user often runs several sessions at once on `E:\optimicer` and `E:\nyxs-backend`. They share
the working tree, the dev app and the repos' `main`.

## Commits

- Work on `main`, no branches. Commit **only your own paths**: `git commit -m "…" -- <paths>`,
  never a bare `git commit` or `git add -A`. Check `git diff -- <file>` on a shared file (App.tsx,
  locales, Sidebar.tsx) so you don't take another session's hunks.
- A file that "changed on disk" may be another session's edit: read it before editing, never
  revert it.
- Push once, at the end (CI costs money). Each push to `main` cancels the CI run before it.

## Before a release

- `list_sessions` / `read_session`: is another session mid-task? Its uncommitted files must not
  ship half done. If the user asks to include its work, read its last reply to confirm it is
  finished, commit its paths as its own commit, and tell it (`send_to_session`) so it stops
  editing until the release is out.
- A file that changes after you looked means the session is still working: ask it.
- **"Ship everything, other sessions' work included"**: `ListAgents` and `list_sessions` first;
  with nobody working, the user's words are the go-ahead for every uncommitted path. Still keep
  history readable: one commit per area (its own message, written from its diff and the
  sessions' recaps found with `search_history`), then the release commit. Read the commits
  since the last tag too (`git log <tag>..HEAD`): already committed work also goes in the
  changelog. Untracked files go in only after a look (`git status --porcelain | grep '^??'`):
  never secrets, scratch files or a copy of an image made for an upload.

## Handing a task to a new session

`create_session` with a self-contained brief, in Spanish:
1. what the user wants and why (with the numbers or screenshots' content, it can't see them);
2. where the code is, which skills to read first, git quirks (`git -c safe.directory=…`);
3. the exact steps and checks;
4. **coordination**: which files or repos are busy, and that it must not commit or push there
   until you tell it; what it may commit now (its own paths, no push);
5. what to report back and to whom.

Then end your turn; its reply arrives as a message. Reply to its questions with
`send_to_session`, and tell it when the shared repo is free.

## Dev app and Rust

`tauri dev` restarts the dev app whenever any session changes `src-tauri/`: expect the window to
close, and don't assume it is your change that broke it. Don't leave music playing or settings
changed in the user's dev app.

## Messages

Every message to the user or another session is in Spanish; code, commits and skills in English.
