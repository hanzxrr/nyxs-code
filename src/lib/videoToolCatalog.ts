// What the app knows of the agent's video tools before they load: their names, which ones only
// read, and what the agents with their own CLI are told. The tools themselves
// (src/lib/videoTools.ts) bring the editor's whole engine with them, so they load with the first
// turn that may use them, not with the app. A test keeps this list the same as theirs.

export const VIDEO_MCP_SERVER = "nyxs-video";

/** What keeps an agent from rebuilding the editor out of scripts, as one did for 232 tool calls. */
export const VIDEO_RULES =
  "The loop is snapshot, act, contact_sheet or screenshot, fix. Lay out a whole edit with one apply call; change many clips with apply's where and set. " +
  "These tools replace scripts: don't run the runtime's render.mjs or look inside it, don't write timeline.json by hand or with Python, don't install anything (Playwright, ffmpeg), don't make your own contact sheets (contact_sheet), recordings (record), music (music), sound effects (sfx), narration (voice) or audio analysis (audio_levels), don't start local servers to inspect media, and keep scratch files out of the project. " +
  "open_project and create_project show the project to the user: don't look for another video editor.";

/** Added to the system prompt of an agent with its own CLI, as the sessions' note is. */
export const CLI_VIDEO_PROMPT = `# Videos
You run inside Nyxs, which has its own video editor in its Video view, and you drive it with the mcp__${VIDEO_MCP_SERVER}__ tools. When the user asks to make, edit, cut, caption or render a video, or to open one in the editor, use them: they act on the live editor, where the user watches each change and can undo it. Start with mcp__${VIDEO_MCP_SERVER}__guide. When they ask for a short, with or without a topic, or how their channel is going, start with its topic "channel" and mcp__${VIDEO_MCP_SERVER}__channel_read. ${VIDEO_RULES}`;

/** Every video tool by its short name, and whether it only reads (`VideoToolDef.readOnly`), in
 *  the order the model reads them. */
export const VIDEO_TOOL_CATALOG: readonly { name: string; readOnly: boolean }[] = [
  { name: "guide", readOnly: true },
  { name: "apply", readOnly: false },
  { name: "snapshot", readOnly: true },
  { name: "find", readOnly: true },
  { name: "screenshot", readOnly: true },
  { name: "screenshot_editor", readOnly: true },
  { name: "contact_sheet", readOnly: true },
  { name: "check", readOnly: true },
  { name: "second_look", readOnly: false },
  { name: "audio_levels", readOnly: true },
  { name: "transcript", readOnly: true },
  { name: "proxy", readOnly: true },
  { name: "record", readOnly: false },
  { name: "music", readOnly: false },
  { name: "sfx", readOnly: false },
  { name: "sound_library", readOnly: false },
  { name: "loudness", readOnly: false },
  { name: "console_logs", readOnly: true },
  { name: "list_projects", readOnly: true },
  { name: "open_project", readOnly: true },
  { name: "create_project", readOnly: false },
  { name: "open_file", readOnly: false },
  { name: "library", readOnly: true },
  { name: "set_view", readOnly: true },
  { name: "transport", readOnly: true },
  { name: "compare", readOnly: true },
  { name: "seek", readOnly: true },
  { name: "set_in_out", readOnly: true },
  { name: "wait_for_frame", readOnly: true },
  { name: "add_clip", readOnly: false },
  { name: "update_clip", readOnly: false },
  { name: "move_clips", readOnly: false },
  { name: "trim_clip", readOnly: false },
  { name: "split_clips", readOnly: false },
  { name: "duplicate_clips", readOnly: false },
  { name: "delete_clips", readOnly: false },
  { name: "track", readOnly: false },
  { name: "marker", readOnly: false },
  { name: "comment", readOnly: false },
  { name: "keyframe", readOnly: false },
  { name: "set_transition", readOnly: false },
  { name: "effect", readOnly: false },
  { name: "update_composition", readOnly: false },
  { name: "select", readOnly: true },
  { name: "undo", readOnly: false },
  { name: "redo", readOnly: false },
  { name: "import_media", readOnly: false },
  { name: "add_scene", readOnly: false },
  { name: "check_scene", readOnly: true },
  { name: "detach_audio", readOnly: false },
  { name: "freeze_frame", readOnly: false },
  { name: "set_speed", readOnly: false },
  { name: "trim_to_in_out", readOnly: false },
  { name: "remove_silences", readOnly: false },
  { name: "reframe", readOnly: false },
  { name: "cut_by_transcript", readOnly: false },
  { name: "captions", readOnly: false },
  { name: "render", readOnly: false },
  { name: "render_status", readOnly: true },
  { name: "still", readOnly: false },
  { name: "export_standalone", readOnly: false },
  { name: "editor", readOnly: false },
  { name: "batch", readOnly: false },
  { name: "voice", readOnly: false },
  { name: "voices", readOnly: true },
  { name: "voice_add", readOnly: false },
  { name: "voice_mark", readOnly: false },
  { name: "publish_list", readOnly: true },
  { name: "publish_save", readOnly: false },
  { name: "publish_plan", readOnly: false },
  { name: "publish_delete", readOnly: false },
  { name: "publish_review", readOnly: false },
  { name: "channel_read", readOnly: true },
  { name: "channel_save", readOnly: false },
  { name: "channel_results", readOnly: false },
  { name: "channel_review", readOnly: true },
  { name: "channel_weekly", readOnly: false },
  { name: "channel_delete", readOnly: false },
  { name: "asset_library", readOnly: false },
  { name: "asset_web_search", readOnly: true },
  { name: "asset_import", readOnly: false },
];

/** Name of a video tool for the built-in models: "add_clip" → "VideoAddClip". */
export function builtinVideoToolName(name: string): string {
  return "Video" + name.split("_").map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
}

const READ_ONLY = new Map(VIDEO_TOOL_CATALOG.map((t) => [t.name, t.readOnly]));

/** The built-in models' names of every video tool. */
export const BUILTIN_VIDEO_TOOL_NAMES: ReadonlySet<string> = new Set(VIDEO_TOOL_CATALOG.map((t) => builtinVideoToolName(t.name)));

const SHORT_NAMES = new Map<string, string>();
for (const { name } of VIDEO_TOOL_CATALOG) {
  SHORT_NAMES.set(builtinVideoToolName(name), name);
  SHORT_NAMES.set(`mcp__${VIDEO_MCP_SERVER}__${name}`, name);
}

/** The video tool behind a tool name as either kind of agent calls it ("VideoAddClip",
 *  "mcp__nyxs-video__add_clip"): its short name, "add_clip". */
export function videoToolNameOf(toolName: string): string | undefined {
  return SHORT_NAMES.get(toolName);
}

/** The built-in names plan mode blocks: everything that changes the project. */
export function videoEditToolNames(): string[] {
  return VIDEO_TOOL_CATALOG.filter((t) => !t.readOnly).map((t) => builtinVideoToolName(t.name));
}

type VideoTools = typeof import("@/lib/videoTools");

let loaded: VideoTools | null = null;
let loading: Promise<VideoTools> | null = null;

/** The video tools, loaded the first time they're asked for. */
export function loadVideoTools(): Promise<VideoTools> {
  loading ??= import("@/lib/videoTools").then((m) => (loaded = m));
  return loading;
}

/** The video tools if {@link loadVideoTools} has brought them in, else null. */
export function loadedVideoTools(): VideoTools | null {
  return loaded;
}

/** A call that only reads: a tool marked so, a batch of only such tools, or an editor call whose
 *  commands all only read. Which editor commands read is known once the tools have loaded (every
 *  turn that offers them loads them first); before, only listing them counts. */
export function videoCallReadOnly(name: string, input: unknown): boolean {
  if (name === "editor") {
    const i = (input ?? {}) as { action?: unknown; command?: unknown; commands?: unknown };
    if (i.action === "list") return true;
    const steps = Array.isArray(i.commands) ? i.commands : typeof i.command === "string" ? [{ command: i.command }] : [];
    const readOnly = loaded?.editorCommandReadOnly;
    return !!readOnly && steps.length > 0 && steps.every((step) => readOnly(String((step as { command?: unknown } | null)?.command ?? "")));
  }
  if (name !== "batch") return READ_ONLY.get(name) ?? false;
  const actions = (input as { actions?: unknown } | null)?.actions;
  return Array.isArray(actions) && actions.length > 0 && actions.every((a) => {
    const tool = String((a as { tool?: unknown } | null)?.tool ?? "");
    const step = videoToolNameOf(tool) ?? (READ_ONLY.has(tool) ? tool : undefined);
    return !!step && step !== "batch" && READ_ONLY.get(step) === true;
  });
}

/** What the chat shows for a video tool call: "add_clip · text". */
export function describeVideoCall(name: string, input: Record<string, unknown>): string {
  if (name === "editor") {
    const what = Array.isArray(input.commands) ? `${input.commands.length} commands` : typeof input.command === "string" ? input.command : String(input.action ?? "");
    return `editor · ${what}`.slice(0, 80);
  }
  const count = (v: unknown, many: string) => (Array.isArray(v) ? (v.length === 1 ? String(v[0]) : `${v.length} ${many}`) : undefined);
  const inner = input.clip as { type?: unknown; text?: unknown } | undefined;
  const what =
    input.project ?? input.name ?? input.clip_id ?? count(input.clip_ids, "clips") ?? (inner?.text ?? inner?.type) ?? input.file ?? input.track_id ?? input.query ?? input.path ??
    input.timecode ?? input.frame ?? input.action ?? (Array.isArray(input.actions) ? `${input.actions.length} actions` : undefined) ?? count(input.paths, "files") ?? count(input.sounds, "sounds") ?? count(input.lines, "lines") ?? input.format ?? "";
  const detail = String(what).replace(/\s+/g, " ").slice(0, 80);
  return detail ? `${name} · ${detail}` : name;
}
