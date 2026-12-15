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
import { builtinVideoToolName, VIDEO_MCP_SERVER } from "@/lib/videoToolCatalog";

// The agent's control of the video editor. One set of definitions serves the built-in models
// (src/tools/Video) and the agents with their own CLI, which reach them through the `nyxs-video`
// MCP server Nyxs hosts (src/lib/browserMcp.ts), as the browser's do. Routing, undo and who wins
// over whom are in src/lib/video/videoControl.ts. What the app needs before these load (names,
// which ones only read, the CLI agents' prompt) is in src/lib/videoToolCatalog.ts.

export { planText } from "@/lib/video/tools/review";
export type { VideoToolDef, VideoToolResult } from "@/lib/video/tools/toolDef";
export { builtinVideoToolName, CLI_VIDEO_PROMPT, VIDEO_MCP_SERVER, VIDEO_RULES } from "@/lib/videoToolCatalog";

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

const BY_NAME = new Map<string, VideoToolDef>();

for (const def of VIDEO_TOOLS) {
  BY_NAME.set(builtinVideoToolName(def.name), def);
  BY_NAME.set(`mcp__${VIDEO_MCP_SERVER}__${def.name}`, def);
}

/** The video tool behind a tool name, as either kind of agent calls it. */
export function videoToolFor(toolName: string): VideoToolDef | undefined {
  return BY_NAME.get(toolName);
}

/** Whether an editor command (`clip.paste`) only reads, for videoCallReadOnly in the catalog. */
export function editorCommandReadOnly(id: string): boolean {
  return editorCommand(id)?.readOnly === true;
}
