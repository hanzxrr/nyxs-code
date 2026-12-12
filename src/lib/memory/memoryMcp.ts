import { MEMORY_TOOLS } from "./memoryTools";
import { MEMORY_MCP_SERVER } from "./names";
import { workspaceOfChat } from "./memoryStore";

// The project's notes as an MCP server Nyxs hosts, so the agents with their own CLI (Codex,
// Grok, Antigravity, the ACP ones) share the memory Claude Code and the built-in models keep.

type Json = Record<string, unknown>;

const PROTOCOL_VERSION = "2025-06-18";

const INSTRUCTIONS =
  "The notes about the user and this project that every agent shares across sessions: preferences, decisions and their why, where things are. " +
  "recall_memory without a topic lists them: look there at the start of a task and when the user refers to something said before. " +
  "save_memory keeps a durable fact for later sessions (one per note; change the note that covers it rather than adding another), and forget_memory removes a wrong one.";

/** Answers one JSON-RPC message for the notes' MCP server, from the agent of `chat`. */
export async function handleMemoryMcp(message: Json, chat?: string): Promise<Json> {
  const { id, method } = message;
  const params = (message.params ?? {}) as Json;
  if (id === undefined || id === null) return { jsonrpc: "2.0", id: 0, result: {} };
  const reply = (result: Json): Json => ({ jsonrpc: "2.0", id, result });
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: MEMORY_MCP_SERVER, version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: MEMORY_TOOLS.map((def) => ({
          name: def.mcpName,
          description: def.description,
          inputSchema: def.inputSchema,
          annotations: { readOnlyHint: def.readOnly, destructiveHint: false, openWorldHint: false },
        })),
      });
    case "tools/call": {
      const def = MEMORY_TOOLS.find((d) => d.mcpName === params.name);
      if (!def) return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${String(params.name)}` } };
      try {
        const text = await def.run((params.arguments ?? {}) as Json, { chat, workspace: workspaceOfChat(chat) });
        return reply({ content: [{ type: "text", text }] });
      } catch (e) {
        return reply({ content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true });
      }
    }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${String(method)}` } };
  }
}
