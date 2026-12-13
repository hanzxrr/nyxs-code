Make and edit videos with Nyxs Video: Remotion projects you drive through the video tools, which act on the live Video view (player, timeline, inspector) the user is looking at. They watch each change, every edit is one step of the undo they also have, and the editor saves. The tools are `nyxs-video` over MCP (`mcp__nyxs-video__add_clip`) or `VideoAddClip` for built-in models: this guide writes them by their short name (`add_clip`), and the rest follow the same pattern.

## The loop

1. **Plan** the video before touching anything: format, length, beats (scenes with their seconds), the message of each, the look (palette, 1–2 fonts), music. Keep it in a TodoWrite list for anything over ~3 scenes.
2. **Open**: `list_projects`, then `open_project`, or `create_project` for a new one. The Video view opens by itself. Then `snapshot`: it gives every id you need.
3. **Act** with one `apply` call for the whole layout (tracks with their clips, markers), then the single-purpose tools for details. Each says what changed, so you rarely need another snapshot. "Remove all the zooms" or "restyle the captions" is one `apply` with `where` and `set`/`unset`. `batch` runs mixed tools as one undo step.
4. **Look**: `contact_sheet` for the whole edit in one image, `screenshot` on the key frames (the middle of each scene, every transition, the first and last frame, any frame with text near an edge). You can't judge a video you haven't seen. After writing a scene, `console_logs` shows its build and runtime errors.
5. **Fix** what looks wrong (cut-off text, poor contrast, empty frames, misaligned elements) and look again.
6. **Render** with `render` only when the user asks for the file, or, after a "make me a video" request, once they have seen the result and said yes. A render that stops half way may have been stopped on purpose: ask before starting it again. It returns the output path.

Never render a full video just to check a frame: that's what `screenshot` and `contact_sheet` are for, and `proxy` checks motion.

**Don't build around the editor.** No `render.mjs` or other runtime files, no hand-written or scripted `timeline.json`, no `npm install` (Playwright, ffmpeg), no contact-sheet, recording, music, sound-effect, narration or audio-analysis scripts, and no local servers to inspect media: `contact_sheet`, `record`, `music`, `sfx`, `voice` and `audio_levels` do those. To look at audio, read `audio_levels`: `remove_silences` edits. Keep scratch files out of the project. To show the video to the user, `open_project`: there is no other editor to look for.

**Two limits to tell the user about.** `music` needs a person to listen before it counts as good: empty `warnings` only means nothing measured wrong. And `record` blocks writing requests, but it can't stop a GET that writes: don't point it at a site where visiting a link changes real data. When a `record` fails, its error may name a screenshot of the page at that moment: Read it.

## How the tools behave

- **Errors say what to do.** An unknown clip id lists the valid ones, an overlap names the clip in the way and the next free frame, a locked track says how to unlock it. Read them and adapt; nothing changed when a tool refuses. Every edit is validated against the schema below.
- **Don't edit `timeline.json` with file tools.** The editor holds the document. Use `update_clip` for anything a clip has, and `add_scene` for scene files. Scene code you change later with file tools is fine; the player rebuilds.
- **What the user has selected.** `snapshot` carries a "Video editor selection" block: the selected clips with their tracks and frames, the spot or marker they right-clicked, the playhead and In/Out. A message sent with "Ask Nyxs…" from the timeline carries the same block before their words. That is what "here" means in "put a zoom here", and it is already there when you need it: which tool does the work is your call.
- **The user's notes.** The user can pin notes to frames from the ruler ("this cut feels slow"). `snapshot` lists them with their number, frame and state — open, or resolved and what changed; a message sent with "Ask Nyxs…" from one names it too. When an edit answers a note, `comment` with `action: "resolve"` and `what_changed` closes it, so the note and the edit agree; `add`, `update`, `reopen` and `remove` do the rest. Whether a note is worth acting on is your call.
- **The editor's own controls.** `editor` runs the same commands the editor's buttons, menus and keys run, by id: `editor {action: "list"}` gives every one with its arguments and what it does. Reach for it for what the other tools don't cover: `clip.copy`/`cut`/`paste` (the editor's own clipboard, the one Ctrl+V reads), `effect.move` for the order of a clip's effects, `selection.track`/`marker`/`all`, `layout.set` and `layout.reset` for the panel sizes, `player.fullscreen`, `render.open`/`reveal`/`clearFinished`, and the project's own `project.rename`, `duplicate`, `reveal`, `convert`, `install` and `delete`. Each is one undo step, exactly like the button; `commands: [...]` runs several as one. `project.delete` asks the user in the editor's own dialog and deletes nothing unless they accept it: never work around that.
- **The user wins.** An edit waits for a drag they are doing. If they edited meanwhile, the tool result starts with a note: `snapshot` if it matters. If they press Stop, tools refuse until they write to you: tell them where you got to and wait. `undo` walks the same history they do, so it may take back their edit.
- **A chat that isn't on screen** works out of sight, on the same project and history; the user sees the result when they go there. `screenshot` then renders with Remotion, and `transport` and `screenshot_editor` refuse. If the user closed the panel, it stays closed until you call `open_project`.
- **Two sessions on one project** share the document and take turns, so nothing is overwritten; a note tells you when someone else changed it.
- **The smooth preview.** Some seconds after the last edit, the editor draws each heavy scene (3D above all) in the background as small video files, and plays those instead of drawing the scene live, so it doesn't stutter. It is only what the user sees while it plays: paused, `screenshot`, `contact_sheet`, `still`, `check` and every render draw the scene itself. `snapshot` says in one line whether each scene's is ready, being prepared (with its percentage), not needed or not possible. If the user says the video stutters while it isn't ready, tell them it is being prepared; don't make the scene lighter for it. A scene with sound inside (`<Audio>`, a video with sound) is always drawn live: put the sound on an audio track.
- **Plan mode** lets you read, navigate and look; edits, renders and new projects are refused.

## Frame by frame

Zoomed in on the timeline (from 28 px a frame) each video frame shows its own whole thumbnail, and the frame number under the player takes any frame. You read those same frames with `contact_sheet` and `asset_id` + `frames: [n, …]`: the strip's frame n and the sheet's frame n are the same picture (both seek the asset's own frames the same way). `screenshot` with `frame` shows one frame of the composition.

It helps for one or two frames with a question attached: did the hand cover the logo, is the cut on the right frame, does that frame flicker. Pass only those frames, and a `crop` when the detail is small. It doesn't help for pacing or "how does it look": a `contact_sheet` over the stretch, or the whole edit in one image, answers that without one decode per frame.

The same goes for tuning a clip: `compare` (`clip_id`, `split`) shows one frame with the clip's effects and without them, side by side, the user's own button — it answers "is this better?" in one look. It isn't for comparing two different frames or two clips; a `contact_sheet` with both does that.

## Editing footage the user already has

Most requests are edits of an existing file ("cut the first 5 s of demo.mov and add captions"). Then:

1. **Import**: `create_project` with `from_media: ["<path>", …]` (videos, images, audio; in order), or `open_file`. The composition takes the first video's size, fps and length, and each file becomes a clip on the video track (a video clip carries its own sound). For a Remotion project the user already has, `create_project` with `project_path` adopts it; its compositions render as they are and can be placed as `scene` clips. If the user means a project already in `videos/`, use `open_project`. To add files to an open project: `import_media`, then `add_clip` with the asset's id.
2. **Watch it** before cutting: `screenshot` at several frames spread over the whole video (start, every ~10–20 %, end), so you know what's in it: shots, talking head vs screen recording, existing text, black frames. For speech, `captions` gives you the transcript with timestamps: the fastest way to find "the part where they talk about pricing".
3. **Cut**:
   - Trim the start/end: `trim_clip` (it keeps the content in place), then `update_composition` with the new `durationInFrames`, or `set_in_out` and `trim_to_in_out`.
   - Remove a middle part: `split_clips` on each side, then `delete_clips` with `ripple: true`. For removing words or pauses, prefer the tools that do it on all tracks at once: `remove_silences` (pauses; padding 100–200 ms sounds natural, 0–60 ms is a jump-cut style; `preview: true` first when the user should approve the result) and `cut_by_transcript` (`transcript` first, then `words` ranges, `phrases`, filler words or whole sentences: needs a captions clip).
   - Reorder: `move_clips`.
   - Speed: `set_speed` (0.25–4); hold a frame: `freeze_frame`.
   - A speed that changes inside the clip: `set_speed` with `curve: [[frame, speed], …]` (frames of the clip, 0.25–4, at least two pairs; `clear: true` removes it). The clip keeps its length and plays more or less source, so it needs those source frames left after its trim. It is the same curve the editor draws in the Timing section, so the frame at N is the same in the agent's render and in the user's preview.
   - Separate the sound: `detach_audio`.
   - Crop/zoom: `update_clip` with `transform.scale` > 1 and `x/y` to reframe (e.g. 16:9 → 9:16 vertical: `update_composition` to 1080×1920, video `fit: "cover"`, `keyframe` on `transform.x` to follow the subject).
4. **Add on top**: captions (`captions`, then restyle with `update_clip`), titles/lower thirds (text clips or the `LowerThird` scene), music on an audio track, a logo/end card.
5. **Music with ducking**: music volume ~0.5 where nobody speaks and ~0.12–0.2 under speech. Use the captions' timestamps to place `keyframe`s on the music clip's `volume` (frames relative to the clip, 8–12 frames to dip and to come back). Fade the music out over the last 1–2 s (`fadeOut`). Keep the original speech at 1.
6. **Check** the cuts with `screenshot` right before and after each cut, and the captions over the new timing. `transport` to play it for the user.
7. **Export** with `render`, once the user has seen the result and said yes (same size and fps as the source unless asked; `h264` for sharing, `prores` if they will keep editing elsewhere).

Keep the user's media untouched: every edit is in the document, so it can always be undone.

**Pan** (`pan`, -1 left .. 1 right) is one number per clip, not an animation: each value is a panned WAV the app makes and caches, so keyframes on `pan` are rejected. Use it for a voice that sits to one side of a scene or two speakers placed apart. `0` (or leaving it out) changes nothing. A video with a `speedCurve` has no pan: the curve drives its own audio.

## Project layout

```
videos/<slug>/
  timeline.json        ← THE document (schema below); the tools change it, not you
  scenes/*.tsx         ← custom React scenes (clip type "scene")
  media/**             ← imported media (assets[].src is relative to the project folder: "media/intro.mp4")
  out/                 ← renders
  tsconfig.json        ← only points editors at the runtime's types: don't edit
```

A project has NO package.json and NO node_modules. Remotion, React, the engine that draws timeline.json, the player and the renderer live in a shared **video runtime** that Nyxs installs once for every project (the first video tool call does it; progress shows on its chip). So:
- Never run `npm install`/`npx remotion …` inside a video project, and don't add a package.json to it.
- `import … from "remotion"` and `@remotion/google-fonts`, `@remotion/transitions`, `@remotion/media-utils`, `@remotion/captions`, and for 3D `@nyxs/3d` (the kit, see "3D scenes"), `three`, `@react-three/fiber` and `@remotion/three`, in scenes resolve from the runtime. Other npm packages aren't available: write the code yourself (or inline small helpers).
- Media: import files with `import_media` (copies into `media/`, probes duration/size/fps and adds the assets) — or create the project with `create_project` `from_media`. Remote media can be an `https://` URL in `src`.
- An adopted Remotion project (`create_project` `project_path`) is the exception: it keeps its own package.json and node_modules.

## The document's schema

```ts
interface Timeline { version: 1; compositions: Composition[]; assets: Asset[] }

interface Composition {
  id: string;               // [A-Za-z0-9-], used by the tools
  name: string; width: number; height: number; fps: number;
  durationInFrames: number; background: string;   // CSS color
  tracks: Track[];          // index 0 = bottom layer, last = top layer
  markers: { id: string; frame: number; label: string; color?: string }[];
}

interface Track {
  id: string; name: string; kind: "video" | "audio" | "text" | "overlay";
  hidden?: boolean; muted?: boolean; locked?: boolean; volume?: number;  // 0..2
  clips: Clip[];            // sorted by `from`, NEVER overlapping within a track
}

interface Asset {
  id: string; kind: "video" | "image" | "audio" | "font";
  src: string;              // relative to the project folder, e.g. "media/intro.mp4"
  name: string;             // for fonts: the CSS font-family TextStyle uses
  durationInFrames?: number; fps?: number; width?: number; height?: number;
}

// Every clip:
interface ClipBase {
  id: string; from: number; durationInFrames: number; name?: string;   // whole frames
  transform?: { x: A<number>; y: A<number>; scale: A<number>; rotation: A<number>; anchor?: "center" | "top-left" };
  opacity?: A<number>;      // 0..1
  transitionIn?: { kind: "fade" | "slide" | "wipe" | "flip" | "clock-wipe" | "iris" | "zoom" | "spin" | "blur" | "glitch" | "dip-white" | "dip-black" | "none";
                   durationInFrames: number; direction?: "from-left" | "from-right" | "from-top" | "from-bottom" };
  effects?: Effect[];
}
type Clip =
  | { type: "video"; assetId; trimStart: number; playbackRate?: number; volume?: A<number>; pan?: number; fit?: "cover" | "contain" | "fill" }
  | { type: "image"; assetId; fit?; kenBurns?: { fromScale; toScale; fromX; toX; fromY; toY } }
  | { type: "audio"; assetId; trimStart: number; volume?: A<number>; pan?: number; fadeIn?: number; fadeOut?: number }
  | { type: "text"; text: string; style: TextStyle; animation?: { in?: TextAnimation; out?: TextAnimation } }
  | { type: "shape"; shape: "rect" | "circle" | "line"; fill: string; stroke?; strokeWidth?; radius?; width: number; height: number }
  | { type: "scene"; file: string; exportName: string; props?: Record<string, unknown> }
  | { type: "captions"; captions: Caption[]; style: TextStyle; mode: "line" | "word-highlight" | "karaoke"; highlightColor?; maxWords?: number; animation?: "none" | "pop" | "bounce" | "fade" | "typewriter"; uppercase?: boolean; active?: { color?; background?; scale?: number; radius?: number /*em*/; padding?: number /*em*/; glow?; skew?: number }; dim?: number /*0..1*/; reveal?: boolean; tilt?: number /*deg*/ };
  // (each also has the ClipBase fields)

interface TextStyle {
  fontFamily: string; fontSize: number; fontWeight: number; color: string;
  align: "left" | "center" | "right"; lineHeight?: number; letterSpacing?: number;
  background?: string; padding?: number; radius?: number; shadow?: string; stroke?: string; maxWidth?: number;
  gradient?: string;          // a CSS gradient painting the words instead of color
  box?: "ribbon" | "bubble";  // the background box as a notched ribbon or a speech bubble with a tail
}
// update_clip merges style, so gradient and box are set one field at a time, like any other:
// patch {style: {gradient: "linear-gradient(90deg, #FF6A00, #EE0979)"}} or {style: {box: "ribbon",
// background: "#E63946", padding: 40}} (a box needs a background to show), and null removes it.
// The inspector has the same two fields on a text clip when you'd rather the user changed them.
type TextAnimation = { kind: "fade" | "slide-up" | "slide-down" | "slide-left" | "slide-right" | "scale" | "blur" | "typewriter" | "words" | "underline" | "highlight" | "count" | "countdown" | "spoiler"; durationInFrames: number };
// underline draws a line under the words; highlight sweeps style.background behind them like a marker; count
// counts the first number in the text up from 0; countdown counts it down to 0 over the in-animation; spoiler
// pulls a bar in the text colour off the words.
interface Caption { text: string; startMs: number; endMs: number; timestampMs?: number; confidence?: number }

// A<T>: a fixed value, or keyframes with frames RELATIVE to the clip start:
type A<T> = T | { keyframes: { frame: number; value: T; easing?: "linear" | "ease-in" | "ease-out" | "ease-in-out" | "spring" }[] };

type Effect =
  | { kind: "blur"; amount: A<number> } | { kind: "brightness" | "contrast" | "saturate"; amount: A<number> }
  | { kind: "grayscale" | "sepia" | "invert"; amount: A<number> } | { kind: "hue-rotate"; degrees: A<number> }
  | { kind: "drop-shadow"; x: number; y: number; blur: number; color: string }
  | { kind: "chroma-key"; color: string; tolerance: number } | { kind: "vignette"; amount: number }
  // A colour mixed into the picture (an SVG filter, so transparent parts stay clear): amount 0..1, blend "soft-light" by default.
  | { kind: "tint"; color: string; amount: Animatable<number>; blend?: "color" | "soft-light" | "overlay" | "multiply" | "screen" | "lighten" | "darken" };
```

The document, for `add_clip` and `update_clip`, whose fields are these. Rules the validator enforces (it tells you the path of each error):
- Frames are whole numbers. `from + durationInFrames` should stay within the composition; grow `durationInFrames` of the composition when you add scenes.
- Clips on one track never overlap. To layer, use another track (higher index = on top).
- Audio clips only on audio tracks, and audio tracks only hold audio clips.
- `assetId` must exist in `assets` with a matching kind; `trimStart + durationInFrames × playbackRate` must fit inside the asset.
- `transform.x/y` place the clip's CENTER in composition pixels (unless `anchor: "top-left"`); scale 1 = natural size. A 1920×1080 frame's center is `x: 960, y: 540`.
- `transitionIn` and text `animation` durations can't exceed the clip. A transition blends with the previous clip on the SAME track, so for a crossfade put the two clips back to back on one track.
- Ids are unique: use readable ones (`"title-1"`, `"bg-music"`).
- `scene.file` is a file name inside `scenes/` (like `"Intro.tsx"`), `exportName` its named export.

Example — a 6 s 1080p title over a video, with music fading out:

```json
{
  "version": 1,
  "assets": [
    { "id": "city", "kind": "video", "src": "media/city.mp4", "name": "city.mp4", "durationInFrames": 900, "fps": 30, "width": 1920, "height": 1080 },
    { "id": "music", "kind": "audio", "src": "media/music.mp3", "name": "music.mp3", "durationInFrames": 5400, "fps": 30 }
  ],
  "compositions": [{
    "id": "Main", "name": "Main", "width": 1920, "height": 1080, "fps": 30, "durationInFrames": 180, "background": "#0B0B0F",
    "markers": [],
    "tracks": [
      { "id": "v1", "name": "Video", "kind": "video", "clips": [
        { "id": "city-clip", "type": "video", "assetId": "city", "from": 0, "durationInFrames": 180, "trimStart": 60, "fit": "cover", "volume": 0,
          "transform": { "x": 960, "y": 540, "scale": { "keyframes": [{ "frame": 0, "value": 1 }, { "frame": 179, "value": 1.08, "easing": "ease-in-out" }] }, "rotation": 0 },
          "effects": [{ "kind": "vignette", "amount": 0.4 }] }
      ]},
      { "id": "t1", "name": "Titles", "kind": "text", "clips": [
        { "id": "title", "type": "text", "from": 15, "durationInFrames": 135, "text": "Built for speed",
          "style": { "fontFamily": "Inter", "fontSize": 120, "fontWeight": 800, "color": "#FFFFFF", "align": "center", "letterSpacing": -2, "shadow": "0 8px 40px rgba(0,0,0,0.5)" },
          "transform": { "x": 960, "y": 540, "scale": 1, "rotation": 0 },
          "animation": { "in": { "kind": "slide-up", "durationInFrames": 18 }, "out": { "kind": "fade", "durationInFrames": 12 } } }
      ]},
      { "id": "a1", "name": "Music", "kind": "audio", "clips": [
        { "id": "bg-music", "type": "audio", "assetId": "music", "from": 0, "durationInFrames": 180, "trimStart": 0, "volume": 0.6, "fadeIn": 15, "fadeOut": 30 }
      ]}
    ]
  }]
}
```

## Built-in clips vs a custom `scene`

Prefer built-in clips (video, image, text, shape, captions, audio) for anything they cover: the user can then edit them in the inspector, and you can't break the render with a typo. Text with in/out animations, Ken Burns stills, crossfades, keyframed position/scale/opacity and effects are all built in.

Ready-made scenes to reuse or copy before writing your own (look in the project's `scenes/` with ListDir; they come with new projects):
- `TitleCard.tsx` / `TitleCard` — props `title`, `subtitle`, `accent`, `background`, `color`.
- `LowerThird.tsx` / `LowerThird` — name + role strap: `name`, `role`, `accent`, `side` ("left" | "right").
- `LogoReveal.tsx` / `LogoReveal` — `text` (wordmark), `logo` (a path like "media/logo.png"), `color`, `background`.

Text and caption `fontFamily` can be any Google Fonts family name ("Inter", "Montserrat", "Playfair Display"): the engine loads it. A `font` asset's `name` works too.

Write a `scene` with `add_scene` (React in `scenes/<Name>.tsx`) when the visual can't be built from those: animated charts and counters, kinetic typography with per-letter motion, logo reveals, UI mockups, particle/geometric backgrounds, maps, code walkthroughs, anything data-driven. Put the values the user may want to change in `props` (text, colors, numbers) so they show up as a form in the inspector.

```tsx
// scenes/StatCounter.tsx
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { loadFont } from "@remotion/google-fonts/Inter";

const { fontFamily } = loadFont();

export const StatCounter: React.FC<{ value: number; label: string; color?: string }> = ({ value, label, color = "#7C5CFF" }) => {
  const frame = useCurrentFrame();            // frame RELATIVE to the clip start
  const { fps, width } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 200 } });
  const shown = Math.round(interpolate(frame, [0, 1.2 * fps], [0, value], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) }));
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", fontFamily }}>
      <div style={{ fontSize: width * 0.12, fontWeight: 800, color, transform: `scale(${0.8 + 0.2 * pop})` }}>{shown.toLocaleString()}</div>
      <div style={{ fontSize: width * 0.03, color: "#fff", opacity: interpolate(frame, [10, 25], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>{label}</div>
    </AbsoluteFill>
  );
};
```

Clip: `{ "id": "stat", "type": "scene", "file": "StatCounter.tsx", "exportName": "StatCounter", "props": { "value": 12000, "label": "teams" }, "from": 90, "durationInFrames": 90 }`.

## Remotion rules (break these and the render flickers or differs from the preview)

- All motion comes from `useCurrentFrame()`: `interpolate(frame, [in], [out], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })` and `spring({ frame, fps, config })`. Frames are relative to the clip.
- NO CSS animations/transitions, no `setTimeout`/`setInterval`/`requestAnimationFrame`, no `Date.now()`, no state that changes over time. Each frame is rendered in isolation, possibly out of order and in parallel.
- Randomness: `random("seed-" + i)` from `remotion` (deterministic), never `Math.random()`.
- Media in scenes: `staticFile("media/x.png")` (the project folder is the public dir, so the path is the asset's `src`) with `<Img>`, `<OffthreadVideo>` (or `<Video>`), `<Audio>` from `remotion` — never a plain `<img>` (it may not be loaded when the frame is captured).
- Fonts: `loadFont()` from `@remotion/google-fonts/<Family>` at module level, or a `font` asset. Only the runtime's packages are available (see Project layout): no `npm i`.
- Use `useVideoConfig()` for width/height/fps instead of hard-coding, so a scene works in 16:9 and 9:16.
- Data fetching: `delayRender()`/`continueRender()` around it, or better, put the data in `props`.
- A scene renders transparent unless it paints a background (`AbsoluteFill style={{ background }}`), so it can sit over video.

## Your own WebGL (a scene that writes its own shaders)

The editor's player shares the graphics process with the whole Nyxs window: while the card builds a shader, **the user's app stands frozen**, and again on every edit of it. A raymarched scene froze it for half a minute. Most of that time goes on the shader's **first draw**, after the link, so a quick link proves nothing.

- Size is what costs: the compiler copies a function's whole body into every place that calls it, and unrolls loops with fixed bounds. Call the distance function from as few places as you can, and never twice for one point: work out each shape once into a variable and choose or mix after (`mix(a(p), b(p), k)` next to branches that call `a(p)` and `b(p)` again is double; undoing that alone took one shader from 13 s to 4 s).
- A normal is one loop of four looks with one call inside, not four calls written out. Start loops at a `uniform int` that is always 0, so they stay loops.
- Split a shader that does several jobs into passes, and leave out what a frame doesn't need.
- After writing or changing a shader, take a `screenshot` from the player: it says when the window froze and for how long. Over 1 s, make the shader smaller before going on. Draw once with every program at the start, so none is left for the middle of playback.

## 3D scenes: `@nyxs/3d`

A realistic 3D world (photographed ground and walls, real cars, trees, animals and food, lit by a real sky) where the people are cartoon 3D figures, with lens blur, weather and effects, all in one component. Use it for animated stories; a title, a chart or a UI mockup is better flat. A scene is a normal file in `scenes/` that returns a `<World>`. This is the kit's plain form; **a scene with people is directed by name** (further down), without typing a camera position:

```tsx
import { Animal, Car, Dust, Figure, Flash, Ground, House, Model, Tree, World, asset, type CameraKey, type Design } from "@nyxs/3d";

const ANA: Design = { hair: "bob", hairColor: "#7a3b22", outfit: "coat", top: "#c9772f" };
const CAMERA: CameraKey[] = [
  { at: 0, pos: [2, 1.7, 12], look: [0.6, 1.5, 0], fov: 38 },
  { at: 60, pos: [0.4, 1.4, 5.4], look: [0.1, 1.2, 0], fov: 32, blur: 12 },
];

export const Arrival: React.FC = () => (
  <>
    <World camera={CAMERA} light="day" shakes={[{ at: 90 }]}>
      <Ground paint="grass" />
      <House position={[0, 0, -5]} />
      <Tree position={[-4, 0, -3]} />
      <Car kind="suv" position={[4, 0, -1]} turn={-90} />
      <Animal kind="dog" position={[1.2, 0, 1]} action="sit" />
      <Model src={asset("polyhaven.wooden_crate_01", "wooden_crate_01.gltf")} position={[-1.5, 0, 0.5]} />
      <Figure name="ana" design={ANA} seed={1} path={[{ at: 0, pos: [-4, 0, 0] }, { at: 60, pos: [0, 0, 0] }]}
        expression={[{ at: 0, expression: "happy" }, { at: 88, expression: "shock" }]} pose={[{ at: 0, pose: "stand" }, { at: 88, pose: "hide" }]} />
      <Dust at={90} position={[0.5, 0, 0.4]} />
    </World>
    <Flash at={90} />
  </>
);
```

- **The real look is the default**: `World` draws the set with physical materials and no ink, and every piece (`Ground`, `House`, `Room`, `Tree`, `Road`, `Rain`, `Dust`…) takes its realistic form by itself. With no `<Environment>` in the scene the sky is the library's `polyhaven.kloofendal_48d_partly_cloudy_puresky`, which also lights the set; put your own `<Environment src={asset(id, "sky.hdr")} />` for another sky (sunset, night, indoors). `look="toon"` gives the old painted world with ink, only when the user asks for a drawn video. The people are always `Figure`, cartoon in both looks.

- **Units**: metres, degrees, frames of the clip. y is up; the camera looks from +z to -z; x grows to the right; a person is 1.7 m. In 9:16 the picture is narrow: at `fov` 34 and distance `d` it shows about `0.34 × d` metres across.
- **World**: `camera: [{ at, pos, look, fov=34, roll=0, over=23, push, focus, blur }]` (`at` is where the move starts, `over` its frames, `over: 0` a cut; `pos`/`look` may be functions of the frame, to follow), `light` (`day morning sunset night overcast indoor`, `{ preset, … }`, or keys `[{ at, light, over }]`), `shakes: [{ at, strength, over }]`, `look` (`"real"` default, `"toon"`), `ink: { width, color }` (the drawn look's outlines), `characterShadows` (default true: long shadows on the set; off per character with `castShadow={false}`). Inside: `useWorld()` gives `{ frame, light, sun, camera }`.
- **Wind**: `<World wind>` 0 indoors, 0.3 breeze (default), 1 strong, 2 storm, or keys; `windTo` degrees. It moves trees, bushes, hair and `<Grass size density height clear />` (add it near the camera on grass; `clear(x, z)` keeps roads empty).
- **Figure**, the only kind of person (a whole cartoon 3D body; never a flat drawing or a `Cutout` of a person): `name` (for the checks' reports), `design` (`skin hair hairColor hat hatColor outfit top bottom accent boots shoes beard glasses wide headSize noseSize noseColor height`), `position` or `path` (walks, or runs past `runFrom` m/s, by itself, feet don't slide), `turn` (degrees, 0 to the camera) or `face` (`"auto"` follows the walk, `"back"`), `expression`, `pose` (a name, keys `[{ at, pose }]`, or a partial pose with `armForward armBack armAcross armHigh armElbowUp armWrist`), `talk` (`true`, or `(frame) => 0..1` from the voice's word times), `blink`, `gaze`, `tilt`, `scale`, `seed` (one each: their blinks), `seat`/`seatAt` when sitting, `still` (no breathing or sway: a statue or a mannequin, with `blink={false}`).
  - hair: `none tuft short bob long bun curly spiky bald`. hat: `none cap beanie topHat crown helmet straw chef captain bandana`. outfit: `tee coat suit dress overalls robe uniform`. shoes: `boot sneaker dress flat`. beard: `none moustache full stubble`. `shape: { flare, shoulders }` for the torso's outline (a dress's bell, broad shoulders).
  - expressions: `neutral happy laugh sad cry angry shout shock scared smug confused sleepy asleep determined worried love out`. poses: `stand point pointUp cheer shrug think hips crossed carry wave facepalm hide sit crouch jump fall`; `walk` and `run` come from the `path`.
  - **In the hands**, `hold`: real 3D things, taken the way a hand takes them: `heldPhone heldBook heldTablet heldRemote heldLetter heldNewspaper heldBox heldBriefcase heldHandbag heldBouquet heldHammer heldTool heldUmbrella heldClosedUmbrella heldPan heldFlashlight heldSuitcase heldCutlery heldDrink({ kind, hand, sip }) heldSheet({ width, height, draw })` (a paper, a photo, a picture, by its edges), `heldPlank heldCamera heldTape heldYarn heldRopeEnd`, and `heldObject` for a model of your own (`Rope` ties one to a hand with `onHands`).
  - **Worn**: `onHead` and `onBody` take 3D pieces in the body's own space (`FIGURE_AT` says where the eyes, shoulders and waist are), and the kit has `Apron Bib BowTie Braid ChinBeard HairBand HairBow HairPuffs HandlebarMoustache Walrus Medal Shorts WatchChain PocketScissors Eyelashes Freckles Sweat Drips CrossedOut`; `ears={false}` and `mouth={false}` for hair or a moustache that covers them.
- **Pieces** (`position`, `turn`, `scale`), realistic by themselves: `Ground Strip Water Tree Pine Bush Grass Rock Cloud Hills House Fence Lamp Room Table Chair Crate Barrel Sign`, shapes `Block Post Ball`. `paint` picks the photographed material: `grass dirt sand snow cobble brick stone planks plaster tiles water carpet wood asphalt leaves`. For more: `Home` and `ConcreteWall`, `Lawn` (real grass blades that bend in the wind), `Surface size maps={{ color, normal, rough }}` for any photographed floor or wall from the library, and `<Model src={asset(id, file)} length turn recolor contact />` for any library model (`length` in metres sets its size, `front` which way it faces; `parts={{ piece_queen_white: { move: [x, y, z], turn, tilt: [fwd, side], hide } }}` moves pieces by their node name every frame, a chess piece or a door, and a wrong name lists the model's parts: never a loader of your own). `Halo`, `Cutout` and `<Toon>` belong to the drawn look; `Sign text` is for words.
- **Cars and the road**: `<Car kind="coupe|suv|wagon|pickup" paint position turn path brake lights plate steer damage simple />` are real models (the coupe and three CC BY cars from the library; never a real make, plates with invented letters); with `path` they drive, steer and dip when braking. `<Vehicle kind="bus|schoolBus|semi|garbageTruck|deliveryTruck|mixer|craneTruck|ambulance|fireTruck|police|taxi|van|minivan|cityCar|motorbike|bicycle|scooter|tractor" color path lights beacons open trailer />` for everything else on wheels. `<Road length lanes laneWidth shoulder divider wet />` with `Guardrail Gantry SoundWall Poles` for a highway; a crashed car is `damage`.
- **Animals** (whole 3D bodies, real models with fur and feathers; never draw one as a `Cutout`): `<Animal kind="dog|cat" coat position path turn action="stand|sit|lie|eat" look mouth mood/>` and `<Bird kind="sparrow|robin|bluebird|pigeon|crow|gull|hen|rooster|chick|duck|white duck|duckling|goose|owl|parrot" position path action="stand|eat" mouth glide swim size/>`. With `path` they walk, trot, gallop or fly as fast as it asks. Sizes are real: bring the camera close.
- **Weather**: `<World light="storm" wind={1.6} lightning={[{ at, x }]}>` with `<StormClouds/>`, `<Rain amount/>` (0.4 drizzle, 1, 2 downpour; `dry` boxes under roofs) and `<Puddle position size/>`. Each lightning needs its `thunder` sound 8 to 30 frames later, plus `rain` and `wind` in the background; over a second between lightnings. Indoors: no `Rain`, `bolt: false` and the sounds.
- **Effects** in the world, realistic by themselves: `Dust Trail Smoke Sparks Burst Floaters Weather` (rain snow leaves motes), and `Fire Campfire Steam Mist Splash Fireworks`. Beside it: `Flash Fade SpeedLines`.
- **An impact** on frame N: the thing lands on N, `shakes: [{ at: N }]`, `Flash at={N} over={4}`, `Burst at={N}`, `Dust at={N + 1}`, faces change on N, the sound on N.
- **Looks good**: something near, the subject, and something far in each shot; `Hills` and `Cloud` for the horizon; wide shots sharp, medium `blur` 4 to 8, close-ups 12; designs told apart by shape and one color; a `face` of ±0.5 for people talking to each other.
- **Same rules as any scene**: no `Math.random`, clock, `useState` timers or fiber's `state.clock`. `rnd("seed", i)` gives 0..1. Raw three objects created in a component go in `useMemo`. Few extra lights, only `pointLight`.
- **One World per moment**: two 3D clips on screen at once cost double; cut instead of crossfading long. Cut by camera key inside a scene when the place is the same.
- Rendering uses the graphics card when there is one and software when not (same picture, several times slower). Look with `screenshot` and `contact_sheet`, then a short `proxy`.
- **One heavy job at a time on the computer**: `render`, `proxy`, `check` and a composition's `contact_sheet` take turns with each other, across projects, sessions and Nyxs windows (each tab of a 3D world holds about 2.5 GB). While one waits, its progress says "waiting for …"; its answer says how long it waited. They also wait between frames while the user plays the video ("waiting for the user to pause the player"), and go on slowly if it plays for long: it isn't stuck, don't cancel it or start it again. Starting more at once doesn't go faster, it only queues them. `proxy` reuses the frames a `check` or `contact_sheet` of the same edit already drew.

### Real models, textures and skies: the asset library
The user's **asset library** (`~/.nyxs/asset-library`, shared by every project; not the channel's `library/` of characters and places) keeps the 3D models, photographed textures and HDR skies stories have needed. It grows story by story: what one fetches, the next reuses.
1. **Library first**: `asset_library` `search` with the thing in Spanish or English ("coche", "orange", "asphalt"). Each result gives the exact line for a scene: `<Model src={asset("sketchfab.urban-10", "scene.gltf")} />`, `maps={{ color: asset(id, "diff.jpg"), … }}` for a `Surface`, `<Environment src={asset(id, "sky.hdr")} />`. `asset` comes from `@nyxs/3d`; never copy the files into the project.
2. **Then Poly Haven, then Sketchfab**: `asset_web_search` (English words) lists candidates with licence, size, thumbnail and what speaks against them. Take CC0 and CC BY 4.0 without asking the user; never NC, ND or paid. Leave any model marked as taken from a game (game words or rips, a page with no description and many animations, an author who uploads rips) or named after a real make: the shape gives the make away even without its badge.
3. **Import one at a time**: `asset_import`. Poly Haven comes whole at once. Sketchfab goes with the user's own session in the built-in browser: the first call checks the model again and gives a script; run it with `eval` on a tab already at sketchfab.com, don't navigate that tab until it's done, and pass what it returned as `answer`. If it says `login`, ask the user to sign in to Sketchfab there and start over. Sketchfab refuses downloads in a row: wait what the tool says between two.
4. **Review before use**: a new model is PENDING. Look at its textures (badge and plate sheets, labels, signs) and its page; then `asset_library` `review` with `hide` (patterns of the materials or meshes the kit hides whenever it loads it, like `*Carbadges*`, `*Numberplates*`), `game_rip_ok`, a Spanish `name` and `tags`. No real make or logo is ever seen; a plate gets invented letters.
5. **Credits go by themselves**: the render notes every library asset the video shows (`<video>.assets.json`), and `publish_save` puts the CC BY ones under the sources (`credits_label` in the video's language). Don't write them in the description.

### Direct a scene by name: do this for every scene with people

Don't type camera positions or where people stand. Say who is at which mark, what they do on which frame and how it is framed: the kit works the numbers out from the place's own marks, keeps everybody inside the picture and clear of the captions, and tells you what is wrong before you look at a frame. A typed `pos`/`look` key is for the rare move no framing describes; it can sit among the framings, and with `lands: true` its `at` is the frame it gets there, like a framing's.

```tsx
import { Actor, Directed, clock, direct, stage } from "@nyxs/3d";

// In the place's own file, once: where people can stand, what there is to look at, what is in the way.
export const LOBBY = stage({
  marks: { "desk-side": { pos: [-0.55, 0.75], note: "beside the counter" }, "behind-desk": [-2.15, -0.3], lift: [1.4, -1.25] },
  things: { dial: { pos: [1.4, 3.05, -2.36], size: [1.1, 0.62], note: "over the elevator" }, logbook: { pos: [-2.3, 1.14, 0.68], size: [0.52, 0.36], note: "flat on the counter: from above" } },
  solids: { counter: [[-3.05, 0, 0.2], [-0.95, 1.11, 1.0]] },
  room: { x: [-5, 5], z: [-2.44, 5.5], top: 4.4 },
});

const t = clock(words, LINES).from(START); // this scene's frames, from the voice's own words
// At the top of the file, never inside a component: it is worked out once.
const scene = direct({
  stage: LOBBY, length: 269, flow: true,
  cast: {
    guard: { at: "desk-side", height: 1.66, wide: 1.32, holds: "mug", feel: "worried", look: "dial", beats: [
      { at: t.word(1, "stops", 3), do: "flinch" },
      { at: t.line(2), go: "behind-desk" },
      { at: t.word(2, "ghost"), do: "point", look: "logbook", feel: "scared" },
    ] },
    boss: { height: 1.94, beats: [{ at: 150, enter: "right", to: "lift" }, { ...t.say(3, "Sure", "rent"), feel: "smug" }] },
  },
  cues: { doors: { at: 200, over: 18 } },
  camera: [
    { at: 0, on: ["guard", "dial"], size: "wide", height: "low" },
    { at: t.word(1, "exist"), on: "dial", size: "detail" },
    { at: t.word(2, "ghost"), on: ["guard", "logbook"], size: "medium", height: "high" },
  ],
});

export const Lobby: React.FC = () => (
  <Directed scene={scene} light="night" wind={0}>
    {(f) => <TowerLobby open={scene.cue("doors", f)} />}
    <Actor name="guard" as={Guard} holding={{ mug }} />
    <Actor name="boss" design={BOSS} />
  </Directed>
);
```

- **`stage`**, in the place's file: `marks` (`[x, z]` on the floor, or `{ pos, note, seat, out }`: whoever gets to a `seat` sits; `out` is out of sight, so coming in from it isn't a pop), `things` (`{ pos: its centre, size: [width, height], note }`), `solids` (`[min, max]` boxes nobody walks through and no camera enters: counters, beds, the building behind a street) and `room` (the box the camera may stand in: inside the walls **and over the floor that was built**, or it sees the floor's edge; `null` at an end leaves that side open). A mark inside a solid is an error. Write a `note` where a side matters ("it faces left", "flat: from above"). `moved(stage, position)` for a place put down elsewhere, `joined(a, b)` for two seen at once (a lift and the room behind its doors). **Every piece of furniture someone walks past is a solid** (a table, each chair, a bench, a deckchair), or they walk through it: walks go round solids only. A furniture piece that only some scenes draw gets its solid only in those scenes' stage (`joined(PLACE, NIGHT_FURNITURE)`), or the others walk round nothing. **Seats**: build chairs at a real height (a kitchen chair's seat 0.45 m) and put the `seat` mark in the middle of the seat, inside the chair's solid, a hand (0.08 m) towards the chair's front; `seat: 0.49` says how high its top is (`true` is 0.45). Give each seat the way its chair faces: `chair(pos, turn)` does it (its `face`), a hand-written seat mark says `face` (degrees, 0 = +z, as `<Chair turn>`), and without it the stage takes it from where the mark sits in its solid. A sitter's body always faces the chair's front: `look` (and `turn`) move only the head, so never wrap the scene to fix turns. Someone who walks to a seat stops in front of the chair, turns their back to it standing and sits down onto it, as people do: walking to a chair on camera is fine, never cut it out or start the person seated to hide a fault. Seated gestures and ways to stand (`think`, `point`, `shrug`, `crossed`…) take only the upper body; `do: "stand"` or a walk gets them up, standing forward to the chair's front before the first step. Long clothes (coat, robe, dress) lie on the seat and fall over the knees by themselves. The sitter is lifted onto the seat's height. Never move a seat mark in front of its chair or turn chairs to dodge a cut: that is what sat people inside chairs, on the grass. Check a new stage once: `<Marks stage={S} />` inside the place with `camera={overview(S)}` draws every mark, thing and solid with its name.
- **`cast`**: each one's `height` and `wide` (the design's), where it starts (`at`: a mark, a point, or `["mark", dx, dz]`), `holds`, `feel`, `look`, `turn`, `do`, and its `beats`. With no `at` and a first walk that is an `enter`, it isn't in the scene until then.
- **Beats**, each on a frame, several fields at once:
  - walks: `go: mark` (at a person's pace, round the furniture; `pace: "stroll" | "walk" | "hurry" | "run"`, or `arrive: frame`), `enter: "left" | "right" | mark` with `to: mark`, `exit: "left" | "right" | mark`. A side is a point the camera doesn't see on that frame, so nobody pops in or out. Never pose `walk` or `run`: legs move only while the body travels.
  - `do`: gestures that end by themselves after `for` frames (`point pointUp cheer shrug wave facepalm hide flinch jump laugh nod no stamp bow reach`) and ways to stand that stay (`stand think hips crossed carry crouch`); `crouch` squats down on the heels, feet on the floor, to look at something low. They wind up and settle by themselves.
  - `feel` (an expression), `look` (a character, thing, mark, `"camera"` or `"hands"`: the eyes go there and the body a little after), `turn` (the same, or `"back"`, or -1..1), `say: lastFrame` with `mouth` (or spread `t.say(line, fromWord, toWord)`), `sit`.
  - props, by name: `take` (`from` a thing, a character or `"pocket"`), `give` with `to`, `put` with `on`, `stow`. `props: { logbook: "desk" }` starts one on a thing. `<Actor name design>` draws a `Figure` (or, with `as`, a character of the channel's library) wherever the plan puts it. `<Actor holding={{ mug, logbook: sheet }}>` gives what they hold (`holdAs="grip"` for a library character that takes held things in `grip`); `scene.rests("logbook", f)` says what a prop lies on, so the place draws it there.
- **`camera`**: framings, each `at` the frame the camera **is** there: the move ends on the word. `on`: one or more characters, things or marks. `size`: `face close medium full wide far`, or `detail` for a thing. `from`: `front front-left left back-left back back-right right front-right` or degrees; with none, it keeps to the side of the last framing and sees two people along the line between them. `height`: `low eye high top`. `past: character` looks over that one's shoulder (a shot of where they are, not of a face). Also `place: "left" | "right"`, `follow`, `over`, `cut`, `roll`, `push`, `punch` (the hit of a line), `blur`, `fov`. With `flow: true` the moves are long (two seconds or more) and each framing is held between them, still pushing in; repeat a framing at a later frame to hold it longer. A close shot of someone who holds something shows the hands. A framing its place has no room for is shot tighter, and says so.
- **`cameraOut` / `cameraIn`**: ground the camera keeps out of (standing wheat, a pond, a crowd) and, when given, the only ground it may stand on: zones `{ box: [[x0, z0], [x1, z1]] }`, `{ circle: [x, z], r }` or `{ strip: [[x0, z0], [x1, z1]], w }`, each with `below` (the top of what grows there: above it the camera may fly over).
- **`cues`**: `{ doors: { at, over, until } }`, and `scene.cue("doors", f)` gives 0..1 for what opens, lights up or fills. What a cue shows stays mounted from the scene's first frame and is shown with `visible` (or an opacity), never `{on ? <Lights /> : null}`: the editor gets a world ready before it plays it, and something mounted half way makes playback stand still a moment (150 ms when the fairy lights came on in shed-dulwich).
- **`clock(words, lines)`**: `line(n)`, `lineEnd(n)`, `word(n, "word", lead)`, `say(n, from?, to?)`, `mouth(n)`, `end`, and `from(start)` for a scene that starts later. It replaces a timing file of your own.
- **What it tells you.** A wrong name is an error that lists the names there are. The rest comes with `contact_sheet` and `check`, as "the scenes' own plan says": someone out of the picture, cut by the edge, hidden behind a solid, covered by another, inside the furniture, on the same spot; someone who pops in or out, goes too fast or shuffles; a prop out of nowhere, or under the captions; a camera through a solid, past a wall or swinging round the room; a reaction nobody sees; nothing happening for three seconds. Fix them in the plan (a `size`, a `from`, a mark, a frame) before looking at the pictures: they cost no drawing. `scene.describe()` says where each lens ended up and who walks where, when you need to see why.

## Making it look professional

- **Format**: 16:9 1920×1080 for YouTube/web/presentations; 9:16 1080×1920 for Reels/TikTok/Shorts; 1:1 or 4:5 for feeds. 30 fps by default, 60 for UI/screen motion, 24 for a film look.
- **Safe areas**: keep text inside the central 90% (title-safe). On 9:16 keep it out of the top 12% and the bottom 20% (app UI covers them) and away from the right edge (buttons).
- **Typography**: one display font + one text font at most. Scale on 1080p: headline 96–160 px, subhead 48–64, body/labels 32–40, captions 48–64 (9:16: headline 110–150, captions 60–80). Bold weights (700–900) and tight letter-spacing (−1 to −3 px) for headlines. At most ~7 words on screen at once; one idea per scene.
- **Contrast**: text over footage needs a shadow, a stroke, a dark gradient or a solid plate behind it. Check it in a still.
- **Pacing**: a scene 2–4 s (fast social cuts 1–2 s); a text needs ~0.3 s per word + 1 s to be read. Animations in 10–20 frames at 30 fps, outs shorter than ins. Cut on the beat of the music when there is music. Hook in the first 1–2 s on social formats.
- **Motion**: ease everything (`spring` with high damping, or ease-in-out keyframes); keep a slow push-in (scale 1 → 1.05–1.1) on still shots so nothing is dead; one moving focal point at a time; consistent transition style across the video (don't mix five kinds).
- **Camera moves, ready made**: `keyframe` with `action: "preset"` puts one on a video, image, text or shape clip, the same keyframes as dropping it from the editor's Motion tab; `library` lists the 26 by category. Zoom: `push-in`, `pull-out` (×1.08), `punch-zoom` (×1.25 in 4 frames at `frame`, on a beat or a reveal), `zoom-point` (×1.5 towards `point`, a face or a detail), `zoom-rotate`. Pan: `pan-right`, `pan-left`, `tilt-up`, `tilt-down`, `pan-diagonal`, `ken-burns` for stills, `drift` and `orbit` to keep a long still alive. Rotation: `dutch-tilt` for unease, `sway`. Shake (2 s from `frame` unless `seconds`): `shake-soft`, `shake`, `shake-hard` for impacts, `earthquake`, and `handheld` over a whole shot for a documentary feel. Rhythm: `breathe`, `heartbeat` for tension. In and out: `slam-in`, `pop-in`, `drop-in` for things that arrive, `zoom-exit` to leave. `amount` scales any of them (0.5 subtler, at most 3); each replaces the keyframes of what it moves. Keyframe by hand when you need a path no preset makes; 3D scenes direct their own camera.
- **Transitions** (`set_transition` with a `preset` card id, or `kind` and `direction`; the same as the editor's Transitions tab, 32 cards in 7 categories that `library` lists): a cut is the default, and a transition says something. `fade` for time passing, `dip-black` to end a chapter or open a memory, `dip-white` for a flash or a dream, `zoom` and `spin` for energy between fast social shots, `blur` for a soft change of place, `glitch` for tech, error or a twist, the directional ones (`push-*`, `wipe-*`, `flip`, `cube`) for lists and before/after, `flash` and `whip` on a beat, `light-leak` for warmth, `heart` and `star` only when the content is playful. Half a second unless the moment asks for more; keep one or two kinds per video.
- **Text templates** (`add_clip` with `template` and `clip: {text}`, the same as the editor's Text tab; `library` lists the 30 by category): titles (`big-title`, `neon`, `gradient-title`, `ribbon-title`, `underline-title`, `glitch-title`), labels (`lower-third`, `name-role` with "name
role", `headline`, `tag`), social (`word-by-word` for a hook, `call-to-action`, `link-in-bio`, `question`, `speech-bubble`, `highlight`, `spoiler` for a reveal), numbers (`big-number`, `count-up` for a stat, `countdown` from the number written, `price-tag`), quotes and lists (`quote`, `big-quote`, `list-3` with one line per point, `before-after`, `arrow-text`) and effects (`typewriter`, `type-erase`, `pop-title`, `fade-up`). Each is one ordinary text clip sized to the format; change any field with it or afterwards with `update_clip`. Write your own style when none fits.
- **Colour styles** (`effect` with `action: "style"`, the same as the editor's Color tab): `vivid`, `warm`, `cinematic`, `faded`, `black-white`, `noir`, `vintage`, and with tints `cold`, `teal-orange` (teal shadows, orange highlights), `sunset`, `night`; `original` takes the style off. A style replaces only the clip's colour effects (brightness, contrast, saturate, grayscale, sepia, invert, hue-rotate, vignette, tint) and keeps blur, shadow and chroma key. For a colour cast no style gives, add a `tint` effect yourself. Give every shot of a video the same style; tune single effects afterwards with `effect` update.
- **What the media panel offers**: `library` lists the sound effects (and which are recorded), music moods, camera moves, transitions, text templates and colour styles by id, searchable in English or the user's language, each with its tool; `play` lets the user hear a sound in the editor. `set_view` `media_tab` opens a tab for them to see it.
- **Sound effects**: `sfx` places them by frame, leveled under a voice. One per thing that happens on screen, a background bed per place, and nothing on every cut. They are recordings from the user's sound library, made once with their ElevenLabs key; `describe` (in English) asks for one no kind covers. `sound_library` lists it, and removes the takes the user rejects; make new ones only when the user asks.
- **The editor's Sounds tab** shows the same library grouped by kind and the six `music` moods; what the user drops there is what these tools make: an effect is `sfx` with `[{kind, frame}]` (its first take, seed 1), a mood is `music` with only that `mood`, which ducks under the "Voice" tracks when you don't pass `voice_ranges`. So "the thunder from the Sounds tab" is `sfx` kind `thunder`; you never need the tab, and nothing obliges you to use these sounds.
- **Audio**: music at 0.3–0.6 under voice; duck it with volume keyframes around speech (−10 to −15 dB ≈ 0.3–0.2 of the level), fade in 0.5 s and out 1–2 s at the end; end on a musical phrase when possible.
- **Color**: a palette of 2–3 colors plus neutrals, used consistently; the brand color for emphasis only.
- **Ending**: hold the last frame (logo, call to action) for 1.5–3 s.

## Captions

`captions` transcribes a video/audio clip's speech and adds a captions clip over it (word-level tokens, times in ms relative to the captions clip). Use mode `"word-highlight"` or `"karaoke"` for social, `"line"` for interviews/tutorials. Restyle it with `update_clip` afterwards (`style`, `transform`, `highlightColor`, `maxWords`, `animation`, `uppercase`). If the transcript has errors, fix the `text` of the tokens in `captions`; keep the times.

- **Ready-made styles.** `captions {clip_id, style}` builds the captions clip with one of the editor's Subtitles-tab looks, through the same code the panel uses, so the result is identical. `library {section: "captions"}` lists the 24 ids with what each fits. Rebuilt originals: `classic`, `yellow`, `karaoke`, `one-word`, `box`, `podcast`, `shorts`, `serif`, `neon`, `typewriter`, `outline`, `minimal`; newer short-form looks: `hormozi`, `mrbeast`, `pill-purple`, `pill-green`, `reveal`, `focus`, `gradient`, `comic`, `marker`, `film`, `retro`, `glow`. Pick by the video, not by the name: punchy caps with a popping word for talking-head shorts, a pill for creator explainers, `focus` or `minimal` for calm content, `film` for long-form and translations. An existing captions clip takes a style with `update_clip` and the style's own fields; the ids are the same either way.
- **The spoken word.** In `"word-highlight"` mode, `active` styles the word being said: `color`, a `background` pill (`radius`, `padding` in em), `scale` (1 = like the others), a `glow` colour, a `skew`. `dim` sets the opacity of the other words (karaoke: the ones not sung yet), `reveal: true` shows words only as they're said, and `tilt` slants the whole caption. `style.strokeWidth` (px) sets the outline's thickness and `style.gradient` paints the words with a gradient. The inspector has the same controls. Every style sits in the lower part of the frame (y ≥ 75 %) so it doesn't cover faces or what matters; move it with `transform.y` when the picture needs it.

## Cutting by the transcript

`transcript` reads the composition's speech from its captions as numbered words (`[12] the`), one paragraph per line with its m:ss: the same text the editor's Transcript tab shows. `cut_by_transcript` takes `words: [[first, last], …]` (indexes from `transcript`) and cuts them out of every unlocked track. The editor selects words and presses Delete with the same functions, so the same words give the same cut, padding included (40 ms by default, `padding_ms` to change it).

- **When it helps**: the user names the words ("remove where they say X", "cut the aside about the weather", "no more 'um'"); the cut must land exactly on speech; or you want to read what's said before deciding what to cut. Read `transcript` once and cut by index in one call.
- **When it doesn't**: the cut is defined by time or picture (a pause, a shot change, a beat): use `split_clips` or `set_in_out`/`trim_to_in_out`, and `remove_silences` for pauses. Without captions, making them for a single cut is rarely worth it: trim by frames instead. Don't transcribe just to have a transcript.
- Its answer lists exactly which word ranges and which frames (before the cut) went. Indexes renumber with every cut, so read `transcript` again before a second cut by index; `phrases` (cut wherever they're said) and `remove_fillers` skip indexes when that's simpler.

## Removing silences

`remove_silences` finds the pauses under `threshold_db` (default −40), at least `min_silence_ms` long (default 600), and cuts them from every unlocked track, keeping `padding_ms` of air on each side (default 150) so speech isn't clipped. The editor's Remove silences button previews and applies the same cut: both detect and map the frames the same way, so the same settings remove exactly the same frames.

- `preview: true` only says which frames it would remove and changes nothing. Use it when the user asked whether to do it, hasn't seen the result, or the cut is large; cut directly when they already asked for it.
- The answer lists every frame range, and the same settings on an unchanged timeline remove exactly those. Raise `threshold_db` for a noisy room, lower it when quiet speech is being kept.
- The button works on one clip (the selected one); the tool needs `clip_id` when there are several.

## Vertical shorts: 9:16

`reframe` turns the composition into 1080×1920 and keeps a face in frame: it finds the faces of the video clips with a pinned YuNet model (MIT, 233 KB, downloaded once under the app's data folder), takes the largest one at each sampled moment, smooths it with a fixed window and writes x/y keyframes (one every 0.4 s). The editor's Reframe to 9:16 dialog calls the same plan, so the same settings give the same keyframes.

- `preview: true` says how many keyframes it would add and changes nothing: use it when the user hasn't seen the result or the clip is long; apply directly when they asked for it.
- `follow`: `face` (with no face in any sampled frame it follows `subject`, then `center`, and says so), `subject` (movement), `center` (fixed crop). `zoom` 100–140 tightens the shot; `smoothing_ms` 200–1000 calms the move.
- Every other clip (captions, titles, logos, footage not reframed) keeps its place relative to the frame: its x and y, keyframes too, scale with the new size, so a caption at 78 % of the height stays at 78 %. Their size doesn't change: check that wide titles still fit 1080 px.
- For a composition that's already vertical, trim or move the clips instead: there is no reframe to make.

## Narration: `voice`

A generated voice says the script, and the video is cut to it. Make the voice before the scenes: it answers with each line's frames and each word's time, and everything else goes on those.

- **Lines**: one sentence per line, each with its final punctuation (it shapes the tone, and starts a new caption). Write numbers and symbols as they should be read on screen: "$1,000" and "1887" are said right.
- **Engine**: `local` is free, needs no account, speaks English with American and British voices, and may be used commercially (Kokoro, Apache-2.0); the first use downloads about 115 MB. `cartesia` and `elevenlabs` sound better and speak other languages with the user's own key and credits; their free plans don't allow commercial use. Don't use a paid engine unless the user asked for it. Its first answer is only the cost: tell the user the credits, the ones left and every note, and call again with `max_credits` once they say yes. If it can't be made, say why and let them choose: never switch to a free voice on your own, it changes the channel's voice. `voices` lists what there is.
- **ElevenLabs' way of saying it**: on `eleven_v4` (the most natural) and `eleven_v3`, audio tags in a line set how it's said, and the list is open: emotions (`[excited]`, `[nervous]`, `[sad]`, `[angry]`, `[amazed]`, `[scared]`, `[tired]`, `[curious]`, `[sarcastic]`, `[deadpan]`), volume and pace (`[whispers]`, `[shouts]`, `[softly]`, `[hushed]`, `[rushed]`, `[slowly]`, `[drawn out]`, `[pause]`, `[long pause]`), reactions (`[laughs]`, `[laughs harder]`, `[chuckles]`, `[sighs]`, `[gasps]`, `[gulps]`, `[clears throat]`, `[crying]`, `[stammers]`, `[hesitates]`), accents and characters (`[British accent]`, `[pirate voice]`), or plain words (`[whispering, fearful]`, `[like a sports commentator, speeding up]`). Put one before the words it changes, only where the delivery changes (it carries on until another), at most one per clause; two at once go in one bracket, `[whispering, playful]`. They never show in the captions. Ellipses add a pause, capitals stress a word, a dash cuts a sentence off. Match the voice: a serious voice may not giggle. Sounds (`[thunder rumbling]`, `[dog barking]`) go to `sfx`, which lands them on their frame: a tag that reads as a noise may come out as one. `tone` sets its `stability` (lower is more expressive), `similarity`, `style` and an audio `filter` (`phone`, `old_radio`) for one character or the whole narration. A new setting pays the lines again: settle it with `preview` first.
- **Pace**: `pace` 3.7 for a fast short, 2.5 to 3 for an explanation. On a service use `speed`, look at the pace it answers, and change it only if it matters: a new speed pays for every line again.
- **Cast**: give the quoted words a voice of their own with `cast` and, in each line, `quote` (who says what's between quotes), `speaker` (the whole line) or `parts`. `engine` in a member mixes services (a paid narrator, free characters). Two to four voices besides the narrator, told apart by sex, accent and pitch, not by `pitch` shifts: past 2 semitones they sound fake, and no voice here is a real child's. Only words that are a quote in the script go to a character: a summary in a character's voice passes for what that person really said. `tracks: "speakers"` when one character needs its own volume or effect.
- **A voice the user names**: look for it with `voices` (`library: true` for ElevenLabs' library), or take the link or id they paste. `voice_add` puts a library voice in their account, only when they ask. Say how much notice its owner gives.
- **Which voices**: `voices` says which ones the user approved, and for what; start there. When they tell you they like or don't want one, `voice_mark` keeps it. You can't hear, so never describe how a voice sounds: the catalog has what was measured.
- **Names**: the answer lists the words it had to guess. Fix one with `pronunciations` (`{"Kelce": "kelsee"}`, or phonemes between slashes on `local`) and `redo` that line.
- **One line wrong**: `clip_id` and `redo: [{line, text}]`. Only that line is made (another voice for a character: `clip_id` and `cast`). The clip and its captions change in one undo step, and the answer says which lines moved, by how many frames: move what was placed on them.
- **Captions**: `captions: {words: 2}` with the narration, or later with `clip_id`. Never transcribe a narration made here.
- **Trying voices**: `preview: true` with two sentences, one per voice, and the paths to the user. You can't hear: the user picks the voice.
- Never use or imitate the voice of a real person, or say a generated voice is one.

## Animated shorts: a true story in about a minute

**Before this, topic "channel"**: call `channel_read`, and if the user gave no topic, propose three ideas. Then, for "make a short about X", "a story short", "a short like the history ones": one real, odd story told by a fast narrator over 3D scenes (a realistic world, cartoon people). 1080×1920, 30 fps, 45 to 65 s. The voice starts on frame 0 and the video ends on its last word: no intro, logo, call to action or goodbye.

Do it whole, from the idea to the render. Stop once, to have the script approved, if the user wants to approve it or hasn't said; "just do it" skips that stop. Keep a TodoWrite list of the ten steps. Keep the work files (facts, script, plan) next to the project, not in `scenes/` or `media/`.

### 1. The idea
- A real event with a **person who wants something** and a **physical trick the viewer can see**: an invention, a mistake, a scam, a strange rule. Abstract topics with no character ("how X works") lose the viewer.
- It fits one sentence that sounds impossible and is true. If you need two sentences to make it interesting, take another.
- It ends on a second surprise, better than the first. Find that before writing anything.
- No recent deaths, no victims as a joke, no accusing a living person. Never copy another channel's story list, script, characters, shots or name.

### 2. The facts
- Open and read the pages. Write a fact sheet: each claim, its exact number or quote, and **two independent sources** (museum, archive, newspaper of the time, university, encyclopedia). Two articles that copy the same book are one source.
- Mark each claim confirmed, disputed or false. Disputed ones go out, or are said as disputed ("about", "the record says"). Keep a list of the popular errors you are avoiding.
- The viewer must learn something they couldn't get from the first search result: a document, a measurement, a detail of the place. YouTube doesn't pay for videos that look mass-produced, so each short needs its own research, its own angle and its own scenes. Never refill a template.

### 3. The script
150 to 225 words, about 3.7 words a second, sentences of about 13 words, present tense, contractions, no jargon.
1. **Hook**, 9 to 16 words: the paradox stated as a fact. No "did you know", no names yet unless they're famous.
2. **Place and person**, with one exact number.
3. **Someone mocks or doubts**, in a short quoted line.
4. **Three steps up**, each bigger than the last.
5. **The blow**: what breaks, falls or is discovered. Short sentence.
6. **"You see,"** and the explanation through something from daily life (a tray, a swing, a bathtub).
7. **Last line**: the biggest reveal, under 15 words, no moral. Cut everything after it.

Read it against the fact sheet: every number and quote is there. An invented line of dialogue can't go in a real person's mouth; use the recorded words, or an unnamed bystander. Say it aloud in your head: no two sentences in a row start the same way.

### 4. The voice
`voice` with one sentence per line, `pace` 3.7, `gap_ms` 60 to 90 and `captions: { words: 2 }`. It returns the frames of each line and word: **everything else is placed from those frames**. Fix a badly said name with `pronunciations`, and redo one line rather than all.

With several voices, `cast` and `quote` give **only literal quotes** to a character, and the narrator says the rest: a summary ("one critic writes that…") stays with the narrator. Write down who says each quote in the script, with its source. Use voices the user approved (`voices`), the narrator's included; with a new one, let them hear it first (`preview: true`).

Then set the composition's `durationInFrames` to the voice's last word plus 2 to 4 frames.

### 5. The shot plan
A table before any scene: shot, frames, the words said over it, what is seen, who does what, camera, light, sounds.
- **Every sentence is shown literally.** If the line says "thirty men", thirty men are on screen.
- One shot every 2 to 4 s, and something changes in every one. 15 to 25 shots, none under a second. At most two names in the whole story: a third person is "the official", "his trainer".
- Vary where the camera is: low, from above, from the side, a detail of a hand or an object. A row of shots at eye level, from the front, in the same place looks like one shot. No place is on screen more than 40 % of the time unless the story is there.
- **Every reaction lands 0 to 3 frames before its word**: the splash starts as "sank" starts.
- The first frame already shows the paradox, readable with the sound off. No black, no title.
- The light tells the story: bright day for the pride, warm low sun for the doubt, cold blue for the explanation.
- **Every place is alive**, and the plan says how for each shot. Outdoors there is always wind (a breeze at least), `Grass` on any ground that isn't paved, trees or bushes behind, and the animal that belongs there (pigeons in a city street, a dog in a yard, hens on a farm, ducks by water). Indoors, a window shows the outside moving. A bare place reads as a stage set.
- **Weather tells the mood like the light**: rain or a storm with lightning for an arrest, a betrayal, the blow or the dark turn (the flash on the word), clear sky for the pride. Rain outside a window at night.
- **People move like people**: they walk into the shot and across it, sit, turn and gesture. Nobody slides sideways or only sways in place.
- **Plan in the words the scenes are directed with** (topic "3d", "Direct a scene by name"): for each shot, the marks of the place people are at and walk to, what each one does on which word, and the framing as who is in it, how big and from which side. The plan then turns into the scenes line by line, with no position to work out.
- Two to four characters of the story, told apart by shape alone (height, hat, belly) and by one color each. Same design in every shot.
- **The library first** (below): reuse what is there with changes, and make only what's missing.
- Whether the narrator's character is seen, and for how long, is what the channel's memory says for this video (topic "channel"). If it says nothing, he isn't seen.

#### The library of characters and places
A channel's own cast and sets live in `library/`, next to `videos/` in the user's folder: they're the user's, who may edit them. `library/index.json` lists each one with its id (lowercase with dashes, "conan-doyle"), name, description, options, looks, image and the videos it was in. Other folders: `characters/`, `places/`, `props/`, `shared/` (accessories that go on anyone) and `images/`.
1. **Look** at the index and its images before drawing anything. No library: make the folder and an empty index with the first video.
2. **Reuse with changes**: a character takes `look` ("old"), `change` (clothes, colors, hair, hat, beard, glasses, size), `wear` and `hold` (accessories). A real person keeps their look from video to video; an invented one can be anyone with other clothes, face or age.
3. **Make what's missing** as a new module with options, not one drawing for one shot. A place exports its `stage` (marks, things, solids, room) in its own file; give one to a library place that lacks it the first time it is used again. Nobody real is copied from a photo, and nothing from another channel.
4. **Copy** the code into the video (`node library/use.mjs videos/<slug>`, to `scenes/lib/`), so changing the library never changes a finished video. Fix a piece in `library/` and copy again, never only in the copy.
5. **Save at the end**: new pieces with their image and their line in the index, and `node library/use.mjs videos/<slug> --done`. It writes `shots.json` (each shot's frames, `place` and `cast`, and the seconds each one is seen, for the channel's card) and notes the video in the index.
6. **Vary**: the same set with another light, side, season or furniture; another order of framings; another opening. Two videos in a row don't share their first shot, their main place or their pair of characters. If a short looks like the last one with other words, change it.

### 6. The scenes
**Stop before animating**, so what is wrong costs a drawing and not a shot:
- **Three openings.** Draw the first 3 seconds in three different ways (another first image, not another color): what the eye sees first, where the camera is, who is in it. Show the three first frames to the user side by side and let them choose.
- **The storyboard.** Every shot placed, with its place, people, framing and light, and nothing moving yet. `contact_sheet` with `per_shot: true` gives one picture with a frame of each shot and the words said over it (write `shots.json` first). Read it as a stranger would: does each picture show its words, can you tell who is who, do two neighbors look the same, is any place bare (no wind, plants, animals or weather where they belong)? Then show it to the user and wait, unless they said not to ask.

Read `guide` with topic "3d" for the 3D kit, if the runtime has it; otherwise flat scenes with `add_scene`. One scene file per place, so a place is reused and not rebuilt. **Direct every scene with people by name** (`direct`, `Directed`, `Actor` in that topic) instead of typing camera and character positions: the storyboard sheet then comes with what the plan gets wrong. Clear what it calls high before showing the storyboard, and say which ones are meant.
- Cartoon `Figure` people in a realistic world lit by its sky (real ground, trees, cars, animals, food); contact shadows; background a little out of focus in close-ups; sharp in wide shots.
- Camera: cut on big changes of place or size; otherwise one eased glide of 18 to 40 frames. Holds creep in slowly, never dead still. An impact is a kick that flips sign each frame and dies in 7.
- People: heads big (about a third of the height), walk steps of 9 to 12 frames with a bounce, a blink every 1 to 2 s, faces that change on the beat. Crowds move little, or they steal the shot.
- Key action and faces inside the middle: out of the top 12 %, the bottom 28 % (captions and the app's buttons) and the right 15 %.

### 7. The captions
Bold white with a thick black outline, 1 to 3 words, centered at 75 % of the height (y 1440 of 1920, 72 to 80 px), the lower edge above 79 % and the sides clear of the buttons (`maxWidth` 780), never over a face, a sign or the thing the line is about: move the shot, not the caption. Same spot in the whole video. Check names, numbers, and the longest pages (two lines grow downwards).

### 8. The sound
- **`music`** first: the mood of the story, the composition's length, `voice_ranges` with the whole narration, and the main cuts. The music clip starts at frame 0 and is trimmed to the last frame. A short over a minute with claimed music is blocked: only use `music` or files the user has rights to.
- **`sfx`** in one call: one sound per visible event, at the frame of the event. About 15 to 30 in a minute. A `whoosh` on fast moves (not every cut), a bed under each place (`water`, `wind`, `rain`, `crowd`, `birds`, `crickets` at night, `sea`, `leaves`, `suspense`), steps on the ground they walk on (`steps_grass`, `steps_gravel`, `steps_wood`, `steps_snow`, `steps_water`), each animal's own voice when it shows (`bark`, `meow`, `purr`, `quack`, `cluck`, `crow`, `peep`, `honk`, `hoot`, `squawk`, `tweet`), and things as they happen (`door_open`, `door_close`, `knock`, `paper`, `typewriter`, `camera`, `car`, `horn`, `train`, `cloth`, `breath`, `surprise` on a shock), a `riser` into the blow, the blow itself, then **half a second with no music or bed**: silence makes the hit. `laugh` or `gasp` when someone mocks or fails.
- Levels: the voice at -16 LUFS alone, music 9 to 12 dB under it, effects at their own level. If a word is hard to follow, lower the bed and not the voice.
- You can't hear it: `audio_levels` shows the levels, and you say to the user which sounds a person should listen to.

### 9. Review
**`check` first.** It repeats what the scenes' own plan says, draws every frame once and lists what a program can find (cut heads and hands, a caption over a face, arms that jump, feet that slide, people who appear or vanish, black, frozen or stray frames, the pace and the sound's end), with a picture of the frames to look at. Each line is a place to look at, and some are meant: look, fix what is wrong, run it again. Captions or clips the user moved by hand are theirs: ask, don't put them back. Give characters a `name` and it says who. After it, `contact_sheet` of the same picture comes at once, because the frames are already drawn.

Then `contact_sheet` with one frame per shot, then one for the first 3 s at 6 frames a second. `screenshot` at each reaction's word. Look for:
- the first frame: does it stop a thumb with the sound off?
- a sentence with nothing on screen that shows it; a reaction late, or before its word;
- a hold where nothing moves for 12 frames, black or empty frames, flashes of one frame;
- a face under a caption, text cut by the edge, a character whose color or clothes change;
- a prop too close to the lens (a big unreadable blob), a camera inside a wall, floating feet, sliding feet;
- things that read wrong at phone size: a rope swing that looks like a hanging, a flag of another country or time;
- dates, costumes and places that contradict the fact sheet;
- a captions page with one leftover word on the next sentence.
**Then every frame, in order, not a sample**, before any draft is shown (after `check`, so each sheet takes a second or two): `contact_sheet` with `count: 24` over a `frame_range` of 24 consecutive frames, `columns: 6`, `thumb_width: 270`, until the last one. In each: two arms and two legs per person, joined to the body, bending the right way, the same length from frame to frame; every held thing has fingers around it; no part of a body is a shape stuck on top; nothing jumps, appears, goes through something or freezes between neighbors; a joke reads as the joke with the sound off. Write down the sheets seen and the frames with problems; after a fix, look again at that shot and its neighbors. Say which frames weren't looked at. Small things (a window or a door that trembles, an outline that comes and goes, a hand or a foot on a seat) don't show at 270 px: `crop: [left, top, right, bottom]` (shares of the picture) with 8 consecutive `frames`, `columns: 2`, `thumb_width: 900` shows just that box from full-size frames, frame by frame; two faces in one plane drawn by turns read there as stripes that come and go.

**Somebody else's eyes**, when the user named a model that takes video for it: `second_look` has it watch the draft moving. It finds what still frames hide and it's wrong at times, so look at each thing it says. Once per draft is enough. It doesn't hear.

Fix and look again. Then show the user the draft (the whole video: `render` with `scale: 0.5` and `output_name: "drafts/<name>"`, sound included; `proxy` with sound only for a stretch of a few seconds) and **wait for their yes before the final `render`**: "you choose, don't ask me" skips other questions, never this one, and a full-size file made without it isn't a draft. After the yes, `render` (h264, high, 1080×1920 or more, never an enlarged draft), look at ink edges and text at 100 %, and `loudness` on the file: -14 LUFS.

### 10. Title and description
- Title: 3 to 7 words, the paradox without the answer ("The Warship That Sank in Front of Everyone"). No hashtags in it, no all caps, no lie.
- Description: two lines that add one fact not in the video, then "Sources:" with the links of the fact sheet, then the credits (voice, "music and effects made for this video"). The CC BY models of the asset library the video shows are credited by themselves, last.
- Say it's made with AI tools where the platform asks (YouTube's "altered or synthetic content" for realistic scenes; a cartoon usually doesn't need it, and an imitated real person's voice always does).
- The file and the texts are handed to the user. Publishing is always their decision.
- **Drafts apart**: draft renders, tests, contact sheets, option pictures and anything made only to look at or decide go to the project's `drafts/` (`output_name: "drafts/<name>"` in `render` and `still`; a sheet or comparison you make yourself, `videos/<slug>/drafts/`), never to `out/` or loose in the user's folder. `out/` holds only finished files. When the video goes to YouTube, Nyxs sends `drafts/` to the trash and empties the project's cache.

## The channel: what to make next, and what was learned

The memory of the user's channel: every video and why it was made that way, what the user corrected, the results, and what they teach. It fills itself in when a video is prepared with `publish_save`. The user sees, corrects and deletes any of it by chat.

### When the user asks for a short
1. **`channel_read` first, always**, with a topic or without one. It reads the connected YouTube on its own. Say in one sentence which note, lesson or numbers you're going by, or that nothing is known yet.
2. **A topic was given**: save it as an idea with state chosen and go to step 4. If the memory says that story was made or rejected, say so before anything else.
3. **No topic** ("make a short", "crea un short"): find new stories. Start with an ideas file if the project has one, then search the web. For each candidate, open the pages and check that it's true with two independent sources, that it has a person, a trick that can be seen and a second surprise, and that the rights allow it. Save them with `channel_save` (kind idea): one that repeats a story isn't saved, so take another. Offer **three**, each with its hook, why it could work (what you looked at, or "to try X, which isn't known yet") and its sources, split as "Next three" says. Recommend one and wait for the user's choice. Save their answer: the chosen one, and why they rejected the others if they said it. Saving it as chosen gives it its place in a test under way.
4. Write the script and follow topic "shorts". Save what this video tries with `channel_save` (kind decision), in words and without numbers.
5. With `publish_save`, the card is made. Complete it with `channel_save`: idea, subject, topic, hook, structure, the parts of the script, `cast` (the characters seen, with their seconds from the project's `shots.json` if it has one, else from the shot plan; `narrator` on the channel's fixed one; objects and cutouts aren't characters) and `places`, with the ids of the character library. Use the same few words every time ("paradox", "photo hoax"): different names for one thing can't be compared. Set the idea to `made`.

**"You choose and don't ask me"**: take the one you'd recommend, write the script and go on to the render without stopping. The facts are checked the same, and the upload is always the user's own press (topic "publish").

### What the user says
Save every correction or rejection as a note, in their words and with their reason ("too long", "that voice is annoying"). If they gave no reason, ask once or leave it empty; never make one up. Notes go before lessons. When one contradicts a lesson, follow the note and say so.

### Results
They're read by themselves through YouTube's official API, with a permission that only looks, once the user connected YouTube and left that permission ticked. **Never ask the user for numbers, files or screenshots.** If they give some without being asked, save them with `channel_results` (readings).
- **What you see**: the videos by views and by likes, the channel's totals and averages, and groups made with what YouTube says of each video (length, day and hour), all in their first 1, 3, 7 or 28 days. Reports come 2 to 3 days late. The API doesn't give "stayed to watch" or impressions in the Shorts feed.
- **What you may do with it**: compare the numbers shown and say in words what you'd try because of them. Nothing else may be made of YouTube's data: no scores, percentages of confidence, forecasts, guesses about the audience, or averages by our own labels (hook, topic, narrator), and the curve isn't put together with the script. Don't do those sums yourself either.
- **A group** needs 3 videos to be looked at and 5 to decide by. Under that, it isn't known yet. One video far above the rest pulls its group's average: look at the average without it.
- Save what you decide with kind decision, in words: it's deleted along with YouTube's data. Don't copy the numbers into notes, ideas or the project's files.
- Never read YouTube or YouTube Studio with the browser, a script or a download tool: its terms forbid it.

### "How is the channel going?"
`channel_review`, which reads YouTube by itself. Tell the user which videos were seen and liked most, how the groups compare, what isn't known yet, and what you'd try in the next three and why, as an idea and not as a fact. "Not known yet" is an answer. With one good video, say it did well, not why. Numbers going together doesn't mean one caused the other.

Lessons with a level (hint, likely, strong) only appear if the user gave numbers on their own; they're never worked out from YouTube's API.

### Trying things
One question at a time, two at most, decided **before** making the videos and with the user's yes. Change only that and keep the rest as usual. Part of the ideas always explores.

Whether the narrator's character helps can't be compared from YouTube's numbers for now, as it's our own label. Keep filling `cast` and `places` in the card, and if they ask, say so plainly.

**A test laid out in turns** (`alternate`): the brief says NEXT SHORT, its number and its value. Apply it without asking again, and say it in the proposal ("this is number 2: Hugo is only heard"). Don't change the turn to suit the story. The second of each pair keeps the kind of hook, the length and the hour of the first, with another story, so those don't go along with what is tested; make up what the brief says is uneven. Saying afterwards which did better still goes by the rules of YouTube's numbers above.

### What lessons never change
Two independent sources for every fact, the rights, no real person's voice, and that every short has its own research, angle and scenes. If the lessons would make all the videos alike, they're wrong: YouTube doesn't pay for mass-produced content.

### A weekly review
Offer it once, when YouTube is connected with results allowed: "Shall I review your channel every Monday?" Say that it runs while Nyxs is open and spends the model's usage. Only with their yes, `channel_weekly` with on: true; with a no, never offer it again (save it as a note).

## Publish to YouTube (Shorts)

You prepare; the user uploads. `publish_review` opens a dialog with everything that will be sent, and only the user's own press on its button uploads that one video. There is no way around it: don't upload through the browser, YouTube Studio or scripts, and don't ask for their password or keys in the chat. YouTube's terms forbid robots on its site, so the official API behind that dialog is the only path.

1. **Package** each finished MP4 with `publish_save`: `title` (short, at most 100 characters, what happens in the video), `description` (2–3 plain sentences), `sources` (the pages the facts come from) with `sources_label` in the video's language, `credits_label` in the same language ("Créditos:") for the credits of the asset library's CC BY models, which go in by themselves, `language`, `category` (27, Education, unless another fits better or the user says one: YouTube doesn't apply the channel's own upload settings). No hashtags, no tags. Links in a Short's description can't be clicked, so give each source a readable title.
2. **Fix** what it reports. Errors block the upload: not vertical 9:16, over 3 minutes, a cut-off or damaged file, texts over YouTube's limits, a date in the past. Warnings don't: no sources, under 1080×1920, over a minute (YouTube blocks a Short over 1 minute with any copyright claim), too quiet or too loud (bring it to -14 LUFS with `loudness`).
3. **Two answers are the user's**: `realistic_ai` and `made_for_kids`. Leave them empty unless they told you. YouTube asks to declare AI only when it looks real: a real person saying what they didn't, a real event changed, a realistic scene that never happened. A clearly unreal animation is exempt, and so is AI help with the script or titles.
4. **Calendar**: `publish_plan` with the hour and the time zone shows the dates (one a day for 10 videos, then one every 2 days; have 10 ready before starting); `apply: true` saves them. Saved dates are only Nyxs' list until each video is uploaded: then YouTube publishes it at that moment by itself.
5. **Review**: `publish_review` with one id, then end your turn. The user can also open it without you: "Publish to YouTube" on a finished MP4 of the renders list, or in the project's ⋯ menu. Private is the default. `publish_list` shows what the user did. `unconfirmed` means the whole file went out with no answer: the user must look in YouTube Studio before trying again, or it could be there twice.

A video can't be changed here once it's on YouTube: the user does it in YouTube Studio. The first upload needs YouTube connected once, in that same dialog.

## Tools

- Read: `guide`, `snapshot`, `find`, `check`, `contact_sheet`, `screenshot`, `screenshot_editor`, `audio_levels`, `console_logs`.
- Navigate: `list_projects`, `open_project`, `create_project`, `open_file`, `set_view` (composition, panels, zooms).
- Transport: `transport` (play, pause, loop, rate, volume, mute), `seek` (frame, timecode, step), `set_in_out`, `wait_for_frame`.
- Bulk: `apply`.
- Clips: `add_clip`, `update_clip`, `move_clips`, `trim_clip`, `split_clips`, `duplicate_clips`, `delete_clips`, `select`.
- The rest of the timeline: `track`, `marker`, `comment`, `keyframe`, `set_transition`, `effect`, `update_composition`, `undo`, `redo`.
- Footage: `import_media`, `record`, `music`, `sfx`, `voice`, `voices`, `voice_add`, `voice_mark`, `add_scene`, `detach_audio`, `freeze_frame`, `set_speed`, `trim_to_in_out`, `remove_silences`, `transcript`, `cut_by_transcript`, `captions`, `reframe`.
- Export (the final file only after the user's yes): `proxy`, `render` (`normalize_lufs: true` levels the finished file to -14 LUFS and says what it measured before and after), `render_status`, `loudness` (a render's final level: -14 LUFS for YouTube), `still`, `export_standalone`. The first call that needs it installs the shared runtime once (a few minutes).
- Asset library (models, textures, skies): `asset_library`, `asset_web_search`, `asset_import`.
- The channel's memory: `channel_read`, `channel_save`, `channel_results`, `channel_review`, `channel_weekly`, `channel_delete`.
- YouTube: `publish_save`, `publish_list`, `publish_plan`, `publish_delete`, `publish_review` (the user uploads).
- `batch`: several of them in one call, one undo step.
