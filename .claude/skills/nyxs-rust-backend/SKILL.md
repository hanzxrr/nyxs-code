---
name: nyxs-rust-backend
description: Conventions for the Nyxs Rust backend (src-tauri/). Use whenever adding or changing a #[tauri::command], code that reads or writes files on disk, a Mutex/static state, persisted JSON (indexes, settings, sessions), a capability in src-tauri/capabilities, or Rust tests.
---

# Rust backend conventions in Nyxs

## Commands: async or not

In Tauri 2 a plain `#[tauri::command]` runs **on the main thread**: while it works the whole
window freezes. A command declared `#[tauri::command(async)]` runs on a worker thread.

- **Reads and anything slow are `#[tauri::command(async)]`:** reading files, PDFs or images,
  listing folders, parsing JSON, walking the project, spawning a process and waiting for it.
  Heavy work inside an `async fn` goes in `tauri::async_runtime::spawn_blocking`.
- **Writes whose order matters need their own ordering before they go async.** The chat saves in
  `account.rs` are async behind a common lock, and `chatStore.ts` queues writes per file so the
  next save of a chat only goes once the previous one answered. Don't make an ordered write
  async without a lock or queue like that: on the pool, two writes can race.
- Commands that only touch memory (a `HashMap` behind a mutex) can stay sync.
- A job that keeps the main thread busy without being a command (opening a WebView2 page or a window)
  holds `let _job = crate::stall_watch::doing("open-…")` while it lasts: freeze reports name it. Its
  title goes in the dashboard's `TASKS` (`nyxs-backend/dashboard/src/pages/errors-page.tsx`). Check a
  change to `stall_watch` with `node e2e-native/reports.ts`: a slow step of the watcher's own once
  reported freezes that never happened.

## Starting processes

A process costs the PC tens of milliseconds, and the project changes every second while agents
build. On 2026-12-12 this kept the app at 2 to 4 cores of kernel time:

- **Never one process per file.** Read the files in Rust (`agent/new_files.rs`) or give git all the
  paths in one run.
- **No Toolhelp snapshot on a path that runs often.** Walking the PC's threads takes about 50 ms, and
  more when several do it at once. Work from the handle you have (`resume` in `agent/job.rs`).
- **What runs git on file changes listens with `subscribeSourceChange`** (`src/lib/fsWatch.ts`), not
  `subscribeFsChange`: it leaves out the folders git ignores, where builds write for minutes.

## Language servers (`src-tauri/src/lsp/`)

- **TypeScript 7 is its own server** (`tsc --lsp --stdio`) and has no `tsserver.js`, so
  typescript-language-server can't run it. `lsp/typescript.rs` picks one by the project's closest
  TypeScript; a project without one gets Nyxs' own (version 6).
- **It doesn't publish diagnostics: it has to be asked** (`pulls_diagnostics`). Started without that,
  every file looks as if its check never came. Don't tell other servers they can be asked:
  rust-analyzer then stops publishing.
- Don't declare `didChangeWatchedFiles`: TypeScript 7 then leaves watching the disk to Nyxs, which
  doesn't do it.
- npm servers are installed with their major version (`npm_packages`), since a new one may be another
  program. Before raising one, run `live_typescript` in `lsp/mod.rs` (or the like) against the real one.

## Writing files

- Persisted state is written atomically with `crate::agent::text_io::write_atomic` (temporary
  file + `rename`), never `fs::write` on the real path. A crash in the middle must leave the old
  file whole.
- Don't silently replace state you can't read. Only "not found" reads as empty; any other read
  error is returned as an error, so the caller doesn't save over a file it never read (the chat
  index and chats in `account.rs`, sessions in `sessions.rs`). A JSON that fails to parse is
  moved aside (`<name>.json.corrupt`) and reported. A cache that can be rebuilt from scratch, like
  the semantic index (`load_index` in `rag.rs`), may then start empty; user data may not.
  `unwrap_or_default()` on a read or parse result is a bug.
- Big files read often (indexes) are cached in memory and checked against the file's size and
  mtime, so another window's write is still seen (`rag.rs`, `Cached`).

## Mutexes and global state

- Never `.lock().unwrap()`. A panic while a lock is held poisons the mutex, and every later
  `unwrap()` panics too, taking the commands down with it. Use
  `.lock().unwrap_or_else(|e| e.into_inner())`.
- Global state lives in `static X: OnceLock<Mutex<…>>` with a small accessor function.

## Security boundaries

- Commands that run programs check a backend allowlist (`EXEC_ALLOWED` in `agent/shell/run.rs` only
  lets `agent_exec` run `git` and `gh`). Don't widen it from the frontend.
- Paths the agent may touch go through `agent/scope.rs` (canonicalized, `..` rejected).
- **An agent's command runs only with a permit from Rust** (`agent/command_gate.rs`), one for each run of
  that exact text. The permission gate asks for it (`permitCommand`, `src/lib/commandPermits.ts`) saying
  what lets the command through (mode, rule or the user's answer); Rust checks that against the `deny` and
  `ask` rules in the settings files and what the command does, and answers granted, ask or denied. A new
  gate for an agent's tools has to ask for it, or its commands end in "nobody allowed this command".
- A new caller of `agent_run` or `agent_run_background` passes `origin` (`src/lib/commandOrigin.ts`):
  `agentCommand(…)` for the agent's, `APP_COMMAND` for the app's own, which need no permit. Without it
  the command counts as the agent's.
- `agent/command_safety.rs` and `src/lib/bashSafety.ts` judge commands alike, and so do the rules in
  `command_gate.rs` (`Forms`) and `permissions.ts` (`commandForms`): both languages' tests read
  `src/lib/__tests__/fixtures/commandSafety.json`. Change both and add the case there. Only Rust reads the
  scripts a command starts (`command_scripts.rs`).
- **The agents with a CLI of their own run their tools themselves**, and ask before some only (none in skip
  mode), so `deny` rules reach them another way (`src/lib/agentRules.ts`): a `PreToolUse` hook in Claude
  Code's `initialize`, `--deny` flags for Grok, and for Codex a hook on its command line that runs
  `app.exe --nyxs-command-check` (`codexHook.ts`). Tried with the real CLIs on 2026-12-12. Codex lets a
  command through when its hook fails, so a failed one stops the turn; on Windows it runs hooks in
  PowerShell (`& "…"`). Antigravity gets `deny` rules in `--settings` and **ignored them** with
  `--dangerously-skip-permissions`. Cursor, OpenCode, DeepSeek Harness and Devin only follow the rules when
  they ask. Try a new one with a harmless rule before saying it's covered.
- HTTP scopes in `src-tauri/capabilities/*.json` use URLPattern: a literal IP prefix such as
  `http://192.168.*:*/*` never matches. Use regex groups like
  `http://(192\\.168\\.\\d{1,3}\\.\\d{1,3}):*/*`. `security_config.rs` tests the capability with the
  plugin's own parser.

- **WebView2 permissions** (clipboard read, camera, notifications) are asked of the user per
  request unless the app answers `PermissionRequested` itself. Grant only what the feature needs
  and only to the app's own origin, never to a site in the built-in browser:
  `clipboard_permission.rs` allows `CLIPBOARD_READ` for `tauri://localhost`,
  `http(s)://tauri.localhost` and, in debug builds only, `http://localhost:1420`. Register it in
  `setup` (`lib.rs`), behind `#[cfg(windows)]` with a no-op elsewhere, and test the origin check.
  The frontend side of these boundaries is `nyxs-webview-security`.

## Errors

Every message in the backend is English: the agent reads it, logs keep it, and it is the
fallback text. Keep it short and specific (what failed and the path or cause).

- **Errors the user sees in the UI** return `Result<_, CmdError>` (`src-tauri/src/error.rs`). Add a
  constructor there with its code and params, add the code to `errors` in
  `src/locales/types.ts` and the 10 locale files, and show it in the UI with
  `localizedError(e)` (`src/lib/i18n.ts`) or `describeError(e, t)` (`src/lib/ipc.ts`).
  `backendErrors.test.ts` fails when a code has no text in the locales.
- **Errors only the agent or the logs read** stay `Result<_, String>`. `?` converts between
  the two either way (`From<String>` gives code `other`; `From<CmdError> for String` keeps the
  message).
- Don't add a code for an error the frontend swallows (`.catch(() => …)`): it would never be
  shown.
- The frontend imports `invoke` from `@/lib/ipc`, never from `@tauri-apps/api/core`: the
  wrapper turns a `CmdError` into a `BackendError` whose `String(e)` is the message.

## Tests and checks

- Tests that write project state set `NYXS_PROJECTS_ROOT` to a temp folder and clean up even
  when they fail (`Drop`), so nothing lands in `~/.nyxs/projects/`.
- Before finishing a change in `src-tauri/`:
  - `cargo fmt` (CI's `cargo fmt --check` fails both Rust jobs otherwise)
  - `cargo clippy --all-targets --locked` with no warnings
  - `cargo test --lib` all green (CI runs both on Windows, Linux and macOS and fails on any)
  - Code under `cfg(target_os = "macos")`: `powershell -File scripts/check-macos.ps1` runs clippy
    for macOS from Windows (nothing is linked, so no Mac or SDK is needed)
- Files mix CRLF and LF. Edit with tools that keep each line's ending; check
  `git diff --stat` shows only the lines you meant to change.
