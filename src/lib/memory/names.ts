/** The MCP server through which the agents with their own CLI keep the project's notes
 *  (memoryMcp.ts). Claude Code doesn't get it: it writes the same notes with its own tools. */
export const MEMORY_MCP_SERVER = "nyxs-memory";

const BY_MCP: Record<string, string> = {
  save_memory: "SaveMemory",
  forget_memory: "ForgetMemory",
  recall_memory: "RecallMemory",
};
const PREFIX = `mcp__${MEMORY_MCP_SERVER}__`;
const BUILT_IN = new Set(Object.values(BY_MCP));

/** One of the notes' tools, built in or through MCP. They write only the notes, never the
 *  project, and the user sees each change and can undo it, so they don't ask. */
export function isMemoryToolName(toolName: string): boolean {
  return BUILT_IN.has(toolName) || toolName.startsWith(PREFIX);
}

/** The built-in name of a notes tool called through MCP (`mcp__nyxs-memory__save_memory` →
 *  "SaveMemory"), so the chat reads every agent's calls alike; undefined for any other. */
export function memoryBuiltInName(toolName: string): string | undefined {
  return toolName.startsWith(PREFIX) ? BY_MCP[toolName.slice(PREFIX.length)] : undefined;
}

/** A topic as the backend names its note (memories.rs, `file_for`): "Modelo de sesión" and
 *  "modelo-de-sesion.md" are the same one. */
export function topicKey(topic: string): string {
  return topic
    .trim()
    .replace(/\.md$/, "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Which note a call changed, for its line in the chat: `save:<topic>` or `forget:<topic>`; null for a call
 *  that only read. */
export function memoryCallRef(name: string, detail?: string): string | null {
  const topic = topicKey(detail ?? "");
  if (!topic) return null;
  if (name === "SaveMemory") return `save:${topic}`;
  return name === "ForgetMemory" ? `forget:${topic}` : null;
}
