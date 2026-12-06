/** The MCP server through which the agents with their own CLI reach the user's artifacts
 *  (artifactsMcp.ts). Alone here so the CLI launchers import nothing else of the artifacts. */
export const ARTIFACTS_MCP_SERVER = "nyxs-artifacts";

export const CREATE_ARTIFACT_MCP_TOOL = "create_artifact";

const BUILT_IN = new Set(["CreateArtifact", "UpdateArtifact", "ReadArtifact", "ListArtifacts", "DesignArtboards"]);

/** One of the artifact tools, built in or through MCP. They write only to the app's own data
 *  (never the project), so they don't ask. */
export function isArtifactToolName(toolName: string): boolean {
  return BUILT_IN.has(toolName) || toolName.startsWith(`mcp__${ARTIFACTS_MCP_SERVER}__`);
}

const BY_MCP: Record<string, string> = {
  create_artifact: "CreateArtifact",
  update_artifact: "UpdateArtifact",
  read_artifact: "ReadArtifact",
  list_artifacts: "ListArtifacts",
  design_artboards: "DesignArtboards",
};

/** The built-in name of an artifact tool called through MCP (`mcp__nyxs-artifacts__create_artifact`
 *  → "CreateArtifact"), so the chat reads every agent's calls alike; undefined for any other. */
export function artifactBuiltInName(toolName: string): string | undefined {
  const prefix = `mcp__${ARTIFACTS_MCP_SERVER}__`;
  return toolName.startsWith(prefix) ? BY_MCP[toolName.slice(prefix.length)] : undefined;
}

/** Which artifact a call made or changed, for its card: a new one by its name, a changed one by
 *  its id; null for a call that only read (a design's list or read). */
export function artifactCardRef(name: string, detail?: string): string | null {
  if (!detail) return null;
  if (name === "CreateArtifact") return `name:${detail}`;
  if (name === "UpdateArtifact") return `id:${detail}`;
  if (name !== "DesignArtboards") return null;
  const [id, action] = detail.split(" ");
  return action === "list" || action === "read" ? null : `id:${id}`;
}
