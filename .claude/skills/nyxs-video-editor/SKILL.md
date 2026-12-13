---
name: nyxs-video-editor
description: How Nyxs Video's editor is built (timeline, inspector, library tabs, player page, Remotion engine, command registry, agent tools) and the traps met building it. Use whenever changing src/components/video/, src/lib/video/, src/lib/videoTools.ts, src-tauri/src/video/ or src-tauri/resources/video-template/nyxs/, adding an editor feature, a library card or a player behaviour, or testing the editor live.
---

# The video editor

The shorts side (3D kit, voice, sfx, publishing, channel memory) has its own skill, `nyxs-shorts`.
The agent's guide to the editor is `src/lib/video/skill/video.md` (`guide` tool): when a feature,
tool or default changes, change the guide in the same commit.

## Where things are

- **Document**: `src/lib/video/timelineSchema.ts` (types + `validateTimeline`), `timelineOps.ts` (pure
  edits), `timelineStore.ts` (the open document, undo, save). `src/components/video/timelineRepair.ts`
  fixes a loaded document that no longer validates (e.g. a clip reading past its file).
- **UI**: `src/components/video/` — `VideoEditor.tsx` (layout, editor-wide keys), `timeline/`, `inspector/`
  (`ClipInspector.tsx`, `SpeedCurveEditor.tsx`, `ReframeDialog.tsx`…), `library/` (one `*Panel.tsx` + `*Actions.ts`
  per tab: Captions, Color, Motion, Sounds, Texts, Transitions), `PlayerPane.tsx` (transport, compare curtain).
- **Presets and looks**: `src/lib/video/*Presets.ts`, `captionStyles.ts`, `captionLook.ts`, `textLook.ts`,
  `transitionLook.ts`, `tint.ts`.
- **Player page and engine**: `src-tauri/resources/video-template/nyxs/player.tsx` (the iframe's Remotion
  `<Player>`; messages in `src/lib/video/playerProtocol.ts`), `nyxs/engine/` (what the player AND the render
  draw), and `nyxs/*.mjs` scripts the app runs with the runtime's Node (`render`, `reframe`, `review`…).
- **Rust**: `src-tauri/src/video/` (media, pan WAVs, reframe model download, renders, loudness).
- **Agent**: `src/lib/videoTools.ts` (the registry, its order, `editor` and `batch`) with the tools in
  `src/lib/video/tools/` (one file per theme: `overview`, `review`, `media`, `projects`, `view`, `clips`, `scenes`, `footage`,
  `output`; what they share in `toolDef`, `shared`, `jobs`, `describe` and `capture`), `src/lib/video/agentEdits.ts` (edits the tools and the UI share),
  `src/lib/video/commands.ts` (the command registry the `editor` tool lists and runs).

## Rules

- **The agent can do everything the editor does, with the same result** (the user's rule). A new button, menu
  entry, key or panel action goes through a shared function (`agentEdits`, a `*Actions.ts`, a registry command),
  never logic only the component has; add or extend the tool and the guide. Same input → same timeline.
- **One look, drawn three times alike.** Cards in the panel, the player and the render use the same look file.
  The engine can't import from `src/`, so `captionLook.ts`, `textLook.ts`, `transitionLook.ts`, `tint.ts` and
  `timelineSchema.ts` (↔ `engine/schema.ts`, below its header) are copies, and tests fail unless they are
  byte-identical. Edit one, copy it over (`cp`), run the tests.
- **Schema change** = type + `validateTimeline` check + both copies + a test; old documents must still load.
- **Fonts on cards**: the CSP blocks Google Fonts. Cards use `@fontsource` packages imported by the panel;
  Inter is bundled as `'Inter Variable'` (plain `'Inter'` falls back to a serif).
- **Positions are composition pixels.** Anything that changes the composition's size (reframe) must move the
  other clips with it (`applyReframe` scales x/y of every clip it doesn't reframe).
- **Heavy jobs take turns on the whole computer**: `render.mjs` (videos, not stills) and every `review.mjs` task
  that draws a composition call `heavyTurn` (`nyxs/lib/heavyLock.mjs`) before opening tabs: a lock file beside
  every runtime version (`~/.nyxs/video-runtime/heavy.lock`), then memory for one tab. While waiting they emit
  `progress` with a stage starting "waiting"; `tools.rs` restarts its timeout on those, `render.rs` shows
  "queued". A new script that opens Remotion tabs on a composition takes its turn the same way.
- **How many tabs a render opens counts the GPU process too** (`renderConcurrency` in `encoder.mjs`): all the tabs share
  one, and with 3D it took 4 to 17 GB, up and down at each change of scene. 240 frames of fake-toll at full size:
  58 s with two tabs (8.6 GB left free), 147 s with four (0 GB left, swapping). More tabs isn't faster. Drawing a
  half-size draft at its own size saved nothing (48.6 s against 50.9 s) and showed jagged edges: don't.
- **The player's page goes after 5 min out of sight** (`SLEEP_AFTER_MS` in `usePlayer.ts`) and comes back when the view
  does, when the document changes or when a tool asks for the live player.
- **The runtime's ffmpeg is cut down**: no `fps`, `pad`, `tile`, `volumedetect` filters, no `rawvideo` muxer
  (`ffmpeg -filters` lists what exists). `pan` wants `c0=0.5*c0`. Try a new command with
  `~/.nyxs/video-runtime/<hash>/node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe` before shipping it.

## Player traps (all met in December 2026)

- A message sent right after the first `load` arrives before `<Player>` mounts: `player.tsx` keeps a pending
  seek/play and applies it when the handle comes (the compare curtain opened on frame 0 without it).
- A `<Sequence>` that leaves the frame unmounts; coming back mounts a new `<video>`, black until it decodes.
  Premount (1 s) covers playing forward; the In/Out loop passes `keepMounted` so clips inside the span stay.
- `CurveVideo` (speed curves in the player) is one `<video>` that changes `playbackRate` and seeks only on drift.
  Never start a seek while one is running during playback: on a long-GOP file each new seek cancelled the last
  and the clip stayed black.
- Long-GOP files (a keyframe every 8 s) take seconds to show after any jump back. Test with `-g 30` files.
- SVG `url(#…)` filters (tints) work on playing video in WebView2; soft-light doesn't change pure primaries.

## 3D scenes in the player (December 2026, agloe: shots black for their whole 4 s, 20 fps)

- **One WebGL context for every `<World>`** (`kit3d/World.tsx` `previewRenderer`): each draws with the shared
  renderer and copies its picture to its own canvas. A renderer per world rebuilt every program, texture and sky
  at each cut. A render (`isRendering`) keeps a renderer per world.
- **A world on screen always draws**; only a premounted one (hidden, 2 s before its cut, `engine/Clip.tsx`) waits
  for its warm-up, and draws once, hidden, so the cut shows it at once.
- **Pictures from files stay on the card** in the editor (`keepPicturesInEditor`): R3F frees a material's
  textures on unmount. Copy a texture with `copyMap` (`kit3d/maps.ts`), never `clone()` + `needsUpdate`: three
  marks the shared picture as changed and sends it again.
- **Heavy shapes that come out the same are built once**: `builtOnce(key, build)` (`kit3d/built.ts`). Never use
  a function prop as an effect or memo dependency (scenes pass them inline: `RealGrass` `clear` laid out every
  blade at every frame); depend on what it means (`String(fn)`) and read the newest through a ref.
- **The kit, three, R3F and `@remotion/three` live in the prebuilt core** (`prebuild.mjs` `SHARED`), not in the
  scenes bundle: a scene edit swaps the scenes in place (`reloadScenes`, `rebuilt` with `scenesOnly`) and the page,
  its renderer and what it loaded stay. A page reload threw all of it away.
- **Measuring it**: the built-in browser draws nothing while the user looks at another chat. Serve the project
  with a copy of the runtime (`serve.mjs --project … --outdir <temp>`) and drive Edge with Playwright, always with
  `--mute-audio` and the player muted. Count draws, shader links and `texSubImage2D` per 250 ms and rAF stalls;
  a CDP CPU profile names the rest. Another session rendering (`review.mjs`) skews every number: wait for it.

## Keys

`src/lib/video/shortcuts.ts` is the one list: the panel draws it and handlers ask `shortcutAction`. The
timeline handles its own keys first; `VideoEditor.tsx` handles transport plus in/out/marker anywhere in the
editor. Symbols (`?`) ignore Shift, whatever the layout.

## Testing

- Logic: vitest next to the file (`src/lib/video/__tests__`). Engine and kit: `tsc -p tsconfig.json` in a folder
  that has the template and the runtime's `node_modules` (the template itself has none, so every package is
  "not found" there). It must report no errors at all: fix any you meet, old ones too.
- Live: skill `nyxs-live-testing`. A change under `src-tauri/` (resources included) restarts the dev app and
  closes the video view; a change in `src/lib/video` may reload the editor and empty undo and In/Out.
- Things that cost money (ElevenLabs "Record", voice, Opus behind "Ask Nyxs…"): open them, don't send.
- When a visible label or panel changes, update nyxs.dev's pictures (skill `nyxs-site-pictures`).
