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
- **Icons are Anthropicons**, not lucide: in the DOM each one is a `[data-cds="Icon"]` glyph.
  Write down its name, size and whether it has a second layer, then look it up in
  `anthropicons.json` (section 2). If the DOM isn't reachable, list candidates with
  `glyph.py --list`, render the likely ones and compare them on screen. Never guess a codepoint
  or settle for a lookalike.
- **A Claude Code CLI feature** (a mode like Ultracode, a setting, a control request): search the
  binary for its name and read the code around it:
  `grep -a -o "[[:print:]]\{0,500\}<name>[[:print:]]\{0,500\}" C:/Users/<you>/.local/bin/claude.exe`.
  The `get_settings` schema documents settings (`ultracode`, `ultracodeAvailable`…) in plain
  English. Then confirm with a tokens-free probe (`get_settings`, see `nyxs-claude-code-stream`).
- Claude Desktop renders most of its UI from claude.ai: the local app has the data and state
  (task lists, session status rules), not always the markup. Its rules (what counts as running,
  which tasks show) are worth copying; its looks you take from the screen.

## 2. Use Claude's own icons, never lookalikes

Claude draws its interface icons with **Anthropicons-Variable**, its own icon font (395
glyphs: `wght` 400–700, `opsz` 12–32, two animation axes). An icon in its DOM is a private-use
glyph in `<span data-cds="Icon">…</span>` at `1em`, with `font-feature-settings: "liga" 0`.
Icons with a second layer draw it under the main glyph at 40 % opacity.

- **Name → codepoint is in `anthropicons.json`**, next to this skill: 371 primary icons + 24
  secondary layers (every secondary name also has a primary glyph). It comes from Claude
  Desktop 2.42304.0's `@ant/icons` bundle (`B={icons:{…}}` in the main window's
  `FindInPage-*.js`); regenerate it from a newer extraction when the app updates. The 8
  `aliases` (`CaretDownFilled` → `CaretDown`, `Window` → `Globe`) resolve to the real icon;
  they have no glyph of their own.
- **The font** is in the local Claude Desktop extraction (gitignored):
  `claude-desktop/split/visual/other-windows/find_in_page/assets/anthropicons-variable-*.woff2`.
  claude.ai serves the same family. If the extraction is gone, extract `app.asar` again; do not
  substitute another icon font.
- **For a `preview` mockup**, print the exact glyph as inline SVG and paste it (no font loading,
  no approximation):
  `python .claude/skills/nyxs-claude-parity/glyph.py CaretDown --size 20`.
  The script (needs `fontTools` and `brotli`) applies Claude's optical size and weight for that
  size (12 px → 400, 16 → 533, 20 → 433, 24 → 647, 28–32 → 700) and adds the 40 % secondary
  layer. `--list` prints every name.
- **In the real UI**, put the exact glyph once in a shared component and reuse it. Either inline
  the `<path>` from `glyph.py` (filled, `fill="currentColor"`, no `stroke`; the size's weight is
  already baked in) or ship the font, register it once with `@font-face` and render the codepoint
  in a `1em` box with `font-feature-settings: "liga" 0`. If a name is missing, copy Claude's exact
  SVG from its DOM; never replace it with a lucide glyph that is "close enough".
- `src/components/projects/ProjectIcon.tsx` draws Claude's project icons with lucide
  approximations. That is an existing exception, not the pattern to follow for new parity work.

## 3. Show it before building

- One exact mockup in a `preview` block (skill rules in the system prompt): the current Nyxs
  version first, then the proposal, with Nyxs' real tokens (dark: `#212121`, `#262624`, `#30302e`,
  `#454540`, text `#ececec`/`#b4b4b4`/`#8a8a88`, accent `#4a8fe4`), Inter, Claude's own
  Anthropicons glyphs (section 2), real content in the user's language.
- One decision at a time. Say what you will adapt where Nyxs differs (Nyxs has features Claude
  lacks: keep them, place them in Claude's structure).

## 4. Build with Nyxs' pieces

Use the existing components (PillTabs, SearchBox, Dropdown, MenuItem, the page header) and the
house rules (`nyxs-menus`, `nyxs-corner-radius`, `nyxs-dialogs`, `nyxs-i18n`). Icons are Claude's
(section 2), not lucide. Then look at it in the dev app (`nyxs-live-testing`) and show the user
the real result.

## Done this way so far

Agents card and background state, New sessions card, wrap-up card over the composer, Ultracode
switch, the sidebar's organize menu in the project row, the Sessions page ("View all").
