---
name: nyxs-design-editor
description: How the Design editor of design artifacts is built (canvas, artboards, the engine inside each artboard, inspector, floating toolbar, undo, clipboard, crop, exports) and the traps met building it. Use whenever changing src/components/artifacts/design/, src/lib/artifacts/design/, src-tauri/src/agent/artifact_editor.js, a design's export, copy/paste, undo or inspector row, or testing the editor live.
---

# The Design editor

A **design** artifact opens in the Design editor: a canvas (pages, zoom, loose pieces such as
notes, text, shapes, pencil strokes, pictures, videos and link cards) with **artboards**, each a
full HTML page in its own iframe. It copies Claude's design editor; for parity work see
`nyxs-claude-parity` (section 5) and the progress log kept there.

## Where things are

- **Document and undo**: `src/lib/artifacts/design/model.ts` (types: pages, artboards, pieces,
  `crop`, `cover`, guides, launch), `ops.ts` (pure edits, one undo step each),
  `designStore.ts` (the open design, history, saves to `design.json` through
  `agent/artifacts.rs`).
- **The canvas**: `src/components/artifacts/design/DesignEditor.tsx` keeps the state and wires it
  to the pieces in `canvas/`: handlers as plain functions run against an env (`pointerDown.ts`,
  `pointerMove.ts`, `pointerUp.ts`, `keyboard.ts`, `boardEvents.ts` for what an artboard's engine
  says, `insert.ts`, `createPieces.ts`, `commentActions.ts`, `exportActions.ts`…), hooks
  (`useCanvasView`, `useVectorPath`, `useCropping`, `useFollowNyxs`…) and layers of JSX with no
  state (`CanvasPieces`, `SelectionMarks`, `GestureMarks`, `EditorDialogs`…). Each takes
  `Pick<DesignScope, …>` (`canvas/scope.ts`): the names it uses and no more. New behaviour goes
  in the piece it belongs to, not in `DesignEditor.tsx`. A ref passed to one must end in `Ref`
  if it writes to it (the compiler's lint). Also `CanvasShapes.tsx` (pieces),
  `ArtboardFrame.tsx`/`ArtboardHeader.tsx`, `DesignTopBar.tsx`, `DesignToolbar.tsx`,
  `SelectionStrip.tsx` (the floating toolbar over a selection), `commands.ts` (`cmd`: what
  keys, menus and the strip call).
- **Inspector**: `DesignInspector.tsx` picks `inspector/ElementProps.tsx` (an element inside an
  artboard), `PieceProps.tsx` (a canvas piece), `ArtboardProps.tsx` (one artboard, guides),
  `MultiProps.tsx`/`MultiBoardProps`, `InstanceProps.tsx`; shared rows in `inspector/fields.tsx`
  (`NumField` with drag-to-scrub, `Toggle` with `disabledWhy`), `AdvancedRows.tsx`
  (transform, filters), `ShadowRows.tsx`.
- **The engine inside each artboard**: `src-tauri/src/agent/artifact_editor.js`, injected at
  the end of the artboard page's body by `agent/artifacts.rs` (`include_str!`, so editing it
  rebuilds and restarts the dev app in a new window). It selects, styles, drags, edits text and
  paths, serializes the page. The editor talks to it through
  `src/lib/artifacts/design/boardBridge.ts`: `ask(frame, cmd, args)` gets a reply,
  `onPageEvent` receives its events (hover, selection, `elementDrag`/`elementOut`/`elementDrop`,
  edits). A new command is a `case` in the engine's command switch plus its type in
  `boardBridge.ts`.
- **Icons**: `claudeIcons.tsx` (Claude's glyphs under lucide names, generated: see
  `nyxs-claude-parity`; the few the app's start draws are in `claudeIconsBasic.tsx`), `panelIcons.tsx` and `editorGlyphs.tsx` for the panel's own.
- **Texts**: the `design` namespace of the locales; add keys with
  `scripts/add-locale-keys.mjs design <json>` (see `nyxs-i18n`).

## Rules the code relies on

- **One gesture, one undo step.** `editDesign(change, { merge })` merges into the open step;
  `beginStep`/`cancelStep` frame a drag; `asOneStep(run)` groups edits across several artboards
  (a colour changed everywhere from Tweaks); dragging a number field calls
  `startScrub`/`endScrub` and patches with `{ merge: scrubMerges() }` (`lib/.../scrub.ts`). Check
  it live: one Ctrl+Z must undo the whole gesture.
- **What the page's own script writes is not the user's.** The engine watches text the script
  changes outside its commands (`MutationObserver`, ignored while a command or a text edit
  runs) and reports it as `bound`: formatting tools are off with the reason. Elements the script
  draws (not in the saved file, not added by the editor) are found by comparing each element's
  signature with the saved page (`drawnByCode.ts`) and shown read-only.
- **A disabled tool says why** (`nyxs-tooltips`, rule 7): bound text, a box whose text is
  further in, several texts, a stroke style needed first, autoplay on.
- **Contrast** is measured on the colour really behind the text: the engine mixes the
  ancestors' fills down to the first opaque one (`contrastGround`), and returns nothing when it
  can't know (picture, filter, opacity, blend, something painted over). Minimum 3 for large
  text, 4.5 otherwise.
- **Crop** of a canvas picture or video is `crop: { zoom, x, y }` on the piece
  (`mediaCrop.ts`: `tidyCrop`, `panCrop`, `zoomCrop`, `cropStyle`); it holds only while the fit
  is cover. Crop mode: double-click or the strip's Crop, drag to frame, wheel or +/− to zoom,
  arrows to move, Enter/Esc to finish, one undo step.
- **Videos on the canvas** autoplay, loop and are muted while autoplay is on (sound is disabled
  with its reason); the strip has Play/Pause (finds the video by `data-canvas-video`), the cover
  (`poster`) and Crop.
- **Paths inside an artboard**: double-click a `<svg>` with one `<path>` to edit its points; the
  engine's `setPath` refits the svg's `viewBox`, size and position to the new bounds, or its
  outline and hit area keep the old box.

## Clipboard

- Copy and cut keep the design's clipboard (`clipboard.ts`, per tab) **and** mirror a text
  version to the system clipboard (titles, note text or the element's markup). On paste, the
  `paste` event decides (`pasteSource`): the design's clipboard if the system one still holds
  that mirror (or the mirror couldn't be written, for 30 s), otherwise what was copied
  elsewhere (picture or text).
- **Ctrl+Shift+V** reads the system clipboard with `navigator.clipboard.read()` (Chromium treats
  the key as "paste as plain text" and never gives pictures). The read needs the WebView2
  permission granted to the app's origin (`clipboard_permission.rs`, `nyxs-rust-backend`).
- Artboards pasted from another design that carry scripts or `on*` handlers ask "Paste with
  code?" (`pasteCode.ts`).

## Drops

Files dropped on the canvas or into an artboard are the editor's: its handlers call
`preventDefault`, and the composer ignores drops that are `defaultPrevented`, so the file isn't
attached to the chat too. In an artboard the file lands where it was dropped, width
`min(natural, max(48, 60 % of the artboard))`, 24 px apart for several.

## Exports and copies

- `exportDesign.ts`: PNG (1×/2×, zip for several), PDF, HTML zip, the whole project. The
  artifact's menu asks the open editor to export through a window event (`exportEvent.ts`); the
  editor opens `ExportPicker.tsx` (which artboards, from every page, and the scale).
- **PDF** (`pdf.ts`, a minimal writer): one JPEG per page plus invisible text (`3 Tr`, an
  Identity-H font, UTF-16) so it is searchable, and `/Link /URI` annotations for the page's
  links. Flow paging cuts pages without splitting images or text lines.
- **Copy as PNG** clones the artboard with computed styles and pseudo-elements, inlines its
  pictures and fonts through `nyxs_design_fetch_resource` (Rust: the artifact's files or https,
  15 MB, cached), draws it through an SVG `foreignObject` on a canvas, and falls back to a
  screenshot. The clipboard item is written with a promise so the user activation isn't lost.
- Check a PDF without extra packages: read each stream by its `/Length`, inflate with `zlib`,
  decode `<hex> Tj` as UTF-16BE for the text, and look for `/URI (` and `/Rect` for links. A
  console may show "Menú" broken: check the hex (`00fa`) before blaming the PDF.

## Tests

- Components: `src/components/__tests__/` (`DesignEditor`, `ElementPropsText`,
  `SelectionStripElement`, `GuidesSection`, `ExportPicker`, `DesignLoading`…), jsdom, labels from
  `getTranslations("en-US")`.
- Logic: `src/lib/__tests__/design*.test.ts` (one file per behaviour: `designMediaCrop`,
  `designPasteSource`, `designEqualSpacing`, `designScrub`, `designStrokeDash`…). Port a
  behaviour with the test that pins it.
- jsdom has no `CSS.escape`: find elements by `dataset` instead of a built selector.
- Lint traps (impure calls in handlers, functions used before declared, helpers exported from a
  `.tsx`): `nyxs-react-compiler`.

## Checking it live

Batch several changes, then one pass in the dev app (`nyxs-live-testing`): narrow the window
after each engine change, hold Alt/Shift with `keybd_event` for drags, make test media with
ffmpeg, drag files from Explorer, and reopen a design changed from outside. Undo everything you
made with Ctrl+Z, which also proves the step count.
