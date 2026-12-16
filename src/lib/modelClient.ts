import type { LanguageModelV3 } from "@ai-sdk/provider";
import { getModel, getActiveModels, claudeThinking, geminiThinking, supportsThinking, supportsThinkingTypeParam, supportsReasoningEffortParam, supportsDeepseekEffort, runsInCli, PROVIDERS, videoModelKey, type ModelInfo } from "./models";
import { type Settings } from "./settings";
import { normalizeBaseUrl } from "./providerModels";
import { type EffortLevel, effortRank } from "./effort";
import { NYXS_BASE_URL, withNyxsSession } from "./nyxsProvider";
import {
  claudeViaGateway,
  isOpenRouter,
  openRouterAppHeaders,
  withFatalErrorShortCircuit,
  withNativeToolSearchFallback,
  withSingleToolCalls,
  withCacheControlOnContent,
  withUsageAccounting,
} from "./providerFetch";
import { isTauri, MissingKeyError, modelHttpFetch } from "./modelBasics";
import { withToolMedia } from "./toolMedia";
import type { ModelCallOptions } from "./callModel";

export { httpFetch, isTauri, MissingKeyError, warmModelRegistry } from "./modelBasics";

/** The SDK's own retries of a failed request (2 s, then 4 s apart). The turn retries a dropped
 *  stream on top of this (TRANSIENT_RETRY_DELAYS_MS), and says so on screen: with 5 here, a
 *  provider that was down kept the turn waiting in silence for minutes. */
export const MAX_API_RETRIES = 2;

/** How long a stream may go without a chunk before the step fails and is retried: a provider
 *  that stops sending used to leave the turn hanging forever. A server on the user's own machine
 *  or network may take minutes to read a long prompt on a small GPU, so it gets more. */
export function streamTimeout(model: Pick<ModelInfo, "provider">): { chunkMs: number } {
  const own = PROVIDERS[model.provider]?.local || model.provider === "custom";
  return { chunkMs: own ? 600_000 : 120_000 };
}

export const COMPAT_MAX_OUTPUT_TOKENS = 32768;

// The provider SDKs are big (~1 MB with `ai`), so they load with the first model that needs
// one, not at start-up.
const SDKS = {
  anthropic: () => import("@ai-sdk/anthropic"),
  google: () => import("@ai-sdk/google"),
  openai: () => import("@ai-sdk/openai"),
  "openai-compatible": () => import("@ai-sdk/openai-compatible"),
};
type SdkKind = keyof typeof SDKS;
type Sdk<K extends SdkKind> = Awaited<ReturnType<(typeof SDKS)[K]>>;
const sdkPromises: { [K in SdkKind]?: Promise<Sdk<K>> } = {};
let anthropicSdk: Sdk<"anthropic"> | undefined;

function loadSdk<K extends SdkKind>(kind: K): Promise<Sdk<K>> {
  let p = sdkPromises[kind] as Promise<Sdk<K>> | undefined;
  if (!p) {
    p = SDKS[kind]() as Promise<Sdk<K>>;
    // A failed load (a lost chunk) is tried again by the next model.
    p.catch(() => { delete sdkPromises[kind]; });
    sdkPromises[kind] = p as never;
  }
  return p;
}

/** Loads the SDK `model`'s provider runs on, so what needs it synchronously (Anthropic's tool
 *  search, `anthropicTools`) has it. Nothing for providers that run in a CLI. */
export async function providerSdkReady(model: Pick<ModelInfo, "provider">): Promise<void> {
  const kind = PROVIDERS[model.provider]?.kind;
  if (kind === "anthropic") anthropicSdk = await loadSdk("anthropic");
  else if (kind && kind in SDKS) await loadSdk(kind as SdkKind);
}

/** Anthropic's provider-defined tools. Only once `providerSdkReady` resolved for an Anthropic
 *  model: a turn awaits it before building its tools. */
export function anthropicTools(): Sdk<"anthropic">["anthropic"]["tools"] {
  if (!anthropicSdk) throw new Error("The Anthropic SDK isn't loaded yet (await providerSdkReady first)");
  return anthropicSdk.anthropic.tools;
}

/** A model that loads its provider's SDK on the first call. `ai` awaits `supportedUrls` and
 *  only reads `provider` and `modelId` for logs, so the caller can keep building it in sync. */
function lazyModel(provider: string, modelId: string, create: () => Promise<LanguageModelV3>): LanguageModelV3 {
  const real = create();
  // A load that fails reaches the turn through doStream/doGenerate, not as an unhandled rejection.
  real.catch(() => undefined);
  const supportedUrls = real.then((m) => m.supportedUrls);
  supportedUrls.catch(() => undefined);
  return {
    specificationVersion: "v3",
    provider,
    modelId,
    supportedUrls,
    doGenerate: async (options) => (await real).doGenerate(options),
    doStream: async (options) => (await real).doStream(options),
  };
}

/** A provider that can't be used until it is set up in Settings. The chat words it in the
 *  user's language (`missingKeyMessage` in assistantTurn.ts); `message` is only for logs. */
export function buildModel(model: ModelInfo, settings: Settings) {
  const provider = PROVIDERS[model.provider];
  const cfg = settings[model.provider];
  const apiKey = cfg?.apiKey?.trim() || (provider.local ? "local" : "");

  if (!apiKey) throw new MissingKeyError(provider.name, { providerId: provider.id });

  const safeFetch = withFatalErrorShortCircuit((modelHttpFetch ?? globalThis.fetch) as typeof fetch);

  switch (provider.kind) {
    case "anthropic": {
      let anthropicBaseUrl = cfg?.baseUrl || provider.defaultBaseUrl || undefined;
      if (provider.id === "minimax-anthropic" && anthropicBaseUrl) {
        anthropicBaseUrl = anthropicBaseUrl.replace(/\/+$/, "");
        if (!/\/v\d+$/.test(anthropicBaseUrl)) anthropicBaseUrl += "/v1";
      }
      const workspaceId = provider.id === "anthropic" ? cfg?.workspaceId?.trim() : undefined;
      return lazyModel("anthropic.messages", model.apiModel, async () => {
        const sdk = await loadSdk("anthropic");
        anthropicSdk = sdk;
        const client = sdk.createAnthropic({
          apiKey,
          baseURL: anthropicBaseUrl,
          fetch: provider.id === "anthropic" ? withNativeToolSearchFallback(safeFetch, model.id) : safeFetch,
          headers: {
            // The plugin would add `Origin: tauri://localhost`, which makes Anthropic treat the call
            // as a browser request; an empty Origin makes the plugin omit it. In a real browser the
            // direct-browser header is what enables CORS instead.
            ...(isTauri ? { Origin: "" } : { "anthropic-dangerous-direct-browser-access": "true" }),
            // An organization-scoped key isn't bound to a workspace, so it must name one.
            ...(workspaceId ? { "anthropic-workspace-id": workspaceId } : {}),
          },
        });
        return client(model.apiModel);
      });
    }
    case "google":
      return lazyModel("google.generative-ai", model.apiModel, async () => {
        const { createGoogleGenerativeAI } = await loadSdk("google");
        const client = createGoogleGenerativeAI({ apiKey, fetch: withToolMedia(safeFetch, "google", videoModelKey(model)) });
        return client(model.apiModel);
      });
    case "openai":
      return lazyModel("openai.responses", model.apiModel, async () => {
        const { createOpenAI } = await loadSdk("openai");
        const client = createOpenAI({ apiKey, fetch: safeFetch });
        return client(model.apiModel);
      });
    case "openai-compatible": {
      const nyxs = provider.id === "nyxs";
      const rawBaseUrl = nyxs ? NYXS_BASE_URL : cfg?.baseUrl || provider.defaultBaseUrl || "";
      const baseURL = rawBaseUrl ? normalizeBaseUrl(rawBaseUrl) : "";
      const openRouter = isOpenRouter(provider.id, baseURL);
      const accounted = openRouter ? withUsageAccounting(safeFetch) : nyxs ? withNyxsSession(safeFetch) : safeFetch;
      const baseFetch = claudeViaGateway(provider.id, model.apiModel) ? withCacheControlOnContent(accounted) : accounted;
      return lazyModel(`${provider.id}.chat`, model.apiModel, async () => {
        const { createOpenAICompatible } = await loadSdk("openai-compatible");
        const client = createOpenAICompatible({
          name: provider.id,
          apiKey,
          baseURL,
          includeUsage: true,
          headers: openRouterAppHeaders(provider.id, baseURL),
          fetch: withSingleToolCalls(withToolMedia(baseFetch, "openai", videoModelKey(model)), provider.id),
        });
        return client(model.apiModel);
      });
    }
    case "claude-code":
    case "agent-cli":
      throw new Error(`${provider.name} solo está disponible en el chat principal`);
  }
}

const EFFORT_BUDGET: Record<EffortLevel, number> = {
  low: 0,
  medium: 8000,
  high: 16000,
  extra: 24000,
  max: 32000,
};

/** DeepSeek V4.1's reasoning effort, out of 100, for each level of the picker. */
const DEEPSEEK_EFFORT: Record<EffortLevel, number> = {
  low: 25,
  medium: 50,
  high: 75,
  extra: 100,
  max: 100,
};

/** MiniMax's `reasoning_effort` for each level of the picker. Left out, the model thinks at its
 *  most expensive level (max). */
const MINIMAX_EFFORT: Record<EffortLevel, string> = { low: "low", medium: "medium", high: "high", extra: "xhigh", max: "max" };
/** NVIDIA's guide only names low, high and max. */
const MINIMAX_EFFORT_NVIDIA: Record<EffortLevel, string> = { low: "low", medium: "high", high: "high", extra: "max", max: "max" };
/** A server of the user's own may run a vLLM that only knows the three usual names. */
const MINIMAX_EFFORT_CUSTOM: Record<EffortLevel, string> = { low: "low", medium: "medium", high: "high", extra: "high", max: "high" };

export function thinkingOptions(model: ModelInfo, effort: EffortLevel, thinking: boolean): ModelCallOptions {
  if (!supportsThinking(model)) return {};
  let level = effort;
  if (thinking && effortRank(level) < effortRank("high")) level = "high";
  // The Nyxs server writes the level the way the active model takes it.
  if (model.provider === "nyxs") return { providerOptions: { nyxs: { reasoningEffort: level } } };
  if (supportsThinkingTypeParam(model)) {
    const enabled = level !== "low";
    return {
      providerOptions: { [model.provider]: { thinking: { type: enabled ? "enabled" : "disabled" } } },
    };
  }
  if (model.provider === "minimax-anthropic") {
    const enabled = level !== "low";
    return {
      providerOptions: {
        anthropic: {
          thinking: enabled ? { type: "adaptive", display: "summarized" } : { type: "disabled" },
        },
      },
    };
  }
  if (supportsReasoningEffortParam(model)) {
    const levels = model.provider === "nvidia" ? MINIMAX_EFFORT_NVIDIA : model.provider === "custom" ? MINIMAX_EFFORT_CUSTOM : MINIMAX_EFFORT;
    // The SDK's own name for it: it overwrites a `reasoning_effort` given here with nothing.
    return { providerOptions: { [model.provider]: { reasoningEffort: levels[level] } } };
  }
  if (supportsDeepseekEffort(model)) {
    // vLLM's top-level `reasoning_effort` only takes names, and V4.1's named levels skip the
    // low end (low = 50). The encoder also takes a number from 1 to 100 through
    // `chat_template_kwargs`, so each level gets an even step of it.
    return { providerOptions: { [model.provider]: { chat_template_kwargs: { reasoning_effort: DEEPSEEK_EFFORT[level] } } } };
  }
  const claude = model.provider === "anthropic" ? claudeThinking(model.apiModel) : null;
  if (claude?.mode === "adaptive") {
    // The SDK sends `effort` as `output_config.effort`. At low effort thinking isn't asked
    // for: the 4.x models then answer without it, and the 5.x ones, which always think, keep
    // it short. `display` defaults to "omitted" on the newer models, which would leave the
    // reasoning panel empty.
    const effort = level === "extra" ? (claude.xhigh ? "xhigh" : "high") : level;
    const adaptive = level === "low" ? {} : { thinking: { type: "adaptive", display: "summarized" } };
    return { providerOptions: { anthropic: { effort, ...adaptive } } };
  }
  if (model.provider === "google" && geminiThinking(model.apiModel) === "level") {
    // Gemini 3 Pro has only low and high.
    const noMedium = /gemini-3-pro/i.test(model.apiModel);
    const thinkingLevel = level === "low" ? "low" : level === "medium" && !noMedium ? "medium" : "high";
    return { providerOptions: { google: { thinkingConfig: { thinkingLevel, includeThoughts: true } } } };
  }
  if (level === "low") return {};
  const budget = EFFORT_BUDGET[level];
  switch (model.provider) {
    case "anthropic":
      return {
        providerOptions: { anthropic: { thinking: { type: "enabled", budgetTokens: budget } } },
        maxOutputTokens: budget + 16000,
      };
    case "google":
      return { providerOptions: { google: { thinkingConfig: { thinkingBudget: budget, includeThoughts: true } } } };
    case "openai":
      return { providerOptions: { openai: { reasoningEffort: level === "medium" ? "medium" : "high" } } };
    default:
      return {};
  }
}

const PROMPT_CACHE_KEY_PROVIDERS = new Set(["zen", "deepinfra", "cerebras"]);

export function withPromptCacheKey<T extends object>(opts: T, model: ModelInfo, sessionKey: string | undefined): T {
  if (!sessionKey) return opts;
  let key: string | null = null;
  let entry: Record<string, unknown> = {};
  if (model.provider === "openai") {
    key = "openai";
    entry = { promptCacheKey: sessionKey };
  } else if (PROMPT_CACHE_KEY_PROVIDERS.has(model.provider)) {
    key = model.provider;
    entry = { prompt_cache_key: sessionKey };
  }
  if (!key) return opts;
  const current = (opts as { providerOptions?: Record<string, Record<string, unknown> | undefined> }).providerOptions;
  const providerOptions: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of Object.entries(current ?? {})) if (v) providerOptions[k] = v;
  providerOptions[key] = { ...(providerOptions[key] ?? {}), ...entry };
  return { ...opts, providerOptions };
}

const HELPER_MODEL_RE = /haiku|flash|mini|nano|lite|small|air|instant/i;
const NOT_CHAT_MODEL_RE = /image|audio|tts|embed|realtime|transcribe|moderation|guard/i;

/** The models the Agent tool's description names as examples: a few of the main model's
 *  provider, cheaper ones first. The description is part of the cached prefix, so it doesn't
 *  list every enabled model: turning one on or off used to change it and miss the cache. */
export function subagentModelExamples(model: ModelInfo, settings: Settings, max = 3): string[] {
  const HELPER = (m: ModelInfo) => (HELPER_MODEL_RE.test(m.apiModel) ? 0 : 1);
  return getActiveModels(settings)
    .filter((m) => m.provider === model.provider && m.id !== model.id && !runsInCli(m.provider) && !NOT_CHAT_MODEL_RE.test(m.apiModel))
    .sort((a, b) => HELPER(a) - HELPER(b))
    .slice(0, max)
    .map((m) => m.id);
}

export function pickHelperModel(model: ModelInfo, settings: Settings, preferred?: string): ModelInfo {
  if (preferred) {
    const chosen = getModel(preferred, settings);
    if (chosen && !runsInCli(chosen.provider)) return chosen;
  }
  const sameProvider = getActiveModels(settings).filter(
    (m) => m.provider === model.provider && !NOT_CHAT_MODEL_RE.test(m.apiModel),
  );
  return sameProvider.find((m) => HELPER_MODEL_RE.test(m.apiModel)) ?? model;
}
