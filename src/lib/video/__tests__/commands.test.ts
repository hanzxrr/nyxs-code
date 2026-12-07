import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const files = new Map<string, string>();

vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown>) => {
    const key = `${String(args?.workspace)}|${String(args?.slug)}`;
    const info = { slug: "demo", name: "Demo", kind: "nyxs", path: "/w/videos/demo", compositions: [], installed: true, updatedAt: 0 };
    if (cmd === "video_list_projects") {
      const workspace = String(args?.workspace);
      return [...files.keys()].filter((file) => file.startsWith(`${workspace}|`)).map((file) => ({ ...info, slug: file.slice(workspace.length + 1) }));
    }
    if (cmd === "video_read_timeline") {
      const text = files.get(key);
      if (text === undefined) throw new Error("no such project");
      return text;
    }
    if (cmd === "video_write_timeline") {
      files.set(key, args.json as string);
      return undefined;
    }
    if (cmd === "video_rename_project") return { ...info, name: args.name, slug: args.slug };
    if (cmd === "video_duplicate_project") return { ...info, slug: "demo-copy", name: args.name };
    if (cmd === "video_install") return { ...info, installed: true };
    if (cmd === "video_check_scene") return { ok: true, errors: [] };
    if (cmd === "video_reveal_project" || cmd === "video_convert_to_light" || cmd === "video_delete_project" || cmd === "video_open_output" || cmd === "agent_open_path") return undefined;
    throw new Error(`unexpected command ${cmd}`);
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));
vi.mock("@/lib/video/videoOpen", () => ({
  OPEN_VIDEO_EVENT: "nyxs:open-video",
  takePendingVideoOpen: () => null,
  requestVideoOpen: () => undefined,
}));
vi.mock("@/lib/workspace", () => ({ loadWorkspace: () => "/w" }));

import { invoke } from "@/lib/ipc";
import { VIDEO_TOOLS } from "@/lib/videoTools";
import { addCommentTo } from "../comments";
import { EDITOR_COMMANDS, editorCommand, editorCommandsText, runVideoCommand, type VideoCommandHost } from "../commands";
import { registerVideoConfirmHost } from "../confirm";
import { emptyTimeline, type Clip, type Timeline } from "../timelineSchema";
import { resetTimelineStoreForTests, setTimelineIo, timelineActions } from "../timelineStore";
import { VideoToolError } from "../agentEdits";
import { resetVideoControlForTests, targetFor } from "../videoControl";

const ctx = { chat: "chat-a", workspace: "/w" };

const host: VideoCommandHost = {
  target: (c) => targetFor(c),
  runTool: async (name, args, c) => {
    const def = VIDEO_TOOLS.find((d) => d.name === name);
    if (!def) throw new Error(`no tool ${name}`);
    return (await def.run(args, c)).text;
  },
};

function fixture(): Timeline {
  const tl = emptyTimeline({ width: 1280, height: 720, fps: 30, durationInFrames: 300 });
  const comp = tl.compositions[0];
  const text = comp.tracks.find((t) => t.kind === "text")!;
  text.clips.push({
    id: "txt",
    type: "text",
    from: 0,
    durationInFrames: 90,
    text: "Hola",
    style: { fontFamily: "Inter", fontSize: 64, fontWeight: 700, color: "#ffffff", align: "center" },
    effects: [{ kind: "blur", amount: 2 }, { kind: "sepia", amount: 1 }],
  } as Clip);
  comp.markers.push({ id: "mk", frame: 40, label: "cut" });
  return addCommentTo(tl, comp.id, { frame: 10, note: "old note", author: "user" }).timeline;
}

function seed(): Timeline {
  const tl = fixture();
  files.set("/w|demo", `${JSON.stringify(tl, null, 2)}\n`);
  return tl;
}

function sampleFor(trackId: string): Record<string, Record<string, unknown>> {
  return {
    "history.undo": {},
    "history.redo": {},
    "selection.clips": { clip_ids: ["txt"] },
    "selection.all": {},
    "selection.clear": {},
    "selection.track": { track_id: trackId },
    "selection.marker": { marker_id: "mk" },
    "playhead.set": { frame: 12 },
    "composition.show": { composition_id: "Main" },
    "composition.update": { name: "Main 2" },
    "timeline.markIn": {},
    "timeline.markOut": {},
    "timeline.inOut": { in: 5, out: 20 },
    "timeline.trimToInOut": {},
    "timeline.repair": {},
    "clip.copy": { clip_ids: ["txt"] },
    "clip.cut": { clip_ids: ["txt"] },
    "clip.paste": {},
    "clip.deleteSelection": {},
    "clip.duplicateSelection": {},
    "clip.nudge": { frames: 5 },
    "clip.splitAtPlayhead": {},
    "clip.showProperties": { clip_id: "txt" },
    "clip.update": { clip_id: "txt", patch: { opacity: 0.5 } },
    "clip.transition": { clip_id: "txt", kind: "fade", durationInFrames: 10 },
    "effect.move": { clip_id: "txt", index: 0, to: 1 },
    "track.add": { kind: "overlay", name: "Extra" },
    "track.remove": { track_id: trackId },
    "track.rename": { track_id: trackId, name: "Titles" },
    "track.move": { track_id: trackId, index: 1 },
    "track.set": { track_id: trackId, hidden: true },
    "track.height": { track_id: trackId, height: 90 },
    "marker.add": { frame: 20, label: "new" },
    "marker.toggle": {},
    "marker.update": { marker_id: "mk", label: "new" },
    "marker.remove": { marker_id: "mk" },
    "comment.update": { comment: "#1", note: "new note" },
    "view.zoom": { zoom: "fit" },
    "view.snapping": { on: true },
    "view.trackSize": { size: "M" },
    "view.panel": { panel: "inspector", open: true },
    "layout.get": {},
    "layout.set": { timeline: 220 },
    "layout.reset": {},
    "player.fullscreen": { on: true },
    "project.list": {},
    "project.rename": { name: "Demo 2" },
    "project.duplicate": { name: "Demo copy" },
    "project.reveal": {},
    "project.convert": {},
    "project.install": {},
    "project.delete": {},
    "render.list": { project: "demo" },
    "render.open": { project: "demo" },
    "render.reveal": { project: "demo" },
    "render.clearFinished": {},
  };
}

/** Commands that legitimately refuse on an empty selection or queue: each says why. */
const REFUSES: Record<string, RegExp> = {
  "timeline.trimToInOut": /no in\/out range/,
  "clip.paste": /clipboard is empty/i,
  "clip.deleteSelection": /Nothing is selected/,
  "clip.duplicateSelection": /Nothing is selected/,
  "clip.nudge": /Nothing is selected/,
  "clip.splitAtPlayhead": /Nothing crosses frame 0/,
  "render.open": /No render was started/,
  "render.reveal": /No render was started/,
};

/** Every store action either has a command or is deliberately the editor's own machinery. */
const ACTION_COMMANDS: Record<string, string> = {
  undo: "history.undo",
  redo: "history.redo",
  setPlayhead: "playhead.set",
  setComposition: "composition.show",
  select: "selection.clips",
  selectAll: "selection.all",
  clearSelection: "selection.clear",
  selectTrack: "selection.track",
  selectMarker: "selection.marker",
  setTrackSize: "view.trackSize",
  setTrackHeight: "track.height",
  setZoom: "view.zoom",
  setSnapping: "view.snapping",
  deleteSelected: "clip.deleteSelection",
  splitAtPlayhead: "clip.splitAtPlayhead",
  duplicateSelected: "clip.duplicateSelection",
  copy: "clip.copy",
  cut: "clip.cut",
  paste: "clip.paste",
  nudge: "clip.nudge",
  updateClip: "clip.update",
  updateComposition: "composition.update",
  setTransition: "clip.transition",
  addTrack: "track.add",
  removeTrack: "track.remove",
  renameTrack: "track.rename",
  moveTrack: "track.move",
  setTrackProps: "track.set",
  toggleMarkerAtPlayhead: "marker.toggle",
  updateMarker: "marker.update",
  removeMarker: "marker.remove",
  markIn: "timeline.markIn",
  markOut: "timeline.markOut",
  setInOut: "timeline.inOut",
  trimToInOut: "timeline.trimToInOut",
  repair: "timeline.repair",
  showProperties: "clip.showProperties",
};

/** The editor's internals: history plumbing, drag gestures and actions with their own tools. */
const UI_ONLY = new Set([
  "apply",
  "commit",
  "beginGesture",
  "updateGesture",
  "endGesture",
  "cancelGesture",
  "restoreView",
  "placeAsset",
  "placeClip",
  "addKeyframe",
  "removeKeyframes",
  "detachAudio",
  "rippleDeleteRanges",
  "freezeFrame",
  "setClipSpeed",
]);

beforeEach(() => {
  files.clear();
  seed();
  vi.mocked(invoke).mockClear();
  resetVideoControlForTests();
  resetTimelineStoreForTests();
  setTimelineIo({
    read: async (w, s) => files.get(`${w}|${s}`) as string,
    write: async (w, s, json) => void files.set(`${w}|${s}`, json),
    watch: () => () => undefined,
  });
});

describe("the editor's command registry", () => {
  it("has a command or a written reason for every timeline action", () => {
    const actions = Object.keys(timelineActions);
    const missing = actions.filter((action) => !ACTION_COMMANDS[action] && !UI_ONLY.has(action));
    expect(missing).toEqual([]);
    expect(Object.keys(ACTION_COMMANDS).filter((action) => !actions.includes(action))).toEqual([]);
    for (const [action, id] of Object.entries(ACTION_COMMANDS)) expect(editorCommand(id), `${action} → ${id}`).toBeDefined();
    for (const internal of UI_ONLY) expect(actions).toContain(internal);
  });

  it("gives every command an id, a group and something to run", () => {
    expect(new Set(EDITOR_COMMANDS.map((c) => c.id)).size).toBe(EDITOR_COMMANDS.length);
    for (const c of EDITOR_COMMANDS) {
      expect(c.id, c.id).toMatch(/^[a-z]+\.[a-zA-Z]+$/);
      expect(c.title.length, c.id).toBeGreaterThan(10);
      expect(!!c.edit !== !!c.run, `${c.id} has exactly one of edit/run`).toBe(true);
    }
  });

  it("lists every command, by group", () => {
    const all = editorCommandsText();
    for (const c of EDITOR_COMMANDS) expect(all, c.id).toContain(c.id);
    const render = editorCommandsText("render");
    expect(render).toContain("render.clearFinished");
    expect(render).not.toContain("clip.paste");
    expect(editorCommandsText("nope")).toMatch(/There is no group/);
  });

  it("runs every command, or refuses with the reason it declares", async () => {
    const off = registerVideoConfirmHost((_request, done) => done(true));
    try {
      for (const cmd of EDITOR_COMMANDS) {
        // Some commands delete clips or tracks: each starts from the same document.
        seed();
        resetVideoControlForTests();
        resetTimelineStoreForTests();
        const tl = JSON.parse(files.get("/w|demo") as string) as Timeline;
        const textTrack = tl.compositions[0].tracks.find((t) => t.kind === "text")!;
        const input = sampleFor(textTrack.id)[cmd.id];
        expect(input, cmd.id).toBeDefined();
        let error: unknown = null;
        try {
          await runVideoCommand(ctx, cmd.id, input, host);
        } catch (e) {
          error = e;
        }
        if (cmd.needs === "editor") {
          expect(error, cmd.id).toBeInstanceOf(VideoToolError);
          expect(String(error), cmd.id).toMatch(/Video view/);
          continue;
        }
        if (cmd.needs === "player") {
          expect(error, cmd.id).toBeInstanceOf(VideoToolError);
          expect(String(error), cmd.id).toMatch(/live player/);
          continue;
        }
        const refuses = REFUSES[cmd.id];
        if (refuses) {
          expect(error, cmd.id).toBeInstanceOf(VideoToolError);
          expect(String(error), cmd.id).toMatch(refuses);
        } else {
          expect(error, cmd.id).toBeNull();
        }
      }
    } finally {
      off();
    }
  });

  it("only names commands that exist", () => {
    const ids = new Set(EDITOR_COMMANDS.map((c) => c.id));
    const bad: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name !== "__tests__") walk(path);
          continue;
        }
        if (!/\.(ts|tsx)$/.test(name)) continue;
        const text = readFileSync(path, "utf8");
        for (const match of text.matchAll(/(?:runVideoCommand|editorCommand)\(\s*[^,()]+,\s*"([^"]+)"/g)) {
          if (!ids.has(match[1])) bad.push(`${path}: ${match[1]}`);
        }
      }
    };
    walk("src/components/video");
    walk("src/lib");
    expect(bad).toEqual([]);
  });
});

describe("the gaps the registry closes", () => {
  const run = (id: string, input: Record<string, unknown> = {}) => runVideoCommand(ctx, id, input, host);

  it("moves an effect up the list, as the inspector's arrow does", async () => {
    await run("effect.move", { clip_id: "txt", index: 0, to: 1 });
    const tl = JSON.parse(files.get("/w|demo") as string) as Timeline;
    const clip = tl.compositions[0].tracks.flatMap((t) => t.clips).find((c) => c.id === "txt")!;
    expect(clip.effects?.map((e) => e.kind)).toEqual(["sepia", "blur"]);
  });

  it("copies and pastes through the same clipboard the timeline uses", async () => {
    await run("clip.copy", { clip_ids: ["txt"] });
    const out = await run("clip.paste", { frame: 100 });
    expect(out.text).toMatch(/Pasted 1 clip/);
    const tl = JSON.parse(files.get("/w|demo") as string) as Timeline;
    const texts = tl.compositions[0].tracks.flatMap((t) => t.clips).filter((c) => c.type === "text");
    expect(texts).toHaveLength(2);
    expect(texts.some((c) => c.from === 100)).toBe(true);
  });

  it("rewrites a comment's note", async () => {
    await run("comment.update", { comment: "#1", note: "better now" });
    const tl = JSON.parse(files.get("/w|demo") as string) as Timeline;
    expect(tl.compositions[0]?.comments?.[0]?.note).toBe("better now");
  });

  it("renames a project and asks before deleting one", async () => {
    expect((await run("project.rename", { name: "Demo 2" })).text).toMatch(/Renamed/);
    let asked = 0;
    const off = registerVideoConfirmHost((request, done) => {
      asked++;
      expect(request.kind).toBe("delete-project");
      done(false);
    });
    try {
      await expect(run("project.delete")).rejects.toThrow(/didn't confirm/);
      expect(asked).toBe(1);
    } finally {
      off();
    }
  });

  it("says where the editor-only commands need the project", async () => {
    await expect(run("layout.set", { timeline: 200 })).rejects.toThrow(/Video view/);
    await expect(run("player.fullscreen", { on: true })).rejects.toThrow(/live player/);
  });
});