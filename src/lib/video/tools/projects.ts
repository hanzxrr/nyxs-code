// Finding, opening and creating video projects.

import { VideoToolError } from "@/lib/video/agentEdits";
import { adoptProject, createFromMedia, createProject, listProjects, type VideoProjectInfo } from "@/lib/video/videoApi";
import { noteSeen, openProjectFor, readVideoLog, targetFor, workspaceFor, type VideoTarget } from "@/lib/video/videoControl";
import { type VideoToolDef, schema } from "./toolDef";
import { clip, absolute } from "./shared";
import { ensureRuntime } from "./jobs";
import { snapshotText } from "./describe";

const FORMAT_PRESETS = {
  landscape: { width: 1920, height: 1080 },
  "4k": { width: 3840, height: 2160 },
  vertical: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  portrait: { width: 1080, height: 1350 },
} as const;

function describeProject(p: VideoProjectInfo): string {
  const comps = p.compositions.map((c) => `${c.id} ${c.width}×${c.height} ${c.fps}fps ${c.durationInFrames}f`).join("; ");
  return `${p.slug} ("${p.name}", ${p.kind}${p.installed ? "" : ", not installed"}): ${comps || "no compositions"}`;
}

function afterOpen(t: VideoTarget, verb: string): string {
  const where = t.kind === "live" ? "It is open in the Video view." : "The chat isn't on screen (or the view couldn't open), so the agent edits it out of sight and it shows when the user opens it.";
  return `${verb} videos/${t.slug}. ${where}\n\n${snapshotText(t)}`;
}

export const PROJECT_TOOLS: VideoToolDef[] = [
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
];
