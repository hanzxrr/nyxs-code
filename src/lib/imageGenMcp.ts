import { z } from "zod";
import { IMAGE_GEN_DESCRIPTION, IMAGE_GEN_MCP_SERVER, IMAGE_GEN_MCP_TOOL, imageGenInputSchema, imageGenResultText, runImageGen } from "@/tools/ImageGen/tool";

// The image tool as an MCP server Nyxs hosts, so the CLI agents (Claude Code, Codex, Grok, the
// ACP ones) make pictures with the same service as the built-in models.

type Json = Record<string, unknown>;

const PROTOCOL_VERSION = "2025-06-18";

const INSTRUCTIONS = "Nyxs' image generator. When the user asks for a picture to be made, use this server, then show the saved file with ![description](path).";

let schema: Json | null = null;
const inputSchema = (): Json => (schema ??= z.toJSONSchema(imageGenInputSchema, { io: "input", unrepresentable: "any" }) as Json);

/** Answers one JSON-RPC message for the image MCP server. */
export async function handleImageGenMcp(message: Json): Promise<Json> {
  const { id, method } = message;
  const params = (message.params ?? {}) as Json;
  if (id === undefined || id === null) return { jsonrpc: "2.0", id: 0, result: {} };
  const reply = (result: Json): Json => ({ jsonrpc: "2.0", id, result });
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: IMAGE_GEN_MCP_SERVER, version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: [
          {
            name: IMAGE_GEN_MCP_TOOL,
            description: IMAGE_GEN_DESCRIPTION,
            inputSchema: inputSchema(),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
          },
        ],
      });
    case "tools/call": {
      if (params.name !== IMAGE_GEN_MCP_TOOL) {
        return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${String(params.name)}` } };
      }
      const parsed = imageGenInputSchema.safeParse(params.arguments ?? {});
      if (!parsed.success) {
        return reply({ content: [{ type: "text", text: `Invalid arguments: ${parsed.error.message}` }], isError: true });
      }
      const out = await runImageGen(parsed.data);
      return reply({ content: [{ type: "text", text: imageGenResultText(out) }], ...(out.ok ? {} : { isError: true }) });
    }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${String(method)}` } };
  }
}
