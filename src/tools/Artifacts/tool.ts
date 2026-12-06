import { jsonSchema, tool, type JSONSchema7, type ToolSet } from "ai";
import type { ToolContext } from "@/tools/context";
import { ARTIFACT_TOOLS } from "@/lib/artifacts/artifactTools";

/** The user's artifacts for the built-in models (see src/lib/artifacts/artifactTools.ts). The
 *  turn's permission gate wraps them with the other tools (turnTools.ts). */
export function addArtifactTools(tools: ToolSet, ctx: ToolContext): void {
  const { sessionKey, workspace } = ctx;
  // The definitions name the other tools as MCP does; these models know them in PascalCase.
  const names = ARTIFACT_TOOLS.map((d) => [new RegExp(`\\b${d.mcpName}\\b`, "g"), d.name] as const);
  const local = (text: string) => names.reduce((t, [re, name]) => t.replace(re, name), text);
  for (const def of ARTIFACT_TOOLS) {
    tools[def.name] = tool({
      description: local(def.description),
      inputSchema: jsonSchema<Record<string, unknown>>(JSON.parse(local(JSON.stringify(def.inputSchema))) as JSONSchema7),
      execute: (input) => def.run(input ?? {}, { chat: sessionKey, workspace: workspace || null }),
    });
  }
}
