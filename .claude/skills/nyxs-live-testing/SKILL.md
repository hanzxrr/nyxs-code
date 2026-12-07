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

## Driving it on Windows

- **The chat's small window covers the bottom right** while you use the computer. Make the dev
  window narrower so the inspector or panel you check stays clear, and do it again after every
  restart (a change in `src-tauri/`, including `artifact_editor.js`, which is `include_str!`ed,
  reopens the app in a new window):

  ```powershell
  Add-Type -Name U -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern bool MoveWindow(System.IntPtr h,int x,int y,int w,int ht,bool r); [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h,int c);'
  [W.U]::SetProcessDPIAware() | Out-Null
  $h = (Get-Process app | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -like '*target\debug*' }).MainWindowHandle
  [W.U]::ShowWindow($h, 9) | Out-Null; Start-Sleep -Milliseconds 300   # un-maximize, or the page keeps its old layout
  [W.U]::MoveWindow($h, 0, 0, 2060, 1390, $true)   # physical pixels
  ```
  Filter by `target\debug`: the installed Nyxs (where you run) is also `app.exe`. A restart opens
  a new window with a new id: `focus_window` it from `list_windows` before clicking, or the click
  lands on whatever app is in front (the user's Edge once). The video view also closes on restart:
  reopen it from the title bar's options menu (⋮ → Video). Wait for the restart by watching the
  `tauri dev` log for `ready to type`, not with sleeps.
- **Holding a modifier during a drag** (Alt to copy, Shift to constrain): the computer tool sends
  no modifiers with `left_click_drag` or mouse down/up. Hold the key from a background PowerShell
  for a few seconds and drag meanwhile:

  ```powershell
  Add-Type -Name K -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte b, byte s, uint f, System.UIntPtr e);'
  [W.K]::keybd_event(0x12,0,0,[UIntPtr]::Zero); Start-Sleep 9; [W.K]::keybd_event(0x12,0,2,[UIntPtr]::Zero)   # 0x12 Alt, 0x10 Shift
  ```
  Start it with `run_in_background`, then drag at once.
- **Files for a test** (a video, a cover): make them with ffmpeg (WinGet's, under
  `%LOCALAPPDATA%\Microsoft\WinGet\Packages\Gyan.FFmpeg…`), e.g. `-f lavfi -i testsrc` for a
  video; `drawtext` fails without fonts. Keep them in `%TEMP%`, never in the project. Add `-g 30`
  (a keyframe a second): ffmpeg's default of one every 250 frames makes every jump back decode from
  far away, and the player shows black for seconds, which looks like a bug of the editor. Pure
  primary colours (`testsrc` bars) don't show soft-light tints: judge colour on mid tones.
- **Getting a file into the app**: WebView2 doesn't hand pasted video files to the page; drag
  them from File Explorer instead. Drop zones must call `preventDefault` so the composer
  doesn't attach the same file to the chat (it skips `defaultPrevented` drops).
- **Watch the focus before a key**: Delete or Ctrl+Z goes to whatever window has it. A Delete
  meant for the canvas once deleted a file in Explorer. Click the app first, or check
  `list_windows`.
- **Content changed from outside** (`update_artifact`, a file edit) doesn't reach an open
  design: leave it and open it again before checking.
- **Pages of the dev server alone** (`/dev/update-card.html`, a component page) only need Vite:
  if `:1420` is down and you don't need the app, `npm run dev -- --port 1420 --strictPort` in the
  background, and stop it after.
- **Long checks in the built-in browser** (the card audit) run much slower while its panel is
  hidden, and `eval` gives up after 30 s: start them without waiting
  (`window.__out = "running"; run().then(r => window.__out = JSON.stringify(r))`) and read
  `window.__out` later.

## After

- Put the window back on the user's session.
- Archive or offer to archive the test sessions you created.
- Report what you saw live and what you only covered with tests; don't claim a live check you
  didn't do.
- Undo what you made to test (Ctrl+Z, one step each, also proves the step count) and close only
  your own windows by their close button, never a blind Alt+F4.
- Delete your test files in `%TEMP%`.

## Live check or test?

- Layout, text that may wrap, colours over a theme, things that depend on the real CLI or on
  timing: look live.
- Logic (which tasks count, which card shows, what is sent): a unit test that fails without the
  fix.
