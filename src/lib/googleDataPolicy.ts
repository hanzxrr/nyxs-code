import { chatUsedGoogleData } from "./connectorsMcp";
import { LocalizedError } from "./localizedError";
import { PROVIDERS, type ModelInfo, type ProviderId } from "./models";
import { persistedCache } from "./swrCache";
import type { ClaudeCodeStatus } from "./claudeCodeCli";
import type { Settings } from "./settings";

/**
 * Where Gmail and Google Calendar data may go. Google's Limited Use rules forbid handing Workspace
 * data to a service that trains AI models on it, so a chat that read Gmail or Calendar only runs
 * on models whose terms don't train on what they receive, and Google's tools are left out of the
 * others' turns. Checked against each provider's published terms on 2026-11-30.
 */

/** API providers whose terms don't use API inputs or outputs for training by default. Gemini
 *  keys aren't here: a free-tier key trains and the app can't tell one from a paid key. Nor are
 *  DeepSeek, Mistral (free tier, Labs models), Moonshot, MiniMax (unverified), NVIDIA's trial,
 *  GitHub Copilot (personal plans train), OpenCode Zen (free models train) or the agent CLIs on
 *  consumer plans. Nor is the Nyxs provider: it trains nothing, but its chats go through the Nyxs
 *  server, and the privacy policy says Gmail and Calendar data never does. */
const NO_TRAINING_APIS = new Set<ProviderId>([
  "anthropic",
  "openai",
  "grok",
  "qwen",
  "perplexity",
  "groq",
  "cerebras",
  "together",
  "fireworks",
  "deepinfra",
  // Gateways told per request to skip providers that train (googleDataProviderOptions).
  "openrouter",
  "vercel",
]);

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function hostOf(url: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `http://${url}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** Claude Code under commercial terms (an API key, a Team or Enterprise plan) doesn't train;
 *  Free, Pro and Max accounts do when their owner allows it, which the app can't see. */
export function claudeCodeKeepsGoogleData(auth: Record<string, unknown> | null | undefined): boolean {
  if (!auth) return false;
  const plan = typeof auth.subscriptionType === "string" ? auth.subscriptionType.toLowerCase() : "";
  if (plan) return plan === "team" || plan === "enterprise";
  const method = typeof auth.authMethod === "string" ? auth.authMethod.toLowerCase() : "";
  return /api|console/.test(method);
}

/** Whether `model` may receive Gmail and Calendar data. `claudeAuth` is Claude Code's sign-in
 *  (`claude auth status`), for its models. */
export function keepsGoogleData(model: ModelInfo, settings: Settings, claudeAuth?: Record<string, unknown> | null): boolean {
  const provider = PROVIDERS[model.provider];
  if (!provider) return false;
  if (model.provider === "claude-code") return claudeCodeKeepsGoogleData(claudeAuth);
  const baseUrl = (settings[model.provider] as { baseUrl?: string } | undefined)?.baseUrl?.trim();
  // A model on this computer: the data never leaves it.
  if (provider.local || (model.provider === "custom" && LOOPBACK.has(hostOf(baseUrl)))) return true;
  if (!NO_TRAINING_APIS.has(model.provider)) return false;
  // The same provider behind someone else's address (a proxy) is under that address's terms.
  if (baseUrl && provider.defaultBaseUrl && hostOf(baseUrl) !== hostOf(provider.defaultBaseUrl)) return false;
  if (baseUrl && provider.kind === "anthropic" && hostOf(baseUrl) !== "api.anthropic.com") return false;
  // DeepInfra serves Google's models under Google's own policy.
  if (model.provider === "deepinfra" && /gemini/i.test(model.apiModel)) return false;
  return true;
}

/** What a request carrying Google data asks a gateway: only providers that don't train. */
export function googleDataProviderOptions(model: ModelInfo): Record<string, Record<string, unknown>> | undefined {
  if (model.provider === "openrouter") return { openrouter: { provider: { data_collection: "deny" } } };
  if (model.provider === "vercel") return { vercel: { providerOptions: { gateway: { disallowPromptTraining: true } } } };
  return undefined;
}

/** Tells a model that the user's Google connectors were left out of its turn, and why, so it
 *  doesn't ask the user to connect what is already connected. */
export function withheldGoogleNote(names: string[]): string {
  if (!names.length) return "";
  return `# Google connectors not available with this model
The user connected ${names.join(" and ")} in Nyxs, but their tools are left out of this conversation: Google's user data policy (Limited Use) only lets Gmail and Google Calendar data go to models whose terms don't use it to train AI models, and this model's may. Don't ask the user to connect them. If the user asks for something that needs them, explain this and suggest switching to a model that can use them: one with an Anthropic, OpenAI or other API key whose terms don't train on API data, a local model, or Claude Code signed in with an API key or a Team or Enterprise plan.`;
}

/** A chat with Gmail or Calendar data sent to a model that may train on it. */
export class GoogleDataBlockedError extends LocalizedError {
  constructor(modelName: string) {
    super(
      "googleDataBlocked",
      { model: modelName },
      `This chat has Gmail or Google Calendar data, and ${modelName} may use what it receives to train AI models, which Google doesn't allow.`,
    );
    this.name = "GoogleDataBlockedError";
  }
}

/** Whether a chat's turns carry Gmail or Calendar data (a call to one of Google's connectors). */
export function historyHasGoogleData(history: { content?: unknown }[]): boolean {
  const contents = history.map((t) => (typeof t.content === "string" ? t.content : ""));
  // No connector call at all: no need to read the connector settings.
  if (!contents.some((c) => c.includes("(MCP)⟦/TOOL⟧"))) return false;
  return chatUsedGoogleData(contents);
}

const lastClaudeStatus = persistedCache<ClaudeCodeStatus>("nyxs.claudeCodeStatus.v1");
const CLAUDE_STATUS_TTL_MS = 10 * 60 * 1000;

/** Claude Code's sign-in: the one Settings last read when it's recent, else asked again. */
export async function claudeCodeAuth(): Promise<Record<string, unknown> | null> {
  const last = lastClaudeStatus.get("claude");
  if (last && Date.now() - last.at < CLAUDE_STATUS_TTL_MS) return last.value.auth ?? null;
  try {
    const { getClaudeCodeStatus } = await import("./claudeCodeCli");
    const status = await getClaudeCodeStatus();
    if (!status) return last?.value.auth ?? null;
    lastClaudeStatus.set("claude", status);
    return status.auth ?? null;
  } catch {
    return last?.value.auth ?? null;
  }
}

/** Refuses a turn that would send a chat's Gmail or Calendar data to a model that may train on it. */
export async function assertGoogleDataAllowed(model: ModelInfo, settings: Settings, history: { content?: unknown }[]): Promise<void> {
  if (!historyHasGoogleData(history)) return;
  const auth = model.provider === "claude-code" ? await claudeCodeAuth() : undefined;
  if (!keepsGoogleData(model, settings, auth)) throw new GoogleDataBlockedError(model.name);
}
