import { z } from "zod";
import { lentAskUser } from "@/lib/connectorsMcp";
import { chatInPlanMode } from "@/lib/video/videoControl";
import { runWhatsApp, WHATSAPP_DESCRIPTION, WHATSAPP_MCP_SERVER, WHATSAPP_MCP_TOOL, whatsappInputSchema } from "@/tools/WhatsApp/tool";

// The WhatsApp tool as an MCP server Nyxs hosts, so the CLI agents (Claude Code, Codex, Grok, the
// ACP ones) read the same linked WhatsApp as the built-in models.

type Json = Record<string, unknown>;

const PROTOCOL_VERSION = "2025-06-18";

const INSTRUCTIONS =
  "The user's own WhatsApp, linked to Nyxs from their phone. When the user asks about their WhatsApp chats or messages, use this server to read them. It replies in a chat only when the user asks you to answer someone, and every reply waits for the user to approve it.";

let schema: Json | null = null;
const inputSchema = (): Json => (schema ??= z.toJSONSchema(whatsappInputSchema, { io: "input", unrepresentable: "any" }) as Json);

/** Answers one JSON-RPC message for the WhatsApp MCP server, from the agent of `chat`, whose
 *  question card (lent by its running turn) is where each reply is approved. */
export async function handleWhatsAppMcp(message: Json, chat?: string): Promise<Json> {
  const { id, method } = message;
  const params = (message.params ?? {}) as Json;
  if (id === undefined || id === null) return { jsonrpc: "2.0", id: 0, result: {} };
  const reply = (result: Json): Json => ({ jsonrpc: "2.0", id, result });
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: WHATSAPP_MCP_SERVER, version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    case "ping":
      return reply({});
    case "tools/list":
      return reply({
        tools: [
          {
            name: WHATSAPP_MCP_TOOL,
            description: WHATSAPP_DESCRIPTION,
            inputSchema: inputSchema(),
            // Not read-only: "reply" sends. Its approval is asked by the tool itself on every reply.
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
          },
        ],
      });
    case "tools/call": {
      if (params.name !== WHATSAPP_MCP_TOOL) {
        return { jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${String(params.name)}` } };
      }
      const parsed = whatsappInputSchema.safeParse(params.arguments ?? {});
      if (!parsed.success) {
        return reply({ content: [{ type: "text", text: `Invalid arguments: ${parsed.error.message}` }], isError: true });
      }
      const out = await runWhatsApp(parsed.data, { askUser: lentAskUser(chat), planMode: chatInPlanMode(chat) });
      return reply({ content: [{ type: "text", text: out.text }], ...(out.ok ? {} : { isError: true }) });
    }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${String(method)}` } };
  }
}
