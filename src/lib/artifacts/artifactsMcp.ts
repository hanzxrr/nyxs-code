import { ARTIFACT_TOOLS, ARTIFACTS_INSTRUCTIONS, ARTIFACTS_MCP_SERVER } from "./artifactTools";
import { sessionBridge } from "@/lib/sessionBridge";
import { CREATE_ARTIFACT_MCP_TOOL } from "./names";
import { artifactsEnabled } from "@/lib/capabilitySettings";

// The artifact tools as an MCP server Nyxs hosts, so the agents with their own CLI (Claude Code,
// Codex, the ACP ones) make artifacts on the same page as the built-in models.

type Json = Record<string, unknown>;

const PROTOCOL_VERSION = "2025-06-18";

/** Answers one JSON-RPC message for the artifacts MCP server, from the agent of `chat`. */
export async function handleArtifactsMcp(message: Json, chat?: string): Promise<Json> {
  const { id, method } = message;
  const params = (message.params ?? {}) as Json;
  if (id === undefined || id === null) return { jsonrpc: "2.0", id: 0, result: {} };
  const reply = (result: Json): Json => ({ jsonrpc: "2.0", id, result });
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: ARTIFACTS_MCP_SERVER, version: "1.0.0" },
        instructions: ARTIFACTS_INSTRUCTIONS,
      });
    case "ping":
      return reply({});
    case "tools/list":
      // Settings › Capabilities › Artifacts off: none offered.
      if (!artifactsEnabled(chat ? (sessionBridge()?.workspaceOf?.(chat) ?? null) : undefined)) return reply({ tools: [] });
      return reply({
        tools: ARTIFACT_TOOLS.map((def) => ({
          name: def.mcpName,
          description: def.description,
          inputSchema: def.inputSchema,
          annotations: { readOnlyHint: def.readOnly, destructiveHint: false },
          // Claude Code otherwise defers MCP tools behind its tool search; making one must be at hand.
          ...(def.mcpName === CREATE_ARTIFACT_MCP_TOOL ? { _meta: { "anthropic/alwaysLoad": true } } : {}),
        })),
      });
    case "tools/call": {
      const def = ARTIFACT_TOOLS.find((d) => d.mcpName === params.name);
      if (!def) return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${String(params.name)}` } };
      try {
        const workspace = chat ? (sessionBridge()?.workspaceOf?.(chat) ?? null) : null;
        if (!artifactsEnabled(chat ? workspace : undefined)) return reply({ content: [{ type: "text", text: "Artifacts are turned off in Settings › Capabilities." }], isError: true });
        const text = await def.run((params.arguments ?? {}) as Json, { chat, workspace });
        return reply({ content: [{ type: "text", text }] });
      } catch (e) {
        return reply({ content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true });
      }
    }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${String(method)}` } };
  }
}
