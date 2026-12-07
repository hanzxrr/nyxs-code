import { invoke } from "@/lib/ipc";
import { clearFinished, getRenderJobs, type RenderJob } from "@/components/video/render/renderJobs";
import { HEADER_WIDTH, fitZoom } from "@/components/video/timeline/geometry";
import { revalidatePlayer } from "@/components/video/playerClient";
import * as edits from "./agentEdits";
import { VideoToolError, type EditResult } from "./agentEdits";
import * as comments from "./comments";
import { revealClipSection } from "./inspectorFocus";
import { isPlayerFullscreen } from "./playerView";
import { askVideoConfirm, videoConfirmAvailable } from "./confirm";
import { flushSave, getClipboard, getTimelineState, setClipboard, timelineActions } from "./timelineStore";
import * as ops from "./timelineOps";
import type { Composition, Timeline } from "./timelineSchema";
import type { TrackSize } from "./trackHeights";
import { convertToLight, deleteProject, duplicateProject, install, listProjects, openOutput, renameProject, revealProject, type VideoProjectInfo } from "./videoApi";
import { requestVideoOpen } from "./videoOpen";
import { currentLiveTarget, editorShellFor, playerOf, runEdit, shellOf, shellOnScreen, workspaceFor, type EditorShell, type LivePlayer, type VideoCallContext, type VideoTarget } from "./videoControl";

type Input = Record<string, unknown>;

export type CommandGroup = "history" | "selection" | "timeline" | "clip" | "effect" | "track" | "marker" | "comment" | "view" | "layout" | "player" | "project" | "render";

/** Where a command can run: the document itself, the editor on screen, its live player, or the
 *  project folder without opening anything. */
export type CommandNeeds = "document" | "editor" | "player" | "workspace";

export interface CommandEnv {
  ctx: VideoCallContext;
  input: Input;
  host: VideoCommandHost;
  target?: VideoTarget;
  shell?: EditorShell | null;
  player?: LivePlayer | null;
}

/** What the command layer borrows from the tool layer, so this file doesn't import it. */
export interface VideoCommandHost {
  target(ctx: VideoCallContext): Promise<VideoTarget>;
  /** Runs an existing video tool by name (history is the same call either way). */
  runTool(name: string, input: Input, ctx: VideoCallContext): Promise<string>;
}

export interface EditorCommand {
  id: string;
  group: CommandGroup;
  /** One line for `editor list`. */
  title: string;
  /** The input's fields, as they are written. */
  args: string;
  /** Only looks or moves the view: no undo entry, allowed in plan mode. */
  readOnly: boolean;
  needs?: CommandNeeds;
  /** A document edit: validated, saved to timeline.json and undone as one step. */
  edit?: (timeline: Timeline, compId: string, input: Input, env: CommandEnv) => EditResult | Promise<EditResult>;
  /** Everything that isn't the document: view, player, projects, the render queue. */
  run?: (env: CommandEnv) => Promise<string>;
}

const NO_EDITOR = "This one needs the project open in the Video view, on screen: its buttons are what it moves. Use open_project, or ask the user to open it.";

const argString = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

function argClips(value: unknown): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new VideoToolError("clip_ids must be a list of clip ids.");
  return value.map(String).map((id) => id.trim()).filter(Boolean);
}

function argFrame(value: unknown, name = "frame"): number | null {
  if (value === undefined || value === null) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new VideoToolError(`${name} must be a whole frame number, got ${JSON.stringify(value)}.`);
  return n;
}

function argSize(value: unknown, name: string, min: number, max: number): number | null {
  if (value === undefined || value === null) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new VideoToolError(`${name} must be between ${min} and ${max}, got ${JSON.stringify(value)}.`);
  return Math.round(n);
}

function targetOf(env: CommandEnv): VideoTarget {
  if (!env.target) throw new VideoToolError("This command needs a project: pass project, or open one.");
  return env.target;
}

function selectionOf(env: CommandEnv): string[] {
  return targetOf(env).selection();
}

function allClipIds(comp: Composition): string[] {
  return comp.tracks.flatMap((t) => t.clips.map((c) => c.id));
}

/** The project a command names, by slug or by its name; the open one when it names none. */
async function projectOf(workspace: string, ref: unknown): Promise<VideoProjectInfo> {
  const list = await listProjects(workspace);
  const want = argString(ref);
  if (!want) {
    const live = getTimelineState().project;
    const open = live ? list.find((p) => p.slug === live.slug) : undefined;
    if (open) return open;
    if (list.length === 1) return list[0];
    throw new VideoToolError(`Pass project (a slug or a name). ${list.length ? `There are: ${list.map((p) => `${p.slug} ("${p.name}")`).join(", ")}.` : "There are no video projects here yet."}`);
  }
  const exact = list.find((p) => p.slug === want);
  if (exact) return exact;
  const lower = want.toLowerCase();
  const named = list.filter((p) => p.name.toLowerCase() === lower);
  if (named.length === 1) return named[0];
  if (!named.length) throw new VideoToolError(`There is no video project "${want}". ${list.length ? `They are: ${list.map((p) => `${p.slug} ("${p.name}")`).join(", ")}.` : "There are none here yet."}`);
  throw new VideoToolError(`"${want}" names ${named.length} projects (${named.map((p) => p.slug).join(", ")}): pass the slug.`);
}

function renderSlug(input: Input): string {
  const slug = argString(input.project) ?? getTimelineState().project?.slug;
  if (!slug) throw new VideoToolError("Pass project (a slug), or open the project whose renders you mean.");
  return slug;
}

function renderJob(input: Input): RenderJob {
  const slug = renderSlug(input);
  const jobs = getRenderJobs().filter((j) => j.slug === slug);
  if (!jobs.length) throw new VideoToolError(`No render was started this run of the app for "${slug}". Start one with render; the queue only keeps this run's.`);
  const want = argString(input.render);
  const job = want ? jobs.find((j) => j.id === want) ?? jobs.find((j) => j.outputName === want) : jobs.find((j) => j.stage === "done" && !!j.outputPath) ?? jobs[0];
  if (!job) throw new VideoToolError(`"${slug}" has ${jobs.length} renders this run (${jobs.map((j) => j.id).join(", ")}), and none is "${want}".`);
  return job;
}

function finishedOutput(job: RenderJob): string {
  if (job.stage !== "done" || !job.outputPath) throw new VideoToolError(`Render ${job.id} ("${job.outputName}") is ${job.stage}, so there is no file yet. Follow it with render_status.`);
  return job.outputPath;
}

const samePath = (a: string, b: string) => a.replace(/[\\/]+/g, "/").replace(/\/+$/, "").toLowerCase() === b.replace(/[\\/]+/g, "/").replace(/\/+$/, "").toLowerCase();

export const EDITOR_COMMANDS: EditorCommand[] = [
  // History: the same two calls the toolbar makes.
  {
    id: "history.undo",
    group: "history",
    title: "Undo the last edit (or several).",
    args: "{steps?: number}",
    readOnly: false,
    needs: "workspace",
    run: ({ input, host, ctx }) => host.runTool("undo", input, ctx),
  },
  {
    id: "history.redo",
    group: "history",
    title: "Redo what undo took back.",
    args: "{steps?: number}",
    readOnly: false,
    needs: "workspace",
    run: ({ input, host, ctx }) => host.runTool("redo", input, ctx),
  },

  // Selection: what a click, Shift+click, the track header and a marker do.
  {
    id: "selection.clips",
    group: "selection",
    title: "Select clips (replacing the selection).",
    args: "{clip_ids: string[]}",
    readOnly: true,
    run: async (env) => {
      const ids = argClips(env.input.clip_ids);
      if (!ids || !ids.length) throw new VideoToolError("Pass clip_ids.");
      const t = targetOf(env);
      edits.requireComp(t.timeline(), t.compositionId());
      t.select(ids);
      return `Selected ${ids.length === 1 ? `clip "${ids[0]}"` : `${ids.length} clips`}.`;
    },
  },
  {
    id: "selection.all",
    group: "selection",
    title: "Select every clip of the composition (Ctrl+A).",
    args: "{}",
    readOnly: true,
    run: async (env) => {
      const t = targetOf(env);
      const comp = edits.requireComp(t.timeline(), t.compositionId());
      const ids = allClipIds(comp);
      t.select(ids);
      return `Selected all ${ids.length} clip${ids.length === 1 ? "" : "s"} of "${comp.id}".`;
    },
  },
  {
    id: "selection.clear",
    group: "selection",
    title: "Clear the selection (Escape).",
    args: "{}",
    readOnly: true,
    run: async (env) => {
      targetOf(env).select([]);
      return "Selection cleared.";
    },
  },
  {
    id: "selection.track",
    group: "selection",
    title: "Select a track by its header (null clears it).",
    args: "{track_id: string | null}",
    readOnly: true,
    needs: "editor",
    run: async (env) => {
      const t = targetOf(env);
      const id = argString(env.input.track_id);
      if (id) edits.requireTrack(edits.requireComp(t.timeline(), t.compositionId()), id);
      timelineActions.selectTrack(id);
      return id ? `Selected track ${id}.` : "Track selection cleared.";
    },
  },
  {
    id: "selection.marker",
    group: "selection",
    title: "Select a marker on the ruler (null clears it).",
    args: "{marker_id: string | null}",
    readOnly: true,
    needs: "editor",
    run: async (env) => {
      const t = targetOf(env);
      const id = argString(env.input.marker_id);
      const comp = edits.requireComp(t.timeline(), t.compositionId());
      if (id && !comp.markers.some((m) => m.id === id)) throw new VideoToolError(`There is no marker "${id}" in "${comp.id}". The markers are: ${comp.markers.length ? comp.markers.map((m) => `${m.id} at ${m.frame}`).join(", ") : "none"}.`);
      timelineActions.selectMarker(id);
      return id ? `Selected marker ${id}.` : "Marker selection cleared.";
    },
  },

  // Timeline: the ruler, the in/out range and the repair.
  {
    id: "playhead.set",
    group: "timeline",
    title: "Move the playhead to a frame (the ruler's click).",
    args: "{frame: number}",
    readOnly: true,
    run: async (env) => {
      const frame = argFrame(env.input.frame);
      if (frame === null) throw new VideoToolError("Pass frame.");
      const t = targetOf(env);
      const comp = edits.requireComp(t.timeline(), t.compositionId());
      const at = Math.max(0, Math.min(comp.durationInFrames - 1, frame));
      t.setPlayhead(at);
      return `Playhead at frame ${at} of "${comp.id}".`;
    },
  },
  {
    id: "composition.show",
    group: "timeline",
    title: "Show another composition of the project.",
    args: "{composition_id: string}",
    readOnly: true,
    run: async (env) => {
      const id = argString(env.input.composition_id);
      if (!id) throw new VideoToolError("Pass composition_id.");
      const t = targetOf(env);
      const comp = t.timeline().compositions.find((c) => c.id === id);
      if (!comp) throw new VideoToolError(`There is no composition "${id}". The project has: ${t.timeline().compositions.map((c) => c.id).join(", ")}.`);
      t.setComposition(id);
      return `Showing composition "${comp.id}" ("${comp.name}", ${comp.width}×${comp.height}, ${comp.durationInFrames} frames).`;
    },
  },
  {
    id: "timeline.markIn",
    group: "timeline",
    title: "Set the in point at a frame, or clear it with the same one (I).",
    args: "{frame?: number}",
    readOnly: true,
    run: async (env) => {
      const t = targetOf(env);
      const frame = argFrame(env.input.frame) ?? t.playhead();
      const { inPoint, outPoint } = t.inOut();
      t.setInOut(frame === inPoint ? null : frame, outPoint);
      return frame === inPoint ? `In point cleared (was ${frame}).` : `In point at frame ${frame}.`;
    },
  },
  {
    id: "timeline.markOut",
    group: "timeline",
    title: "Set the out point at a frame, or clear it with the same one (O).",
    args: "{frame?: number}",
    readOnly: true,
    run: async (env) => {
      const t = targetOf(env);
      const frame = argFrame(env.input.frame) ?? t.playhead();
      const { inPoint, outPoint } = t.inOut();
      t.setInOut(inPoint, frame === outPoint ? null : frame);
      return frame === outPoint ? `Out point cleared (was ${frame}).` : `Out point at frame ${frame}.`;
    },
  },
  {
    id: "timeline.inOut",
    group: "timeline",
    title: "Set both ends of the work range at once.",
    args: "{in: number | null, out: number | null}",
    readOnly: true,
    run: async (env) => {
      const a = argFrame(env.input.in, "in");
      const b = argFrame(env.input.out, "out");
      targetOf(env).setInOut(a, b);
      return a === null && b === null ? "In/out range cleared." : `In/out range: ${a ?? "start"} to ${b ?? "end"}.`;
    },
  },
  {
    id: "timeline.trimToInOut",
    group: "timeline",
    title: "Trim the selected clips (or the composition) to the in/out range.",
    args: "{}",
    readOnly: false,
    edit: (tl, compId, _input, env) => {
      const t = targetOf(env);
      const { inPoint, outPoint } = t.inOut();
      if (inPoint === null && outPoint === null) throw new VideoToolError("There is no in/out range: set one with timeline.markIn and timeline.markOut first.");
      const comp = edits.requireComp(tl, compId);
      const a = inPoint ?? 0;
      const b = outPoint ?? comp.durationInFrames;
      const ids = t.selection();
      if (ids.length) {
        return { timeline: ops.trimClipsToRange(tl, compId, ids, a, b), clipIds: ids, message: `Trimmed ${ids.length} clip${ids.length === 1 ? "" : "s"} to frames ${a}–${b}.` };
      }
      t.setInOut(null, null);
      t.setPlayhead(t.playhead() - a);
      return { timeline: ops.trimCompositionToRange(tl, compId, a, b), message: `Trimmed the composition to frames ${a}–${b}; it now holds just that range.` };
    },
  },
  {
    id: "timeline.repair",
    group: "timeline",
    title: "Sort the tracks and move overlapping clips to free tracks.",
    args: "{}",
    readOnly: false,
    edit: (tl) => {
      const next = ops.repairTimeline(tl);
      if (next === tl) return { timeline: tl, message: "The timeline was already in order: nothing to repair." };
      return { timeline: next, message: "Repaired the timeline: tracks sorted and overlapping clips moved to free tracks." };
    },
  },

  // Clips: the selection actions, plus the clipboard the timeline bar has.
  {
    id: "clip.copy",
    group: "clip",
    title: "Copy clips to the editor's clipboard (Ctrl+C).",
    args: "{clip_ids?: string[]}",
    readOnly: true,
    run: async (env) => {
      const t = targetOf(env);
      const comp = edits.requireComp(t.timeline(), t.compositionId());
      const ids = argClips(env.input.clip_ids) ?? t.selection();
      if (!ids.length) throw new VideoToolError("Nothing to copy: pass clip_ids or select clips first.");
      const board = ops.copyClips(comp, ids);
      if (!board) throw new VideoToolError(`None of those clips is in "${comp.id}": ${ids.join(", ")}.`);
      setClipboard(board);
      return `Copied ${board.entries.length} clip${board.entries.length === 1 ? "" : "s"} to the editor's clipboard. Paste with clip.paste (the same clipboard Ctrl+V uses).`;
    },
  },
  {
    id: "clip.cut",
    group: "clip",
    title: "Copy the clips and remove them (Ctrl+X).",
    args: "{clip_ids?: string[]}",
    readOnly: false,
    edit: (tl, compId, input, env) => {
      const t = targetOf(env);
      const comp = edits.requireComp(tl, compId);
      const ids = argClips(input.clip_ids) ?? t.selection();
      if (!ids.length) throw new VideoToolError("Nothing to cut: pass clip_ids or select clips first.");
      const board = ops.copyClips(comp, ids);
      if (!board) throw new VideoToolError(`None of those clips is in "${comp.id}": ${ids.join(", ")}.`);
      setClipboard(board);
      return { timeline: ops.removeClips(tl, compId, ids), clipIds: [], message: `Cut ${board.entries.length} clip${board.entries.length === 1 ? "" : "s"} to the editor's clipboard.` };
    },
  },
  {
    id: "clip.paste",
    group: "clip",
    title: "Paste the clipboard at a frame (Ctrl+V).",
    args: "{frame?: number}",
    readOnly: false,
    edit: (tl, compId, input, env) => {
      const board = getClipboard();
      if (!board) throw new VideoToolError("The clipboard is empty: copy clips with clip.copy (or Ctrl+C in the editor) first.");
      const t = targetOf(env);
      const at = argFrame(input.frame) ?? t.playhead();
      const r = ops.pasteClips(tl, compId, board, at);
      return { timeline: r.timeline, select: r.ids, clipIds: r.ids, message: `Pasted ${r.ids.length} clip${r.ids.length === 1 ? "" : "s"} starting at frame ${at}.` };
    },
  },
  {
    id: "clip.deleteSelection",
    group: "clip",
    title: "Delete the selected clips, or close the gaps they leave (Delete).",
    args: "{ripple?: boolean}",
    readOnly: false,
    edit: (tl, compId, input, env) => {
      const ids = selectionOf(env);
      const markerId = getTimelineState().selection.markerId;
      if (!ids.length && markerId) return { timeline: ops.removeMarker(tl, compId, markerId), message: `Removed marker ${markerId}.` };
      if (!ids.length) throw new VideoToolError("Nothing is selected: select clips first (selection.clips) or pass clip_ids to the delete_clips tool.");
      const ripple = input.ripple === true;
      return {
        timeline: ripple ? ops.rippleDelete(tl, compId, ids) : ops.removeClips(tl, compId, ids),
        clipIds: [],
        message: `${ripple ? "Deleted" : "Removed"} ${ids.length} clip${ids.length === 1 ? "" : "s"}${ripple ? " and closed the gap" : ""}.`,
      };
    },
  },
  {
    id: "clip.duplicateSelection",
    group: "clip",
    title: "Duplicate the selected clips (Ctrl+D).",
    args: "{}",
    readOnly: false,
    edit: (tl, compId, _input, env) => {
      const ids = selectionOf(env);
      if (!ids.length) throw new VideoToolError("Nothing is selected: select clips first.");
      const r = ops.duplicateClips(tl, compId, ids);
      return { timeline: r.timeline, select: r.ids, clipIds: r.ids, message: `Duplicated ${r.ids.length} clip${r.ids.length === 1 ? "" : "s"}.` };
    },
  },
  {
    id: "clip.nudge",
    group: "clip",
    title: "Move the selected clips by whole frames (arrow keys).",
    args: "{frames: number}",
    readOnly: false,
    edit: (tl, compId, input, env) => {
      const frames = Number(input.frames);
      if (!Number.isInteger(frames) || frames === 0) throw new VideoToolError("Pass frames, a whole non-zero number (negative moves left).");
      const ids = selectionOf(env);
      if (!ids.length) throw new VideoToolError("Nothing is selected: select clips first.");
      return { timeline: ops.nudgeClips(tl, compId, ids, frames), clipIds: ids, message: `Moved ${ids.length} clip${ids.length === 1 ? "" : "s"} ${frames > 0 ? "right" : "left"} ${Math.abs(frames)} frame${Math.abs(frames) === 1 ? "" : "s"}.` };
    },
  },
  {
    id: "clip.splitAtPlayhead",
    group: "clip",
    title: "Split the selected clips at the playhead, or everything under it (S).",
    args: "{clip_ids?: string[]}",
    readOnly: false,
    edit: (tl, compId, input, env) => {
      const t = targetOf(env);
      const ids = argClips(input.clip_ids) ?? t.selection();
      const frame = t.playhead();
      const r = ops.splitAt(tl, compId, frame, ids);
      if (r.timeline === tl) throw new VideoToolError(`Nothing crosses frame ${frame}${ids.length ? " among the selected clips" : ""}: nothing was split.`);
      return { timeline: r.timeline, message: `Split at frame ${frame}.` };
    },
  },
  {
    id: "clip.showProperties",
    group: "clip",
    title: "Select a clip and show its rows in the inspector's Properties tab.",
    args: "{clip_id: string}",
    readOnly: true,
    needs: "editor",
    run: async (env) => {
      const t = targetOf(env);
      const id = argString(env.input.clip_id);
      if (!id) throw new VideoToolError("Pass clip_id.");
      edits.requireClip(edits.requireComp(t.timeline(), t.compositionId()), id);
      revealClipSection(id, "properties");
      return `Showing "${id}" in the inspector's Properties tab.`;
    },
  },

  {
    id: "clip.update",
    group: "clip",
    title: "Change a clip's fields (style, transform, animation, transitionIn, kenBurns…; null deletes).",
    args: "{clip_id: string, patch: object}",
    readOnly: false,
    edit: (tl, compId, input) => edits.updateClip(tl, compId, input),
  },
  {
    id: "clip.transition",
    group: "clip",
    title: "Set the transition into a clip, or remove it.",
    args: "{clip_id: string, kind?: string, direction?: string, durationInFrames?: number}",
    readOnly: false,
    edit: (tl, compId, input) => edits.setTransition(tl, compId, input),
  },
  {
    id: "composition.update",
    group: "timeline",
    title: "Change the composition's name, size, fps, length or background.",
    args: "{name?, width?, height?, fps?, durationInFrames?, background?}",
    readOnly: false,
    edit: (tl, compId, input) => edits.updateComposition(tl, compId, input),
  },

  // Effects: the list's arrows.
  {
    id: "effect.move",
    group: "effect",
    title: "Move an effect up or down the clip's list.",
    args: "{clip_id: string, index: number, to: number}",
    readOnly: false,
    edit: (tl, compId, input) => edits.editEffect(tl, compId, { ...input, action: "move" }),
  },

  // Tracks: the header's buttons.
  {
    id: "track.add",
    group: "track",
    title: "Add a track of a kind, named and at a layer.",
    args: "{kind: \"video\"|\"audio\"|\"text\"|\"shape\"|\"captions\", name?: string, index?: number}",
    readOnly: false,
    edit: (tl, compId, input) => edits.editTrack(tl, compId, { ...input, action: "add" }),
  },
  {
    id: "track.remove",
    group: "track",
    title: "Remove a track and its clips.",
    args: "{track_id: string}",
    readOnly: false,
    edit: (tl, compId, input) => edits.editTrack(tl, compId, { ...input, action: "remove" }),
  },
  {
    id: "track.rename",
    group: "track",
    title: "Rename a track.",
    args: "{track_id: string, name: string}",
    readOnly: false,
    edit: (tl, compId, input) => edits.editTrack(tl, compId, { ...input, action: "rename" }),
  },
  {
    id: "track.move",
    group: "track",
    title: "Move a track to another layer (0 is the bottom).",
    args: "{track_id: string, index: number}",
    readOnly: false,
    edit: (tl, compId, input) => edits.editTrack(tl, compId, { ...input, action: "move" }),
  },
  {
    id: "track.set",
    group: "track",
    title: "Hide, mute, lock or set a track's volume.",
    args: "{track_id: string, hidden?: boolean, muted?: boolean, locked?: boolean, volume?: number}",
    readOnly: false,
    edit: (tl, compId, input) => edits.editTrack(tl, compId, { ...input, action: "set" }),
  },
  {
    id: "track.height",
    group: "track",
    title: "Set one track's height, or reset it to the S/M/L size.",
    args: "{track_id: string, height: number | null}",
    readOnly: true,
    needs: "editor",
    run: async (env) => {
      const t = targetOf(env);
      const track = edits.requireTrack(edits.requireComp(t.timeline(), t.compositionId()), env.input.track_id);
      const height = env.input.height === null || env.input.height === undefined ? null : argSize(env.input.height, "height", 24, 400);
      timelineActions.setTrackHeight(track.id, height);
      const applied = getTimelineState().trackHeights[track.id];
      return height === null ? `Track "${track.name}" is back to the S/M/L height${applied === undefined ? "" : ` (${applied}px)`}.` : `Track "${track.name}" is ${applied ?? height}px tall.`;
    },
  },

  // Markers and comments.
  {
    id: "marker.add",
    group: "marker",
    title: "Add a marker at a frame (the playhead by default).",
    args: "{frame?: number, label?: string, color?: string}",
    readOnly: false,
    edit: (tl, compId, input, env) => edits.editMarker(tl, compId, { ...input, action: "add" }, targetOf(env).playhead()),
  },
  {
    id: "marker.toggle",
    group: "marker",
    title: "Add a marker at the playhead, or remove the one already there (M).",
    args: "{}",
    readOnly: false,
    edit: (tl, compId, _input, env) => {
      const frame = targetOf(env).playhead();
      const comp = edits.requireComp(tl, compId);
      const existing = comp.markers.find((m) => m.frame === frame);
      if (existing) return { timeline: ops.removeMarker(tl, compId, existing.id), message: `Removed marker ${existing.id} at frame ${frame}.` };
      const r = ops.addMarker(tl, compId, frame);
      return { timeline: r.timeline, message: `Added marker ${r.markerId} at frame ${frame}.` };
    },
  },
  {
    id: "marker.update",
    group: "marker",
    title: "Change a marker's frame, label or color.",
    args: "{marker_id: string, frame?: number, label?: string, color?: string}",
    readOnly: false,
    edit: (tl, compId, input, env) => edits.editMarker(tl, compId, { ...input, action: "update" }, targetOf(env).playhead()),
  },
  {
    id: "marker.remove",
    group: "marker",
    title: "Remove a marker.",
    args: "{marker_id: string}",
    readOnly: false,
    edit: (tl, compId, input, env) => edits.editMarker(tl, compId, { ...input, action: "remove" }, targetOf(env).playhead()),
  },
  {
    id: "comment.update",
    group: "comment",
    title: "Rewrite a comment's note, move it to another frame, or both.",
    args: "{comment: string, note?: string, frame?: number}",
    readOnly: false,
    edit: (tl, compId, input) => updateComment(tl, compId, input),
  },

  // What the view shows: the timeline bar and the panel buttons.
  {
    id: "view.zoom",
    group: "view",
    title: "Set the timeline's zoom, or fit the whole composition.",
    args: "{zoom: number | \"fit\"}",
    readOnly: true,
    needs: "editor",
    run: async (env) => {
      const t = targetOf(env);
      const shell = env.shell;
      if (!shell) throw new VideoToolError(NO_EDITOR);
      const comp = edits.requireComp(t.timeline(), t.compositionId());
      if (env.input.zoom === "fit") timelineActions.setZoom(fitZoom(comp.durationInFrames, shell.timelineWidth() - HEADER_WIDTH));
      else {
        const zoom = Number(env.input.zoom);
        if (!Number.isFinite(zoom) || zoom <= 0) throw new VideoToolError("Pass zoom, pixels per frame, or \"fit\".");
        timelineActions.setZoom(zoom);
      }
      return `Timeline zoom: ${getTimelineState().zoom.toFixed(4)} px per frame${env.input.zoom === "fit" ? " (the whole composition)" : ""}.`;
    },
  },
  {
    id: "view.snapping",
    group: "view",
    title: "Turn snapping on or off (the magnet button).",
    args: "{on: boolean}",
    readOnly: true,
    needs: "editor",
    run: async (env) => {
      if (typeof env.input.on !== "boolean") throw new VideoToolError("Pass on: true or false.");
      timelineActions.setSnapping(env.input.on);
      return `Snapping ${env.input.on ? "on" : "off"}.`;
    },
  },
  {
    id: "view.trackSize",
    group: "view",
    title: "Set every track to S, M or L (drops heights set by hand).",
    args: "{size: \"S\"|\"M\"|\"L\"}",
    readOnly: true,
    needs: "editor",
    run: async (env) => {
      const asked = typeof env.input.size === "string" ? env.input.size.toLowerCase() : "";
      if (asked !== "s" && asked !== "m" && asked !== "l") throw new VideoToolError("Pass size: \"S\", \"M\" or \"L\".");
      timelineActions.setTrackSize(asked as TrackSize);
      return `Every track is size ${asked.toUpperCase()} now; heights set by hand are dropped.`;
    },
  },
  {
    id: "view.panel",
    group: "view",
    title: "Open or close the media bin or the inspector.",
    args: "{panel: \"bin\"|\"inspector\", open?: boolean}",
    readOnly: true,
    needs: "editor",
    run: async (env) => {
      const shell = env.shell;
      if (!shell) throw new VideoToolError(NO_EDITOR);
      const panel = env.input.panel;
      if (panel !== "bin" && panel !== "inspector") throw new VideoToolError("Pass panel: \"bin\" or \"inspector\".");
      const isOpen = shell.panels()[panel];
      const want = typeof env.input.open === "boolean" ? env.input.open : !isOpen;
      if (want !== isOpen) shell.togglePanel(panel);
      return `The ${panel === "bin" ? "media bin" : "inspector"} is ${want ? "open" : "closed"}.`;
    },
  },

  // The editor's own layout, which only a drag or a double-click could change before.
  {
    id: "layout.get",
    group: "layout",
    title: "Read the areas' sizes and which panels are open.",
    args: "{}",
    readOnly: true,
    needs: "editor",
    run: async (env) => {
      const shell = env.shell;
      if (!shell) throw new VideoToolError(NO_EDITOR);
      const l = shell.layout();
      const p = shell.panels();
      return `Layout: media bin ${p.bin ? `${l.bin}px` : "closed"}, inspector ${p.inspector ? `${l.inspector}px` : "closed"}, timeline ${l.timeline}px tall. The player takes what is left.`;
    },
  },
  {
    id: "layout.set",
    group: "layout",
    title: "Size the media bin, the inspector or the timeline, as a drag would.",
    args: "{bin?: number, inspector?: number, timeline?: number}",
    readOnly: true,
    needs: "editor",
    run: async (env) => {
      const shell = env.shell;
      if (!shell) throw new VideoToolError(NO_EDITOR);
      const patch: { bin?: number; inspector?: number; timeline?: number } = {};
      for (const kind of ["bin", "inspector", "timeline"] as const) {
        const px = argSize(env.input[kind], kind, 120, 2000);
        if (px !== null) patch[kind] = px;
      }
      if (!Object.keys(patch).length) throw new VideoToolError("Pass bin, inspector or timeline, in pixels.");
      shell.setLayout(patch);
      const l = shell.layout();
      return `Layout: media bin ${l.bin}px, inspector ${l.inspector}px, timeline ${l.timeline}px tall (fitted to the window).`;
    },
  },
  {
    id: "layout.reset",
    group: "layout",
    title: "Put the three areas back to their default sizes (double-click a splitter).",
    args: "{}",
    readOnly: true,
    needs: "editor",
    run: async (env) => {
      const shell = env.shell;
      if (!shell) throw new VideoToolError(NO_EDITOR);
      shell.resetLayout();
      const l = shell.layout();
      return `Layout reset: media bin ${l.bin}px, inspector ${l.inspector}px, timeline ${l.timeline}px tall.`;
    },
  },
  // The player, beyond the transport buttons.
  {
    id: "player.fullscreen",
    group: "player",
    title: "Put the player full screen, or bring it back (F).",
    args: "{on?: boolean}",
    readOnly: true,
    needs: "player",
    run: async (env) => {
      const player = env.player;
      if (!player) throw new VideoToolError("This one needs the live player: open the project in the editor.");
      const on = typeof env.input.on === "boolean" ? env.input.on : !isPlayerFullscreen();
      player.actions().setFullscreen(on);
      return on ? "The player is full screen." : "The player is back in the editor.";
    },
  },

  // The project itself: the picker's menu and the editor's ⋯ menu.
  {
    id: "project.list",
    group: "project",
    title: "List the workspace's video projects.",
    args: "{}",
    readOnly: true,
    needs: "workspace",
    run: async (env) => {
      const list = await listProjects(workspaceFor(env.ctx));
      if (!list.length) return "There are no video projects in this folder yet.";
      return list.map((p) => `${p.slug} ("${p.name}", ${p.kind}${p.installed ? "" : ", not installed"}): ${p.compositions.map((c) => `${c.id} ${c.width}×${c.height}`).join("; ") || "no compositions"}`).join("\n");
    },
  },
  {
    id: "project.rename",
    group: "project",
    title: "Rename a project; its folder follows when the new slug is free.",
    args: "{project?: string, name: string}",
    readOnly: false,
    needs: "workspace",
    run: async (env) => {
      const workspace = workspaceFor(env.ctx);
      const p = await projectOf(workspace, env.input.project);
      const name = argString(env.input.name);
      if (!name) throw new VideoToolError("Pass name, the project's new name.");
      if (name === p.name) return `"${p.name}" is already its name.`;
      const live = getTimelineState().project;
      if (live?.slug === p.slug) await flushSave();
      const info = await renameProject(workspace, p.slug, name);
      if (live?.slug === p.slug) {
        await revalidatePlayer(workspace, p.slug);
        requestVideoOpen({ chat: env.ctx.chat, slug: info.slug });
      }
      return `Renamed "${p.name}" to "${info.name}"${info.slug === p.slug ? "" : `; its folder is now videos/${info.slug}`}.`;
    },
  },
  {
    id: "project.duplicate",
    group: "project",
    title: "Make a copy of a project under another name.",
    args: "{project?: string, name?: string}",
    readOnly: false,
    needs: "workspace",
    run: async (env) => {
      const workspace = workspaceFor(env.ctx);
      const p = await projectOf(workspace, env.input.project);
      const name = argString(env.input.name) ?? `${p.name} (copy)`;
      const info = await duplicateProject(workspace, p.slug, name);
      return `Duplicated "${p.name}" as "${info.name}" (videos/${info.slug}); it is a separate project from now on.`;
    },
  },
  {
    id: "project.reveal",
    group: "project",
    title: "Show a project's folder in the file manager.",
    args: "{project?: string}",
    readOnly: true,
    needs: "workspace",
    run: async (env) => {
      const workspace = workspaceFor(env.ctx);
      const p = await projectOf(workspace, env.input.project);
      await revealProject(workspace, p.slug);
      return `Showing videos/${p.slug} in the file manager.`;
    },
  },
  {
    id: "project.convert",
    group: "project",
    title: "Turn a Remotion project into a light one (no node_modules).",
    args: "{project?: string}",
    readOnly: false,
    needs: "workspace",
    run: async (env) => {
      const workspace = workspaceFor(env.ctx);
      const p = await projectOf(workspace, env.input.project);
      const live = getTimelineState().project;
      if (live?.slug === p.slug) await flushSave();
      await convertToLight(workspace, p.slug);
      if (live?.slug === p.slug) {
        await revalidatePlayer(workspace, p.slug);
        requestVideoOpen({ chat: env.ctx.chat, slug: p.slug });
      }
      return `Converted "${p.name}" to a light project: it keeps its timeline and media, and no longer needs node_modules.`;
    },
  },
  {
    id: "project.install",
    group: "project",
    title: "Make a project playable (shared runtime or npm install).",
    args: "{project?: string}",
    readOnly: false,
    needs: "workspace",
    run: async (env) => {
      const workspace = workspaceFor(env.ctx);
      const p = await projectOf(workspace, env.input.project);
      const info = await install(workspace, p.slug);
      if (getTimelineState().project?.slug === p.slug) await revalidatePlayer(workspace, p.slug);
      return `"${info.name}" is installed and ready to play.`;
    },
  },
  {
    id: "project.delete",
    group: "project",
    title: "Delete a project and its folder after the user confirms in the editor's dialog.",
    args: "{project?: string}",
    readOnly: false,
    needs: "workspace",
    run: async (env) => {
      const workspace = workspaceFor(env.ctx);
      const p = await projectOf(workspace, env.input.project);
      if (!videoConfirmAvailable()) throw new VideoToolError("Deleting a project asks the user in the Video view's own dialog, and the Video view isn't on screen. Ask the user to open the Video view, then run this again.");
      const accepted = await askVideoConfirm({ kind: "delete-project", project: p });
      if (!accepted) throw new VideoToolError(`The user didn't confirm: "${p.name}" was not deleted.`);
      const live = getTimelineState().project;
      if (live?.slug === p.slug) {
        await flushSave();
        editorShellFor(workspace, p.slug)?.back();
        const until = Date.now() + 5000;
        while (getTimelineState().project?.slug === p.slug && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
        if (getTimelineState().project?.slug === p.slug) throw new VideoToolError(`"${p.name}" is still open in the editor, so its folder is in use. Ask the user to go back to the project list and run this again.`);
      }
      await deleteProject(workspace, p.slug);
      return `Deleted "${p.name}" (videos/${p.slug}) and everything in it.`;
    },
  },

  // The render queue under the player.
  {
    id: "render.list",
    group: "render",
    title: "List this run's renders of a project.",
    args: "{project?: string}",
    readOnly: true,
    needs: "workspace",
    run: async (env) => {
      const workspace = workspaceFor(env.ctx);
      const slug = renderSlug(env.input);
      const jobs = getRenderJobs().filter((j) => j.slug === slug && samePath(j.workspace, workspace));
      if (!jobs.length) return `No render was started this run of the app for "${slug}". Start one with render; the queue only keeps this run's.`;
      return jobs.map((j) => `${j.id} · ${j.outputName} · ${j.stage}${j.stage === "rendering" ? ` ${Math.round(j.progress * 100)}%` : ""}${j.outputPath ? ` · ${j.outputPath}` : ""}`).join("\n");
    },
  },
  {
    id: "render.open",
    group: "render",
    title: "Open a finished render with its app.",
    args: "{render?: string, project?: string}",
    readOnly: true,
    needs: "workspace",
    run: async (env) => {
      const path = finishedOutput(renderJob(env.input));
      await invoke("agent_open_path", { path });
      return `Opened ${path}.`;
    },
  },
  {
    id: "render.reveal",
    group: "render",
    title: "Show a finished render in the file manager.",
    args: "{render?: string, project?: string}",
    readOnly: true,
    needs: "workspace",
    run: async (env) => {
      const path = finishedOutput(renderJob(env.input));
      await openOutput(path);
      return `Showing ${path} in the file manager.`;
    },
  },
  {
    id: "render.clearFinished",
    group: "render",
    title: "Clear the finished, failed and cancelled renders from the queue.",
    args: "{}",
    readOnly: false,
    needs: "workspace",
    run: async () => {
      const before = getRenderJobs().length;
      clearFinished();
      const after = getRenderJobs().length;
      return after === before ? "The queue has only renders in progress: nothing to clear." : `Cleared ${before - after} finished render${before - after === 1 ? "" : "s"} from the queue.`;
    },
  },
];

const BY_ID = new Map(EDITOR_COMMANDS.map((c) => [c.id, c]));

export function editorCommand(id: string): EditorCommand | undefined {
  return BY_ID.get(id);
}

/** The comment tool's `update`, shared with the clipboard of a scripted edit. */
export function updateComment(base: Timeline, compId: string, input: Input): EditResult {
  const comp = edits.requireComp(base, compId);
  const ref = input.comment as string | number | undefined;
  if (ref === undefined || ref === null || ref === "") throw new VideoToolError("Pass comment: its id or its position (1 is the first).");
  const found = comments.findComment(comp, ref);
  if (!found) throw new VideoToolError(`There is no comment ${JSON.stringify(ref)} in "${comp.id}".`);
  const note = typeof input.note === "string" ? input.note.trim() : "";
  const frame = argFrame(input.frame);
  if (!note && frame === null) throw new VideoToolError("Pass note, frame or both: nothing would change.");
  let timeline = base;
  if (note) timeline = comments.updateCommentIn(timeline, compId, found.id, note);
  if (frame !== null) timeline = comments.moveCommentIn(timeline, compId, found.id, frame);
  const what = [note ? "note rewritten" : "", frame !== null ? `moved to frame ${frame}` : ""].filter(Boolean).join(", ");
  return { timeline, message: `Comment ${found.id}: ${what}.` };
}

function unknownCommand(id: string): VideoToolError {
  const near = [...BY_ID.keys()].filter((k) => k.includes(id.split(".")[0])).slice(0, 8);
  return new VideoToolError(`There is no editor command "${id}".${near.length ? ` Its groups have: ${near.join(", ")}.` : ""} Run editor {action: "list"} for all of them.`);
}

/** The interface's way in: the same command the agent runs, on the document the editor has open
 *  and as one undo step, exactly as its button always did. Panels, gestures and the inspector's
 *  drags stay on the store: those group undo by their own rules. A refused action changes
 *  nothing, which is what those buttons always did, so it returns no message. */
export async function runVideoCommandHere(id: string, input: Input = {}): Promise<string> {
  const cmd = editorCommand(id);
  if (!cmd) return "";
  let target: VideoTarget;
  try {
    target = currentLiveTarget();
  } catch {
    return "";
  }
  const host: VideoCommandHost = {
    target: async () => target,
    runTool: async (name) => {
      if (name === "undo") timelineActions.undo();
      else if (name === "redo") timelineActions.redo();
      return "";
    },
  };
  let player: LivePlayer | null;
  try {
    player = playerOf(target);
  } catch {
    player = null;
  }
  const env: CommandEnv = { ctx: { workspace: target.workspace }, input, host, target, shell: shellOf(target), player };
  try {
    if (cmd.needs === "editor" && !shellOnScreen(target)) return "";
    if (cmd.needs === "player" && !player) return "";
    if (cmd.edit) {
      // Applied here, not in a microtask: the buttons changed the document before returning.
      const base = target.timeline();
      const result = cmd.edit(base, target.compositionId(), input, env);
      const apply = (done: EditResult) => {
        if (done.timeline !== base || done.select) void target.commit(done.timeline, { select: done.select });
        return done.message;
      };
      return result instanceof Promise ? await result.then(apply) : apply(result);
    }
    return cmd.run ? await cmd.run(env) : "";
  } catch {
    return "";
  }
}

/** Runs one registered command: through `runEdit` when it changes the document, so it is one
 *  undo step saved to timeline.json, exactly like the button that calls the same one. */
export async function runVideoCommand(ctx: VideoCallContext, id: string, input: Input, host: VideoCommandHost): Promise<{ text: string }> {
  const cmd = editorCommand(id);
  if (!cmd) throw unknownCommand(id);
  const args = input ?? {};
  if (!cmd.edit && !cmd.run) throw new VideoToolError(`The editor command "${id}" has nothing to run.`);
  if (cmd.needs === "workspace") return { text: await cmd.run!({ ctx, input: args, host }) };
  if (cmd.edit) {
    const text = await runEdit(ctx, (timeline, compId, target) => {
      const shell = shellOf(target);
      if (cmd.needs === "editor" && !shellOnScreen(target)) throw new VideoToolError(NO_EDITOR);
      const player = cmd.needs === "player" ? playerOf(target) : null;
      return cmd.edit!(timeline, compId, args, { ctx, input: args, host, target, shell, player });
    });
    return { text };
  }
  const target = await host.target(ctx);
  const shell = shellOf(target);
  if (cmd.needs === "editor" && !shellOnScreen(target)) throw new VideoToolError(NO_EDITOR);
  const player = cmd.needs === "player" ? playerOf(target) : null;
  return { text: await cmd.run!({ ctx, input: args, host, target, shell, player }) };
}

/** The catalog `editor {action: "list"}` returns: ids, arguments and what each one does. */
export function editorCommandsText(group?: string): string {
  const groups: CommandGroup[] = ["history", "selection", "timeline", "clip", "effect", "track", "marker", "comment", "view", "layout", "player", "project", "render"];
  const wanted = group ? groups.filter((g) => g === group) : groups;
  if (group && !wanted.length) return `There is no group "${group}". Groups: ${groups.join(", ")}.`;
  const shown = group ? EDITOR_COMMANDS.filter((c) => c.group === group) : EDITOR_COMMANDS;
  const lines = [
    `The editor's own commands (${shown.length}). Run one with editor {"action":"run","command":"<id>","input":{…}}, or several in {"commands":[{…}]} as one undo step. Clips, tracks, markers and comments take the ids that snapshot shows; the project commands take project (a slug or name) and act on the open one when it is left out.`,
  ];
  for (const g of wanted) {
    const list = EDITOR_COMMANDS.filter((c) => c.group === g);
    if (!list.length) continue;
    lines.push("", `## ${g}`);
    for (const c of list) lines.push(`- ${c.id} ${c.args}${c.readOnly ? " [reads]" : ""} — ${c.title}`);
  }
  return lines.join("\n");
}