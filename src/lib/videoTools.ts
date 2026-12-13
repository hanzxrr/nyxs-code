import { VideoToolError } from "@/lib/video/agentEdits";
import { editorCommand, editorCommandsText, runVideoCommand, type VideoCommandHost } from "@/lib/video/commands";
import { newId } from "@/lib/video/timelineSchema";
import { targetFor, type VideoCallContext } from "@/lib/video/videoControl";
import { rememberingPublishTools } from "@/lib/video/channelCapture";
import { CHANNEL_TOOLS } from "@/lib/video/channelTool";
import { PUBLISH_TOOLS } from "@/lib/video/publishTool";
import { ASSET_TOOLS } from "@/lib/video/assetLibraryTool";
import { voiceTools } from "@/lib/video/voiceTool";
import { type VideoToolResult, type VideoToolDef, type Json, schema } from "@/lib/video/tools/toolDef";
import { clip, errText, compOf, edit } from "@/lib/video/tools/shared";
import { ensureRuntime, withJob } from "@/lib/video/tools/jobs";
import { OVERVIEW_TOOLS } from "@/lib/video/tools/overview";
import { REVIEW_TOOLS } from "@/lib/video/tools/review";
import { MEDIA_TOOLS } from "@/lib/video/tools/media";
import { PROJECT_TOOLS } from "@/lib/video/tools/projects";
import { VIEW_TOOLS } from "@/lib/video/tools/view";
import { CLIP_TOOLS } from "@/lib/video/tools/clips";
import { SCENE_TOOLS } from "@/lib/video/tools/scenes";
import { FOOTAGE_TOOLS } from "@/lib/video/tools/footage";
import { OUTPUT_TOOLS } from "@/lib/video/tools/output";

// The agent's control of the video editor. One set of definitions serves the built-in models
// (src/tools/Video) and the agents with their own CLI, which reach them through the `nyxs-video`
// MCP server Nyxs hosts (src/lib/browserMcp.ts), as the browser's do. Routing, undo and who wins
// over whom are in src/lib/video/videoControl.ts.

export { planText } from "@/lib/video/tools/review";
export type { VideoToolDef, VideoToolResult } from "@/lib/video/tools/toolDef";

export const VIDEO_MCP_SERVER = "nyxs-video";

/** What keeps an agent from rebuilding the editor out of scripts, as one did for 232 tool calls. */
export const VIDEO_RULES =
  "The loop is snapshot, act, contact_sheet or screenshot, fix. Lay out a whole edit with one apply call; change many clips with apply's where and set. " +
  "These tools replace scripts: don't run the runtime's render.mjs or look inside it, don't write timeline.json by hand or with Python, don't install anything (Playwright, ffmpeg), don't make your own contact sheets (contact_sheet), recordings (record), music (music), sound effects (sfx), narration (voice) or audio analysis (audio_levels), don't start local servers to inspect media, and keep scratch files out of the project. " +
  "open_project and create_project show the project to the user: don't look for another video editor.";

const MAX_BATCH = 50;

/** Every tool, in the order the model reads them. */
export const VIDEO_TOOLS: VideoToolDef[] = [
  ...OVERVIEW_TOOLS,
  ...REVIEW_TOOLS,
  ...MEDIA_TOOLS,
  ...PROJECT_TOOLS,
  ...VIEW_TOOLS,
  ...CLIP_TOOLS,
  ...SCENE_TOOLS,
  ...FOOTAGE_TOOLS,
  ...OUTPUT_TOOLS,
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
