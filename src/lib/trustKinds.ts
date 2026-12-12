import type { TrustFinding } from "@/lib/settingsRuntime";

/** What a project's configuration turns on, in the order the trust question lists it. */
const KINDS = ["permissions", "hooks", "commands", "mcp", "env", "plugins", "other"] as const;
export type TrustKind = (typeof KINDS)[number];

const KIND_OF: Record<string, TrustKind> = {
  "permissions.allow": "permissions",
  "permissions.defaultMode": "permissions",
  allowPermissionBypass: "permissions",
  allowComputerUse: "permissions",
  hooks: "hooks",
  format: "commands",
  "diagnostics.rules": "commands",
  apiKeyHelper: "commands",
  statusLine: "commands",
  otelHeadersHelper: "commands",
  awsAuthRefresh: "commands",
  awsCredentialExport: "commands",
  mcpServers: "mcp",
  enableAllProjectMcpServers: "mcp",
  enabledMcpjsonServers: "mcp",
  claudeAiConnectors: "mcp",
  env: "env",
  enabledPlugins: "plugins",
  marketplaces: "plugins",
  extraKnownMarketplaces: "plugins",
};

/** The kinds found, once each. A setting with no kind of its own counts as "other", so nothing
 *  a project turns on goes unmentioned. */
export function trustKinds(findings: readonly TrustFinding[]): TrustKind[] {
  // Claude Code's settings come as ".claude/settings.json · hooks".
  const found = new Set(findings.map((f) => KIND_OF[f.key.split(" · ").at(-1) ?? ""] ?? "other"));
  return KINDS.filter((k) => found.has(k));
}
