import { invoke } from "@/lib/ipc";
import { reportToolProgress } from "@/lib/toolProgress";
import { toJpeg } from "@/lib/browserTools";
import { formatTimecode, parseTimecode } from "@/components/video/timecode";
import { fitZoom, HEADER_WIDTH } from "@/components/video/timeline/geometry";
import { cancelRender, getRenderJobs, isRenderActive, startRender, type RenderJob } from "@/components/video/render/renderJobs";
import { buildRenderOptions, CRF, FORMATS, type Quality, type RenderFormat } from "@/components/video/render/renderOptions";
import * as edits from "@/lib/video/agentEdits";
import { VideoToolError, type EditResult } from "@/lib/video/agentEdits";
import { editorCommand, editorCommandsText, runVideoCommand, updateComment, type VideoCommandHost } from "@/lib/video/commands";
import { captionsClipFor, insertCaptionsClip, type CaptionsMode } from "@/lib/video/captions";
import { FILLER_WORDS, type FrameRange } from "@/lib/video/cutRanges";
import { panSourcesFor } from "@/lib/video/panSources";
import { cutSilences, framesSeconds, silenceFrames, SILENCE_DEFAULTS, type MediaClip } from "@/lib/video/silences";
import { applyReframe, planReframe, REFRAME_DEFAULTS, REFRAME_SAMPLE_FPS, type ReframeAnalysis, type ReframeMode } from "@/lib/video/reframe";
import { detectFaces } from "@/lib/video/reframeApi";
import { cutTranscriptWords, DEFAULT_WORD_PADDING_MS, phraseWordRanges, transcriptListing, transcriptOf, wordRangesText, type Transcript, type WordRange } from "@/lib/video/transcript";
import * as ops from "@/lib/video/timelineOps";
import type { Asset, Clip, Composition, SceneClip, Timeline } from "@/lib/video/timelineSchema";
import { clipEnd, newId, TRANSITION_KINDS } from "@/lib/video/timelineSchema";
import { selectionOf, selectionText } from "@/lib/video/editorSelection";
import { revealClipSection } from "@/lib/video/inspectorFocus";
import { addCommentTo, commentsText, findComment, openComments, removeCommentIn, reopenCommentIn, resolveCommentIn } from "@/lib/video/comments";
import {
  adoptProject,
  assetFrame,
  cancelTool,
  check,
  contactSheet,
  createFromMedia,
  createProject,
  detectSilences,
  exportStandalone,
  importMedia,
  listProjects,
  music,
  onRuntimeProgress,
  onToolProgress,
  proxy,
  record,
  type CheckFinding,
  type ContactSheetRequest,
  type MusicMood,
  type RecordRequest,
  runtimeInstall,
  runtimeStatus,
  still,
  waveform,
  type VideoProjectInfo,
  type RenderNotice } from "@/lib/video/videoApi";
import {
  boundsOf,
  logVideoEvent,
  noteSeen,
  openProjectFor,
  playerOf,
  readVideoLog,
  slowShadersSince,
  runEdit,
  shellOf,
  shellOnScreen,
  targetFor,
  workspaceFor,
  type VideoCallContext,
  type VideoTarget,
} from "@/lib/video/videoControl";
import { loudness, placeCues, readCues, sfx, SFX_KINDS, soundLibrary } from "@/lib/video/sfxTool";
import { placeMusic, voiceRangesOf } from "@/lib/video/soundPresets";
import { applyMotionPreset, MOTION_PRESETS } from "@/lib/video/motionPresets";
import { applyColorStyle, COLOR_STYLES } from "@/lib/video/colorPresets";
import { presetTransition, transitionPreset, TRANSITION_PRESET_IDS } from "@/lib/video/transitionPresets";
import { isTextTemplate, templateClipInput, TEXT_TEMPLATES } from "@/lib/video/textPresets";
import { CAPTION_STYLE_IDS, captionStyleById, withCaptionStyle } from "@/lib/video/captionStyles";
import { LIBRARY_SECTIONS, libraryListing, playLibrarySound } from "@/lib/video/libraryTool";
import { LIBRARY_TABS, setLibraryTab, type LibraryTab } from "@/components/video/library/libraryTab";
import { getLanguage } from "@/lib/i18n";
import { getTimelineState, timelineActions, getPlayhead, subscribePlayhead } from "@/lib/video/timelineStore";
import { DEFAULT_SPLIT, clipOf, getCompare, setCompare } from "@/lib/video/compare";
import { rememberingPublishTools } from "@/lib/video/channelCapture";
import { CHANNEL_TOOLS } from "@/lib/video/channelTool";
import { PUBLISH_TOOLS } from "@/lib/video/publishTool";
import { ASSET_TOOLS } from "@/lib/video/assetLibraryTool";
import { VIDEO_SKILL } from "@/lib/video/videoSkill";
import { voiceTools } from "@/lib/video/voiceTool";
import { clipLimit, lookPrompt, pickVideoModel, stretchesOf, watchClip, watchSettings } from "@/lib/video/watchTool";
import type { TrackSize } from "@/lib/video/trackHeights";

// The agent's control of the video editor. One set of definitions serves the built-in models
// (src/tools/Video) and the agents with their own CLI, which reach them through the `nyxs-video`
// MCP server Nyxs hosts (src/lib/browserMcp.ts), as the browser's do. Routing, undo and who wins
// over whom are in src/lib/video/videoControl.ts.

export interface VideoToolResult {
  text: string;
  image?: { data: string; mediaType: string };
  /** A PNG the chat's chip shows (still, render). */
  thumbnail?: string;
}

export interface VideoToolDef {
  /** Short name: the MCP tool name, and "Video" + PascalCase for the built-in models. */
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  /** Changes nothing in the project, so it never needs the user's permission and works in plan mode. */
  readOnly: boolean;
  /** A picture for the model, left out for one that can't see images. */
  image?: boolean;
  run(input: Record<string, unknown>, ctx: VideoCallContext): Promise<VideoToolResult>;
}

export const VIDEO_MCP_SERVER = "nyxs-video";

/** What keeps an agent from rebuilding the editor out of scripts, as one did for 232 tool calls. */
export const VIDEO_RULES =
  "The loop is snapshot, act, contact_sheet or screenshot, fix. Lay out a whole edit with one apply call; change many clips with apply's where and set. " +
  "These tools replace scripts: don't run the runtime's render.mjs or look inside it, don't write timeline.json by hand or with Python, don't install anything (Playwright, ffmpeg), don't make your own contact sheets (contact_sheet), recordings (record), music (music), sound effects (sfx), narration (voice) or audio analysis (audio_levels), don't start local servers to inspect media, and keep scratch files out of the project. " +
  "open_project and create_project show the project to the user: don't look for another video editor.";

type Json = Record<string, unknown>;
type Props = Record<string, unknown>;

const schema = (properties: Props, required?: string[]): VideoToolDef["inputSchema"] => ({ type: "object", properties, ...(required ? { required } : {}), additionalProperties: false });

const MAX_TEXT = 40_000;
const MAX_BATCH = 50;
const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n… (cut at ${MAX_TEXT} characters: use find, or pass composition/clip_id)` : text);
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const FORMAT_PRESETS = {
  landscape: { width: 1920, height: 1080 },
  "4k": { width: 3840, height: 2160 },
  vertical: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  portrait: { width: 1080, height: 1350 },
} as const;

const RUNTIME_STAGES: Record<string, string> = {
  copying: "Preparing the video runtime",
  installing: "Installing the video runtime",
  browser: "Downloading the render browser",
};

/** Installs the shared video runtime (Remotion, React, the engine) once per app, with its
 *  progress on the calling tool's chip. Whatever bundles or renders needs it. */
async function ensureRuntime(toolCallId?: string): Promise<void> {
  const status = await runtimeStatus();
  if (status.installed) return;
  reportToolProgress(toolCallId, `${RUNTIME_STAGES.installing}…`);
  const unlisten = await onRuntimeProgress((p) => {
    const label = RUNTIME_STAGES[p.stage];
    if (!label) return;
    const pct = typeof p.progress === "number" ? ` ${Math.round(p.progress * 100)}%` : "";
    reportToolProgress(toolCallId, `${label}…${pct}`);
  });
  try {
    await runtimeInstall();
  } catch (e) {
    throw new VideoToolError(`Couldn't install the video runtime (first use only): ${errText(e)}. Check that Node.js is installed and the network is reachable, then try again.`);
  } finally {
    unlisten();
  }
}

const compOf = (t: VideoTarget): Composition => {
  const comp = ops.getComposition(t.timeline(), t.compositionId());
  if (!comp) throw new VideoToolError(`The project has no composition "${t.compositionId()}".`);
  return comp;
};

/** A frame from `frame` or `timecode`, or `fallback`. */
function frameArg(input: Json, comp: Composition, fallback?: number): number {
  if (typeof input.timecode === "string") {
    const f = parseTimecode(input.timecode, comp.fps);
    if (f === null) throw new VideoToolError(`"${input.timecode}" isn't a timecode: use HH:MM:SS:FF, MM:SS:FF, SS:FF, 12.5s or a frame number.`);
    return f;
  }
  if (input.frame !== undefined) {
    const f = Number(input.frame);
    if (!Number.isFinite(f) || f < 0) throw new VideoToolError(`frame must be 0 or more, got ${JSON.stringify(input.frame)}.`);
    return Math.round(f);
  }
  if (fallback === undefined) throw new VideoToolError("Pass frame or timecode.");
  return fallback;
}

function inComposition(frame: number, comp: Composition): number {
  if (frame >= comp.durationInFrames) throw new VideoToolError(`Frame ${frame} is past the end of "${comp.id}", which has frames 0 to ${comp.durationInFrames - 1}.`);
  return frame;
}

const atTime = (frame: number, fps: number) => `frame ${frame} (${formatTimecode(frame, fps)})`;

function clipLine(c: Clip): string {
  const what =
    c.type === "text" ? `"${c.text.replace(/\s+/g, " ").slice(0, 50)}"`
    : c.type === "captions" ? `${c.captions.length} words, ${c.mode}`
    : c.type === "scene" ? `${c.file}#${c.exportName}`
    : c.type === "shape" ? c.shape
    : `asset ${c.assetId}${"trimStart" in c && c.trimStart ? `, trim ${c.trimStart}` : ""}${c.type === "video" && c.playbackRate ? `, ${c.playbackRate}×` : ""}`;
  const extras = [c.name ? `name "${c.name}"` : "", c.transitionIn ? `transition ${c.transitionIn.kind}` : "", c.effects?.length ? `effects ${c.effects.map((e) => e.kind).join("+")}` : ""].filter(Boolean);
  return `${c.id} ${c.type} ${c.from}–${clipEnd(c)} ${what}${extras.length ? ` (${extras.join(", ")})` : ""}`;
}

function describeTrack(comp: Composition, i: number): string {
  const t = comp.tracks[i];
  const flags = [t.locked ? "locked" : "", t.hidden ? "hidden" : "", t.muted ? "muted" : "", t.volume !== undefined ? `volume ${t.volume}` : ""].filter(Boolean);
  const head = `Track ${t.id} "${t.name}" ${t.kind}, layer ${i}${flags.length ? ` [${flags.join(", ")}]` : ""}`;
  return t.clips.length ? `${head}:\n${t.clips.map((c) => `  ${clipLine(c)}`).join("\n")}` : `${head}: empty`;
}

/** What a render, a proxy or a sheet couldn't do on the graphics card, for the agent. */
/** A review that waited its turn says so: starting another meanwhile only queues it behind. */
function waitedLine(waitedSecs: number | undefined): string {
  return waitedSecs ? ` It waited ${waitedSecs} s for another render or review on this computer to finish first.` : "";
}

function noticeLine(notices: readonly RenderNotice[] | undefined): string {
  const words: Record<RenderNotice, string> = {
    graphicsCpu: "drawn on the CPU (no usable graphics card: slower, same picture)",
    graphicsOnePage: "the graphics card ran short, so it was drawn one frame at a time (slower, same picture)",
    graphicsPlain: "the graphics card ran short of memory, so 3D was drawn without its extra-fine edges",
    graphicsFailed: "the graphics card failed while drawing, so it was drawn on the CPU",
    encoderCpu: "encoded on the CPU (the graphics card can't encode this)",
    encoderFailed: "the graphics card failed to encode, so the CPU did it",
  };
  return notices?.length ? ` Note: ${notices.map((n) => words[n] ?? n).join("; ")}.` : "";
}

function renderLine(j: RenderJob): string {
  const pct = Math.round((j.progress ?? 0) * 100);
  // Said, or a count stuck at 0 reads as a render that hangs and gets cancelled.
  const state = j.preparingSince === undefined ? `${j.stage} ${pct}%` : `preparing ${j.preparingGraphics ? "the graphics card (building shaders) " : ""}for ${Math.round((Date.now() - j.preparingSince) / 1000)} s, before its first frame: let it go on`;
  return `${j.id} ${state} ${j.label}${j.outputPath ? ` → ${j.outputPath}` : ""}${j.error ? ` error: ${j.error}` : ""}${noticeLine(j.notices)}`;
}

function snapshotText(t: VideoTarget): string {
  const tl = t.timeline();
  const comp = compOf(t);
  const { inPoint, outPoint } = t.inOut();
  const lines: string[] = [];
  const onScreen = shellOnScreen(t);
  const live = shellOf(t);
  const where = t.kind === "headless"
    ? "not in the live editor: edits go straight to timeline.json, and the user doesn't see them until the project is opened"
    : onScreen ? "open in the Video view, on screen" : "open in the Video view, out of sight (the panel is closed or another chat is shown)";
  lines.push(`Project videos/${t.slug}: ${where}.`);
  lines.push(`Saved: ${t.saveError() ? `no, the last save failed: ${t.saveError()}` : t.unsaved() ? "edits pending" : "yes"}. Undo ${t.canUndo() ? "available" : "empty"}, redo ${t.canRedo() ? "available" : "empty"}.`);
  lines.push(`Compositions: ${tl.compositions.map((c) => `${c.id === comp.id ? "*" : ""}${c.id} ${c.width}×${c.height} ${c.fps}fps ${c.durationInFrames}f bg ${c.background}`).join("; ")}`);
  if (tl.assets.length) lines.push(`Assets: ${tl.assets.map((a) => `${a.id} ${a.kind} "${a.name}"${a.durationInFrames ? ` ${a.durationInFrames}f@${a.fps ?? comp.fps}` : ""}${a.width ? ` ${a.width}×${a.height}` : ""}`).join("; ")}`);
  lines.push(`Playhead ${atTime(t.playhead(), comp.fps)}.`);
  lines.push(selectionText(selectionOf(tl, comp, { slug: t.slug, clipIds: t.selection(), playhead: t.playhead(), inPoint, outPoint })));
  lines.push(commentsText(comp));
  if (t.kind === "live") {
    const s = getTimelineState();
    lines.push(`Timeline zoom ${Math.round(s.zoom * 100) / 100} px/frame, snapping ${s.snapping ? "on" : "off"}, track size ${s.trackSize}.`);
    if (live) {
      const p = live.panels();
      lines.push(`Panels: media ${p.bin ? "shown" : "hidden"}, inspector ${p.inspector ? "shown" : "hidden"}.`);
    }
    try {
      const st = playerOf(t).state();
      const status = st.startError ? `failed to start: ${st.startError}` : st.ready ? (st.playing ? "playing" : "paused") : st.timedOut ? "didn't start" : "starting";
      lines.push(`Player: ${status}, loop ${st.loop ? "on" : "off"}, rate ${st.rate}, volume ${st.volume}${st.muted ? " muted" : ""}, zoom ${st.zoom}${st.sceneError ? `. Scene error: ${st.sceneError.message}` : ""}.`);
      if (st.sceneIssues.length) {
        // The video keeps playing with the last good version; the agent gets the whole error to fix it.
        lines.push(
          `Scene problems (the rest of the video still plays):\n${st.sceneIssues
            .map((i) => {
              const where = i.kind === "build" ? "build" : `clip ${i.clipId}${i.file ? ` (scenes/${i.file}#${i.exportName ?? "?"})` : ""}`;
              return `  ${where}: ${i.message}${i.stack ? `\n    ${i.stack.split("\n").join("\n    ")}` : ""}`;
            })
            .join("\n")}`,
        );
      }
    } catch {
      lines.push("Player: not loaded.");
    }
  }
  lines.push("Tracks, top layer first (clips: id type start–end, the end frame is exclusive):");
  for (let i = comp.tracks.length - 1; i >= 0; i--) lines.push(describeTrack(comp, i));
  if (comp.markers.length) lines.push(`Markers: ${comp.markers.map((m) => `${m.id} @${m.frame}${m.label ? ` "${m.label}"` : ""}`).join("; ")}`);
  const renders = getRenderJobs().filter((j) => j.slug === t.slug && j.workspace === t.workspace);
  if (renders.length) lines.push(`Renders:\n${renders.slice(0, 6).map((j) => `  ${renderLine(j)}`).join("\n")}`);
  return clip(lines.join("\n"));
}

function frames(n: number): Promise<void> {
  return new Promise((resolve) => {
    let left = n;
    const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step));
    requestAnimationFrame(step);
    // A minimized window gets no frames.
    setTimeout(resolve, 100);
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The window area as the app's own webview draws it (see preview_capture_png), as a JPEG. */
async function captureArea(b: { x: number; y: number; width: number; height: number }, max = 1280): Promise<{ data: string; width: number; height: number }> {
  const png = await invoke<string>("preview_capture_png", { ...b, tab: null });
  return toJpeg(png, max);
}

/** Where the composition sits inside the player's iframe: fitted and centered, or the whole
 *  iframe when the player is zoomed. */
function compositionArea(iframe: HTMLIFrameElement, comp: Composition, zoom: "fit" | number) {
  const b = boundsOf(iframe);
  if (!b) return null;
  if (zoom !== "fit") return b;
  const k = Math.min(b.width / comp.width, b.height / comp.height);
  const width = comp.width * k;
  const height = comp.height * k;
  return { x: b.x + (b.width - width) / 2, y: b.y + (b.height - height) / 2, width, height };
}

const PLAYER_WAIT_MS = 20_000;
const MIN_CAPTURE_WIDTH = 480;
/** A capture from the player past this waited for something. */
const SLOW_CAPTURE_MS = 2_500;

/** The frame as the on-screen player shows it, or null when it can't be taken from there. */
async function capturePlayer(t: VideoTarget, comp: Composition, frame: number): Promise<VideoToolResult | null> {
  if (!shellOnScreen(t)) return null;
  const player = (() => {
    try {
      return playerOf(t);
    } catch {
      return null;
    }
  })();
  if (!player) return null;
  const until = Date.now() + PLAYER_WAIT_MS;
  while (!player.state().ready) {
    if (player.state().startError || player.state().timedOut || Date.now() > until) return null;
    await wait(100);
  }
  if (player.state().playing) player.actions().pause();
  t.setPlayhead(frame);
  // The player paints the frame after the seek; footage takes longer to decode than the rest.
  const footage = comp.tracks.some((tr) => !tr.hidden && tr.clips.some((c) => (c.type === "video" || c.type === "scene") && c.from <= frame && frame < clipEnd(c)));
  await frames(2);
  await wait(footage ? 900 : 300);
  const iframe = player.iframe();
  const area = iframe && compositionArea(iframe, comp, player.state().zoom);
  // In a narrow panel the picture is too small to judge text: the render has every pixel.
  if (!area || area.width < MIN_CAPTURE_WIDTH) return null;
  const shot = await player.cleanOverlay(() => captureArea(area));
  return {
    text: `Frame ${frame} of "${comp.id}" (${formatTimecode(frame, comp.fps)}), ${shot.width}x${shot.height}, as the live player draws it (captured from the app's webview, without the selection box).`,
    image: { data: shot.data, mediaType: "image/jpeg" },
  };
}

/** The frame rendered by Remotion, as an export would have it. */
async function renderFrame(t: VideoTarget, comp: Composition, frame: number, why: string, ctx: VideoCallContext): Promise<VideoToolResult> {
  await ensureRuntime(ctx.toolCallId);
  await t.flush();
  const path = await still(t.workspace, t.slug, comp.id, frame).catch((e: unknown) => {
    logVideoEvent(t.workspace, t.slug, { level: "error", source: "render", message: `Rendering frame ${frame} failed: ${errText(e)}` });
    throw new VideoToolError(`Rendering frame ${frame} of "${comp.id}" failed: ${errText(e)}`);
  });
  const img = await invoke<{ base64: string; mediaType: string }>("agent_read_image", { path, scope: null });
  return {
    text: `Frame ${frame} of "${comp.id}" (${formatTimecode(frame, comp.fps)}), rendered by Remotion from the saved timeline (exactly as an export has it)${why}: ${path}`,
    image: { data: img.base64, mediaType: img.mediaType },
    thumbnail: path,
  };
}

const absolute = (ctx: VideoCallContext, workspace: string, p: string) =>
  ctx.resolve ? ctx.resolve(p) : /^([A-Za-z]:[\\/]|[\\/])/.test(p) ? p : `${workspace.replace(/[\\/]+$/, "")}/${p}`;

function describeProject(p: VideoProjectInfo): string {
  const comps = p.compositions.map((c) => `${c.id} ${c.width}×${c.height} ${c.fps}fps ${c.durationInFrames}f`).join("; ");
  return `${p.slug} ("${p.name}", ${p.kind}${p.installed ? "" : ", not installed"}): ${comps || "no compositions"}`;
}

function afterOpen(t: VideoTarget, verb: string): string {
  const where = t.kind === "live" ? "It is open in the Video view." : "The chat isn't on screen (or the view couldn't open), so the agent edits it out of sight and it shows when the user opens it.";
  return `${verb} videos/${t.slug}. ${where}\n\n${snapshotText(t)}`;
}

const edit = (ctx: VideoCallContext, fn: Parameters<typeof runEdit>[1]) => runEdit(ctx, fn).then((text): VideoToolResult => ({ text }));

/** A path ready for the player, or a refusal the model understands: scenes live in one folder. */
function sceneFileName(file: unknown): string {
  const name = String(file ?? "").trim();
  if (!name || /[\\/]|\.\./.test(name)) throw new VideoToolError(`file must be a file name inside scenes/, like "TitleCard.tsx", got ${JSON.stringify(file)}.`);
  const withExtension = /\.(tsx|ts|jsx|js)$/i.test(name) ? name : `${name}.tsx`;
  if (!withExtension.toLowerCase().endsWith(".tsx")) {
    throw new VideoToolError(`A scene's file is a .tsx, like "TitleCard.tsx"; the player only compiles those. Got ${JSON.stringify(file)}.`);
  }
  return withExtension;
}

interface SceneCheckError {
  file: string | null;
  line: number | null;
  column: number | null;
  text: string;
  lineText: string | null;
}

interface SceneCheck {
  ok: boolean;
  errors: SceneCheckError[];
}

/** Compiles a scene with the player's own build, before anything is written or after a file edit. */
async function checkSceneCode(t: VideoTarget, file: string, code: string | undefined, toolCallId?: string): Promise<SceneCheck> {
  await ensureRuntime(toolCallId);
  return invoke<SceneCheck>("video_check_scene", { workspace: t.workspace, slug: t.slug, file, code: code ?? null });
}

function sceneCheckLines(r: SceneCheck): string {
  return r.errors
    .map((e) => `${e.file ?? `scenes/${"?"}`}${e.line ? `:${e.line}${e.column ? `:${e.column}` : ""}` : ""}: ${e.text}${e.lineText ? `\n    ${e.lineText.trim()}` : ""}`)
    .join("\n");
}

/** Frames of the clip to freeze at, and the picture of its media at that moment. */
async function freezeFrame(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const t = await targetFor(ctx);
  const comp = compOf(t);
  const loc = edits.requireClip(comp, input.clip_id);
  if (loc.clip.type !== "video") throw new VideoToolError(`Only a video clip can freeze; "${loc.clip.id}" is ${loc.clip.type}.`);
  const frame = frameArg(input, comp, t.playhead());
  if (frame < loc.clip.from || frame >= clipEnd(loc.clip)) throw new VideoToolError(`Frame ${frame} isn't inside "${loc.clip.id}" (${loc.clip.from}–${clipEnd(loc.clip)}). Seek there or pass a frame inside it.`);
  const rate = loc.clip.playbackRate ?? 1;
  const secs = (loc.clip.trimStart + (frame - loc.clip.from) * rate) / comp.fps;
  await ensureRuntime(ctx.toolCallId);
  const path = await assetFrame(t.workspace, t.slug, loc.clip.assetId, secs).catch(async () => {
    await t.flush();
    return still(t.workspace, t.slug, comp.id, frame, `${loc.clip.id}-hold-${frame}`);
  });
  const [image] = await importMedia(t.workspace, t.slug, [path]);
  if (!image) throw new VideoToolError("The frozen frame couldn't be imported.");
  const hold = input.hold_frames === undefined ? Math.round(comp.fps * 2) : Math.max(1, Math.round(Number(input.hold_frames)));
  return edit(ctx, (tl, compId) => {
    const r = ops.freezeFrame(tl, compId, loc.clip.id, frame, image, hold);
    if (!r.holdClipId) throw new VideoToolError(`"${loc.clip.id}" couldn't be frozen at frame ${frame}: its track may be locked, or the frame left the clip while this was running.`);
    return { timeline: r.timeline, clipIds: [loc.clip.id, r.holdClipId], select: [r.holdClipId], message: `Froze "${loc.clip.id}" at frame ${frame} for ${hold} frames (image clip ${r.holdClipId}); later clips moved right.` };
  });
}

async function removeSilences(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const t = await targetFor(ctx);
  const comp = compOf(t);
  const media = comp.tracks.flatMap((tr) => (tr.locked ? [] : tr.clips)).filter((c) => c.type === "video" || c.type === "audio");
  const chosen = input.clip_id !== undefined ? edits.requireClip(comp, input.clip_id).clip : media.length === 1 ? media[0] : undefined;
  if (!chosen || (chosen.type !== "video" && chosen.type !== "audio")) {
    throw new VideoToolError(`Pick the video or audio clip with clip_id. Clips: ${media.map((c) => c.id).join(", ") || "none"}.`);
  }
  const threshold = typeof input.threshold_db === "number" ? input.threshold_db : SILENCE_DEFAULTS.thresholdDb;
  const minMs = typeof input.min_silence_ms === "number" ? input.min_silence_ms : SILENCE_DEFAULTS.minMs;
  const paddingMs = typeof input.padding_ms === "number" ? input.padding_ms : SILENCE_DEFAULTS.paddingMs;
  await ensureRuntime(ctx.toolCallId);
  const asset = t.timeline().assets.find((a) => a.id === chosen.assetId);
  const silences = (await detectSilences(t.workspace, t.slug, chosen.assetId, threshold, minMs)) as FrameRange[];
  // The Silence button previews through this same pair (detectSilences then silenceFrames), so
  // its marks and this tool's cut are the same frames for the same settings.
  if (input.preview === true) {
    const compNow = edits.requireComp(t.timeline(), comp.id);
    const clipNow = edits.requireClip(compNow, chosen.id).clip;
    if (clipNow.type !== "video" && clipNow.type !== "audio") return { text: `"${chosen.id}" is no longer video or audio; nothing would be cut.` };
    const ranges = silenceFrames(clipNow as MediaClip, compNow.fps, asset?.fps || compNow.fps, silences, paddingMs);
    if (ranges.length === 0) return { text: `Preview, nothing cut: no silences of ${minMs} ms or more under ${threshold} dB in "${chosen.id}".` };
    return {
      text: `Preview, nothing cut: would remove ${ranges.length} silences (${framesSeconds(ranges, compNow.fps).toFixed(2)} s) from "${chosen.id}" on every unlocked track: frames ${ranges.map(([s, e]) => `${s}–${e}`).join(", ")} (before the cut). With the same threshold_db, min_silence_ms and padding_ms, remove_silences without preview cuts exactly these unless the timeline changes first.`,
    };
  }
  return edit(ctx, (tl, compId) => {
    const c = edits.requireComp(tl, compId);
    const cut = cutSilences(tl, compId, chosen.id, asset?.fps || c.fps, silences, paddingMs);
    if (!cut) return { timeline: tl, message: "That clip is no longer video or audio." };
    if (cut.ranges.length === 0) return { timeline: tl, message: `No silences of ${minMs} ms or more under ${threshold} dB in "${chosen.id}".` };
    return { timeline: cut.timeline, message: `Removed ${cut.ranges.length} silences (${(cut.removedFrames / c.fps).toFixed(2)} s) on every unlocked track: frames ${cut.ranges.map(([s, e]) => `${s}–${e}`).join(", ")} (before the cut).` };
  });
}

/**
 * Turns the composition vertical and follows a face (or the subject, or the center) through the
 * chosen video clips: the same plan the editor's "Reframe to 9:16" dialog makes from the same
 * detection, so the same settings give the same keyframes.
 */
async function reframeVertical(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const t = await targetFor(ctx);
  const tl = t.timeline();
  const comp = compOf(t);
  const videos = comp.tracks.flatMap((tr) => tr.clips).filter((c): c is Extract<Clip, { type: "video" }> => c.type === "video");
  if (!videos.length) throw new VideoToolError("This composition has no video clips: the 9:16 reframe needs one.");
  const asked = Array.isArray(input.clip_ids) ? input.clip_ids.filter((v): v is string => typeof v === "string") : t.selection();
  const clips = asked.length ? videos.filter((c) => asked.includes(c.id)) : [videos[0]];
  if (!clips.length) throw new VideoToolError(`No video clip matches. Video clips: ${videos.map((c) => c.id).join(", ")}.`);
  const mode: ReframeMode = input.follow === "subject" || input.follow === "center" ? input.follow : "face";
  const smoothingMs = typeof input.smoothing_ms === "number" ? Math.max(0, Math.min(3000, input.smoothing_ms)) : REFRAME_DEFAULTS.smoothingMs;
  const zoom = typeof input.zoom === "number" ? Math.round(input.zoom) : REFRAME_DEFAULTS.zoom;
  await ensureRuntime(ctx.toolCallId);
  // One detection per distinct asset, over the union of that asset's clips.
  const ranges = new Map<string, { fromMs: number; toMs: number }>();
  for (const c of clips) {
    const fromMs = (c.trimStart / comp.fps) * 1000;
    const toMs = ((c.trimStart + c.durationInFrames * (c.playbackRate ?? 1)) / comp.fps) * 1000;
    const was = ranges.get(c.assetId);
    ranges.set(c.assetId, was ? { fromMs: Math.min(was.fromMs, fromMs), toMs: Math.max(was.toMs, toMs) } : { fromMs, toMs });
  }
  const analyses = new Map<string, ReframeAnalysis>();
  let tookMs = 0;
  for (const [assetId, range] of ranges) {
    const jobId = `${ctx.toolCallId}-reframe-${analyses.size}`;
    const un = onToolProgress((p) => {
      if (p.jobId === jobId) reportToolProgress(ctx.toolCallId, `Looking for faces${typeof p.progress === "number" ? ` ${Math.round(p.progress * 100)}%` : ""}`);
    });
    try {
      const analysis = await detectFaces(t.workspace, t.slug, { assetId, fromMs: range.fromMs, toMs: range.toMs, fps: REFRAME_SAMPLE_FPS }, jobId);
      analyses.set(assetId, analysis);
      tookMs += analysis.tookMs ?? 0;
    } finally {
      void un.then((fn) => fn());
    }
  }
  const options = { clipIds: clips.map((c) => c.id), mode, smoothingMs, zoom };
  const total = (plan: NonNullable<ReturnType<typeof planReframe>>) => plan.clips.reduce((n, c) => n + c.keyframes.length, 0);
  if (input.preview === true) {
    const plan = planReframe(tl, comp.id, options, analyses);
    if (!plan) throw new VideoToolError("Nothing to reframe: those clips are no longer there.");
    return {
      text: `Preview, nothing changed: would make the composition ${plan.width}×${plan.height} and add ${total(plan)} keyframes to ${plan.clips.length} clip(s) (${plan.clips.map((c) => c.clipId).join(", ")}), following the ${plan.followed}${plan.followed !== mode ? ` (asked for the ${mode}: nothing to follow of that kind)` : ""}, zoom ${plan.zoom}%, smoothing ${smoothingMs} ms. Detection took ${(tookMs / 1000).toFixed(1)} s. With the same settings, reframe without preview applies exactly this unless the timeline changes first.`,
    };
  }
  return edit(ctx, (next, compId) => {
    const plan = planReframe(next, compId, options, analyses);
    if (!plan) return { timeline: next, message: "Nothing to reframe: those clips are no longer there." };
    return {
      timeline: applyReframe(next, compId, plan),
      message: `The composition is now ${plan.width}×${plan.height}; ${plan.clips.length} clip(s) follow the ${plan.followed}${plan.followed !== mode ? ` (asked for the ${mode}, none found)` : ""} with ${total(plan)} keyframes, zoom ${plan.zoom}%: ${plan.clips.map((c) => c.clipId).join(", ")}. Every other clip (captions, titles, footage not reframed) keeps its place relative to the new frame. Detection took ${(tookMs / 1000).toFixed(1)} s.`,
    };
  });
}

/** The transcript the Transcript tab shows: the track of `captions_clip_id`, or the first track
 *  with captions. */
function transcriptFor(c: Composition, captionsClipId: unknown): Transcript {
  let trackId: string | undefined;
  if (captionsClipId !== undefined) {
    const loc = edits.requireClip(c, captionsClipId);
    if (loc.clip.type !== "captions") throw new VideoToolError(`"${loc.clip.id}" is ${loc.clip.type}, not captions.`);
    trackId = loc.track.id;
  }
  const t = transcriptOf(c, trackId);
  if (!t || t.words.length === 0) throw new VideoToolError("There are no captions to cut by: run captions on the clip first.");
  return t;
}

function wordRangesArg(value: unknown, count: number): WordRange[] {
  if (!Array.isArray(value)) throw new VideoToolError("words must be a list of [first, last] word indexes from transcript, like [[12, 15], [40, 40]].");
  return value.map((r) => {
    const pair = Array.isArray(r) ? r.map(Number) : [Number(r), Number(r)];
    const [a, b = a] = pair;
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= count || b >= count) {
      throw new VideoToolError(`Word range ${JSON.stringify(r)} isn't inside the transcript (indexes 0–${count - 1}): read transcript again, earlier cuts renumber it.`);
    }
    return [a, b] as WordRange;
  });
}

function cutByTranscript(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const given = Array.isArray(input.phrases) ? input.phrases.map(String) : [];
  const phrases = [...given, ...(input.remove_fillers === true ? FILLER_WORDS : [])];
  if (phrases.length === 0 && input.words === undefined) throw new VideoToolError("Give words (index ranges from transcript), phrases to cut, or remove_fillers: true.");
  const padding = typeof input.padding_ms === "number" ? Math.max(0, input.padding_ms) : DEFAULT_WORD_PADDING_MS;
  return edit(ctx, (tl, compId) => {
    const c = edits.requireComp(tl, compId);
    const transcript = transcriptFor(c, input.captions_clip_id);
    const ranges: WordRange[] = input.words !== undefined ? wordRangesArg(input.words, transcript.words.length) : [];
    const hits = phraseWordRanges(transcript.words, phrases, { firstOnly: input.first_only === true });
    ranges.push(...hits.map((h) => h.range));
    if (ranges.length === 0) return { timeline: tl, message: `None of these phrases are in the captions: ${phrases.slice(0, 12).join(", ")}.` };
    const cut = cutTranscriptWords(tl, compId, transcript, ranges, padding);
    const said = wordRangesText(transcript.words, cut.ranges);
    return {
      timeline: cut.timeline,
      message: [
        `Cut ${cut.words} words in ${cut.ranges.length} places, ${(cut.removedFrames / c.fps).toFixed(2)} s in total, on every unlocked track: ${cut.ranges.map(([a, b], i) => `[${a}–${b}] "${said[i]}"`).join("; ")}. Frames removed (before the cut): ${cut.frames.map(([s, e]) => `${s}–${e}`).join(", ")}.`,
        "Word indexes after these changed: read transcript again before cutting more by index.",
      ].join("\n"),
    };
  });
}

async function addCaptions(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const t = await targetFor(ctx);
  const comp = compOf(t);
  const source = edits.requireClip(comp, input.clip_id).clip;
  await ensureRuntime(ctx.toolCallId);
  reportToolProgress(ctx.toolCallId, "Transcribing…");
  // The same style module the Subtitles tab uses, so both build exactly the same clip.
  const def = typeof input.style === "string" && input.style ? captionStyleById(input.style) : undefined;
  if (typeof input.style === "string" && input.style && !def) {
    throw new VideoToolError(`Unknown caption style "${input.style}". List them with library {section: "captions"}; the ids are ${CAPTION_STYLE_IDS.join(", ")}.`);
  }
  const res = await captionsClipFor(t.timeline(), {
    workspace: t.workspace,
    slug: t.slug,
    compositionId: comp.id,
    clipId: source.id,
    language: typeof input.language === "string" && input.language ? input.language : "multi",
    mode: def ? undefined : typeof input.mode === "string" ? (input.mode as CaptionsMode) : undefined,
    signal: ctx.signal,
  });
  const built = def ? withCaptionStyle(res.clip, def, comp) : res.clip;
  return edit(ctx, (tl, compId) => {
    const text = built.captions.map((c) => c.text).join("").trim();
    return {
      timeline: insertCaptionsClip(tl, compId, built),
      clipIds: [built.id],
      select: [built.id],
      message: [
        `Added captions clip "${res.clip.id}" (${res.words} words, frames ${res.clip.from}–${clipEnd(res.clip)}).`,
        res.timing === "estimated" ? "Word times are estimated over the speech (the transcription gave none): check the sync with a screenshot." : "",
        `Transcript: ${text.length > 600 ? `${text.slice(0, 600)}…` : text}`,
      ].filter(Boolean).join("\n"),
    };
  });
}

/** Waits for a render's end, whatever it comes to; null if it's still going at `until`. */
async function renderEnd(id: string, signal: AbortSignal | undefined, until: number): Promise<RenderJob | null> {
  while (Date.now() < until) {
    const job = getRenderJobs().find((j) => j.id === id);
    if (!job || !isRenderActive(job)) return job ?? null;
    if (signal?.aborted) {
      await cancelRender(id).catch(() => undefined);
      return getRenderJobs().find((j) => j.id === id) ?? null;
    }
    await wait(250);
  }
  return null;
}

const RENDER_WAIT_MS = 10 * 60_000;

let jobSeq = 0;

/** Runs a slow runtime job with its progress on the chip; stopping the turn cancels it. */
async function withJob<T>(ctx: VideoCallContext, run: (jobId: string) => Promise<T>): Promise<T> {
  const jobId = `agent-${Date.now().toString(36)}-${++jobSeq}`;
  const off = await onToolProgress((p) => {
    if (p.jobId === jobId) reportToolProgress(ctx.toolCallId, `${p.stage}${typeof p.progress === "number" ? ` ${Math.round(p.progress * 100)}%` : ""}`);
  }).catch(() => () => undefined);
  const cancel = () => void cancelTool(jobId).catch(() => undefined);
  ctx.signal?.addEventListener("abort", cancel, { once: true });
  try {
    return await run(jobId);
  } finally {
    ctx.signal?.removeEventListener("abort", cancel);
    off();
  }
}

const MAX_FINDINGS = 60;

function findingLine(x: CheckFinding): string {
  const at = x.from === x.to ? `frame ${x.from}` : `frames ${x.from}-${x.to}`;
  return `${x.severity} ${x.code}, ${at}${x.shot === undefined || x.to - x.from > 600 ? "" : ` (shot ${x.shot})`}: ${x.what}${x.more ? `, and ${x.more} more at the same time` : ""}`;
}

/** What the directed scenes said about their own plan before a frame was looked at (`direct` of @nyxs/3d). */
export function planText(plan: readonly CheckFinding[] | undefined): string {
  if (!plan?.length) return "";
  const shown = plan.slice(0, MAX_FINDINGS).map(findingLine);
  const left = plan.length - shown.length;
  return `\nThe scenes' own plan says, from their marks and framings (fix these in the plan first: they cost no drawing):\n${shown.join("\n")}${left > 0 ? `\n… and ${left} more` : ""}`;
}

function rangeArg(input: Json, comp: Composition): [number, number] {
  const last = comp.durationInFrames - 1;
  if (!Array.isArray(input.frame_range)) return [0, last];
  const [a, b] = input.frame_range.map((f) => Math.min(Math.max(0, Math.round(Number(f))), last));
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) throw new VideoToolError(`frame_range must be [first, last], got ${JSON.stringify(input.frame_range)}.`);
  return [a, b];
}

const addAsset = (tl: Timeline, asset: Asset): Timeline => ops.addAssetOnce(tl, asset);

/** The skill, whole or one section ("schema", "remotion", "footage"…). */
function guideText(topic: unknown): string {
  const body = VIDEO_SKILL.body;
  const sections = body.split(/^(?=## )/m);
  const heads = sections.slice(1).map((s) => s.slice(3, s.indexOf("\n")).trim());
  const wanted = typeof topic === "string" ? topic.trim().toLowerCase() : "";
  if (!wanted) return body;
  const hit = sections.filter((s) => s.startsWith("## ") && s.slice(0, s.indexOf("\n")).toLowerCase().includes(wanted));
  return hit.length ? hit.join("\n") : `No section about "${topic as string}". Sections: ${heads.join("; ")}.`;
}

/** What the queue's leveling of a finished render left, as a sentence to end the tool's text. */
async function loudnessLine(id: string): Promise<string> {
  const until = Date.now() + 5 * 60_000;
  while (Date.now() < until) {
    const j = getRenderJobs().find((x) => x.id === id);
    if (j?.loudness) {
      const { before, after } = j.loudness;
      return ` Leveled: ${before.lufs.toFixed(1)} → ${(after?.lufs ?? before.lufs).toFixed(1)} LUFS.`;
    }
    if (j?.loudnessError) return ` Could not level it: ${j.loudnessError}`;
    await new Promise((r) => setTimeout(r, 250));
  }
  return " Leveling it is still running: follow it with render_status.";
}

async function startRenderTool(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  await ensureRuntime(ctx.toolCallId);
  const t = await targetFor(ctx);
  const comp = input.composition !== undefined ? edits.requireComp(t.timeline(), String(input.composition)) : compOf(t);
  const format = String(input.format ?? "h264") as RenderFormat;
  if (!FORMATS.includes(format) || format === "png") throw new VideoToolError(`format must be one of ${FORMATS.filter((f) => f !== "png").join(", ")} (use still for one PNG), got ${JSON.stringify(input.format)}.`);
  const quality = String(input.quality ?? "high") as Quality;
  if (!["high", "medium", "low"].includes(quality)) throw new VideoToolError(`quality must be high, medium or low, got ${JSON.stringify(input.quality)}.`);
  const { inPoint, outPoint } = t.inOut();
  let frameRange: [number, number] | null = null;
  if (Array.isArray(input.frame_range)) {
    const [a, b] = input.frame_range.map(Number);
    if (!(a >= 0 && b >= a && b < comp.durationInFrames)) throw new VideoToolError(`frame_range must be [first, last] inside 0–${comp.durationInFrames - 1}, got ${JSON.stringify(input.frame_range)}.`);
    frameRange = [Math.round(a), Math.round(b)];
  } else if (input.range === "inout") {
    if (inPoint === null && outPoint === null) throw new VideoToolError("There is no in/out range: set it with set_in_out, or pass frame_range.");
    frameRange = [inPoint ?? 0, (outPoint ?? comp.durationInFrames) - 1];
  } else if (input.range === "markers") {
    const marks = comp.markers.map((m) => m.frame).sort((a, b) => a - b);
    if (marks.length < 2) throw new VideoToolError("That takes two markers: the first and last mark the range.");
    frameRange = [marks[0], marks[marks.length - 1]];
  }
  const scale = input.scale === undefined ? 1 : Number(input.scale);
  if (!(scale >= 0.1 && scale <= 4)) throw new VideoToolError(`scale must be between 0.1 and 4, got ${JSON.stringify(input.scale)}.`);
  const outputName = typeof input.output_name === "string" && input.output_name.trim() ? input.output_name.trim() : comp.id;
  const opts = buildRenderOptions({
    format: format as Exclude<RenderFormat, "png">,
    quality,
    scale,
    range: frameRange,
    includeAudio: input.include_audio !== false,
    normalize: input.normalize_lufs === true,
    panSources: panSourcesFor(t.workspace, t.slug),
    compositionId: comp.id,
    outputName,
    gifFps: typeof input.gif_fps === "number" ? input.gif_fps : undefined,
  });
  if (typeof input.crf === "number" && CRF[format]) opts.crf = input.crf;
  const crfIgnored = typeof input.crf === "number" && !CRF[format];
  const crfNote = crfIgnored ? ` crf was ignored: only ${Object.keys(CRF).join(", ")} use it.` : "";
  await t.flush();
  const id = await startRender(t.workspace, t.slug, `${comp.name || comp.id} · ${format}`, opts);
  const started = `Render ${id} started (${comp.id}, ${format}${frameRange ? `, frames ${frameRange[0]}–${frameRange[1]}` : ""}), in the editor's queue.${crfNote}`;
  const leveled = input.normalize_lufs === true ? ", leveled to -14 LUFS when it ends" : "";
  if (input.wait === false) return { text: `${started}${leveled} Follow it with render_status.` };
  const startedAt = Date.now();
  const progress = setInterval(() => {
    const j = getRenderJobs().find((x) => x.id === id);
    if (j && isRenderActive(j)) reportToolProgress(ctx.toolCallId, `${j.stage} ${Math.round(j.progress * 100)}%${j.etaSecs ? ` · ${j.etaSecs} s left` : ""}`);
  }, 500);
  try {
    const end = await renderEnd(id, ctx.signal, startedAt + RENDER_WAIT_MS);
    if (!end) return { text: `${started} Still running after ${RENDER_WAIT_MS / 60_000} minutes: follow it with render_status.` };
    if (end.stage === "cancelled") return { text: `Render ${id} was cancelled.` };
    if (end.stage === "error" || !end.outputPath) {
      logVideoEvent(t.workspace, t.slug, { level: "error", source: "render", message: end.error ?? "no output file" });
      throw new VideoToolError(`Render ${id} failed: ${end.error ?? "no output file"}`);
    }
    // The chip's thumbnail: a third of the way in (frame 0 is often black).
    const [a, b] = frameRange ?? [0, comp.durationInFrames - 1];
    const thumbnail = await still(t.workspace, t.slug, comp.id, Math.round(a + (b - a) / 3)).catch(() => undefined);
    const sound = input.normalize_lufs === true ? await loudnessLine(id) : "";
    return { text: `Rendered "${comp.id}" (${end.totalFrames || comp.durationInFrames} frames, ${format}) in ${Math.round((Date.now() - startedAt) / 1000)} s: ${end.outputPath}${sound}.${crfNote}`, thumbnail };
  } finally {
    clearInterval(progress);
  }
}

export const VIDEO_TOOLS: VideoToolDef[] = [
  {
    name: "guide",
    description: "How to make videos here: the workflow, the document's schema (clip fields, tracks, keyframes, effects), scenes and Remotion's rules, design and pacing. Read it before your first edit, instead of looking inside the runtime. topic narrows it to a section: \"schema\", \"remotion\", \"3d\" (drawn characters in a 3D world), \"footage\", \"professional\", \"captions\", \"channel\" (what to make next and what the channel learned: read it first for any short), \"shorts\" (the recipe for an animated story short, from the idea to the render).",
    inputSchema: schema({ topic: { type: "string", description: "A section; the whole guide without it." } }),
    readOnly: true,
    run: async ({ topic }) => ({ text: guideText(topic) }),
  },
  {
    name: "apply",
    description:
      "Many edits in ONE call, all or nothing, one undo step: the way to lay out a whole edit or change many clips. composition: settings. tracks: [{id?, name, kind, clips: [clip...]}] creates tracks or adds to those with that id; a clip with no from follows the previous one. clips: [{track_id?, ...clip}]. markers: [{frame, label, color}]. changes: [{where, set, unset, shift, delete, ripple}], where selects by ids, type, track_id, text, from, to, animated (true or a path), has (a field). E.g. remove all zooms: {changes: [{where: {animated: \"transform.scale\"}, unset: [\"transform.scale\"]}, {where: {has: \"kenBurns\"}, unset: [\"kenBurns\"]}]}; restyle captions: {changes: [{where: {type: \"captions\"}, set: {style: {fontSize: 64}}}]}. Clip fields are in guide.",
    inputSchema: schema({
      composition: { type: "object", description: "name, width, height, fps, durationInFrames, background." },
      tracks: { type: "array", items: { type: "object" } },
      clips: { type: "array", items: { type: "object" } },
      markers: { type: "array", items: { type: "object" } },
      changes: { type: "array", items: { type: "object" } },
    }),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c, t) => edits.applyEdits(tl, c, input as edits.ApplyInput, t.playhead())),
  },
  {
    name: "snapshot",
    description:
      "Reads the open video project as text: compositions, assets, tracks and clips with their ids and frames, the user's selection (the same \"Video editor selection\" block a message sent with Ask Nyxs carries), playhead, in/out, markers, the user's comments with their state, zoom, panels, player state, unsaved edits and save errors, renders. Start here; edits report what they changed, so you rarely need it again. clip_id returns one clip's full JSON.",
    inputSchema: schema({ clip_id: { type: "string", description: "Return this clip's full JSON." } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      noteSeen(ctx, t);
      if (input.clip_id !== undefined) return { text: JSON.stringify(edits.requireClip(compOf(t), input.clip_id).clip, null, 2) };
      return { text: snapshotText(t) };
    },
  },
  {
    name: "find",
    description: "Finds clips of the composition by words (in their text, name, file or id), by type, by track, or by what plays in a frame range.",
    inputSchema: schema({
      query: { type: "string", description: "Words that must all appear. Case doesn't matter." },
      type: { type: "string", description: "video, image, audio, text, shape, scene or captions." },
      from: { type: "number", description: "With to: clips that play within these frames." },
      to: { type: "number", description: "End of the range, exclusive." },
      track_id: { type: "string" },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      const words = String(input.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      const a = typeof input.from === "number" ? input.from : 0;
      const b = typeof input.to === "number" ? input.to : Infinity;
      const hits = comp.tracks.flatMap((tr) =>
        tr.clips
          .filter((c) => {
            if (input.type !== undefined && c.type !== input.type) return false;
            if (input.track_id !== undefined && tr.id !== input.track_id) return false;
            if (!(c.from < b && a < clipEnd(c))) return false;
            const text = JSON.stringify({ id: c.id, name: c.name, text: "text" in c ? c.text : undefined, file: "file" in c ? c.file : undefined, captions: "captions" in c ? c.captions.map((x) => x.text).join("") : undefined }).toLowerCase();
            return words.every((w) => text.includes(w));
          })
          .map((c) => `${clipLine(c)} · track ${tr.id}`),
      );
      return { text: clip(hits.length ? hits.join("\n") : `No clips match in "${comp.id}".`) };
    },
  },
  {
    name: "screenshot",
    description:
      "Shows you a frame of the composition as an image. With the editor on screen it comes from the live player (this seeks there and pauses it); otherwise, or with source \"render\", Remotion renders the frame from the saved timeline, as an export would (slower). Use it after each meaningful change.",
    inputSchema: schema({
      frame: { type: "number", description: "The frame; the playhead's by default." },
      timecode: { type: "string", description: "Or a timecode: HH:MM:SS:FF, 12.5s." },
      source: { type: "string", enum: ["player", "render"], description: "\"player\" (default) or \"render\"." },
    }),
    readOnly: true,
    image: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      const frame = inComposition(frameArg(input, comp, t.playhead()), comp);
      if (input.source === "render") return renderFrame(t, comp, frame, "", ctx);
      const started = Date.now();
      const shot = await capturePlayer(t, comp, frame).catch(() => null);
      // A freeze is known a moment after it ends: the PC's load is read first.
      if (shot && Date.now() - started > SLOW_CAPTURE_MS) await wait(600);
      const slow = shot && slowShadersSince(t.workspace, t.slug, started);
      if (slow) return { ...shot, text: `${shot.text}\n${slow}` };
      return shot ?? renderFrame(t, comp, frame, ", since the player isn't on screen or is too small to judge", ctx);
    },
  },
  {
    name: "screenshot_editor",
    description: "Shows you the whole Video view as the user sees it (timeline, inspector, player), to check the interface. It needs the editor on screen; for the video's own picture use screenshot.",
    inputSchema: schema({}),
    readOnly: true,
    image: true,
    run: async (_input, ctx) => {
      const t = await targetFor(ctx);
      const shell = shellOnScreen(t);
      if (!shell) throw new VideoToolError("The Video view isn't on screen (the panel is closed, or the user is on another chat). Call open_project to show it; screenshot still works.");
      await frames(2);
      const area = boundsOf(shell.root());
      if (!area) throw new VideoToolError("The Video view takes no room on screen.");
      const shot = await captureArea(area, 1600);
      return { text: `The Video view of "${t.slug}", ${shot.width}x${shot.height}, captured from the app's webview.`, image: { data: shot.data, mediaType: "image/jpeg" } };
    },
  },
  {
    name: "contact_sheet",
    description: "Shows you many frames as ONE image with a timecode on each tile: the way to review a whole edit or a stretch of it (count frames spread over frame_range, exact frames, or per_shot: one of each shot with the words said over it, the storyboard). After check, the frames it drew come at once. Of the composition, saved first, or of a media file (asset_id). Much cheaper than many screenshots. Scenes directed with @nyxs/3d's direct() also say here what their plan gets wrong (someone cut by the edge, hidden, inside the furniture, popping in), before you look.",
    inputSchema: schema({
      count: { type: "number", description: "Default 12." },
      frames: { type: "array", items: { type: "number" }, description: "Exact frames, over count." },
      frame_range: { type: "array", items: { type: "number" }, description: "[first, last]." },
      per_shot: { type: "boolean", description: "One frame of each shot (shots.json, or the scenes and footage in order)." },
      columns: { type: "number" },
      thumb_width: { type: "number" },
      crop: {
        type: "array",
        items: { type: "number" },
        description: "[left, top, right, bottom] as shares 0..1: only that box, drawn from full-size frames. With consecutive `frames` it shows one place frame by frame (something that flickers, a hand, a foot on a seat).",
      },
      asset_id: { type: "string", description: "A media file instead of the composition." },
    }),
    readOnly: true,
    image: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      await t.flush();
      const assetId = typeof input.asset_id === "string" ? input.asset_id : undefined;
      if (assetId) {
        const asset = t.timeline().assets.find((a) => a.id === assetId);
        if (!asset) throw new VideoToolError(`No asset "${assetId}". Assets: ${t.timeline().assets.map((a) => a.id).join(", ") || "none"}.`);
        if (asset.kind !== "video") throw new VideoToolError(`Asset "${assetId}" is a ${asset.kind}: a contact sheet only reads video assets.`);
      }
      const sheet = await withJob(ctx, (jobId) =>
        contactSheet(t.workspace, t.slug, { ...(assetId ? { assetId } : { compositionId: t.compositionId() }), count: input.count, frames: input.frames, frameRange: input.frame_range, perShot: input.per_shot === true, columns: input.columns, thumbWidth: input.thumb_width, crop: input.crop } as ContactSheetRequest, jobId),
      );
      const img = await invoke<{ base64: string; mediaType: string }>("agent_read_image", { path: sheet.path, scope: null });
      return { text: `${sheet.frames.length} frames, ${sheet.width}x${sheet.height}, rendered from the saved timeline: ${sheet.frames.map((f) => `${f.frame} (${f.timecode})`).join(", ")}.${noticeLine(sheet.notices)}${waitedLine(sheet.waitedSecs)}${planText(sheet.plan)}`, image: { data: img.base64, mediaType: img.mediaType }, thumbnail: sheet.path };
    },
  },
  {
    name: "check",
    description:
      "Draws every frame of the composition once and finds faults with a program: heads and hands cut by the edge, captions over a face or left over from the last shot, arms that jump, feet that slide, characters that appear or vanish inside a shot, black, frozen or stray frames, sound that rises at the end, shots too short, too many or all in one place. Faults of characters need the 3D kit (@nyxs/3d). Answers the list and one image of the frames to look at. Run it before looking at a draft frame by frame, and again after fixing. It doesn't see whether the story is understood or a drawing is ugly: that is still looked at.",
    inputSchema: schema({ frame_range: { type: "array", items: { type: "number" }, description: "[first, last]; everything without it." } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      await t.flush();
      const range = rangeArg(input, compOf(t));
      const r = await withJob(ctx, (jobId) => check(t.workspace, t.slug, { compositionId: t.compositionId(), frameRange: range }, jobId));
      const count = (s: CheckFinding["severity"]) => r.findings.filter((x) => x.severity === s).length;
      const shown = r.findings.slice(0, MAX_FINDINGS).map(findingLine);
      const left = r.findings.length - shown.length;
      const head = `${r.frames} frames (${r.frameRange[0]} to ${r.frameRange[1]}), ${r.shots} shots, ${r.characters} characters measured, in ${Math.round(r.elapsedMs / 1000)} s.${noticeLine(r.notices)}${waitedLine(r.waitedSecs)}`;
      const body = r.findings.length
        ? `${count("high")} high, ${count("medium")} medium, ${count("low")} low. Each is a place to look at, not always a fault:\n${shown.join("\n")}${left > 0 ? `\n… and ${left} more` : ""}`
        : "Nothing found by the program. Look at it anyway.";
      const img = r.path ? await invoke<{ base64: string; mediaType: string }>("agent_read_image", { path: r.path, scope: null }) : null;
      return {
        text: clip(`${head}\n${body}${img ? `\nThe image has frames ${r.framesShown.join(", ")}.` : ""}${planText(r.plan)}${assetsText(r.assets)}`),
        ...(img ? { image: { data: img.base64, mediaType: img.mediaType }, thumbnail: r.path } : {}),
      };
    },
  },
  {
    name: "second_look",
    description:
      "Has a model that takes video (Qwen, Gemini) WATCH the draft moving and say what looks wrong: movement, things that jump or vanish, moments nobody would understand. Without sound. The draft is sent to that model's company and uses the user's key, so pass only a model the user named for this. Use it once, after check is clean and before showing the draft: it sees what frames don't, but it also makes mistakes, so look at each thing it says before changing anything.",
    inputSchema: schema({
      model: { type: "string", description: "The user's model, as they call it (\"qwen4-max\")." },
      frame_range: { type: "array", items: { type: "number" }, description: "[first, last]; everything without it." },
    }),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const settings = await watchSettings();
      const model = pickVideoModel(settings, input.model);
      await ensureRuntime(ctx.toolCallId);
      await t.flush();
      const comp = compOf(t);
      const parts: string[] = [];
      const stretches = stretchesOf(rangeArg(input, comp), comp.fps);
      for (const [i, s] of stretches.entries()) {
        ctx.signal?.throwIfAborted();
        const p = await withJob(ctx, (jobId) => proxy(t.workspace, t.slug, { compositionId: comp.id, frameRange: [s.from, s.to], height: 720, fps: 10 }, jobId));
        const { size } = await invoke<{ size: number }>("agent_read_video", { path: p.path, maxBytes: clipLimit(model) });
        reportToolProgress(ctx.toolCallId, `${model.apiModel} ${i + 1}/${stretches.length} (${Math.round(size / 1024)} KB)`);
        const said = await watchClip(model, settings, p.path, lookPrompt(comp, s), ctx.signal);
        const start = s.from / comp.fps;
        parts.push(`Seconds ${start.toFixed(1)} to ${((s.to + 1) / comp.fps).toFixed(1)} (frames ${s.from}-${s.to}; add ${start.toFixed(1)} to its times):\n${said || "(no answer)"}`);
      }
      return { text: clip(`${model.apiModel} watched ${stretches.length} stretch${stretches.length === 1 ? "" : "es"} of "${comp.id}" at 720 px, 10 fps, without sound. It can be wrong: look at each one before changing anything.\n\n${parts.join("\n\n")}`) };
    },
  },
  {
    name: "audio_levels",
    description: "Reads how loud a clip's media is over time, in dB per stretch, to find speech, pauses and silence before cutting. It changes nothing: use it instead of probing with remove_silences, and instead of decoding files yourself.",
    inputSchema: schema({ clip_id: { type: "string" }, asset_id: { type: "string" }, buckets: { type: "number", description: "How many stretches, default 60, at most 400." } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const assets = t.timeline().assets;
      const clip = input.clip_id !== undefined ? edits.requireClip(compOf(t), input.clip_id).clip : undefined;
      if (clip && clip.type !== "video" && clip.type !== "audio") throw new VideoToolError(`"${clip.id}" is ${clip.type}, which has no sound.`);
      const assetId = clip && "assetId" in clip ? clip.assetId : typeof input.asset_id === "string" ? input.asset_id : "";
      const asset = assets.find((a) => a.id === assetId);
      if (!asset) throw new VideoToolError(`Pass clip_id or asset_id. Assets: ${assets.map((a) => `${a.id} (${a.kind})`).join(", ") || "none"}.`);
      await ensureRuntime(ctx.toolCallId);
      const buckets = Math.max(4, Math.min(400, Math.round(Number(input.buckets) || 60)));
      const peaks = await waveform(t.workspace, t.slug, asset.id, buckets);
      const seconds = (asset.durationInFrames ?? 0) / (asset.fps || compOf(t).fps);
      const step = seconds ? seconds / peaks.length : 0;
      const levels = peaks.map((p) => (p > 0 ? Math.round(20 * Math.log10(p)) : -99));
      return { text: `Peak level of "${asset.name}" in dB, ${peaks.length} stretches${step ? ` of ${step.toFixed(2)} s from the start of the file` : ""} (-99 is silence): ${levels.join(" ")}` };
    },
  },
  {
    name: "transcript",
    description:
      "Reads the speech of the composition from its captions as numbered words, one paragraph per line with its m:ss, the text the Transcript tab shows. It changes nothing: cut the words you want with cut_by_transcript's words ranges.",
    inputSchema: schema({
      captions_clip_id: { type: "string", description: "Its track's transcript; the first track with captions by default." },
      from_word: { type: "integer" },
      to_word: { type: "integer" },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const tr = transcriptFor(compOf(t), input.captions_clip_id);
      const last = tr.words.length - 1;
      const from = Math.max(0, Math.min(last, Math.round(Number(input.from_word) || 0)));
      const to = input.to_word === undefined ? last : Math.max(from, Math.min(last, Math.round(Number(input.to_word))));
      return { text: `Transcript of track "${tr.trackId}" (captions ${tr.clipIds.join(", ")}): ${tr.words.length} words, [index] before each.\n${transcriptListing(tr, from, to)}` };
    },
  },
  {
    name: "proxy",
    description: "Renders a fast low-resolution preview of a range to the cache (not out/), to check motion and timing before a real render.",
    inputSchema: schema({ frame_range: { type: "array", items: { type: "number" } }, height: { type: "number", description: "Default 360." }, fps: { type: "number", description: "Default 12." }, audio: { type: "boolean" } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      await t.flush();
      const p = await withJob(ctx, (jobId) => proxy(t.workspace, t.slug, { compositionId: t.compositionId(), frameRange: input.frame_range as [number, number] | undefined, height: input.height as number | undefined, fps: input.fps as number | undefined, audio: input.audio as boolean | undefined }, jobId));
      return { text: `Preview ready in ${Math.round(p.elapsedMs / 100) / 10} s: ${p.path} (${p.width}x${p.height}, ${p.fps} fps, ${p.frames} frames).${noticeLine(p.notices)}${waitedLine(p.waitedSecs)}` };
    },
  },
  {
    name: "record",
    description:
      "Records a scripted browser session of a site or app (never by hand, and never install Playwright): steps [{type: goto, url} | {type: click|hover, selector|text} | {type: type, text, selector?} | {type: press, key} | {type: scroll, y|selector} | {type: wait, ms|selector|text} | {type: eval, js}]. The video lands in media/ as an asset; events says when each step happened, for placing cuts. Requests other than GET are blocked unless allow_writes names them; routes fakes responses. Add it to the timeline with add_clip or apply.",
    inputSchema: schema(
      {
        steps: { type: "array", items: { type: "object" } },
        viewport: { type: "object", description: "{width, height, scale}." },
        color_scheme: { type: "string", enum: ["light", "dark"] },
        name: { type: "string" },
        fps: { type: "number" },
        cursor: { type: "boolean" },
        allow_writes: { type: "array", items: { type: "string" }, description: "URL globs that may write." },
        routes: { type: "array", items: { type: "object" }, description: "[{url, method?, status?, json?|body?, contentType?}]." },
        init_script: { type: "string" },
        local_storage: { type: "object" },
        forbid_text: { type: "array", items: { type: "string" }, description: "Fails if this text ever shows." },
        dry_run: { type: "boolean", description: "Runs the steps without filming and returns a screenshot of how they end." },
      },
      ["steps"],
    ),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      const r = await withJob(ctx, (jobId) =>
        record(t.workspace, t.slug, { steps: input.steps, viewport: input.viewport, colorScheme: input.color_scheme, name: input.name, fps: input.fps, cursor: input.cursor, allowWrites: input.allow_writes, routes: input.routes, initScript: input.init_script, localStorage: input.local_storage, forbidText: input.forbid_text, dryRun: input.dry_run } as RecordRequest, jobId),
      );
      const asset = r.asset;
      if (!asset) return { text: `Dry run, nothing filmed. Screenshot of how the steps end: ${r.path}${r.blocked.length ? `\nBlocked requests: ${r.blocked.join(", ")}` : ""}${r.warnings.length ? `\nWarnings: ${r.warnings.join("; ")}` : ""}`, thumbnail: r.path };
      return edit(ctx, (tl) => ({
        timeline: addAsset(tl, asset),
        message: [
          `Recorded asset ${asset.id} "${asset.name}", ${(r.durationSecs ?? 0).toFixed(1)} s at ${r.capturedFps ?? "?"} fps (no clip yet; add it with add_clip or apply).`,
          r.events.length ? `Events: ${r.events.map((e) => `${e.t.toFixed(2)}s ${e.type}${e.label ? ` "${e.label}"` : ""}`).join("; ")}` : "",
          r.blocked.length ? `Blocked requests: ${r.blocked.join(", ")}` : "",
          r.warnings.length ? `Warnings: ${r.warnings.join("; ")}` : "",
        ].filter(Boolean).join("\n"),
      }));
    },
  },
  {
    name: "music",
    description: "Composes a music track for the video (never write your own synth) and puts it on an audio track from frame 0, with volume keyframes ducking under voice_ranges (the \"Voice\" tracks' clips when omitted). mood, duration_seconds (the composition's by default), bpm, cuts: seconds to hit on the beat. Returns its bar lines for placing cuts.",
    inputSchema: schema(
      {
        mood: { type: "string", enum: ["confident", "uplifting", "calm", "tense", "playful", "ambient"] },
        duration_seconds: { type: "number" },
        bpm: { type: "number" },
        cuts: { type: "array", items: { type: "number" }, description: "Seconds of the cuts, for it to land on." },
        voice_ranges: { type: "array", items: { type: "array", items: { type: "number" } }, description: "[[start, end]] in seconds where someone speaks." },
        seed: { type: "number" },
        name: { type: "string" },
        add_markers: { type: "boolean", description: "Also mark its bar lines on the timeline." },
      },
      ["mood"],
    ),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      await ensureRuntime(ctx.toolCallId);
      const durationSecs = typeof input.duration_seconds === "number" ? input.duration_seconds : comp.durationInFrames / comp.fps;
      // Without voice_ranges it ducks under the "Voice" tracks, as a mood dropped from the media bin does.
      const voiceRanges = Array.isArray(input.voice_ranges) ? (input.voice_ranges as [number, number][]) : voiceRangesOf(comp);
      const m = await withJob(ctx, (jobId) =>
        music(t.workspace, t.slug, { mood: input.mood as MusicMood, durationSecs, bpm: input.bpm as number | undefined, cuts: input.cuts as number[] | undefined, seed: input.seed as number | undefined, voiceRanges, name: input.name as string | undefined }, jobId),
      );
      return edit(ctx, (tl, c, target) => {
        const { clipId, ...r } = placeMusic(tl, c, m, target.playhead(), input.add_markers === true);
        return { ...r, select: [clipId], message: `Added music clip ${clipId} (asset ${m.asset.id}, ${m.bpm} bpm). Bar lines, the clean places to cut, in seconds: ${m.barTimes.slice(0, 80).map((v) => v.toFixed(2)).join(", ")}.${m.warnings.length ? ` Warnings: ${m.warnings.join("; ")}.` : ""}` };
      });
    },
  },
  {
    name: "sfx",
    description: "Makes sound effects and puts them on SFX audio tracks, many in one call, each with its hit exactly on its frame (a whoosh's peak, a riser's end). They are real recordings from the user's sound library, made once with their ElevenLabs key and reused by every project (synthesized when there is no key and no take yet). describe asks for a sound no kind covers, in English words; its kind still sets how loud it sits. They come leveled to sit under a voice; volume trims one. Beds (water, rain, wind, fire, crowd, birds, crickets, sea, leaves, suspense) are backgrounds: give them seconds. Repeats of a kind vary on their own.",
    inputSchema: schema(
      {
        sounds: {
          type: "array",
          items: {
            type: "object",
            properties: {
              kind: { type: "string", enum: [...SFX_KINDS] },
              frame: { type: "number", description: "Composition frame of the hit (0 to 3 frames before its word)." },
              at_seconds: { type: "number", description: "Instead of frame." },
              seconds: { type: "number", description: "Length, for those that can be longer or shorter." },
              pitch: { type: "number", description: "1 by default; 0.7 is bigger and lower, 1.4 smaller and higher." },
              volume: { type: "number", description: "0 to 2, 1 by default." },
              seed: { type: "number" },
              describe: { type: "string", description: "Only for a sound no kind covers: what it is, in English (\"a wooden ship's mast snapping in a storm\"). Recorded once and kept." },
            },
            required: ["kind"],
          },
        },
        replace: { type: "boolean", description: "First removes the effects this tool placed before, to lay them out again." },
      },
      ["sounds"],
    ),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const { cues, sounds } = readCues(input.sounds, compOf(t));
      await ensureRuntime(ctx.toolCallId);
      const made = await withJob(ctx, (jobId) => sfx(t.workspace, t.slug, sounds, jobId));
      return edit(ctx, (tl, c, target) => placeCues(tl, c, cues, made, input.replace === true, target.playhead()));
    },
  },
  {
    name: "sound_library",
    description: "The user's sound library, which sfx plays from: list what it has (and the kinds still missing), make the missing takes with the user's ElevenLabs key (kinds to limit it; more: one more take of each), remove takes by id when the user didn't like them. Making spends the user's ElevenLabs credits: only when they asked for it.",
    inputSchema: schema(
      {
        action: { type: "string", enum: ["list", "make", "remove"] },
        kinds: { type: "array", items: { type: "string", enum: [...SFX_KINDS] } },
        more: { type: "boolean" },
        ids: { type: "array", items: { type: "string" } },
      },
      ["action"],
    ),
    readOnly: false,
    run: async (input) => {
      const action = String(input.action ?? "list");
      const r =
        action === "make"
          ? await soundLibrary({ action, kinds: input.kinds as string[] | undefined, more: input.more === true })
          : action === "remove"
            ? await soundLibrary({ action, ids: (input.ids as string[] | undefined) ?? [] })
            : await soundLibrary({ action: "list" });
      if (action === "list") {
        const takes = r.takes ?? [];
        const lines = takes.map((t) => `${t.id} (${t.kind}${t.describe ? `: ${t.describe}` : ""}) ${t.file}`);
        return { text: [`${takes.length} takes in ${r.dir}:`, ...lines, `Missing: ${(r.missing ?? []).join(", ") || "none"}.`].join("\n") };
      }
      if (action === "remove") return { text: `Removed ${(r.removed ?? []).join(", ") || "nothing"}.` };
      return { text: `Made ${(r.made ?? []).length}: ${(r.made ?? []).join(", ") || "none"}.${r.failed?.length ? ` Failed: ${r.failed.join("; ")}.` : ""} In ${r.dir}.` };
    },
  },
  {
    name: "loudness",
    description: "Measures a finished render in out/ (LUFS and peak) and brings the whole mix to target_lufs, in place, without touching the picture: -14 for YouTube, Shorts and TikTok. Run it after render on what will be published.",
    inputSchema: schema(
      {
        path: { type: "string", description: "The render, as render returned it." },
        target_lufs: { type: "number", description: "-14 by default." },
        measure_only: { type: "boolean" },
      },
      ["path"],
    ),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      const r = await withJob(ctx, (jobId) => loudness(t.workspace, t.slug, { file: String(input.path ?? ""), targetLufs: input.target_lufs as number | undefined, measureOnly: input.measure_only === true }, jobId));
      const was = `${r.before.lufs} LUFS, peak ${r.before.peakDb} dB`;
      return { text: r.after ? `Leveled ${r.path}: was ${was}; now ${r.after.lufs} LUFS, peak ${r.after.peakDb} dB (${r.durationSecs} s).` : `${r.path}: ${was} (${r.durationSecs} s).` };
    },
  },
  {
    name: "console_logs",
    description: "Reads the player's and scenes' runtime errors, scene build errors and failed renders since the project opened. Check it after writing a scene or when a frame looks wrong. (A scene's console.log isn't forwarded.)",
    inputSchema: schema({ clear: { type: "boolean", description: "Empty the log after reading it." } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const entries = readVideoLog(t.workspace, t.slug, input.clear === true);
      if (!entries.length) return { text: t.kind === "live" ? "No errors logged." : "No errors logged. The project isn't in the live player, so only failed stills and renders show here: use screenshot with source \"render\" to check a scene." };
      return { text: clip(entries.map((e) => `${new Date(e.at).toISOString().slice(11, 19)} ${e.level} ${e.source}: ${e.message}`).join("\n")) };
    },
  },
  {
    name: "list_projects",
    description: "Lists the video projects of this folder (videos/), with their compositions.",
    inputSchema: schema({}),
    readOnly: true,
    run: async (_input, ctx) => {
      const list = await listProjects(workspaceFor(ctx));
      return { text: list.length ? list.map(describeProject).join("\n") : "No video projects yet: make one with create_project." };
    },
  },
  {
    name: "open_project",
    description:
      "Opens a project in this chat's Video view (the panel opens if it was closed) and makes it this chat's project for the other tools. In a chat that isn't on screen the view waits for the user, and edits go to the project out of sight. Returns its snapshot.",
    inputSchema: schema(
      {
        project: { type: "string", description: "The project's slug, from list_projects." },
        composition: { type: "string", description: "Composition id; the last one shown by default." },
        frame: { type: "number", description: "Frame to show." },
      },
      ["project"],
    ),
    readOnly: true,
    run: async (input, ctx) => {
      await ensureRuntime(ctx.toolCallId);
      const t = await openProjectFor(ctx, String(input.project ?? ""), {
        compositionId: typeof input.composition === "string" ? input.composition : undefined,
        frame: typeof input.frame === "number" ? input.frame : undefined,
      });
      noteSeen(ctx, t);
      return { text: afterOpen(t, "Opened") };
    },
  },
  {
    name: "create_project",
    description:
      "Creates a project and opens it: blank (name, format or width/height, fps, duration_seconds), from the user's files (from_media: videos, images, audio to edit; takes the first video's size, fps and length) or an existing Remotion project (project_path; its code stays untouched). The first call installs the shared runtime once (a few minutes).",
    inputSchema: schema({
      name: { type: "string", description: "The video's name; its folder slug comes from it. Required for a blank project." },
      from_media: { type: "array", items: { type: "string" }, description: "Files to edit, in order." },
      project_path: { type: "string", description: "Folder of a Remotion project to adopt." },
      format: { type: "string", enum: Object.keys(FORMAT_PRESETS), description: "Frame size (default landscape, 1920×1080)." },
      width: { type: "number" },
      height: { type: "number" },
      fps: { type: "number", description: "Default 30." },
      duration_seconds: { type: "number", description: "Default 10." },
    }),
    readOnly: false,
    run: async (input, ctx) => {
      const workspace = workspaceFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      let info: VideoProjectInfo;
      if (typeof input.project_path === "string") info = await adoptProject(workspace, absolute(ctx, workspace, input.project_path));
      else if (Array.isArray(input.from_media) && input.from_media.length) {
        info = await createFromMedia(workspace, input.from_media.map((p) => absolute(ctx, workspace, String(p))), typeof input.name === "string" ? input.name : undefined);
      } else {
        const name = typeof input.name === "string" ? input.name.trim() : "";
        if (!name) throw new VideoToolError("A new blank project needs a name (or pass from_media or project_path).");
        const size = FORMAT_PRESETS[(input.format as keyof typeof FORMAT_PRESETS) ?? "landscape"] ?? FORMAT_PRESETS.landscape;
        const fps = typeof input.fps === "number" ? input.fps : 30;
        const seconds = typeof input.duration_seconds === "number" ? input.duration_seconds : 10;
        info = await createProject(workspace, name, { width: Number(input.width) || size.width, height: Number(input.height) || size.height, fps, durationInFrames: Math.max(1, Math.round(seconds * fps)) });
      }
      const t = await openProjectFor(ctx, info.slug);
      noteSeen(ctx, t);
      return { text: afterOpen(t, "Created") };
    },
  },
  {
    name: "open_file",
    description: "Opens a file in the video editor: a project's timeline.json opens that project; a video, image or audio file becomes a new project made from it (as \"Edit in Video\" does).",
    inputSchema: schema({ path: { type: "string", description: "The file." } }, ["path"]),
    readOnly: false,
    run: async ({ path }, ctx) => {
      const workspace = workspaceFor(ctx);
      const file = absolute(ctx, workspace, String(path ?? ""));
      await ensureRuntime(ctx.toolCallId);
      const inProject = /[\\/]videos[\\/]([^\\/]+)[\\/]timeline\.json$/i.exec(file);
      const slug = inProject ? inProject[1] : (await createFromMedia(workspace, [file])).slug;
      const t = await openProjectFor(ctx, slug);
      noteSeen(ctx, t);
      return { text: afterOpen(t, inProject ? "Opened" : `Created from ${file}:`) };
    },
  },
  {
    name: "library",
    description:
      "Lists what the editor's media panel offers ready made, by id, with the tool that puts each in the video: sound effects (sfx) and music moods (music), camera moves (keyframe preset), transitions (set_transition), text templates (add_clip template), colour styles (effect style) and caption styles (captions style). Filter by section or a query (an id or a name in English or the user's language). play \"sfx:<kind>\" or \"music:<mood>\" plays it for the user in the editor, as hovering it does; \"stop\" stops it. Use these when they fit; nothing obliges you to.",
    inputSchema: schema({
      section: { type: "string", enum: [...LIBRARY_SECTIONS] },
      category: { type: "string", description: "Only this category of a section, by its id (as the listing shows it)." },
      query: { type: "string" },
      play: { type: "string", description: "\"sfx:thunder\", \"music:calm\" or \"stop\": for the user to hear; you don't hear it." },
    }),
    readOnly: true,
    run: async (input) => {
      if (typeof input.play === "string") return { text: await playLibrarySound(input.play) };
      return { text: await libraryListing(input, getLanguage()) };
    },
  },
  {
    name: "set_view",
    description: "Changes how the editor looks: the composition shown, the media and inspector panels and the media panel's tab, timeline zoom, snapping, track size, the player's zoom, safe areas and grid, and which clip row the inspector shows (the clip menu's Speed entry does the same). Never changes the video.",
    inputSchema: schema({
      composition: { type: "string", description: "Composition id to show." },
      media_panel: { type: "boolean" },
      inspector_panel: { type: "boolean" },
      inspector_section: { type: "string", enum: ["speed"], description: "Opens the inspector on a clip's speed row (its curve, if it has one)." },
      clip_id: { type: "string", description: "With inspector_section: which clip; the selected one by default." },
      timeline_zoom: { description: "Pixels per frame, or \"fit\"." },
      snapping: { type: "boolean" },
      track_size: { type: "string", enum: ["S", "M", "L"] },
      player_zoom: { description: "\"fit\", or 0.5, 1, 2." },
      safe_areas: { type: "boolean" },
      grid: { type: "boolean" },
      media_tab: { type: "string", enum: [...LIBRARY_TABS], description: "Opens this tab of the media panel." },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      if (typeof input.composition === "string") {
        edits.requireComp(t.timeline(), input.composition);
        t.setComposition(input.composition);
      }
      const shell = shellOf(t);
      const wantsEditor = ["media_panel", "inspector_panel", "inspector_section", "timeline_zoom", "snapping", "track_size", "player_zoom", "safe_areas", "grid", "media_tab"].some((k) => input[k] !== undefined);
      if (wantsEditor && !shell) throw new VideoToolError("The project isn't in the Video view right now, so there is no view to change. Call open_project to show it.");
      if (shell) {
        const panels = shell.panels();
        if (typeof input.media_panel === "boolean" && input.media_panel !== panels.bin) shell.togglePanel("bin");
        if (typeof input.inspector_panel === "boolean" && input.inspector_panel !== panels.inspector) shell.togglePanel("inspector");
        if (typeof input.media_tab === "string") {
          if (!(LIBRARY_TABS as readonly string[]).includes(input.media_tab)) throw new VideoToolError(`media_tab must be one of ${LIBRARY_TABS.join(", ")}.`);
          if (!shell.panels().bin) shell.togglePanel("bin");
          setLibraryTab(input.media_tab as LibraryTab);
        }
        if (input.inspector_section !== undefined) {
          const id = typeof input.clip_id === "string" ? input.clip_id : t.selection()[0];
          if (!id) throw new VideoToolError("There is no clip to show in the inspector: select one or pass clip_id.");
          const loc = ops.locateClip(compOf(t), id);
          if (!loc) throw new VideoToolError(`No clip with id "${id}".`);
          if (loc.clip.type !== "video") throw new VideoToolError(`Only video clips have a speed; "${id}" is ${loc.clip.type}.`);
          if (!shell.panels().inspector) shell.togglePanel("inspector");
          revealClipSection(id, "speed");
        }
        if (input.timeline_zoom === "fit") timelineActions.setZoom(fitZoom(compOf(t).durationInFrames, shell.timelineWidth() - HEADER_WIDTH));
        else if (typeof input.timeline_zoom === "number") timelineActions.setZoom(input.timeline_zoom);
        if (typeof input.snapping === "boolean") timelineActions.setSnapping(input.snapping);
        if (typeof input.track_size === "string") timelineActions.setTrackSize(input.track_size as TrackSize);
        const player = input.player_zoom !== undefined || input.safe_areas !== undefined || input.grid !== undefined ? playerOf(t).actions() : null;
        if (player) {
          if (input.player_zoom === "fit" || typeof input.player_zoom === "number") player.setZoom(input.player_zoom);
          if (typeof input.safe_areas === "boolean") player.setSafeAreas(input.safe_areas);
          if (typeof input.grid === "boolean") player.setGrid(input.grid);
        }
      }
      return { text: `View updated. Composition "${t.compositionId()}"${shell ? `, timeline zoom ${Math.round(getTimelineState().zoom * 100) / 100} px/frame` : ""}.` };
    },
  },
  {
    name: "transport",
    description: "Controls playback in the live player: play or pause, and its loop, rate, volume and mute. It needs the project in the view (open_project).",
    inputSchema: schema({
      action: { type: "string", enum: ["play", "pause", "toggle"] },
      loop: { type: "boolean" },
      rate: { type: "number", description: "0.25, 0.5, 1, 1.5, 2 or 4; negative plays backwards." },
      volume: { type: "number", description: "0 to 1." },
      muted: { type: "boolean" },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const player = playerOf(t);
      const a = player.actions();
      if (typeof input.loop === "boolean") a.setLoop(input.loop);
      if (typeof input.rate === "number") {
        if (!input.rate || Math.abs(input.rate) > 4) throw new VideoToolError(`rate must be between -4 and 4 and not 0, got ${input.rate}.`);
        a.setRate(input.rate);
      }
      if (typeof input.volume === "number") {
        if (input.volume < 0 || input.volume > 1) throw new VideoToolError(`volume must be between 0 and 1, got ${input.volume}.`);
        a.setVolume(input.volume);
      }
      if (typeof input.muted === "boolean") a.setMuted(input.muted);
      if (input.action === "play") a.play();
      else if (input.action === "pause") a.pause();
      else if (input.action === "toggle") a.toggle();
      await wait(80);
      const st = player.state();
      const span = getTimelineState();
      const loopSpan = span.inPoint !== null && span.outPoint !== null ? ` (In ${span.inPoint}–Out ${span.outPoint})` : "";
      return { text: `Player ${st.playing ? "playing" : "paused"} at ${atTime(getPlayhead(), compOf(t).fps)}; loop ${st.loop ? `on${loopSpan}` : "off"}, rate ${st.rate}, volume ${st.volume}${st.muted ? " muted" : ""}.` };
    },
  },
  {
    name: "compare",
    description: "Shows the selected clip (or clip_id) on the viewer with its effects on the right and without them on the left, cut by a curtain at `split` (0.25..0.75). Both sides show the same frame. It is the user's own before/after button; turn it off with on: false. Needs the Video view on screen.",
    inputSchema: schema({
      on: { type: "boolean", description: "Default true." },
      clip_id: { type: "string", description: "Default: the one clip selected on the timeline." },
      split: { type: "number", description: "Share of the picture showing the clip without effects, 0.25..0.75. Default 0.5." },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      if (input.on === false) {
        setCompare(null);
        return { text: "Comparison off." };
      }
      if (!shellOnScreen(t)) throw new VideoToolError("The Video view isn't on screen, so there's nothing to compare in: open_project shows it, and the user sees the comparison there.");
      const selected = t.selection();
      const chosen = typeof input.clip_id === "string" ? input.clip_id : selected.length === 1 ? selected[0] : null;
      if (!chosen) throw new VideoToolError(`Select one clip on the timeline first (${selected.length} selected), or pass clip_id.`);
      const clip = clipOf(comp, chosen);
      if (!clip) throw new VideoToolError(`No clip "${chosen}" in "${comp.id}".`);
      const effects = clip.effects?.length ?? 0;
      if (!effects) throw new VideoToolError(`Clip "${chosen}" has no effects: both sides of the curtain would look the same.`);
      setCompare({ clipId: chosen, split: typeof input.split === "number" ? input.split : (getCompare()?.split ?? DEFAULT_SPLIT) });
      const state = getCompare();
      return { text: `Comparing "${chosen}" with and without its ${effects} effect${effects === 1 ? "" : "s"} at ${atTime(t.playhead(), comp.fps)}; the curtain sits at ${Math.round((state?.split ?? DEFAULT_SPLIT) * 100)}% of the viewer.` };
    },
  },
  {
    name: "seek",
    description: "Moves the playhead to a frame or timecode, or by a number of frames (step, which also pauses). Out-of-range frames stop at the ends.",
    inputSchema: schema({
      frame: { type: "number" },
      timecode: { type: "string", description: "HH:MM:SS:FF, MM:SS:FF, SS:FF or 12.5s." },
      step: { type: "number", description: "Frames to move by, negative goes back." },
    }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      if (typeof input.step === "number") {
        if (t.kind === "live") {
          try {
            playerOf(t).actions().pause();
          } catch {
            // No player yet: moving the playhead is all there is to do.
          }
        }
        t.setPlayhead(t.playhead() + input.step);
      } else t.setPlayhead(frameArg(input, comp));
      return { text: `Playhead at ${atTime(t.playhead(), comp.fps)} of ${comp.durationInFrames} frames.` };
    },
  },
  {
    name: "set_in_out",
    description: "Sets or clears the in and out points (the range render's range \"inout\" and trim_to_in_out use). Frames, or null to clear.",
    inputSchema: schema({ in: { description: "In frame, or null." }, out: { description: "Out frame (exclusive), or null." } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = compOf(t);
      const cur = t.inOut();
      const pick = (v: unknown, keep: number | null, name: string) => {
        if (v === undefined) return keep;
        if (v === null) return null;
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > comp.durationInFrames) throw new VideoToolError(`${name} must be between 0 and ${comp.durationInFrames}, or null, got ${JSON.stringify(v)}.`);
        return Math.round(n);
      };
      const a = pick(input.in, cur.inPoint, "in");
      const b = pick(input.out, cur.outPoint, "out");
      if (a !== null && b !== null && a >= b) throw new VideoToolError(`in (${a}) must be before out (${b}).`);
      t.setInOut(a, b);
      return { text: `In ${a ?? "–"}, out ${b ?? "–"}.` };
    },
  },
  {
    name: "wait_for_frame",
    description: "While the player plays, waits until the playhead reaches a frame (or playback ends), to look at a moment in real time. It refuses when the player is paused before that frame.",
    inputSchema: schema({ frame: { type: "number" }, timeout_ms: { type: "number", description: "Default 30000, at most 120000." } }, ["frame"]),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const player = playerOf(t);
      const frame = Math.round(Number(input.frame));
      const fps = compOf(t).fps;
      if (getPlayhead() >= frame) return { text: `The playhead is already at ${atTime(getPlayhead(), fps)}.` };
      if (!player.state().playing) throw new VideoToolError(`The player is paused at frame ${getPlayhead()}, before frame ${frame}. Start it with transport {action: "play"}.`);
      const timeout = Math.min(120_000, Number(input.timeout_ms) || 30_000);
      const reached = await new Promise<string>((resolve) => {
        const finish = (text: string) => {
          clearTimeout(timer);
          clearInterval(poll);
          off();
          resolve(text);
        };
        const off = subscribePlayhead((f) => {
          if (f >= frame) finish(`Reached ${atTime(f, fps)}.`);
        });
        const timer = setTimeout(() => finish(`Timed out at ${atTime(getPlayhead(), fps)}, before frame ${frame}.`), timeout);
        const poll = setInterval(() => {
          if (!player.state().playing) finish(`Playback stopped at ${atTime(getPlayhead(), fps)}, before frame ${frame}.`);
        }, 200);
        ctx.signal?.addEventListener("abort", () => finish("Cancelled."), { once: true });
      });
      return { text: reached };
    },
  },
  {
    name: "add_clip",
    description:
      "Adds a clip. clip takes the fields of the video skill's schema; only type is required, and from defaults to the playhead, durationInFrames to the media's length or 3 s, style to a legible default. E.g. {type: \"text\", text: \"Hello\", from: 30}, {type: \"video\", assetId: \"a1\"}. Without track_id it goes on a track where it fits, or a new one; with it, an overlap is an error. template makes a ready animated title, the same as dropping it from the editor's Text tab: big-title, lower-third (a name and role), typewriter, word-by-word, quote, tag (a small label), big-number (a stat), call-to-action; pass clip {text} with it, and any other field you want to change (from, durationInFrames, style, transform, animation).",
    inputSchema: schema(
      {
        clip: { type: "object", description: "type: video, image, audio (assetId), text (text, style, animation), shape (shape, fill, width, height), captions; for a scene use add_scene." },
        template: { type: "string", enum: [...TEXT_TEMPLATES], description: "A ready text template; clip is then optional, {text} at least." },
        track_id: { type: "string" },
        new_track_name: { type: "string", description: "The name, if it gets a new track." },
      },
    ),
    readOnly: false,
    run: (input, ctx) =>
      edit(ctx, (tl, c, t) => {
        if (input.template === undefined) return edits.addClip(tl, c, input, t.playhead());
        if (!isTextTemplate(input.template)) throw new VideoToolError(`template must be one of ${TEXT_TEMPLATES.join(", ")}, got ${JSON.stringify(input.template)}.`);
        const given = input.clip && typeof input.clip === "object" ? (input.clip as Record<string, unknown>) : {};
        if (given.type !== undefined && given.type !== "text") throw new VideoToolError(`A template makes a text clip, not ${JSON.stringify(given.type)}.`);
        return edits.addClip(tl, c, { ...input, clip: templateClipInput(input.template, edits.requireComp(tl, c), given, t.playhead()) }, t.playhead());
      }),
  },
  {
    name: "update_clip",
    description:
      "Changes a clip's fields: text, style, transform, opacity, animation, volume, fit, kenBurns, fadeIn, name, from, durationInFrames, captions, highlightColor… style, transform and animation merge with what's there; null removes a field. Any of them can be { keyframes: [...] } where the schema allows.",
    inputSchema: schema({ clip_id: { type: "string" }, patch: { type: "object", description: "The fields to change." } }, ["clip_id", "patch"]),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c) => edits.updateClip(tl, c, input)),
  },
  {
    name: "move_clips",
    description: "Moves clips in time (frame: where the earliest one lands; or delta) and/or to another track (track_id). Refuses an overlap instead of shifting anything.",
    inputSchema: schema({ clip_ids: { type: "array", items: { type: "string" } }, frame: { type: "number" }, delta: { type: "number" }, track_id: { type: "string" } }, ["clip_ids"]),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c) => edits.moveClips(tl, c, input)),
  },
  {
    name: "trim_clip",
    description: "Moves one edge of a clip to a composition frame. Trimming the start keeps the content in place (media trim, keyframes and captions follow). The error tells the limits.",
    inputSchema: schema({ clip_id: { type: "string" }, edge: { type: "string", enum: ["start", "end"] }, frame: { type: "number" } }, ["clip_id", "edge", "frame"]),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c) => edits.trimClip(tl, c, input)),
  },
  {
    name: "split_clips",
    description: "Cuts clips in two at a frame (the playhead by default): the given ones, or everything under it on unlocked tracks. Returns the new clips' ids.",
    inputSchema: schema({ clip_ids: { type: "array", items: { type: "string" } }, frame: { type: "number" }, timecode: { type: "string" } }),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c, t) => edits.splitClips(tl, c, input, frameArg(input, edits.requireComp(tl, c), t.playhead()))),
  },
  {
    name: "duplicate_clips",
    description: "Copies clips to the first free place after them on their track.",
    inputSchema: schema({ clip_ids: { type: "array", items: { type: "string" } } }, ["clip_ids"]),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c) => edits.duplicateClips(tl, c, input)),
  },
  {
    name: "delete_clips",
    description: "Deletes clips. ripple: true also moves what follows left to close the gaps.",
    inputSchema: schema({ clip_ids: { type: "array", items: { type: "string" } }, ripple: { type: "boolean" } }, ["clip_ids"]),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c) => edits.deleteClips(tl, c, input)),
  },
  {
    name: "track",
    description: "Tracks. action add (kind: video, audio, text, overlay; name, index), remove, rename (name), move (index; 0 is the bottom layer), set (hidden, muted, locked, volume, height in px, or null for the S/M/L size; height is a view setting that only applies while the project is open in the editor).",
    inputSchema: schema(
      {
        action: { type: "string", enum: ["add", "remove", "rename", "move", "set"] },
        track_id: { type: "string" },
        kind: { type: "string", enum: ["video", "audio", "text", "overlay"] },
        name: { type: "string" },
        index: { type: "number" },
        hidden: { type: "boolean" },
        muted: { type: "boolean" },
        locked: { type: "boolean" },
        volume: { type: "number", description: "0 to 2." },
        height: { description: "Height in px in the timeline, or null for the S/M/L size; a view setting, applied only while the editor is open." },
      },
      ["action"],
    ),
    readOnly: false,
    run: (input, ctx) =>
      edit(ctx, (tl, c, t) => {
        const r = edits.editTrack(tl, c, input);
        if (input.height === undefined) return r;
        edits.requireTrack(edits.requireComp(tl, c), input.track_id);
        const height = input.height === null ? null : Number(input.height);
        if (height !== null && !Number.isFinite(height)) throw new VideoToolError(`height must be a number of pixels or null, got ${JSON.stringify(input.height)}.`);
        if (t.kind !== "live") {
          const why = "height is view state of the editor, not part of timeline.json: it only applies while the project is open there, so this track keeps the S/M/L size.";
          return { ...r, message: r.message.startsWith("Nothing to set") ? why : `${r.message}\n${why}` };
        }
        timelineActions.setTrackHeight(String(input.track_id), height);
        const px = getTimelineState().trackHeights[String(input.track_id)];
        const line = height === null ? "Track height back to the S/M/L size." : `Track height ${px ?? height}px.`;
        return { ...r, message: r.message.startsWith("Nothing to set") ? line : `${r.message}\n${line}` };
      }),
  },
  {
    name: "marker",
    description: "Markers. action add (frame, the playhead by default; label, color), update (marker_id; frame, label, color), remove (marker_id).",
    inputSchema: schema(
      { action: { type: "string", enum: ["add", "update", "remove"] }, marker_id: { type: "string" }, frame: { type: "number" }, label: { type: "string" }, color: { type: "string" } },
      ["action"],
    ),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c, t) => edits.editMarker(tl, c, input, t.playhead())),
  },
  {
    name: "comment",
    description:
      "The user's notes pinned to frames of the timeline (\"this cut feels slow\"), the ones snapshot lists. action add (frame, the playhead by default; note), update (comment; note, frame or both), resolve (comment: its id or #number; what_changed: what you did), reopen (comment), remove (comment). Resolve one after making the change it asks for, so the note and the edit agree.",
    inputSchema: schema(
      {
        action: { type: "string", enum: ["add", "update", "resolve", "reopen", "remove"] },
        comment: { type: "string", description: "Its id or #number, as snapshot lists it." },
        frame: { type: "number" },
        note: { type: "string" },
        what_changed: { type: "string", description: "resolve only: the edit that answers the note, for the user to read." },
      },
      ["action"],
    ),
    readOnly: false,
    run: (input, ctx) =>
      edit(ctx, (tl, c, t) => {
        const before = edits.requireComp(tl, c);
        if (input.action === "add") {
          const note = String(input.note ?? "").trim();
          if (!note) throw new VideoToolError("note is empty: write what there is to look at.");
          const r = addCommentTo(tl, c, { frame: typeof input.frame === "number" ? input.frame : t.playhead(), note, author: "agent" });
          return { timeline: r.timeline, message: `Added comment #${r.comment?.number} at frame ${r.comment?.frame}.` };
        }
        if (input.action === "update") return updateComment(tl, c, input);
        const ref = String(input.comment ?? "").trim();
        if (!ref) throw new VideoToolError("comment is required: its id or #number, as snapshot lists it.");
        const target = findComment(before, ref);
        if (!target) {
          const open = openComments(before).map((x) => `#${x.number} "${x.note}"`).join("; ");
          throw new VideoToolError(`There is no comment "${ref}". Open ones: ${open || "none"}.`);
        }
        if (input.action === "resolve") {
          const what = typeof input.what_changed === "string" ? input.what_changed.trim() : "";
          const timeline = resolveCommentIn(tl, c, target.id, "agent", what || undefined);
          return { timeline, message: `Resolved comment #${target.number} ("${target.note}")${what ? `, saying what changed: "${what}"` : ""}.` };
        }
        if (input.action === "reopen") return { timeline: reopenCommentIn(tl, c, target.id), message: `Reopened comment #${target.number}.` };
        return { timeline: removeCommentIn(tl, c, target.id), message: `Removed comment #${target.number}.` };
      }),
  },
  {
    name: "keyframe",
    description:
      "Keyframes of a clip, with frames RELATIVE to its start. action add (path: transform.x, transform.y, transform.scale, transform.rotation, opacity, volume, effects.0.amount; frame, the playhead by default; value, the current one by default; easing), move (frame, to_frame), remove (frame), preset (a ready camera move on a video, image, text or shape clip, the same as the editor's Motion tab; library lists the 26 by category; amount scales it, 1 by default; frame is where a punch-zoom lands or a shake starts, 0 by default; seconds is how long a shake lasts, 2 by default; point {x, y} is what zoom-point zooms to, in composition px; it replaces the keyframes of the transform values it moves, and the opacity for zoom-exit).",
    inputSchema: schema(
      {
        action: { type: "string", enum: ["add", "move", "remove", "preset"] },
        clip_id: { type: "string" },
        path: { type: "string" },
        preset: { type: "string", enum: [...MOTION_PRESETS] },
        amount: { type: "number", description: "preset only: 0.5 subtler, 2 stronger; at most 3." },
        seconds: { type: "number", description: "shake only: how long it lasts, 2 by default, at most 10." },
        point: { type: "object", description: "zoom-point only: {x, y} in composition px, its centre by default." },
        frame: { type: "number" },
        to_frame: { type: "number" },
        value: { type: "number" },
        easing: { type: "string", enum: ["linear", "ease-in", "ease-out", "ease-in-out", "spring"] },
      },
      ["action", "clip_id"],
    ),
    readOnly: false,
    run: (input, ctx) =>
      edit(ctx, (tl, c, t) => (input.action === "preset" ? applyMotionPreset(tl, c, input) : edits.editKeyframe(tl, c, input, t.playhead()))),
  },
  {
    name: "set_transition",
    description:
      "Sets the transition into a clip, or removes it (none). preset is a card of the editor's Transitions tab, the same as dropping it there (library lists them by category); or give kind, and direction for slide, wipe, flip, whip, bounce and circle. It blends with the previous clip when that ends right where this one starts.",
    inputSchema: schema(
      {
        clip_id: { type: "string" },
        preset: { type: "string", enum: [...TRANSITION_PRESET_IDS], description: "A Transitions tab card: its kind and direction." },
        kind: { type: "string", enum: [...TRANSITION_KINDS] },
        durationInFrames: { type: "number", description: "Half a second by default." },
        direction: { type: "string", enum: ["from-left", "from-right", "from-top", "from-bottom"] },
      },
      ["clip_id"],
    ),
    readOnly: false,
    run: (input, ctx) =>
      edit(ctx, (tl, c) => {
        if (input.preset === undefined) return edits.setTransition(tl, c, input);
        const preset = transitionPreset(input.preset);
        if (!preset) throw new VideoToolError(`preset must be one of ${TRANSITION_PRESET_IDS.join(", ")}, got ${JSON.stringify(input.preset)}.`);
        return edits.setTransition(tl, c, { ...input, ...presetTransition(preset) });
      }),
  },
  {
    name: "effect",
    description: "A clip's effects. action add (effect), update (index, effect), remove (index), style (a ready colour look on a video or image clip, the same as the editor's Color tab: original removes it, vivid, warm, cinematic, faded, black-white, noir, vintage, cold, teal-orange, sunset, night; it replaces only the colour effects, tints included). effect: {kind: blur|brightness|contrast|saturate|grayscale|sepia|invert, amount}, {kind: hue-rotate, degrees}, {kind: drop-shadow, x, y, blur, color}, {kind: chroma-key, color, tolerance}, {kind: vignette, amount}, {kind: tint, color, amount 0..1, blend: color|soft-light|overlay|multiply|screen|lighten|darken} (a colour mixed into the picture, soft-light by default).",
    inputSchema: schema(
      { action: { type: "string", enum: ["add", "update", "remove", "style"] }, clip_id: { type: "string" }, index: { type: "number" }, effect: { type: "object" }, style: { type: "string", enum: [...COLOR_STYLES] } },
      ["action", "clip_id"],
    ),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c) => (input.action === "style" ? applyColorStyle(tl, c, input) : edits.editEffect(tl, c, input))),
  },
  {
    name: "update_composition",
    description: "Changes the composition's settings: name, width, height, fps, durationInFrames, background.",
    inputSchema: schema({ name: { type: "string" }, width: { type: "number" }, height: { type: "number" }, fps: { type: "number" }, durationInFrames: { type: "number" }, background: { type: "string" } }),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c) => edits.updateComposition(tl, c, input)),
  },
  {
    name: "select",
    description: "Selects clips in the timeline, for the user to see (or none, with an empty list).",
    inputSchema: schema({ clip_ids: { type: "array", items: { type: "string" } } }, ["clip_ids"]),
    readOnly: true,
    run: async ({ clip_ids }, ctx) => {
      const t = await targetFor(ctx);
      const ids = Array.isArray(clip_ids) ? clip_ids.map(String) : [];
      const comp = compOf(t);
      for (const id of ids) edits.requireClip(comp, id);
      t.select(ids);
      return { text: ids.length ? `Selected ${ids.join(", ")}.` : "Selection cleared." };
    },
  },
  {
    name: "undo",
    description: "Undoes the latest step of the editor's history (the same one the user's Ctrl+Z walks, so it may be an edit of theirs: snapshot if unsure). A batch is one step.",
    inputSchema: schema({ steps: { type: "number", description: "How many; default 1." } }),
    readOnly: false,
    run: (input, ctx) => historyStep("undo", input, ctx),
  },
  {
    name: "redo",
    description: "Redoes what undo took back.",
    inputSchema: schema({ steps: { type: "number" } }),
    readOnly: false,
    run: (input, ctx) => historyStep("redo", input, ctx),
  },
  {
    name: "import_media",
    description: "Copies files (video, image, audio, font) into the project's media/, probes their length, size and fps, and adds them to the assets. Returns their ids for add_clip.",
    inputSchema: schema({ paths: { type: "array", items: { type: "string" }, description: "Files to import." } }, ["paths"]),
    readOnly: false,
    run: async ({ paths }, ctx) => {
      const list = Array.isArray(paths) ? paths.map(String) : [];
      if (!list.length) throw new VideoToolError("Pass the files in paths.");
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      const assets = await importMedia(t.workspace, t.slug, list.map((p) => absolute(ctx, t.workspace, p)));
      return edit(ctx, (tl) => {
        const known = new Set(tl.assets.map((a) => a.id));
        const added = assets.filter((a) => !known.has(a.id));
        return {
          timeline: added.length ? { ...tl, assets: [...tl.assets, ...added] } : tl,
          message: `Imported (no clips yet; add them with add_clip):\n${assets.map((a) => `${a.id} ${a.kind} "${a.name}"${a.durationInFrames ? ` ${a.durationInFrames}f@${a.fps}` : ""}${a.width ? ` ${a.width}×${a.height}` : ""}`).join("\n")}`,
        };
      });
    },
  },
  {
    name: "add_scene",
    description:
      "Adds a custom React scene: writes scenes/<file> when code is given (see the video skill's Remotion rules) and puts a scene clip on the timeline. The code is compiled with the player's own build first: if it has errors, nothing is written or added and you get them as file:line:column to fix. The player rebuilds by itself: look with screenshot, and read build errors with console_logs. Without code, it uses a file already in scenes/ (TitleCard.tsx, LowerThird.tsx, LogoReveal.tsx come with new projects).",
    inputSchema: schema(
      {
        file: { type: "string", description: "File name in scenes/, like \"StatCounter.tsx\"." },
        export_name: { type: "string", description: "The named export; the file's name by default." },
        code: { type: "string", description: "The file's whole source. It replaces what the file has." },
        props: { type: "object" },
        from: { type: "number", description: "The playhead by default." },
        durationInFrames: { type: "number", description: "3 s by default." },
        track_id: { type: "string" },
        name: { type: "string" },
      },
      ["file"],
    ),
    readOnly: false,
    run: async (input, ctx) => {
      const file = sceneFileName(input.file);
      const exportName = typeof input.export_name === "string" && input.export_name ? input.export_name : file.replace(/\.[^.]+$/, "");
      const t = await targetFor(ctx);
      if (typeof input.code === "string") {
        const checked = await checkSceneCode(t, file, input.code, ctx.toolCallId);
        if (!checked.ok) {
          throw new VideoToolError(`The scene wasn't written: scenes/${file} doesn't compile.\n${sceneCheckLines(checked)}\nFix these and call add_scene again; the file and the timeline are unchanged.`);
        }
        const project = (await listProjects(t.workspace)).find((p) => p.slug === t.slug);
        const path = `${(project?.path ?? `${t.workspace}/videos/${t.slug}`).replace(/\\/g, "/")}/scenes/${file}`;
        await ctx.trackEdit?.(path);
        await invoke<string>("agent_write_file", { path, content: input.code, scope: null, allowConfig: false, expectedMtime: null });
      }
      const raw: Partial<SceneClip> & { type: "scene" } = { type: "scene", file, exportName, props: (input.props as Record<string, unknown> | undefined) ?? {}, name: typeof input.name === "string" ? input.name : undefined };
      if (input.from !== undefined) raw.from = Number(input.from);
      if (input.durationInFrames !== undefined) raw.durationInFrames = Number(input.durationInFrames);
      return edit(ctx, (tl, c, target) => edits.addClip(tl, c, { clip: raw, track_id: input.track_id }, target.playhead()));
    },
  },
  {
    name: "check_scene",
    description:
      "Compiles one scene with the player's own build (the same esbuild, imports and plugins) without changing anything, and returns the errors the player would hit as file:line:column. Use it after editing a scene with the file tools, or to check one already in scenes/. With code it checks that source; without it, the file.",
    inputSchema: schema(
      {
        file: { type: "string", description: "File name in scenes/, like \"StatCounter.tsx\"." },
        code: { type: "string", description: "Source to check instead of the file's." },
      },
      ["file"],
    ),
    readOnly: true,
    run: async ({ file, code }, ctx) => {
      const t = await targetFor(ctx);
      const name = sceneFileName(file);
      const r = await checkSceneCode(t, name, typeof code === "string" ? code : undefined, ctx.toolCallId);
      return { text: r.ok ? `scenes/${name} compiles cleanly.` : `scenes/${name} does not compile:\n${sceneCheckLines(r)}` };
    },
  },
  {
    name: "detach_audio",
    description: "Moves a video clip's sound to an audio clip in sync with it, and silences the video clip.",
    inputSchema: schema({ clip_id: { type: "string" }, new_track_name: { type: "string" } }, ["clip_id"]),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c) => edits.detachAudio(tl, c, input)),
  },
  {
    name: "freeze_frame",
    description: "Holds one frame of a video clip (the playhead's by default): the clip is cut there, an image of that frame fills hold_frames (2 s by default), and later clips move right.",
    inputSchema: schema({ clip_id: { type: "string" }, frame: { type: "number" }, timecode: { type: "string" }, hold_frames: { type: "number" } }, ["clip_id"]),
    readOnly: false,
    run: freezeFrame,
  },
  {
    name: "set_speed",
    description:
      "Changes a video clip's speed. rate is one fixed speed (0.25 to 4) and the clip's length follows, with later clips on its track moving with it. curve is a speed that changes inside the clip, as [[frame, speed], …] (frames of the clip, 0.25 to 4): the clip keeps its length and plays more or less source, like the editor's speed curve; it needs as many source frames as it consumes, so a clip already near the end of its asset can't slow down further. clear: true removes the curve and brings back the fixed speed.",
    inputSchema: schema(
      {
        clip_id: { type: "string" },
        rate: { type: "number" },
        curve: { type: "array", items: { type: "array", items: { type: "number" } }, description: "[[frame, speed], …], at least two pairs; speed 0.25 to 4." },
        clear: { type: "boolean", description: "Remove the curve." },
      },
      ["clip_id"],
    ),
    readOnly: false,
    run: (input, ctx) => edit(ctx, (tl, c) => edits.setSpeed(tl, c, input)),
  },
  {
    name: "trim_to_in_out",
    description: "Trims the given clips to the in/out range, or, with none given, the whole composition to it (everything is cut and moved to start at 0).",
    inputSchema: schema({ clip_ids: { type: "array", items: { type: "string" } } }),
    readOnly: false,
    run: (input, ctx) =>
      edit(ctx, (tl, c, t) => {
        const comp = edits.requireComp(tl, c);
        const { inPoint, outPoint } = t.inOut();
        if (inPoint === null && outPoint === null) throw new VideoToolError("There is no in/out range: set it with set_in_out first.");
        const a = inPoint ?? 0;
        const b = outPoint ?? comp.durationInFrames;
        const ids = Array.isArray(input.clip_ids) ? input.clip_ids.map(String) : [];
        for (const id of ids) edits.requireClip(comp, id);
        if (ids.length) return { timeline: ops.trimClipsToRange(tl, c, ids, a, b), clipIds: ids, message: `Trimmed ${ids.join(", ")} to frames ${a}–${b}.` };
        const result: EditResult = { timeline: ops.trimCompositionToRange(tl, c, a, b), message: `Trimmed "${c}" to frames ${a}–${b}, which now start at 0.` };
        t.setInOut(null, null);
        t.setPlayhead(t.playhead() - a);
        return result;
      }),
  },
  {
    name: "remove_silences",
    description:
      "Cuts the silent pauses of a video or audio clip out of EVERY unlocked track, closing the gaps, so captions and music stay in sync (the editor's Remove silences button makes the same cut). preview: true says which frames it would cut and changes nothing, for the user to approve first. Lower padding_ms for a tighter jump cut, raise threshold_db for a noisy room.",
    inputSchema: schema({
      clip_id: { type: "string", description: "Needed when there is more than one video or audio clip." },
      threshold_db: { type: "number", description: "Default -40." },
      min_silence_ms: { type: "number", description: "Shortest pause to cut, default 600." },
      padding_ms: { type: "number", description: "Silence kept each side, default 150." },
      preview: { type: "boolean", description: "Only say what would be cut, and where; change nothing." },
    }),
    readOnly: false,
    run: removeSilences,
  },
  {
    name: "reframe",
    description:
      "Turns the composition into 1080×1920 (a vertical short) and keeps the chosen video clips' face (or subject, or center) in frame with x/y keyframes: the editor's Reframe to 9:16 dialog makes the same plan. preview: true says which keyframes it would add and changes nothing, for the user to approve first. follow: face (a face per shot), subject (movement, when there are no faces) or center. Without a face it falls back to the subject, then the center, and says so.",
    inputSchema: schema({
      clip_ids: { type: "array", items: { type: "string" }, description: "Video clips to follow. The selected ones, or the first video clip." },
      follow: { type: "string", enum: ["face", "subject", "center"], description: "Default face." },
      smoothing_ms: { type: "number", description: "How calm the move is, default 500." },
      zoom: { type: "number", description: "100–140 % on top of the cover crop, default 110." },
      preview: { type: "boolean", description: "Only say what it would do; change nothing." },
    }),
    readOnly: false,
    run: reframeVertical,
  },
  {
    name: "cut_by_transcript",
    description:
      "Cuts spoken words out of EVERY unlocked track by the captions' word times (run captions first), the same cut as selecting them in the editor's Transcript tab and pressing Delete. words: [first, last] index ranges from transcript, exact; phrases: cut wherever they are said; remove_fillers: um, eh… Pass a whole sentence's words as one phrase to remove it.",
    inputSchema: schema({
      words: { type: "array", items: { type: "array", items: { type: "integer" } }, description: "Inclusive [first, last] word indexes from transcript, like [[12, 15]]." },
      phrases: { type: "array", items: { type: "string" } },
      remove_fillers: { type: "boolean" },
      captions_clip_id: { type: "string" },
      first_only: { type: "boolean" },
      padding_ms: { type: "number", description: "Default 40." },
    }),
    readOnly: false,
    run: cutByTranscript,
  },
  {
    name: "captions",
    description:
      "Transcribes a video or audio clip's speech and adds a captions clip over it. style: a ready-made look from the editor's Subtitles tab (library {section: \"captions\"} lists them with what each fits); it sets the fonts, colours and mode, so mode is then ignored. Without style: mode word-highlight (default), karaoke or line; language: a code like \"es\", detected by default. Returns the transcript. Any field, including animation and uppercase, changes later with update_clip {patch}.",
    inputSchema: schema(
      { clip_id: { type: "string" }, language: { type: "string" }, mode: { type: "string", enum: ["word-highlight", "karaoke", "line"] }, style: { type: "string", enum: [...CAPTION_STYLE_IDS] } },
      ["clip_id"],
    ),
    readOnly: false,
    run: addCaptions,
  },
  {
    name: "render",
    description:
      "Renders the composition to a file in out/, through the editor's queue, with the render dialog's options, and waits for it (wait: false returns at once; follow it with render_status). Only when the user wants the file: screenshots check frames for free.",
    inputSchema: schema({
      composition: { type: "string", description: "The one shown by default." },
      format: { type: "string", enum: ["h264", "h265", "webm", "prores", "gif"], description: "h264 (.mp4) by default." },
      quality: { type: "string", enum: ["high", "medium", "low"] },
      crf: { type: "number", description: "Exact quality for h264/h265/webm, over quality." },
      scale: { type: "number", description: "Resolution multiplier, 0.5 for a quick draft." },
      range: { type: "string", enum: ["all", "inout", "markers"] },
      frame_range: { type: "array", items: { type: "number" }, description: "[first, last] frame, inclusive." },
      include_audio: { type: "boolean" },
      normalize_lufs: { type: "boolean", description: "Bring the finished mix to -14 LUFS after the render, the level video platforms use; the answer says what was measured before and after. Works for out/ and drafts/." },
      gif_fps: { type: "number" },
      output_name: { type: "string", description: "File name in out/, without extension. A draft or a test starts with \"drafts/\" (drafts/draft-1): it goes to the project's drafts/ folder, which is emptied when the video goes to YouTube. out/ is for finished files." },
      wait: { type: "boolean" },
    }),
    readOnly: false,
    run: startRenderTool,
  },
  {
    name: "render_status",
    description: "The renders of this project: stage, progress and output file. cancel: a render's id stops it.",
    inputSchema: schema({ cancel: { type: "string", description: "The id of a render to cancel." } }),
    readOnly: true,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const mine = getRenderJobs().filter((j) => j.slug === t.slug && j.workspace === t.workspace);
      if (typeof input.cancel === "string") {
        if (!mine.some((j) => j.id === input.cancel)) throw new VideoToolError(`No render "${input.cancel}". Renders: ${mine.map((j) => j.id).join(", ") || "none"}.`);
        await cancelRender(input.cancel);
      }
      const now = getRenderJobs().filter((j) => j.slug === t.slug && j.workspace === t.workspace);
      return { text: now.length ? now.map(renderLine).join("\n") : "No renders in this run of the app." };
    },
  },
  {
    name: "still",
    description: "Saves one frame as out/<output_name>.png, and shows it to you. A picture to compare or decide (an opening, a test) goes to drafts/: output_name \"drafts/<name>\".",
    inputSchema: schema({ frame: { type: "number" }, timecode: { type: "string" }, composition: { type: "string" }, output_name: { type: "string" } }, ["output_name"]),
    readOnly: false,
    run: async (input, ctx) => {
      const t = await targetFor(ctx);
      const comp = input.composition !== undefined ? edits.requireComp(t.timeline(), String(input.composition)) : compOf(t);
      const frame = inComposition(frameArg(input, comp, t.playhead()), comp);
      await ensureRuntime(ctx.toolCallId);
      await t.flush();
      const path = await still(t.workspace, t.slug, comp.id, frame, String(input.output_name));
      const img = await invoke<{ base64: string; mediaType: string }>("agent_read_image", { path, scope: null }).catch(() => null);
      return { text: `Saved frame ${frame} of "${comp.id}": ${path}`, thumbnail: path, ...(img ? { image: { data: img.base64, mediaType: img.mediaType } } : {}) };
    },
  },
  {
    name: "export_standalone",
    description: "Copies the project and the engine into a folder (new or empty), so it runs outside Nyxs with npm install && npx remotion studio.",
    inputSchema: schema({ dest: { type: "string", description: "The folder." } }, ["dest"]),
    readOnly: false,
    run: async ({ dest }, ctx) => {
      const t = await targetFor(ctx);
      await t.flush();
      const out = await exportStandalone(t.workspace, t.slug, absolute(ctx, t.workspace, String(dest ?? "")));
      return { text: `Exported to ${out}.` };
    },
  },
  {
    name: "editor",
    description:
      "The editor's own controls, by id: the same calls its buttons, menus and keys make. action list (every command, its arguments and what it does; group narrows it) or run (command + input, or commands [...] as ONE undo step). Use it for what the other tools don't cover: copy/cut/paste, moving an effect up or down the clip's list, selecting a track or marker or every clip, the editor's layout and panel sizes, the player's fullscreen, the render queue's files, and the project's own actions (list, rename, duplicate, reveal, convert, install, delete — delete asks the user in the editor's own dialog and does nothing unless they accept). Project commands take project (a slug or name) and act on the open one when it is left out. Clips, tracks, markers and comments take the ids snapshot shows; the layout and player ones need the project open in the Video view.",
    inputSchema: schema(
      {
        action: { type: "string", enum: ["list", "run"] },
        group: { type: "string", description: "list only: history, selection, timeline, clip, effect, track, marker, comment, view, layout, player, project or render." },
        command: { type: "string", description: "run only: a command id, like clip.paste." },
        input: { type: "object", description: "run only: that command's fields, as list shows them." },
        commands: {
          type: "array",
          description: "run only: several commands as ONE undo step; it stops at the first that fails.",
          items: { type: "object", properties: { command: { type: "string" }, input: { type: "object" } }, required: ["command"], additionalProperties: false },
        },
      },
      ["action"],
    ),
    readOnly: false,
    run: runEditorTool,
  },
  {
    name: "batch",
    description:
      `Runs several video tools in a row in one call (at most ${MAX_BATCH}), as ONE undo step: the way to build a scene or make a series of cuts. It stops at the first that fails and says which; what ran before it stays, and one undo takes it all back. Returns what each said.`,
    inputSchema: schema(
      {
        actions: {
          type: "array",
          items: {
            type: "object",
            properties: { tool: { type: "string", description: "A video tool: add_clip, update_clip, seek, screenshot…" }, input: { type: "object", description: "That tool's input." } },
            required: ["tool"],
            additionalProperties: false,
          },
        },
      },
      ["actions"],
    ),
    readOnly: false,
    run: ({ actions }, ctx) => runBatch(Array.isArray(actions) ? actions : [], ctx),
  },
  ...voiceTools({ targetFor, compOf, ensureRuntime, withJob, edit }),
  ...rememberingPublishTools(PUBLISH_TOOLS),
  ...CHANNEL_TOOLS,
  ...ASSET_TOOLS,
];

/** What the frames loaded from the asset library, and what it still has to look at before a render. */
function assetsText(assets: { id: string; status?: string; missing?: boolean }[] | undefined): string {
  if (!assets?.length) return "";
  const pending = assets.filter((a) => a.status === "pending").map((a) => a.id);
  const missing = assets.filter((a) => a.missing).map((a) => a.id);
  return [
    `\nAsset library: ${assets.map((a) => a.id).join(", ")}.`,
    pending.length ? `PENDING review (look at their textures and logos, then asset_library review before the render): ${pending.join(", ")}.` : "",
    missing.length ? `NOT in the library (the render can't credit them): ${missing.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function historyStep(which: "undo" | "redo", input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const steps = Math.max(1, Math.min(50, Math.round(Number(input.steps) || 1)));
  let done = 0;
  const text = await runEdit(ctx, async (tl, _c, t) => {
    for (; done < steps; done++) {
      if (!(which === "undo" ? await t.undo() : await t.redo())) break;
    }
    const comp = ops.getComposition(t.timeline(), t.compositionId());
    const count = comp ? comp.tracks.reduce((n, tr) => n + tr.clips.length, 0) : 0;
    return { timeline: tl, message: done ? `${which === "undo" ? "Undid" : "Redid"} ${done} step${done === 1 ? "" : "s"}; the composition has ${count} clips now.` : `There is nothing to ${which}.` };
  });
  return { text };
}

let editorSeq = 0;

/** What the command layer borrows from here: the project's target and the same history tools. */
const editorHost: VideoCommandHost = {
  target: (ctx) => targetFor(ctx),
  runTool: async (name, args, c) => {
    const def = VIDEO_TOOLS.find((d) => d.name === name);
    if (!def) throw new VideoToolError(`There is no video tool "${name}".`);
    return (await def.run(args, c)).text;
  },
};

async function runEditorTool(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  if (input.action === "list") return { text: clip(editorCommandsText(typeof input.group === "string" ? input.group : undefined)) };
  if (Array.isArray(input.commands)) {
    const list = input.commands.map((step) => (step ?? {}) as { command?: unknown; input?: unknown });
    if (!list.length) throw new VideoToolError("Pass the commands to run: [{command, input}].");
    if (list.length > MAX_BATCH) throw new VideoToolError(`One editor call runs at most ${MAX_BATCH} commands.`);
    const txn = `agent-editor-${++editorSeq}-${newId("t")}`;
    const parts: string[] = [];
    for (let i = 0; i < list.length; i++) {
      const name = String(list[i].command ?? "");
      const left = list.length - i - 1;
      const rest = left ? ` The other ${left} command${left === 1 ? " wasn't" : "s weren't"} run. What ran before stays; one undo takes it all back.` : "";
      try {
        const out = await runVideoCommand({ ...ctx, txn }, name, (list[i].input ?? {}) as Json, editorHost);
        parts.push(`${i + 1}. ${name}: ${out.text}`);
      } catch (e) {
        throw new VideoToolError([...parts, `${i + 1}. ${name} failed: ${errText(e)}${rest}`].join("\n\n"), { cause: e });
      }
    }
    return { text: clip(parts.join("\n\n")) };
  }
  const name = String(input.command ?? "").trim();
  if (!name) throw new VideoToolError('Pass command, or commands for several, after action "run". editor {action: "list"} has every id.');
  return { text: clip((await runVideoCommand(ctx, name, (input.input ?? {}) as Json, editorHost)).text) };
}

let batchSeq = 0;

async function runBatch(actions: unknown[], ctx: VideoCallContext): Promise<VideoToolResult> {
  if (!actions.length) throw new VideoToolError("Pass the actions to run: [{tool, input}].");
  if (actions.length > MAX_BATCH) throw new VideoToolError(`A batch runs at most ${MAX_BATCH} actions.`);
  const txn = `agent-batch-${++batchSeq}-${newId("t")}`;
  const parts: string[] = [];
  let image: VideoToolResult["image"];
  let thumbnail: string | undefined;
  for (let i = 0; i < actions.length; i++) {
    const step = (actions[i] ?? {}) as { tool?: unknown; input?: unknown };
    const def = videoToolFor(String(step.tool ?? "")) ?? VIDEO_TOOLS.find((d) => d.name === step.tool);
    const left = actions.length - i - 1;
    const rest = left ? ` The other ${left} action${left === 1 ? " wasn't" : "s weren't"} run. What ran before stays; one undo takes it all back.` : "";
    if (!def || def.name === "batch") throw new VideoToolError([...parts, `${i + 1}. ${String(step.tool)}: there is no such video tool.${rest}`].join("\n\n"));
    try {
      const out = await def.run((step.input ?? {}) as Json, { ...ctx, txn });
      parts.push(`${i + 1}. ${def.name}: ${out.text}`);
      if (out.image) image = out.image;
      if (out.thumbnail) thumbnail = out.thumbnail;
    } catch (e) {
      throw new VideoToolError([...parts, `${i + 1}. ${def.name} failed: ${errText(e)}${rest}`].join("\n\n"), { cause: e });
    }
  }
  return { text: clip(parts.join("\n\n")), image, thumbnail };
}

/** Name of a video tool for the built-in models: "add_clip" → "VideoAddClip". */
export function builtinVideoToolName(name: string): string {
  return "Video" + name.split("_").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
}

const BY_NAME = new Map<string, VideoToolDef>();
for (const def of VIDEO_TOOLS) {
  BY_NAME.set(builtinVideoToolName(def.name), def);
  BY_NAME.set(`mcp__${VIDEO_MCP_SERVER}__${def.name}`, def);
}

/** The video tool behind a tool name, as either kind of agent calls it. */
export function videoToolFor(toolName: string): VideoToolDef | undefined {
  return BY_NAME.get(toolName);
}

/** A call that only reads: a tool marked so, or a batch of only such tools. */
export function videoCallReadOnly(def: VideoToolDef, input: unknown): boolean {
  if (def.name === "editor") {
    const i = (input ?? {}) as { action?: unknown; command?: unknown; commands?: unknown };
    if (i.action === "list") return true;
    const steps = Array.isArray(i.commands) ? i.commands : typeof i.command === "string" ? [{ command: i.command }] : [];
    return steps.length > 0 && steps.every((step) => {
      const found = editorCommand(String((step as { command?: unknown } | null)?.command ?? ""));
      return !!found && found.readOnly;
    });
  }
  if (def.name !== "batch") return def.readOnly;
  const actions = (input as { actions?: unknown } | null)?.actions;
  return Array.isArray(actions) && actions.length > 0 && actions.every((a) => {
    const name = String((a as { tool?: unknown } | null)?.tool ?? "");
    const step = videoToolFor(name) ?? VIDEO_TOOLS.find((d) => d.name === name);
    return !!step && step.name !== "batch" && step.readOnly;
  });
}

/** The built-in names plan mode blocks: everything that changes the project. */
export function videoEditToolNames(): string[] {
  return VIDEO_TOOLS.filter((d) => !d.readOnly).map((d) => builtinVideoToolName(d.name));
}

/** What the chat shows for a video tool call: "add_clip · text". */
export function describeVideoCall(def: VideoToolDef, input: Record<string, unknown>): string {
  if (def.name === "editor") {
    const what = Array.isArray(input.commands) ? `${input.commands.length} commands` : typeof input.command === "string" ? input.command : String(input.action ?? "");
    return `editor · ${what}`.slice(0, 80);
  }
  const count = (v: unknown, many: string) => (Array.isArray(v) ? (v.length === 1 ? String(v[0]) : `${v.length} ${many}`) : undefined);
  const inner = input.clip as { type?: unknown; text?: unknown } | undefined;
  const what =
    input.project ?? input.name ?? input.clip_id ?? count(input.clip_ids, "clips") ?? (inner?.text ?? inner?.type) ?? input.file ?? input.track_id ?? input.query ?? input.path ??
    input.timecode ?? input.frame ?? input.action ?? (Array.isArray(input.actions) ? `${input.actions.length} actions` : undefined) ?? count(input.paths, "files") ?? count(input.sounds, "sounds") ?? count(input.lines, "lines") ?? input.format ?? "";
  const detail = String(what).replace(/\s+/g, " ").slice(0, 80);
  return detail ? `${def.name} · ${detail}` : def.name;
}

/** Added to the system prompt of an agent with its own CLI, as the sessions' note is. */
export const CLI_VIDEO_PROMPT = `# Videos
You run inside Nyxs, which has its own video editor in its Video view, and you drive it with the mcp__${VIDEO_MCP_SERVER}__ tools. When the user asks to make, edit, cut, caption or render a video, or to open one in the editor, use them: they act on the live editor, where the user watches each change and can undo it. Start with mcp__${VIDEO_MCP_SERVER}__guide. When they ask for a short, with or without a topic, or how their channel is going, start with its topic "channel" and mcp__${VIDEO_MCP_SERVER}__channel_read. ${VIDEO_RULES}`;
