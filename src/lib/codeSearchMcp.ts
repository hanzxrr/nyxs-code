import { CODE_SEARCH_DESCRIPTION, deniedReadIn, HISTORY_SEARCH_DESCRIPTION, searchCodeText, searchHistoryText } from "@/lib/codeSearch";
import { HISTORY_KINDS } from "@/lib/rag";
import { sessionBridge } from "@/lib/sessionBridge";
import { loadWorkspace } from "@/lib/workspace";
import { CODE_SEARCH_MCP_SERVER, CODE_SEARCH_MCP_TOOL, HISTORY_SEARCH_TOOL_NAME } from "@/tools/toolNames";
import { chatSearchEnabled } from "@/lib/memorySettings";

// The project's searches as an MCP server Nyxs hosts, so the CLI agents (Claude Code, Codex,
// Grok, the ACP ones) have them as the built-in models do: its code (keyword index plus the
// semantic one, code_search.rs) and its history (past sessions, memories, commits,
// history_index.rs).

type Json = Record<string, unknown>;

const PROTOCOL_VERSION = "2025-06-18";

const INSTRUCTIONS =
  "Search the open project's code by name and by meaning at once with search_code: it finds where something is implemented, defined or used when you don't know the file, " +
  "including exact names and the words inside them. Whenever you don't know which file holds something, call search_code FIRST, before any Grep, Glob or Explore agent: " +
  "one query replaces guessing words over several Greps. Use Grep only for exact names you already know and for every occurrence of a literal string or a regex. " +
  "search_history finds what happened before in the project (past sessions and their summaries, saved memories, commits): use it when the user refers to earlier work.";

const CODE_SCHEMA: Json = {
  type: "object",
  properties: {
    query: { type: "string", description: "A name, or words for what the code you're looking for does." },
    limit: { type: "integer", minimum: 1, maximum: 50, description: "How many passages to return (default from settings)." },
    path: { type: "string", description: 'A folder, file or glob to search within ("src/lib", "*.tsx").' },
  },
  required: ["query"],
  additionalProperties: false,
};

const HISTORY_SCHEMA: Json = {
  type: "object",
  properties: {
    query: { type: "string", description: "The names and words the earlier work would have used." },
    limit: { type: "integer", minimum: 1, maximum: 50, description: "How many matches to return (default from settings)." },
    kind: { type: "string", enum: [...HISTORY_KINDS], description: "Only this kind of note." },
    all_projects: { type: "boolean", description: "In the user's other recent projects too, when they refer to another project or to work done elsewhere." },
  },
  required: ["query"],
  additionalProperties: false,
};

/** The folder of the chat whose agent asks, else the one open in the app. */
function workspaceOf(chat: string | undefined): string | null {
  return (chat ? sessionBridge()?.workspaceOf?.(chat) : null) ?? loadWorkspace();
}

const limitOf = (v: unknown) => (typeof v === "number" ? Math.min(50, Math.max(1, Math.round(v))) : undefined);
const strOf = (v: unknown) => (typeof v === "string" ? v : undefined);

/** Answers one JSON-RPC message for the project search MCP server, from the agent of `chat`. */
export async function handleCodeSearchMcp(message: Json, chat?: string): Promise<Json> {
  const { id, method } = message;
  const params = (message.params ?? {}) as Json;
  if (id === undefined || id === null) return { jsonrpc: "2.0", id: 0, result: {} };
  const reply = (result: Json): Json => ({ jsonrpc: "2.0", id, result });
  const text = (t: string, isError = false): Json => reply({ content: [{ type: "text", text: t }], ...(isError ? { isError: true } : {}) });
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: CODE_SEARCH_MCP_SERVER, version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: [
          // Small tools the agent should reach for unprompted: deferred, it never thinks of them.
          {
            name: CODE_SEARCH_MCP_TOOL,
            description: CODE_SEARCH_DESCRIPTION,
            inputSchema: CODE_SCHEMA,
            annotations: { readOnlyHint: true, openWorldHint: false },
            _meta: { "anthropic/alwaysLoad": true },
          },
          // Settings › Your Nyxs › "Search and reference chats" off: not offered.
          ...(chatSearchEnabled(workspaceOf(chat))
            ? [
                {
                  name: HISTORY_SEARCH_TOOL_NAME,
                  description: HISTORY_SEARCH_DESCRIPTION,
                  inputSchema: HISTORY_SCHEMA,
                  annotations: { readOnlyHint: true, openWorldHint: false },
                  _meta: { "anthropic/alwaysLoad": true },
                },
              ]
            : []),
        ],
      });
    case "tools/call": {
      const name = params.name;
      if (name !== CODE_SEARCH_MCP_TOOL && name !== HISTORY_SEARCH_TOOL_NAME) {
        return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${String(name)}` } };
      }
      const args = (params.arguments ?? {}) as Json;
      if (typeof args.query !== "string") return text("Pass a `query`: the names and words to look for.", true);
      const workspace = workspaceOf(chat);
      if (!workspace) return text("There is no project folder open to search.", true);
      try {
        if (name === HISTORY_SEARCH_TOOL_NAME) {
          if (!chatSearchEnabled(workspace)) return text("Searching earlier sessions is turned off in Settings › Your Nyxs.", true);
          return text(await searchHistoryText(workspace, { query: args.query, limit: limitOf(args.limit), kind: strOf(args.kind), allProjects: args.all_projects === true }));
        }
        return text(await searchCodeText(workspace, { query: args.query, limit: limitOf(args.limit), path: strOf(args.path) }, deniedReadIn(workspace)));
      } catch (e) {
        return text(`${String(name)} failed: ${e instanceof Error ? e.message : String(e)}`, true);
      }
    }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${String(method)}` } };
  }
}
