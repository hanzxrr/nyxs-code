import { jsonSchema, tool, type JSONSchema7, type ToolSet } from "ai";
import type { ToolContext } from "@/tools/context";
import { MEMORY_TOOLS } from "@/lib/memory/memoryTools";

/** The project's notes for the built-in models (see src/lib/memory/memoryTools.ts). Reading one
 *  needs no tool of its own: the prompt has the index and they open the files with Read. */
export function addMemoryTools(tools: ToolSet, ctx: ToolContext): void {
  const { sessionKey, workspace } = ctx;
  for (const def of MEMORY_TOOLS) {
    if (def.readOnly) continue;
    tools[def.name] = tool({
      description: def.description,
      inputSchema: jsonSchema<Record<string, unknown>>(def.inputSchema as JSONSchema7),
      execute: (input) => def.run(input ?? {}, { chat: sessionKey, workspace: workspace || null }),
    });
  }
}
