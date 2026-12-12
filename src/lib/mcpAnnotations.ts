/**
 * What MCP servers say about their tools (`annotations` in `tools/list`), by the tool's full name
 * (`mcp__server__tool`), for the permission rules: a tool that only reads never asks outside
 * Manual mode, and one that sends or destroys something asks in every mode but "skip".
 * Kept apart from mcp.ts so permissions.ts can read it without loading the MCP client.
 */

export interface McpToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

const annotations = new Map<string, McpToolAnnotations>();

/** Keeps the annotations a server listed for `fullName`; a tool listed without any forgets them. */
export function rememberMcpAnnotations(fullName: string, value: unknown): void {
  if (value && typeof value === "object") annotations.set(fullName, value as McpToolAnnotations);
  else annotations.delete(fullName);
}

export function mcpAnnotationsFor(fullName: string): McpToolAnnotations | undefined {
  return annotations.get(fullName);
}

/** How far an MCP tool reaches by its annotations: "read" only reads, "destructive" sends or
 *  destroys something (a server's explicit `destructiveHint: true`), "write" anything else it
 *  says, and "unknown" for a tool its server listed without annotations. */
export function mcpToolReach(fullName: string): "read" | "write" | "destructive" | "unknown" {
  const a = annotations.get(fullName);
  if (!a) return "unknown";
  if (a.readOnlyHint === true) return "read";
  return a.destructiveHint === true ? "destructive" : "write";
}

const serverSummaries = new Map<string, string>();

/** Keeps what a connected server is for, by its name in its tools' names, for ToolSearch's list. */
export function rememberMcpServerSummary(server: string, summary: string | undefined): void {
  if (summary?.trim()) serverSummaries.set(server, summary.trim());
  else serverSummaries.delete(server);
}

export function mcpServerSummary(server: string): string {
  return serverSummaries.get(server) ?? "";
}
