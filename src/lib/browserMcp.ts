import { BROWSER_MCP_SERVER, BROWSER_TOOLS, type BrowserStepGate } from "@/lib/browserTools";
import { sessionToolsFor, SESSIONS_MCP_SERVER } from "@/lib/sessionTools";
import { mcpNamer, projectPromptFor } from "@/lib/projects/projectPrompt";
import { CHAT_MCP_SERVER, gatedTurnFor, handleChatMcp, permissionDenied, turnAskUser } from "@/lib/chatMcp";
import { roomMailForToolResult } from "@/lib/room/roomMail";
import { handleComputerMcp } from "@/lib/computerMcp";
import { COMPUTER_MCP_SERVER } from "@/tools/Computer/actions";
import { chatInPlanMode } from "@/lib/video/videoChats";
import { loadVideoTools, VIDEO_MCP_SERVER, VIDEO_RULES, videoCallReadOnly } from "@/lib/videoToolCatalog";
import { handleMusicMcp } from "@/lib/musicMcp";
import { MUSIC_MCP_SERVER } from "@/tools/Music/tool";
import { handleWhatsAppMcp } from "@/lib/whatsappMcp";
import { WHATSAPP_MCP_SERVER } from "@/tools/WhatsApp/tool";
import { connectorMcpHandler, lentAskUser } from "@/lib/connectorsMcp";
import { handleCodeSearchMcp } from "@/lib/codeSearchMcp";
import { CODE_SEARCH_MCP_SERVER } from "@/tools/toolNames";
import { handleArtifactsMcp } from "@/lib/artifacts/artifactsMcp";
import { ARTIFACTS_MCP_SERVER } from "@/lib/artifacts/names";
import { MEMORY_MCP_SERVER } from "@/lib/memory/names";
import { handleMemoryMcp } from "@/lib/memory/memoryMcp";
import { handleImageGenMcp } from "@/lib/imageGenMcp";
import { IMAGE_GEN_MCP_SERVER } from "@/tools/ImageGen/tool";

// The built-in browser as an MCP server that Nyxs hosts itself, for Claude Code. The CLI is
// started with `--mcp-config {"mcpServers":{"nyxs-browser":{"type":"sdk",...}}}` and sends each
// JSON-RPC message to us in an `mcp_message` control request; the answer goes back the same way.

type Json = Record<string, unknown>;

const PROTOCOL_VERSION = "2025-06-18";

const INSTRUCTIONS =
  "Nyxs' built-in browser, the Preview panel the user sees next to the chat. Use it for websites and to check your work in the running app: " +
  "navigate to a site or to the dev server (start it first if needed; it returns what the page shows), snapshot or find to read the page, " +
  "click/fill/fill_form/press_key to use it (each reports what changed), upload to send files from this computer to a file field or drop area, batch to run several steps in one call, " +
  "console_logs for runtime errors, network for what a request got back, viewport to see it as on a phone or tablet, profile for why a page is slow or stutters, and screenshot/zoom for visuals. Both local pages (localhost, HTML files) and websites can be read and driven.";

function reply(id: unknown, result: Json): Json {
  return { jsonrpc: "2.0", id, result };
}

function failure(id: unknown, code: number, message: string): Json {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

/** Answers one JSON-RPC message for the browser MCP server, from the agent of `chat`. */
export async function handleBrowserMcp(message: Json, chat?: string): Promise<Json> {
  const { id, method } = message;
  const params = (message.params ?? {}) as Json;
  // Notifications ("notifications/initialized") get no answer of their own; the CLI only
  // needs the control request acknowledged.
  if (id === undefined || id === null) return { jsonrpc: "2.0", id: 0, result: {} };
  switch (method) {
    case "initialize":
      return reply(id, {
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: BROWSER_MCP_SERVER, version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, {
        tools: BROWSER_TOOLS.map((def) => ({
          name: def.name,
          description: def.description,
          inputSchema: def.inputSchema,
          annotations: { readOnlyHint: def.readOnly },
        })),
      });
    case "tools/call": {
      const def = BROWSER_TOOLS.find((d) => d.name === params.name);
      if (!def) return failure(id, -32602, `Unknown tool: ${String(params.name)}`);
      const args = (params.arguments ?? {}) as Json;
      // Headless Antigravity and Codex are let through to every call (they don't ask), so the
      // chat's own permission mode decides here: reading the page goes, acting on it may ask.
      const agy = gatedTurnFor(params, chat);
      const agyGate = agy?.gate;
      const denial = (name: string) => `Permission denied by the user for this ${name} action.`;
      // A batch is asked for step by step, under each step's own name.
      if (agyGate && def.name !== "batch" && !(await agyGate(`mcp__${BROWSER_MCP_SERVER}__${def.name}`, args))) {
        return permissionDenied(id, def.name);
      }
      const stepGate: BrowserStepGate | undefined = agyGate
        ? async (step, input) => ((await agyGate(`mcp__${BROWSER_MCP_SERVER}__${step.name}`, input)) ? null : denial(step.name))
        : undefined;
      try {
        const target = chat ?? agy?.chatKey;
        // The chat's question card, lent by its turn: Claude Code and Codex lend it to Nyxs'
        // servers, the ACP agents register it with their turn.
        const out = await def.run(args, target, stepGate, lentAskUser(target) ?? turnAskUser(target));
        const content: Json[] = [{ type: "text", text: out.text }];
        if (out.image) content.push({ type: "image", data: out.image.data, mimeType: out.image.mediaType });
        return reply(id, { content });
      } catch (e) {
        return reply(id, { content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true });
      }
    }
    default:
      return failure(id, -32601, `Method not found: ${String(method)}`);
  }
}

const SESSIONS_INSTRUCTIONS =
  "The user's sessions in Nyxs: the other conversations listed in its Recents, each with its own agent. " +
  "When the user asks to create, start or open a new session (\"nueva sesión\", often typed \"sesion\" or \"secion\"), use create_session straight away: " +
  "it makes a real session the user sees nested under this one, unlike your own sub-agents, and its first reply comes back here as a message. " +
  "list_sessions, read_session, send_to_session, rename_session and archive_session act on the existing ones.";

/** Answers one JSON-RPC message for the sessions MCP server, from the agent of `chat`. */
export async function handleSessionsMcp(message: Json, chat?: string): Promise<Json> {
  const { id, method } = message;
  const params = (message.params ?? {}) as Json;
  if (id === undefined || id === null) return { jsonrpc: "2.0", id: 0, result: {} };
  switch (method) {
    case "initialize":
      return reply(id, {
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: SESSIONS_MCP_SERVER, version: "1.0.0" },
        // A project's session learns its role here too: not every CLI gets Nyxs's system prompt.
        instructions: [SESSIONS_INSTRUCTIONS, projectPromptFor(chat, mcpNamer(""))].filter(Boolean).join("\n\n"),
      });
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, {
        tools: sessionToolsFor(chat).map((def) => ({
          name: def.mcpName,
          description: def.description,
          inputSchema: def.inputSchema,
          annotations: { readOnlyHint: def.readOnly },
          ...(def.alwaysLoad ? { _meta: { "anthropic/alwaysLoad": true } } : {}),
        })),
      });
    case "tools/call": {
      const def = sessionToolsFor(chat).find((d) => d.mcpName === params.name);
      if (!def) return failure(id, -32602, `Unknown tool: ${String(params.name)}`);
      // The CLI asked the user already, through its own permission prompt.
      try {
        const text = await def.run((params.arguments ?? {}) as Json, { chat });
        return reply(id, { content: [{ type: "text", text }] });
      } catch (e) {
        return reply(id, { content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true });
      }
    }
    default:
      return failure(id, -32601, `Method not found: ${String(method)}`);
  }
}

const VIDEO_INSTRUCTIONS =
  "Nyxs' video editor, the Video view the user sees next to the chat, with its timeline, inspector and player. Use it to make and edit videos: " +
  "list_projects, open_project or create_project to start (the view opens by itself), snapshot or find to read the project, screenshot to SEE a frame, and the edit tools " +
  "(add_clip, update_clip, split_clips, track, keyframe, captions, remove_silences…), each of which reports what changed and is one step of the undo the user also has. " +
  "apply lays out a whole edit or changes many clips in one call and one undo step, and guide has the schema and how to make it look good. Render only when the user wants the file. " +
  VIDEO_RULES;

/** Answers one JSON-RPC message for the video MCP server, from the agent of `chat`. */
export async function handleVideoMcp(message: Json, chat?: string): Promise<Json> {
  const { id, method } = message;
  const params = (message.params ?? {}) as Json;
  if (id === undefined || id === null) return { jsonrpc: "2.0", id: 0, result: {} };
  switch (method) {
    case "initialize":
      return reply(id, {
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: VIDEO_MCP_SERVER, version: "1.0.0" },
        instructions: VIDEO_INSTRUCTIONS,
      });
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, {
        tools: (await loadVideoTools()).VIDEO_TOOLS.map((def) => ({
          name: def.name,
          description: def.description,
          inputSchema: def.inputSchema,
          annotations: { readOnlyHint: def.readOnly },
        })),
      });
    case "tools/call": {
      const def = (await loadVideoTools()).VIDEO_TOOLS.find((d) => d.name === params.name);
      if (!def) return failure(id, -32602, `Unknown tool: ${String(params.name)}`);
      const args = (params.arguments ?? {}) as Json;
      const refuse = (text: string) => reply(id, { content: [{ type: "text", text }], isError: true });
      const agy = gatedTurnFor(params, chat);
      const asking = chat ?? agy?.chatKey;
      const readOnly = videoCallReadOnly(def.name, args);
      // Not every CLI's plan mode reaches its MCP tools, so it is checked here as well.
      if (!readOnly && chatInPlanMode(asking)) return refuse(`${def.name} is blocked: plan mode is active, so nothing in the project may change yet. You can still read the project and look at frames.`);
      if (!readOnly && agy?.gate && !(await agy.gate(`mcp__${VIDEO_MCP_SERVER}__${def.name}`, args))) {
        return permissionDenied(id, def.name);
      }
      try {
        const out = await def.run(args, { chat: asking });
        const content: Json[] = [{ type: "text", text: out.text }];
        if (out.image) content.push({ type: "image", data: out.image.data, mimeType: out.image.mediaType });
        return reply(id, { content });
      } catch (e) {
        return refuse(e instanceof Error ? e.message : String(e));
      }
    }
    default:
      return failure(id, -32601, `Method not found: ${String(method)}`);
  }
}

type McpHandler = (message: Json, chat?: string) => Promise<Json>;

/** Puts each tool call to `server` through the chat's permission check when the agent calling
 *  doesn't ask the user itself (see gatedTurnFor); for the servers that don't check their calls
 *  in their own way (the browser's batches step by step, plan mode's messages). */
function withTurnGate(server: string, handler: McpHandler): McpHandler {
  return async (message, chat) => {
    const params = (message.params ?? {}) as Json;
    if (message.method === "tools/call" && message.id != null) {
      const gate = gatedTurnFor(params, chat)?.gate;
      if (gate && !(await gate(`mcp__${server}__${String(params.name)}`, (params.arguments ?? {}) as Json))) return permissionDenied(message.id, String(params.name));
    }
    return handler(message, chat);
  };
}

/** The MCP servers Nyxs hosts for an agent's chat. `chat` is the chat the agent runs in, so its
 *  tools act on that chat alone (unset for an agent with one config for every chat). */
export const HOSTED_MCP_SERVERS: Record<string, McpHandler> = {
  [BROWSER_MCP_SERVER]: handleBrowserMcp,
  [SESSIONS_MCP_SERVER]: withTurnGate(SESSIONS_MCP_SERVER, handleSessionsMcp),
  [CHAT_MCP_SERVER]: handleChatMcp,
  [COMPUTER_MCP_SERVER]: handleComputerMcp,
  [VIDEO_MCP_SERVER]: handleVideoMcp,
  [MUSIC_MCP_SERVER]: withTurnGate(MUSIC_MCP_SERVER, handleMusicMcp),
  [IMAGE_GEN_MCP_SERVER]: withTurnGate(IMAGE_GEN_MCP_SERVER, handleImageGenMcp),
  [WHATSAPP_MCP_SERVER]: withTurnGate(WHATSAPP_MCP_SERVER, handleWhatsAppMcp),
  [CODE_SEARCH_MCP_SERVER]: withTurnGate(CODE_SEARCH_MCP_SERVER, handleCodeSearchMcp),
  [ARTIFACTS_MCP_SERVER]: withTurnGate(ARTIFACTS_MCP_SERVER, handleArtifactsMcp),
  [MEMORY_MCP_SERVER]: withTurnGate(MEMORY_MCP_SERVER, handleMemoryMcp),
};

/** The handler of a hosted server: one of Nyxs' own, else one of the user's connectors. */
export function hostedMcpHandler(name: string): McpHandler | undefined {
  const handler = Object.hasOwn(HOSTED_MCP_SERVERS, name) ? HOSTED_MCP_SERVERS[name] : connectorMcpHandler(name);
  return handler && withRoomNews(handler);
}

/** Ends a tool's result with what the project's room has for the session, for the agents that
 *  can't be written to during their turn (roomMailForToolResult answers null for the rest). */
function withRoomNews(handler: McpHandler): McpHandler {
  return async (message, chat) => {
    const answer = await handler(message, chat);
    const asking = chat ?? (message.method === "tools/call" ? gatedTurnFor((message.params ?? {}) as Json, chat)?.chatKey : undefined);
    const content = (answer.result as { content?: unknown } | undefined)?.content;
    if (message.method !== "tools/call" || !asking || !Array.isArray(content)) return answer;
    const news = roomMailForToolResult(asking);
    return news ? { ...answer, result: { ...(answer.result as Json), content: [...content, { type: "text", text: news }] } } : answer;
  };
}
