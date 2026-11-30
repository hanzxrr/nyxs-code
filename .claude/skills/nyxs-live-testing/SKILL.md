---
name: nyxs-live-testing
description: How to check a Nyxs change in the running dev app without disturbing the user. Use when verifying a UI or agent change live in the dev app (tauri dev on :1420), driving it with the computer tool, or deciding whether a change needs a live check or a test is enough.
---

# Checking a change in the dev app

The user keeps their own sessions open in the dev app (`E:\optimicer\src-tauri\target\debug\app.exe`,
served from `http://localhost:1420`) and in the installed Nyxs. Both read the same sessions.

## Before

- `curl -s -o /dev/null -w "%{http_code}" http://localhost:1420/` → 200 means the dev server
  runs. If not, say so; don't start `tauri dev` without asking (it compiles Rust for minutes).
- Find the dev window with the computer tool (`list_windows`; the dev one is
  `…\target\debug\app.exe`). Note which session it shows: you'll put it back.

## While

- Vite hot-reloads `src/` changes; a change to a module outside components may need a moment or a
  full reload. A change in `src-tauri/` restarts the whole app.
- **Never change a global setting to test it** (Ultracode, a theme, YouTube Music, permissions):
  it changes every session of the user. Check it with a test, or against the CLI directly (a
  `get_settings` control request costs no tokens).
- Agent behaviour (background agents, wake turns, cards): use a test session of your own with a
  cheap model (Haiku), short prompts, and steps that take time without spending tokens
  (`ping -n 30 127.0.0.1`; Claude Code blocks `sleep`).
- Opening menus to look is fine; close them (Escape).

## After

- Put the window back on the user's session.
- Archive or offer to archive the test sessions you created.
- Report what you saw live and what you only covered with tests; don't claim a live check you
  didn't do.

## Live check or test?

- Layout, text that may wrap, colours over a theme, things that depend on the real CLI or on
  timing: look live.
- Logic (which tasks count, which card shows, what is sent): a unit test that fails without the
  fix.
