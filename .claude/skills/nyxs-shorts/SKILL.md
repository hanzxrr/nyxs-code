---
name: nyxs-shorts
description: How the animated-shorts parts of Nyxs Video work (3D kit, voice, sound effects, YouTube publishing, channel memory) and the mistakes made building them. Use when changing src-tauri/resources/video-template/nyxs/kit3d, voice, sfx, publish or channel code, the shorts sections of src/lib/video/skill/video.md, or when orchestrating sessions on them.
---

# Animated shorts in Nyxs Video

## Where things are

- **3D kit** `@nyxs/3d`: `src-tauri/resources/video-template/nyxs/kit3d/`, API in
  `docs/shorts-3d-api.md`, tests in `src/lib/video/__tests__/kit3d.test.ts`.
- **Voice**: `src-tauri/src/video/voice*.rs`, `nyxs/voice.mjs`, `src/lib/video/voiceTool.ts`,
  `docs/shorts-voice-api.md`. Settings: `VoiceSettingsSection` (its place is provisional).
- **Sound**: `nyxs/sfx.mjs`, `nyxs/loudness.mjs`, `src/lib/video/sfxTool.ts`.
- **YouTube**: `src-tauri/src/video/publish*.rs`, `src/lib/video/publish*.ts`, `youtubeAuth.ts`,
  `src/components/video/publish/`.
- **Checker**: `nyxs/lib/audit.mjs` (rules, pure), `kit3d/audit.ts` (what the kit notes), `check` in `nyxs/review.mjs`; `nyxs/lib/frameCache.mjs` keeps the frames it drew for the sheets.
- **Second look**: `src/lib/video/watchTool.ts`, a model that takes video watching the draft.
- **Channel memory**: `src-tauri/src/video/channel.rs`, `src/lib/video/channel*.ts`. It goes by
  workspace folder.
- **What the agent reads**: `src/lib/video/skill/video.md`. A rule that any user's short needs goes
  there; one channel's decisions go in that channel's own `.nyxs/skills/`.

## Rules the user set

- Uploading takes the user's real press; the agent has no upload tool, and private is the default.
- No robot on youtube.com or YouTube Studio: YouTube's terms forbid it. Official API only.
- API data is shown, sorted, summed and averaged. Scores, predictions, grouping by our own tags and
  the retention curve joined to the script stay off (`channelPolicy.ts`) until Google grants the
  derived-metrics permission.
- Results are read with `youtubeReadToken()`, never the token that can upload. The consent text must
  say exactly what the code does, in the 10 languages.
- A paid voice never spends without the amount the user accepted, and nothing switches voice alone.
- Never clone a real person's voice, or take it from a channel's audio.
- Renders use the GPU by default and say when they fall back.

## Mistakes to avoid

- `npx tsc --noEmit` at the root checks nothing. Use `npx tsc --noEmit -p tsconfig.app.json` and
  `-p tsconfig.node.json`.
- A near arm drawn after the head covers the face, and front and side poses computed apart jump when
  turning. One skeleton (`rig.ts`) and the numeric tests over poses, turns and bodies.
- Stills don't show sliding feet, pops between poses or a camera through a head: look at a short
  proxy too.
- A shadow may fall on the set but not on a character's face, and must leave from the feet.
- Voice speed isn't linear: Kokoro jumped from 3.4 to 4.1 words a second between 1.3 and 1.4.
  Measure the pace of what came out.
- 3D packages that `require` React broke the player but not the render. Check every path: player,
  screenshot, contact_sheet, proxy, render, still and standalone export.
- Anything `<Canvas>` takes as a prop is applied again on every frame in the player. `fitPreview` changed
  only the store's `dpr`, so each frame resized (and emptied) the canvas twice and playback was blank, while
  paused it looked fine (2026-12-03, editor at 1266x878: 948 resizes in 6 s, 30 in 8 s after). Check a 3D
  scene *playing*, with the picture shown small.
- Every shot is a `<World>` with its own WebGL canvas, so a cut painted one empty frame (12 cuts in 20 s;
  `premountFor` didn't help). `World` now covers the new canvas with the last picture of the one that left
  (2026-12-03: 0 empty frames in the whole `marathon-1904`, and the still of a render is byte-identical).
  Count empty frames with CDP's `Page.startScreencast`: screenshots miss most of them.
- A test folder with a junction to the runtime's `node_modules`: delete the junction, check it is gone, and
  only then delete the folder, in separate steps (a failed `rmdir` before an `rm -rf` nearly emptied it).
- A render's tabs take one frame in every N: something that changes with `frame % 2` never changes inside
  a tab. Test a fix per tab, and prove it paints (the captions' repaint box, 2026-12-03: 2 ghosts in 15
  renders at 1440x2560 before, 0 in 20 after; captions that flip in have no box).
- Measure speed with nothing else rendering: the same frame took 0.05 s or 0.24 s.
- Deleting a copy whose `node_modules` is a link can delete the original's. Remove the link first.
- The backend's file commands only read the project and the allowed folders: a file the user picks from
  anywhere (the Google JSON in Downloads) is read by an `<input type="file">`.
- Anything that needs the runtime's ffmpeg waits for `useVideoRuntime`: after an update the Video view
  may never have been opened (the publish window failed there).
- A channel's ideas and decisions stay in its own folder: this repo is public.
- The browser's upload tool only reads files inside the project.
- Two sessions can't share one runtime copy: give each its own and one owner for the kit.

- A fault found by eye is worth a rule in `audit.mjs` with a test. Tune rules on two shorts: the approved one
  must come out nearly clean (12 lines for the pilot, 59 for the second short before its review, 2026-12-03).
- A new kit piece that draws a character by other means than `Character` isn't noted: call `noteCharacter`.
- Reviewing takes the check's frames: 1,794 frames in 87 to 98 s (RTX 5070, another session on the card), and
  then 1.8 s a sheet. Sheet by sheet with stills it was 27 s each (2026-12-03).
- The bundle's key is the project's code and the runtime's folder name: after editing a test copy of the kit,
  delete the copy's `bundles` and `frames`, or it draws the old one.
- The runtime's ffmpeg has no `rawvideo` muxer and no `fps` or `tile` filter; `-c:v rawvideo -f image2pipe` works.
- `videoTools.ts` is imported by the turn: a tool that calls a model loads `modelClient` and `turnStream` inside
  its `run`, or the imports close a circle and the app doesn't start.
- Run review tasks with the runtime as the current folder: from elsewhere Remotion downloads its browser again.

## Several sessions

- A busy session's queue fills up and then refuses messages. Send one complete message; when it is
  refused, leave the instructions in a file in the work folder and point to it later.
- Only a session's first reply comes back by itself: ask for later reports with `send_to_session`.
- Sessions say "done" from their own tests. Look at the pictures and repeat the checks before the
  commit.
- Every refused or open question goes to the user once, with a recommendation.

## Keep this current

- After each change to these parts, and after each video that showed a problem in them, update this
  skill in the same task: add the mistake, remove what can't happen any more, correct what turned
  out wrong.
- A quality or speed lesson is worth keeping only with its measure: what was compared, on which
  machine, with nothing else rendering. Write the number and the date.
- Prefer a fix in the code with a test, then a line in `video.md`, and only then a line here. A rule
  any user's short needs goes to `video.md`, never to one channel's skill.
