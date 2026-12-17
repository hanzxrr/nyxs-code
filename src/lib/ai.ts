import type { ModelMessage } from "ai";
import { callModel } from "./callModel";
import { getContextWindow, getModel, PROVIDERS, type ProviderId } from "./models";
import { type Settings } from "./settings";
import { effortRank, type EffortLevel } from "./effort";
import { compactPromptWithFocus, formatCompactSummary } from "./compact";
import { streamClaudeCode, ClaudeCodeAuthError } from "./claudeCode";
import { COMPAT_MAX_OUTPUT_TOKENS, MissingKeyError, buildModel, isTauri, thinkingOptions } from "./modelClient";
import { serializeTurnsForSummary, type ChatTurn } from "./turnInput";
import { createCompactor, dropOldest, type Precompaction } from "./turnContext";
import { chooseCompactionCut, compactionBudget } from "./contextBudget";
import { estimateMessageTokens } from "./microcompact";
import { prepareTurnRequest } from "./turnRequest";
import { collectText } from "./turnStream";
import { isContextOverflowError } from "./turnSupport";
import { runAgentTurn, defaultAgentTurnDeps, type StreamChatOptions } from "./agentTurn";
import { agentCliOf, AgentCliAuthError, type AgentCliId, type AgentCliTurn } from "./agentCli";
import { streamGrokCli } from "./grokCli";
import { streamAntigravityCli } from "./antigravityCli";
import { streamCursorCli } from "./cursorCli";
import { streamCodexCli } from "./codexCli";
import { deepseekEnv, streamDeepseekCli } from "./deepseekCli";
import { streamDevinCli } from "./devinCli";
import { streamOpenCodeCli } from "./opencodeCli";
import { assertGoogleDataAllowed } from "./googleDataPolicy";
import { envForSession } from "./environments";
import { layerEnv, turnEnv } from "./settingsEnv";

const CLI_MARKER_RE = /⟦(TOOL|TOOLEND|REASONING)⟧[\s\S]*?⟦\/\1⟧|⟦(?:TODO|PLAN)⟧/g;

/** How many times a `/compact` summary too long for the window is asked again without the
 *  oldest third of the conversation. */
const SUMMARY_OVERFLOW_RETRIES = 4;

/** What a CLI needs from Nyxs to run: DeepSeek Harness's API key, which is what connects it. */
function cliEnv(provider: ProviderId, settings: Settings): Record<string, string> | undefined {
  return provider === "deepseek-cli" ? deepseekEnv(settings["deepseek-cli"]?.apiKey) : undefined;
}

function streamAgentCli(cli: AgentCliId, turn: AgentCliTurn): Promise<string> {
  if (cli === "grok") return streamGrokCli(turn);
  if (cli === "cursor") return streamCursorCli(turn);
  if (cli === "codex") return streamCodexCli(turn);
  if (cli === "deepseek") return streamDeepseekCli(turn);
  if (cli === "devin") return streamDevinCli(turn);
  if (cli === "opencode") return streamOpenCodeCli(turn);
  return streamAntigravityCli(turn);
}

export async function summarizeConversation(
  modelId: string,
  settings: Settings,
  turns: ChatTurn[],
  signal?: AbortSignal,
  /** What the user asked the summary to keep (`/compact <focus>`). */
  focus?: string,
): Promise<string> {
  const model = getModel(modelId, settings);
  if (!model) return "";
  await assertGoogleDataAllowed(model, settings, turns);
  const prompt = compactPromptWithFocus(focus);
  if (model.provider === "claude-code") {
    const transcript = serializeTurnsForSummary(turns);
    let text = "";
    await streamClaudeCode({
      model,
      history: [{ role: "user", content: `<conversation>\n${transcript}\n</conversation>\n\n${prompt}` }],
      workspace: null,
      signal,
      planMode: false,
      effort: "low",
      ephemeral: true,
      onChunk: (delta) => {
        text += delta;
      },
    });
    return formatCompactSummary(text);
  }
  const cli = agentCliOf(model.provider);
  if (cli) {
    let text = "";
    await streamAgentCli(cli, {
      model,
      history: [{ role: "user", content: `<conversation>\n${serializeTurnsForSummary(turns)}\n</conversation>\n\n${prompt}` }],
      workspace: null,
      signal,
      env: cliEnv(model.provider, settings),
      planMode: false,
      effort: "low",
      ephemeral: true,
      onChunk: (delta) => {
        text += delta;
      },
    });
    return formatCompactSummary(text.replace(CLI_MARKER_RE, "").trim());
  }
  const languageModel = buildModel(model, settings);
  // One message per turn, so a request too long for the window can go again without the oldest.
  let parts = turns.flatMap((t): ModelMessage[] => {
    const text = serializeTurnsForSummary([t]);
    return text ? [{ role: t.role, content: text } as ModelMessage] : [];
  });
  for (let attempt = 0; ; attempt++) {
    const transcript = parts.map((m) => (typeof m.content === "string" ? m.content : "")).join("\n\n");
    try {
      const result = callModel({
        model: languageModel,
        messages: [{ role: "user", content: `<conversation>\n${transcript}\n</conversation>\n\n${prompt}` }],
        abortSignal: signal,
      });
      return formatCompactSummary(await collectText(result.fullStream));
    } catch (err) {
      const shorter = attempt < SUMMARY_OVERFLOW_RETRIES && !signal?.aborted && isContextOverflowError(err) ? dropOldest(parts) : null;
      if (!shorter) throw err;
      parts = shorter;
    }
  }
}

/** Whether `/compact` summarizes with `summarizeChatPrefix`: a model Nyxs runs itself, not
 *  Claude Code or another agent CLI, which keep their own sessions. */
export function summarizesWithTurnPrefix(modelId: string, settings: Settings): boolean {
  const model = getModel(modelId, settings);
  return !!model && model.provider !== "claude-code" && !agentCliOf(model.provider);
}

/** What a chat's turn would start with, for `/compact` to summarize. */
export interface ChatPrefixSummary {
  modelId: string;
  settings: Settings;
  /** The chat as its next turn would send it (`chatHistory`). */
  history: ChatTurn[];
  /** How many history turns at the end stay verbatim, out of the summary. */
  keep: number;
  workspace: string | null;
  planMode: boolean;
  permissionMode?: StreamChatOptions["permissionMode"];
  confirmBeforeWrite: boolean;
  effort: EffortLevel;
  sessionKey?: string;
  signal?: AbortSignal;
  /** What the user asked the summary to keep (`/compact <focus>`). */
  focus?: string;
}

/** `/compact` for a model Nyxs runs itself. The request carries the turn's own system prompt,
 *  its tools (inert) and the history as model messages, as the automatic compaction does, so it
 *  reads that prefix from the prompt cache instead of paying for the whole chat again. */
export async function summarizeChatPrefix(o: ChatPrefixSummary): Promise<string> {
  const req = await prepareTurnRequest(
    {
      modelId: o.modelId,
      history: o.history,
      settings: o.settings,
      signal: o.signal,
      workspace: o.workspace,
      planMode: o.planMode,
      permissionMode: o.permissionMode,
      confirmBeforeWrite: o.confirmBeforeWrite,
      effort: o.effort,
      sessionKey: o.sessionKey,
      // Never called (the tools go inert): they're here so the tool set is the turn's.
      gate: async () => false,
      askUser: async () => null,
      recallSession: async () => "",
      onChunk: () => {},
      getMessages: () => [],
    },
    { isTauri, buildModel },
  );
  const end = req.turnStarts[o.history.length - o.keep] ?? req.messages.length;
  const compact = createCompactor({
    model: req.languageModel,
    systemMessages: req.systemMessages,
    cacheMarks: req.cacheMarks,
    tools: req.hasTools ? req.tools : undefined,
    activeTools: req.deferActive ? () => Array.from(req.activeToolNames) : undefined,
    callOptions: req.callOptions,
  });
  return compact(req.messages.slice(0, end > 0 ? end : req.messages.length), compactPromptWithFocus(o.focus));
}

/** Share of the compaction trigger past which a finished turn summarizes the history ahead. */
const PRECOMPACT_RATIO = 0.75;

/** After a turn whose request passed 75% of the size that triggers compaction: summarizes the
 *  turns the next one would, now, while the prompt cache the turn just wrote is warm, so the next
 *  turn doesn't wait 20 to 90 s for it before its first token (TurnContext.fitHistory takes it).
 *  `history` is the chat as its next turn will start; null when there's nothing to do. */
export async function precompactChat(o: Omit<ChatPrefixSummary, "keep" | "focus"> & { usedTokens: number }): Promise<Precompaction | null> {
  const model = getModel(o.modelId, o.settings);
  // A server on the user's machine would serve it at the same time as their next message.
  if (!model || !summarizesWithTurnPrefix(o.modelId, o.settings) || PROVIDERS[model.provider]?.local) return null;
  const budget = compactionBudget(getContextWindow(model), COMPAT_MAX_OUTPUT_TOKENS);
  if (o.usedTokens < budget.trigger * PRECOMPACT_RATIO) return null;
  const turnTokens = o.history.map((t) => estimateMessageTokens(t.messages?.length ? t.messages : [{ role: t.role, content: t.content } as ModelMessage]));
  const turns = chooseCompactionCut(turnTokens, budget.keep);
  if (turns < 1) return null;
  const summary = await summarizeChatPrefix({ ...o, keep: o.history.length - turns });
  return summary.trim() ? { turns, summary } : null;
}

/** One question to the chat's own model, whatever runs it (an API, Claude Code or another agent
 *  CLI), with no tools and outside the chat's session: the answer's text. Low effort by default:
 *  a quick check, not a turn of work. */
export async function askModelOnce(
  modelId: string,
  settings: Settings,
  prompt: string,
  { effort = "low", signal }: { effort?: EffortLevel; signal?: AbortSignal } = {},
): Promise<string> {
  const model = getModel(modelId, settings);
  if (!model) return "";
  const history: ChatTurn[] = [{ role: "user", content: prompt }];
  let text = "";
  const onChunk = (delta: string) => {
    text += delta;
  };
  if (model.provider === "claude-code") {
    await streamClaudeCode({ model, history, workspace: null, signal, planMode: false, effort, ephemeral: true, onChunk });
    return text;
  }
  const cli = agentCliOf(model.provider);
  if (cli) {
    await streamAgentCli(cli, { model, history, workspace: null, signal, env: cliEnv(model.provider, settings), planMode: false, effort, ephemeral: true, onChunk });
    return text.replace(CLI_MARKER_RE, "").trim();
  }
  const result = callModel({
    model: buildModel(model, settings),
    messages: [{ role: "user", content: prompt }],
    ...thinkingOptions(model, effort, false),
    maxRetries: 1,
    abortSignal: signal,
  });
  return collectText(result.fullStream);
}

export async function streamChat(chatOptions: StreamChatOptions): Promise<string> {
  const {
    modelId,
    history,
    settings,
    onChunk,
    signal,
    workspace,
    onTool,
    onUsage,
    onContext,
    planMode = false,
    gate,
    onTodos,
    onPlan,
    onFileEdit,
    askUser,
    thinking = false,
    onReasoning,
    onMessages,
    onCacheStats,
    effort = "medium",
    attachSession,
    inbox,
    teamNote,
  } = chatOptions;
  const model = getModel(modelId, settings);
  if (!model) throw new Error(`Unknown model: ${modelId}`);
  // A chat that read Gmail or Calendar never goes on with a model that may train on it.
  await assertGoogleDataAllowed(model, settings, history);

  if (model.provider === "claude-code") {
    try {
      return await streamClaudeCode({
        model,
        history,
        workspace,
        signal,
        planMode,
        effort: thinking && effortRank(effort) < effortRank("high") ? "high" : effort,
        gate,
        askUser,
        onChunk,
        onTool,
        onUsage,
        onWritten: chatOptions.onWritten,
        onModelCall: chatOptions.onModelCall,
        onContext,
        onTodos,
        onPlan,
        onFileEdit,
        onShellChange: chatOptions.onShellChange,
        onReasoning,
        onMessages,
        onCacheStats,
        attachSession,
        inbox,
        teamNote,
        chatKey: chatOptions.sessionKey,
        onCompacting: chatOptions.onCompacting && ((active) => chatOptions.onCompacting?.(active, true)),
        onCompactBoundary: chatOptions.onNativeCompacted,
        onRetrying: chatOptions.onRetrying,
        onRemoteSetup: chatOptions.onRemoteSetup,
        onSubagentEdit: chatOptions.onSubagentEdit,
        onPrPublished: chatOptions.onPrPublished,
        maxTurns: chatOptions.maxSteps,
      });
    } catch (err) {
      if (!(err instanceof ClaudeCodeAuthError)) throw err;
      const name = PROVIDERS["claude-code"].name;
      throw new MissingKeyError(name, { providerId: "claude-code", detail: `${name}: ${err.message}` });
    }
  }

  const cli = agentCliOf(model.provider);
  if (cli) {
    // The settings' `env` and the session's saved environment, as an API model's commands get
    // them; what connects the CLI goes between the two.
    const [fromSettings, fromSession] = await Promise.all([turnEnv(workspace, undefined), envForSession(chatOptions.sessionKey).catch(() => undefined)]);
    try {
      return await streamAgentCli(cli, {
        model,
        history,
        workspace,
        signal,
        planMode,
        permissionMode: chatOptions.permissionMode,
        env: layerEnv(fromSettings, cliEnv(model.provider, settings), fromSession),
        effort: thinking && effortRank(effort) < effortRank("high") ? "high" : effort,
        gate,
        askUser,
        onPlan,
        onChunk,
        onTool,
        onUsage,
        onContext,
        onTodos,
        onFileEdit,
        onShellChange: chatOptions.onShellChange,
        onReasoning,
        onMessages,
        onCacheStats,
        onRetrying: chatOptions.onRetrying,
        chatKey: chatOptions.sessionKey,
        inbox,
        teamNote,
      });
    } catch (err) {
      if (!(err instanceof AgentCliAuthError)) throw err;
      const name = PROVIDERS[model.provider].name;
      throw new MissingKeyError(name, { providerId: model.provider, detail: err.message.startsWith(name) ? err.message : `${name}: ${err.message}` });
    }
  }

  return runAgentTurn(chatOptions, defaultAgentTurnDeps());
}

export type { StreamChatOptions, AgentTurnDeps } from "./agentTurn";
export { runAgentTurn, defaultAgentTurnDeps } from "./agentTurn";
export type { ChatTurn, CacheStats, ImageAttachment } from "./turnInput";
export { serializeModelMessages, serializeTurnsForSummary } from "./turnInput";
export { MissingKeyError, warmModelRegistry, withPromptCacheKey, pickHelperModel, buildModel } from "./modelClient";
// For the app's own model calls (side chat, suggestions, recaps), which load the agent first.
export { callModel } from "./callModel";
export { isContextOverflowError, isTransientStreamError, createToolCallRepair, inertTools } from "./turnSupport";
