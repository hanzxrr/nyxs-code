import { agentCliDefaultEnabled, agentCliOf, fetchAgentCliModels, AGENT_CLI_CONNECTED } from "@/lib/agentCli";
import { CLAUDE_CODE_CONNECTED, CLAUDE_CODE_DEFAULT_ENABLED, CLAUDE_CODE_MODELS, fetchClaudeCodeModels } from "@/lib/claudeCode";
import { syncAntigravityMcp } from "@/lib/mcpBridge";
import type { ModelInfo, ProviderId } from "@/lib/models";
import { markModelsRead } from "@/lib/modelsFreshness";
import { loadSettings, saveSettings } from "@/lib/settings";

/** How long the last page waits for the agents' model lists before the app opens anyway. */
const CONNECT_WAIT_MS = 8000;

/** One agent connected the way Settings › Providers' switch does (ProvidersSection's
 *  connectAgent): its models read and its default ones turned on. */
async function connectOne(id: ProviderId): Promise<{ id: ProviderId; models: ModelInfo[]; enabled: string[]; key: string } | null> {
  if (id === "claude-code") {
    const models = await fetchClaudeCodeModels().catch(() => CLAUDE_CODE_MODELS);
    const available = new Set(models.map((m) => m.id));
    return { id, models, enabled: CLAUDE_CODE_DEFAULT_ENABLED.filter((m) => available.has(m)), key: CLAUDE_CODE_CONNECTED };
  }
  const cli = agentCliOf(id);
  if (!cli) return null;
  const models = await fetchAgentCliModels(cli);
  if (cli === "antigravity") void syncAntigravityMcp({ browser: true, chatTools: true, video: true, notes: true }).catch(() => undefined);
  return { id, models, enabled: agentCliDefaultEnabled(models), key: AGENT_CLI_CONNECTED };
}

/** Connects the agents the user left on in the welcome's last page. The app isn't mounted yet,
 *  so the providers are written straight to their store; one that fails or is slow stays off and
 *  can be connected from Settings. */
export async function connectAgents(ids: ProviderId[]): Promise<void> {
  if (!ids.length) return;
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), CONNECT_WAIT_MS));
  const results = await Promise.all(ids.map((id) => Promise.race([connectOne(id).catch(() => null), timeout])));
  const settings = loadSettings();
  for (const r of results) {
    if (!r) continue;
    settings[r.id] = { ...settings[r.id], apiKey: r.key, models: r.models, enabled: r.enabled };
    markModelsRead(r.id);
  }
  saveSettings(settings);
}
