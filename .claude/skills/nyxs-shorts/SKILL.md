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
