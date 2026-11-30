---
name: nyxs-claude-parity
description: How to bring a screen, menu or feature of Claude's desktop app or Claude Code into Nyxs exactly. Use when the user asks to make something "like Claude", "como lo tiene Claude", to copy a Claude Desktop screen, menu or behaviour, or to add a Claude Code CLI feature (a mode, setting or flag) to Nyxs.
---

# Matching Claude

The user often asks for a Nyxs screen "exactly like Claude's". Look at the real thing first;
never design from memory.

## 1. See how Claude does it

- **Claude Desktop is installed** (`claude.exe`, window "Claude"). Use the computer tool:
  `focus_window`, hover rows to reveal their buttons, open every menu and submenu, `zoom` on each.
  Note the exact texts in the user's language, the order, separators, shortcuts, what shows on
  hover only. Close menus and leave Claude as it was.
- **A Claude Code CLI feature** (a mode like Ultracode, a setting, a control request): search the
  binary for its name and read the code around it:
  `grep -a -o "[[:print:]]\{0,500\}<name>[[:print:]]\{0,500\}" C:/Users/<you>/.local/bin/claude.exe`.
  The `get_settings` schema documents settings (`ultracode`, `ultracodeAvailable`…) in plain
  English. Then confirm with a tokens-free probe (`get_settings`, see `nyxs-claude-code-stream`).
- Claude Desktop renders most of its UI from claude.ai: the local app has the data and state
  (task lists, session status rules), not always the markup. Its rules (what counts as running,
  which tasks show) are worth copying; its looks you take from the screen.

## 2. Show it before building

- One exact mockup in a `preview` block (skill rules in the system prompt): the current Nyxs
  version first, then the proposal, with Nyxs' real tokens (dark: `#212121`, `#262624`, `#30302e`,
  `#454540`, text `#ececec`/`#b4b4b4`/`#8a8a88`, accent `#4a8fe4`), Inter, lucide icons, real
  content in the user's language.
- One decision at a time. Say what you will adapt where Nyxs differs (Nyxs has features Claude
  lacks: keep them, place them in Claude's structure).

## 3. Build with Nyxs' pieces

Use the existing components (PillTabs, SearchBox, Dropdown, MenuItem, the page header) and the
house rules (`nyxs-menus`, `nyxs-corner-radius`, `nyxs-dialogs`, `nyxs-i18n`), then look at it in
the dev app (`nyxs-live-testing`) and show the user the real result.

## Done this way so far

Agents card and background state, New sessions card, wrap-up card over the composer, Ultracode
switch, the sidebar's organize menu in the project row, the Sessions page ("View all").
