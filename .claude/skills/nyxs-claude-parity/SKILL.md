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
- **Many icons in one feature**: `scripts/gen-claude-icons.py` writes
  `src/components/artifacts/design/claudeIcons.tsx`, Claude's glyphs at 16 px exported under the
  lucide names the code already uses. Add a line to its `ICONS` map (lucide name → Claude name,
  rotation, filled variant) and run `python scripts/gen-claude-icons.py`; a glyph the font lacks
  is taken from the frame shell's newer font. Then import from `claudeIcons` instead of
  `lucide-react`. A module loaded at the app's start (the composer, Settings' dropdowns, the
  browser's bars) imports from `claudeIconsBasic` instead, and its icon goes in the script's
  `BASIC` set: `claudeIcons.tsx` loads with the views that use it, and a bundle never splits a
  module, so one import of it from the start would bring all ~90 icons back to it.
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

## 5. A whole feature (dozens of behaviours)

For something the size of the design editor, screenshots aren't enough and "done" is easy to
claim too early. What worked:

1. **Read the code, not just the screen.** The claude.ai front end ships in Claude Desktop's
   extraction (the frame shell: `assets/v1/frame-shell-*.js`, `i18n/frame-shell/<lang>.json`) and
   the feature's own bundle. Pretty-print the bundle into `%TEMP%` and search it by the UI
   strings' ids; keep a script that dumps every `defaultMessage`/`id` with its Spanish text
   (a `.tsv`), so labels, tooltips and announcements are Claude's exact words in each language.
   Reference docs shipped with it (format, print, view state) describe file formats.
2. **Write the spec in parts** in `%TEMP%` (data model, canvas, tools, inspector, comments,
   exports…), each behaviour with an id (`A21`, `D32`), the line in the pretty copy and the
   minified function (`X0o`, `_h`): porting a function means reading it, not guessing it.
3. **Keep one progress log** (`gaps.md`): per id, done with a test, **seen live**, partial, or
   "not applicable" with the reason found in Claude's code. Append a dated line per batch.
4. **Audit it**: have an agent go through every id not marked done against the code, and treat
   its list as the next batch. When a goal check says something is untested, test it live
   (`nyxs-live-testing` has the tricks for modifier keys, files and the clipboard) or say plainly
   why it can't be, instead of re-running the same check.
5. Port the logic with its tests (`src/lib/__tests__/design*.test.ts` name the behaviour), and
   keep Nyxs' own code style: describe the behaviour in comments, never "as Claude's" or a
   minified name.

## Done this way so far

Agents card and background state, New sessions card, wrap-up card over the composer, Ultracode
switch, the sidebar's organize menu in the project row, the Sessions page ("View all"), the
Artifacts page and the design editor (see `nyxs-design-editor`), and the Settings dialog
(`settingsNav.ts`: Claude's groups and order; Code split into its groups; options Claude keeps
out of its UI live only in `~/.nyxs/settings.json`, opened by the "Edit" row; old section ids
still resolve through `LEGACY_SECTIONS`).
