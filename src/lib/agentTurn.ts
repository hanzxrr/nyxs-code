import { stepCountIs, type LanguageModel, type ModelMessage, type ToolSet } from "ai";
import { getContextWindow, type ModelInfo } from "./models";
import { type Settings } from "./settings";
import { type EffortLevel } from "./effort";
import type { PublishedChange } from "./prDetect";
import type { PermissionMode } from "@/components/ui/claude-style-chat-input";
import type { ToolDetail, PermissionGate, Todo, FileEditTracker, AskUserFn } from "./agentTools";
import { getDiagnosticsRuntime } from "./diagnostics";
import { scanInjectedState } from "./promptPrefix";
import { setSettingsPollPaused } from "./settingsRuntime";
import { applyToolResultPruning, liveToolResultFingerprints, pruneTrigger, type PruneMap } from "./microcompact";
import { closeOrphanToolCalls } from "./orphanToolCalls";
import { compactionBudget } from "./contextBudget";
import { trackShellChanges, type ShellChange } from "./shellChanges";
import { trackBackgroundShells, type BackgroundShellEvent } from "./backgroundWake";
import { callModel, type CallModelResult } from "./callModel";
import { newTurnStreamState, processTurnStream, streamErrorMessage, type TurnStreamSinks } from "./turnStream";
import { seenNestedDirs } from "../tools/Read/nested";
import { recordPromptState } from "./promptCacheDebug";
import { emitEvent } from "./events";
import { isTauri, warmModelRegistry, buildModel as defaultBuildModel } from "./modelClient";
import {
  timingEnabled,
  reportTurnTiming,
  MAX_AGENT_STEPS,
  uiSmoothing,
  generationTimer,
  type GenerationSinks,
  isContextOverflowError,
  isTransientStreamError,
  isRateLimitError,
  createToolCallRepair,
  toolResultTexts,
  toolSchemaChars,
  toolPromptChars,
  inertTools,
  withCacheBreakpoint,
  buildAutoFixPrompt,
  turnCacheStats,
  STEP_LIMIT_PROMPT,
  STEP_LIMIT_WRAP_UP_PROMPT,
  buildOutputLimitRetryPrompt,
  withoutThoughtOnlyTail,
} from "./turnSupport";
import { toModelMessage, type ChatTurn, type CacheStats } from "./turnInput";
import { isWrapUpTool } from "./turnWrapUp";
import { endsWithLeakedToolCall, LEAKED_TOOL_CALL_PROMPT, MAX_LEAKED_CALL_RETRIES, withoutLeakedToolCalls } from "./leakedToolCall";
import { TurnContext, createCompactor, type Compacted, type Precompaction } from "./turnContext";
import { askAboutLoop, guardDoomLoops } from "./turnTools";
import { createTurnHooks, guardWithPreToolUse } from "./turnHooks";
import { buildTurnInjections, fireTurnHooks } from "./turnInjections";
import type { TurnInbox } from "./turnInbox";
import { prepareTurnRequest } from "./turnRequest";

/** How many times one turn recovers from the provider rejecting a request as too long. A long
 *  turn can fill the window again after it was relieved once. */
const MAX_OVERFLOW_RETRIES = 3;

/** The waits before asking the provider again after a dropped connection or an overloaded
 *  answer, one per retry: a blip passes on the first, an outage of a few seconds on the last. */
const TRANSIENT_RETRY_DELAYS_MS = [2_000, 5_000, 15_000];

/** Waits `ms`, or less if the user stops the turn meanwhile. */
function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

export interface StreamChatOptions {
  modelId: string;
  history: ChatTurn[];
  settings: Settings;
  onChunk: (text: string) => void;
  signal?: AbortSignal;
  workspace?: string | null;
  /** Folders outside `workspace` the turn's tools may reach too: the session's worktree when
   *  it's made on its first write, partway through the turn. */
  extraRoots?: string[];
  onTool?: (id: string, detail: ToolDetail) => void;
  onUsage?: (tokens: number) => void;
  /** Characters the model writes, as they arrive, and each model call's tokens and writing
   *  time: how fast it writes (genSpeed.ts). Agent CLIs other than Claude Code don't say. */
  onWritten?: GenerationSinks["onWritten"];
  onModelCall?: GenerationSinks["onModelCall"];
  onContext?: (usedTokens: number) => void;
  planMode?: boolean;
  /** The chat's permission mode, for agents that can't ask before each tool (Antigravity CLI). */
  permissionMode?: PermissionMode;
  gate?: PermissionGate;
  onTodos?: (todos: Todo[]) => void;
  outputStylePrompt?: string;
  onPlan?: (plan: string) => void;
  onPreview?: (path: string) => void;
  onFileEdit?: FileEditTracker;
  confirmBeforeWrite?: boolean;
  askUser?: AskUserFn;
  thinking?: boolean;
  onReasoning?: (id: string, delta: string) => void;
  onMessages?: (messages: ModelMessage[], segment?: number) => void;
  onCacheStats?: (stats: CacheStats) => void;
  effort?: EffortLevel;
  sessionKey?: string;
  attachSession?: string;
  inbox?: TurnInbox;
  /** Told with the user's message: who else is working in the project (room/roomMail.ts). */
  teamNote?: string;
  onCompacted?: (c: Compacted) => void;
  /** The history's first turns, summarized after the last turn (precompactChat). */
  precompacted?: Promise<Precompaction | null>;
  /** Claude Code finished compacting its own session; `preTokens` is the context before, when it says. */
  onNativeCompacted?: (c: { preTokens?: number }) => void;
  /** `native`: Claude Code compacting its own session, rather than Nyxs summarising the chat. */
  onCompacting?: (active: boolean, native?: boolean) => void;
  /** A request failed and will be sent again (in `waitMs`, when the agent says); null once it's
   *  going again. */
  onRetrying?: (retry: { rateLimited: boolean; waitMs?: number } | null) => void;
  /** Claude Code is being made ready on this machine; null once it is. */
  onRemoteSetup?: (host: string | null) => void;
  /** A subagent edited a file: its line counts, for the turn's changes card. */
  onSubagentEdit?: (edit: { path: string; added: number; removed: number }) => void;
  /** Claude Code reported a published code change (see claudeCodeStream's onPrPublished). */
  onPrPublished?: (change: PublishedChange) => void;
  onPruneToolResults?: (prune: PruneMap) => void;
  recallSession?: (query: string, maxResults: number) => Promise<string>;
  onShellChange?: (change: ShellChange) => void;
  onBackgroundShell?: (event: BackgroundShellEvent) => void;
  /** The most model steps this turn may take (headless `--max-steps`); the app's default otherwise. */
  maxSteps?: number;
  /** The model ran out of output tokens this turn. Called once, when the turn ends. */
  onOutputLimit?: (hit: OutputLimitHit) => void;
}

/** A turn where the model reached its output-token limit. */
export interface OutputLimitHit {
  /** The turn's last reply was cut off (the retry, when there was one, was cut too). */
  cut: boolean;
  /** A step that only thought was cut, and was run again once asking the model to act. */
  retried: boolean;
  /** The limit Nyxs sent, when `generation.maxOutputTokens` sets it. */
  limit?: number;
}

export interface AgentTurnDeps {
  isTauri: boolean;
  buildModel: (model: ModelInfo, settings: Settings) => LanguageModel;
  maxSteps?: number;
  extraTools?: ToolSet;
}

export function defaultAgentTurnDeps(): AgentTurnDeps {
  return { isTauri, buildModel: defaultBuildModel };
}

/** After a reply cut by a dropped connection, kept as far as it got. */
export const CUT_REPLY_PROMPT =
  "[The connection to the model dropped while you were writing the reply above, so it stops there and none of its tool calls ran. Go on from where it stopped; don't repeat what it already says.]";

export async function runAgentTurn(chatOptions: StreamChatOptions, deps: AgentTurnDeps): Promise<string> {
  // Runs however the turn ends: done, aborted or failed.
  const cleanup: Array<() => Promise<void>> = [];
  try {
    return await agentTurn(chatOptions, deps, cleanup);
  } finally {
    for (const done of cleanup) await done().catch(() => {});
  }
}

async function agentTurn(
  chatOptions: StreamChatOptions,
  deps: AgentTurnDeps,
  cleanup: Array<() => Promise<void>>,
): Promise<string> {
  const {
    modelId,
    history,
    onChunk,
    signal,
    workspace,
    onTool,
    onUsage,
    onWritten,
    onModelCall,
    onContext,
    planMode = false,
    onTodos,
    onPlan,
    onPreview,
    askUser,
    thinking = false,
    onReasoning,
    onMessages,
    onCacheStats,
    onOutputLimit,
    effort = "medium",
    onCompacted,
    onCompacting,
    onRetrying,
    onPruneToolResults,
    onShellChange,
    onBackgroundShell,
    inbox,
  } = chatOptions;
  const isTauri = deps.isTauri;
  const maxSteps = deps.maxSteps ?? chatOptions.maxSteps ?? MAX_AGENT_STEPS;

  void warmModelRegistry();
  const turnStart = Date.now();
  const marks: Record<string, number> = {};
  const mark = (name: string) => {
    if (marks[name] === undefined) marks[name] = Date.now() - turnStart;
  };

  // ── Output to the UI ─────────────────────────────────────────────────────
  let full = "";
  let reasonSeq = 0;
  let reasonPhaseId: string | null = null;
  const emit = (text: string) => {
    mark("firstPaint");
    reasonPhaseId = null;
    full += text;
    onChunk(text);
  };
  const emitReasoning = (text: string) => {
    if (!text) return;
    mark("firstReasoning");
    if (reasonPhaseId === null) {
      const id = `r${++reasonSeq}`;
      emit(`\n\n⟦REASONING⟧${id}⟦/REASONING⟧\n\n`);
      reasonPhaseId = id;
    }
    onReasoning?.(reasonPhaseId, text);
  };

  // ── Guards around tool calls (innermost first) ───────────────────────────
  const hooks = createTurnHooks({ enabled: isTauri, workspace, signal, emit });
  // The prompt's hooks run while the request is prepared: a slow one used to add its time to it.
  const hookMessages = fireTurnHooks({ history, hooks, workspace, modelId });
  hookMessages.catch(() => undefined);

  const req = await prepareTurnRequest(
    {
      ...chatOptions,
      // What this turn did too: the pass's history and its finished steps, not the step calling the fork.
      getMessages: () => [...convo, ...withInjections(passSteps, 0)],
      getParentRequest: () =>
        lastSent && {
          messages: lastSent,
          systemCount: systemMessages.length,
          tools,
          activeTools: deferActive ? Array.from(activeToolNames) : undefined,
          providerOptions: callOptions.providerOptions,
          maxOutputTokens: callOptions.maxOutputTokens,
        },
      mark,
    },
    deps,
  );
  const { model, languageModel, turnStarts, injectedState, allowImages, reasoningOpts, toolSession, gitContext } = req;
  const { systemBlocks, cacheIndex, systemReminders, mainSystem, systemMessages, tools, hasTools } = req;
  const { deferredNames, activeToolNames, deferActive, isAnthropic, cacheMarks, compatMaxOutputTokens, needsExplicitMaxOutput, callOptions } = req;
  let messages = req.messages;

  // ── Guards around tool calls (innermost first) ───────────────────────────

  const shellTracker =
    isTauri && workspace && onShellChange && !planMode ? trackShellChanges(tools, workspace, onShellChange) : null;
  if (shellTracker) cleanup.push(shellTracker.finish);
  if (onBackgroundShell) trackBackgroundShells(tools, onBackgroundShell);

  // A chat that asks before acting asks about a repeated call too; other modes tell the model.
  guardDoomLoops(tools, chatOptions.permissionMode === "ask" && askUser ? askAboutLoop(askUser) : undefined);
  guardWithPreToolUse(tools, hooks, workspace);

  // ── Context budget ───────────────────────────────────────────────────────
  const refreshVisibleReads = (msgs: ModelMessage[]) => {
    toolSession.visibleReads.clear();
    for (const print of liveToolResultFingerprints(msgs, "Read")) toolSession.visibleReads.add(print);
    toolSession.nestedInstructions = seenNestedDirs(toolResultTexts(msgs, "Read"));
  };

  const context = new TurnContext({
    budget: compactionBudget(
      getContextWindow(model),
      (reasoningOpts as { maxOutputTokens?: number }).maxOutputTokens ?? compatMaxOutputTokens,
    ),
    overheadTokens: Math.ceil((mainSystem.length + toolSchemaChars(tools)) / 4),
    systemMessages,
    historyTurns: history.length,
    compact: createCompactor({
      model: languageModel,
      systemMessages,
      cacheMarks,
      tools: hasTools ? tools : undefined,
      activeTools: deferActive ? () => Array.from(activeToolNames) : undefined,
      callOptions,
      onCompacting,
    }),
    onReshaped: refreshVisibleReads,
    onPruneToolResults,
    onCompacted,
    precompacted: chatOptions.precompacted,
    signal,
  });

  const fitted = await context.fitHistory(messages, turnStarts);
  messages = fitted.messages;
  const promptState = fitted.reshaped ? scanInjectedState(messages) : injectedState;

  // ── This turn's injected context, after the cached history ───────────────
  const cacheAnchorIndex = messages.length - 1;
  context.setAnchor(cacheAnchorIndex);
  const injected = await buildTurnInjections({
    history,
    hooks,
    hookMessages,
    workspace,
    modelId,
    promptState,
    reminders: systemReminders,
    gitContext,
    teamNote: chatOptions.teamNote,
  });
  messages.push(...injected);
  context.setTurnStart(messages.length);

  recordPromptState({
    source: "main",
    systemBlocks,
    cacheIndex,
    tools: hasTools ? tools : undefined,
    model: model.id,
    effort: `${effort}${thinking ? "+think" : ""}`,
  });

  if (cacheMarks && cacheAnchorIndex >= 0) {
    messages[cacheAnchorIndex] = withCacheBreakpoint(messages[cacheAnchorIndex]);
  }

  // ── The model call ───────────────────────────────────────────────────────
  const st = newTurnStreamState();
  let arrivalChars = 0;
  let arrivalFirstAt = 0;
  let arrivalLastAt = 0;
  const onArrival = (chars: number) => {
    const now = Date.now();
    if (arrivalFirstAt === 0) arrivalFirstAt = now;
    arrivalLastAt = now;
    arrivalChars += chars;
  };

  const turnRepair = createToolCallRepair((name) => {
    if (deferActive && deferredNames.has(name)) activeToolNames.add(name);
  });

  const stepBreakpoint = cacheMarks && hasTools;
  const injectable = !!inbox && hasTools;
  const injectedSet = new Set<ModelMessage>();
  let injections: { at: number; msg: ModelMessage }[] = [];
  let passBase = 0;
  const withInjections = (base: ModelMessage[], offset: number): ModelMessage[] => {
    if (!injections.length) return base;
    const merged = [...base];
    let shift = 0;
    for (const inj of injections) {
      merged.splice(offset + inj.at + shift, 0, inj.msg);
      shift++;
    }
    return merged;
  };
  const takeInjections = (stepMessages: ModelMessage[]) => {
    const arrived = inbox!.take();
    if (!arrived.length) return;
    const at = stepMessages.length - passBase;
    for (const item of arrived) {
      const msg = toModelMessage({ role: "user", content: item.text, images: item.images }, allowImages);
      injectedSet.add(msg);
      injections.push({ at, msg });
    }
    inbox!.consumed(arrived);
  };
  // The last finished step's request size, from onStepFinish: the stream's reader can still be a
  // step behind when the next step is prepared, and relief would come a step late.
  let lastStepInput = 0;
  /** The messages the last step sent, as sent: what a fork repeats to read the cache. */
  let lastSent: ModelMessage[] | null = null;
  /** The message the last step's breakpoint went on, before it was marked. */
  let prevTail: ModelMessage | null = null;
  const prepareStep = async ({ messages: rawStepMessages, stepNumber }: { messages: ModelMessage[]; stepNumber: number }) => {
    const out: Record<string, unknown> = {};
    if (deferActive) out.activeTools = Array.from(activeToolNames);
    if (stepNumber === 0) passBase = rawStepMessages.length;
    else if (injectable) takeInjections(rawStepMessages);
    const stepMessages = withInjections(rawStepMessages, passBase);
    if (stepNumber > 0 && lastStepInput > pruneTrigger(context.budgetWindow)) {
      await context.relieveStepPressure(stepMessages, lastStepInput);
    }
    const shaped = context.shape(stepMessages);
    if (stepBreakpoint && stepNumber > 0 && shaped.length > 0) {
      const copy = shaped === rawStepMessages ? [...shaped] : shaped;
      // Anthropic looks for a cached prefix at most about 20 blocks before a breakpoint: a step
      // of ~10 parallel calls (a call and a result each) puts the last step's breakpoint out of
      // its reach, and the whole turn was read again. The 4th breakpoint marks that spot too.
      const prev = prevTail ? copy.indexOf(prevTail) : -1;
      if (prev >= 0 && prev < copy.length - 1) copy[prev] = withCacheBreakpoint(copy[prev]);
      prevTail = copy[copy.length - 1];
      copy[copy.length - 1] = withCacheBreakpoint(copy[copy.length - 1]);
      out.messages = copy;
    } else {
      if (stepBreakpoint) prevTail = shaped[shaped.length - 1] ?? null;
      if (shaped !== rawStepMessages) out.messages = shaped;
    }
    lastSent = (out.messages as ModelMessage[] | undefined) ?? rawStepMessages;
    return out;
  };
  const mergePass = (msgs: ModelMessage[]): ModelMessage[] => {
    const merged = withInjections(msgs, 0);
    injections = [];
    return merged;
  };
  const report = (all: ModelMessage[]) => {
    if (!onMessages) return;
    // A step cut by the output limit leaves calls the SDK never ran: without a result each, the
    // provider refuses every later turn of the chat.
    const msgs = closeOrphanToolCalls(all);
    if (!injectedSet.size) {
      onMessages(msgs);
      return;
    }
    let segment: ModelMessage[] = [];
    let index = 0;
    for (const m of msgs) {
      if (!injectedSet.has(m)) {
        segment.push(m);
        continue;
      }
      if (segment.length) onMessages(segment, index);
      segment = [];
      index++;
    }
    if (segment.length) onMessages(segment, index);
  };

  let passSteps: ModelMessage[] = [];
  const buildStream = (msgs: ModelMessage[]) => {
    passSteps = [];
    st.stepText = "";
    return callModel({
      model: languageModel,
      messages: [...systemMessages, ...msgs],
      tools: hasTools ? tools : undefined,
      stopWhen: hasTools ? stepCountIs(maxSteps) : undefined,
      prepareStep,
      onStepFinish: (step) => {
        passSteps = step.response.messages;
        lastStepInput = step.usage?.inputTokens ?? lastStepInput;
        saveProgress();
      },
      repairToolCall: turnRepair,
      transform: [generationTimer({ onWritten, onModelCall }), uiSmoothing(onArrival)],
      ...callOptions,
    });
  };

  const streamSinks: TurnStreamSinks = {
    emit,
    emitReasoning,
    endReasoningPhase: () => {
      reasonPhaseId = null;
    },
    mark,
    passthroughReasoning: isAnthropic,
    showDiagInUi: false,
    workspace: workspace ?? undefined,
    onTool,
    onUsage,
    onContext,
    onTodos,
    onPlan,
    onPreview,
    emitEvent,
    afterToolResult: async (call, output) => {
      await hooks.fire({
        hook_event_name: "PostToolUse",
        cwd: workspace ?? undefined,
        tool_name: call.name,
        tool_input: call.input,
        tool_response: output,
      });
    },
  };
  const processStream = (result: CallModelResult) => processTurnStream(result.fullStream, st, streamSinks);

  const diag = await getDiagnosticsRuntime();
  streamSinks.showDiagInUi = diag.showInUi;

  let convo: ModelMessage[] = [...messages];
  const turnMessages: ModelMessage[] = [...injected];
  /** The turn so far, kept on the reply after every step: a turn that fails or a closed app still
   *  leaves the model what was done, not the chat's text with its card markers. */
  function saveProgress() {
    if (!onMessages || stoppedSaved) return;
    try {
      report(applyToolResultPruning([...turnMessages, ...withInjections(passSteps, 0)], context.prune));
    } catch {
      /* best-effort */
    }
  }
  let stoppedSaved = false;
  /** The finished steps and what the step in progress had written, then why the turn ended there. */
  const persistStopped = (reason: string) => {
    if (stoppedSaved || !onMessages) return;
    stoppedSaved = true;
    const note = st.stepText.trim() ? `${st.stepText.trimEnd()}\n\n${reason}` : reason;
    try {
      report(applyToolResultPruning([...turnMessages, ...mergePass(passSteps), { role: "assistant", content: note }], context.prune));
    } catch {
      /* best-effort */
    }
  };
  const persistInterrupted = () =>
    persistStopped(st.stepText.trim() ? "[The user interrupted this reply here.]" : "[The user interrupted this turn here.]");
  const persistFailed = (err: unknown) => {
    const message = (err instanceof Error ? err.message : streamErrorMessage(err)).slice(0, 500);
    persistStopped(`[This turn stopped here with an error: ${message}]`);
  };
  const persistEnded = (err: unknown) => (signal?.aborted ? persistInterrupted() : persistFailed(err));
  setSettingsPollPaused(true);
  let result = buildStream(convo);
  try {
    let overflowRetries = 0;
    let transientRetries = 0;
    for (;;) {
      try {
        await processStream(result);
        break;
      } catch (err) {
        if (signal?.aborted) {
          persistInterrupted();
          throw err;
        }
        // Nothing of the step that failed reached the reply: asking again can't repeat any of it.
        const stepUntouched = !st.stepText && !st.stepReasoning && !st.stepActed;
        // Or it was cut while it wrote, before any of its tool calls was whole: none of it ran, so
        // what it showed can stay and the model go on from there.
        const cutBeforeCalls = !stepUntouched && !st.stepCalled;
        if (overflowRetries < MAX_OVERFLOW_RETRIES && isContextOverflowError(err)) {
          overflowRetries++;
          // The steps this pass already took stay: the next pass goes on from them rather than
          // starting the turn over, and relief can summarize them too.
          const done = mergePass(passSteps);
          passSteps = [];
          convo = [...convo, ...done];
          turnMessages.push(...done);
          if (!(await context.forceRelief(convo))) {
            persistFailed(err);
            throw err;
          }
        } else if (transientRetries < TRANSIENT_RETRY_DELAYS_MS.length && (stepUntouched || cutBeforeCalls) && isTransientStreamError(err)) {
          // A dropped connection deep into a long turn used to end it: the steps already taken
          // stay, as after an overflow, and the turn goes on from them after a short wait.
          const wait = TRANSIENT_RETRY_DELAYS_MS[transientRetries++];
          const done = mergePass(passSteps);
          passSteps = [];
          const said = cutBeforeCalls && st.stepText.trim() ? st.stepText.trimEnd() : "";
          const cut: ModelMessage[] = said ? [{ role: "assistant", content: said }] : [];
          const goOn: ModelMessage[] = said ? [{ role: "user", content: CUT_REPLY_PROMPT }] : [];
          convo = [...convo, ...done, ...cut, ...goOn];
          turnMessages.push(...done, ...cut);
          st.stepActed = false;
          st.stepCalled = false;
          st.stepReasoning = "";
          if (cutBeforeCalls) emit("\n\n");
          // The wait used to pass in silence; the reply says it will try again, and when.
          onRetrying?.({ rateLimited: isRateLimitError(err), waitMs: wait });
          await abortableDelay(wait, signal);
          onRetrying?.(null);
          if (signal?.aborted) {
            persistInterrupted();
            throw err;
          }
        } else {
          persistFailed(err);
          throw err;
        }
        if (injections.length) {
          const carried = injections.map((i) => i.msg);
          injections = [];
          convo = [...convo, ...carried];
          turnMessages.push(...carried);
        }
        result = buildStream(convo);
      }
    }
  } finally {
    setSettingsPollPaused(false);
  }

  // ── Out of output tokens while only thinking, or while writing a tool call (which then never
  // ran): run that step again once, asking it to act, or to make the call in smaller pieces.
  // Never more than once, so a model that always runs past the limit can't loop.
  let outputLimitRetried = false;
  const cutCalls = st.lastStepCutCalls > 0;
  if (!signal?.aborted && st.finishReason === "length" && (!st.lastStepActed || cutCalls)) {
    let resp: { messages: ModelMessage[] } | null;
    try {
      resp = (await result.response) as { messages: ModelMessage[] };
    } catch {
      resp = null;
    }
    if (resp) {
      // Only the thought-only retry is reported: a cut call shows as stopped on its card.
      outputLimitRetried = !cutCalls;
      // The earlier steps of the pass stay; a thought-only step gives way to its retry, and a
      // cut call gets the result saying it never ran, which is all the model needs to go on.
      const pass = mergePass(resp.messages);
      const kept = cutCalls ? closeOrphanToolCalls(pass) : withoutThoughtOnlyTail(pass);
      const retry: ModelMessage[] = cutCalls ? [] : [{ role: "user", content: buildOutputLimitRetryPrompt(st.lastStepReasoning) }];
      turnMessages.push(...kept);
      convo = [...convo, ...kept, ...retry];
      emit("\n\n");
      result = buildStream(convo);
      try {
        await processStream(result);
      } catch (err) {
        persistEnded(err);
        throw err;
      }
    }
  }

  // ── Auto-fix: one more pass per round while edited files still have checker errors
  let fixPass = 0;
  while (
    diag.autoFix &&
    hasTools &&
    !signal?.aborted &&
    st.finishReason === "stop" &&
    st.editedDiag.size > 0 &&
    fixPass < diag.maxAttempts
  ) {
    fixPass++;
    let resp: { messages: ModelMessage[] };
    try {
      resp = (await result.response) as { messages: ModelMessage[] };
    } catch {
      break;
    }
    const synthUser: ModelMessage = {
      role: "user",
      content: buildAutoFixPrompt([...st.editedDiag.entries()]),
    };
    const merged = mergePass(resp.messages);
    turnMessages.push(...merged, synthUser);
    convo = [...convo, ...merged, synthUser];
    emit("\n\n");
    result = buildStream(convo);
    try {
      await processStream(result);
    } catch (err) {
      persistEnded(err);
      throw err;
    }
  }

  // ── A tool call the provider left as text (DeepSeek's DSML markup) never ran, and the turn
  // ended as if the model were done: ask it to make the call again, a bounded number of times.
  let leakedCallRetries = 0;
  while (hasTools && !signal?.aborted && st.finishReason === "stop" && leakedCallRetries < MAX_LEAKED_CALL_RETRIES) {
    let resp: { messages: ModelMessage[] };
    try {
      resp = (await result.response) as { messages: ModelMessage[] };
    } catch {
      break;
    }
    const merged = mergePass(resp.messages);
    if (!endsWithLeakedToolCall(merged)) break;
    leakedCallRetries++;
    const cleaned = withoutLeakedToolCalls(merged);
    const nudge: ModelMessage = { role: "user", content: LEAKED_TOOL_CALL_PROMPT };
    turnMessages.push(...cleaned, nudge);
    convo = [...convo, ...cleaned, nudge];
    emit("\n\n");
    result = buildStream(convo);
    try {
      await processStream(result);
    } catch (err) {
      persistEnded(err);
      throw err;
    }
  }

  let finalResp: { messages: ModelMessage[] } | null;
  try {
    finalResp = (await result.response) as { messages: ModelMessage[] };
  } catch {
    finalResp = null;
  }
  const lastPass = finalResp ? mergePass(finalResp.messages) : [];
  // Once the retries ran out, the markup still stays out of what the next turn's model sees.
  const finalMerged = endsWithLeakedToolCall(lastPass) ? withoutLeakedToolCalls(lastPass) : lastPass;
  turnMessages.push(...finalMerged);
  // Those are the pass's steps: a stop from here on must not save them again.
  if (finalResp) passSteps = [];

  // ── Step limit reached: a closing pass with inert tools (the wrap-up aside) summarizes the state
  if (!signal?.aborted && st.finishReason === "tool-calls" && finalResp) {
    try {
      const closingHistory = [...convo, ...finalMerged];
      if (cacheMarks && closingHistory.length) {
        closingHistory[closingHistory.length - 1] = withCacheBreakpoint(closingHistory[closingHistory.length - 1]);
      }
      const wrapUpName = Object.keys(tools).find(isWrapUpTool);
      if (wrapUpName) {
        // The wrap-up still runs, alone, so the turn ends with its card as one that finished in
        // time does. Its call goes through the stream like any other, which records its card.
        const reason = st.finishReason;
        const closing = callModel({
          model: languageModel,
          messages: [...context.shape([...systemMessages, ...closingHistory]), { role: "user", content: STEP_LIMIT_WRAP_UP_PROMPT }],
          tools: { ...inertTools(tools), [wrapUpName]: tools[wrapUpName] },
          activeTools: [wrapUpName],
          stopWhen: stepCountIs(1),
          transform: [generationTimer({ onWritten, onModelCall }), uiSmoothing()],
          ...callOptions,
        });
        emit("\n\n");
        try {
          await processStream(closing);
        } finally {
          // The limit is what ended the turn: the closing pass's own finish doesn't change that.
          st.finishReason = reason;
        }
        // The next turn's model sees where the work stood, as the user did.
        turnMessages.push(...mergePass(((await closing.response) as { messages: ModelMessage[] }).messages));
      } else {
        const closing = callModel({
          model: languageModel,
          messages: [...context.shape([...systemMessages, ...closingHistory]), { role: "user", content: STEP_LIMIT_PROMPT }],
          tools: inertTools(tools),
          ...(deferActive ? { activeTools: Array.from(activeToolNames) } : {}),
          stopWhen: stepCountIs(1),
          transform: [generationTimer({ onWritten, onModelCall }), uiSmoothing()],
          ...callOptions,
        });
        emit("\n\n");
        let closingText = "";
        for await (const delta of closing.textStream) {
          closingText += delta;
          emit(delta);
        }
        // The next turn's model sees where the work stood, as the user did.
        if (closingText.trim()) turnMessages.push({ role: "assistant", content: closingText });
      }
    } catch {
      // Best-effort: if the closing pass fails, fall through with what we have.
    }
  }

  // ── Persist and report ───────────────────────────────────────────────────
  if (signal?.aborted) persistInterrupted();
  else if (onMessages && turnMessages.length > injected.length) {
    try {
      report(applyToolResultPruning(turnMessages, context.prune));
    } catch {
      // Best-effort: if persistence fails, skip.
    }
  }

  const cut = st.finishReason === "length";
  if (!signal?.aborted && (cut || outputLimitRetried)) {
    const ownLimit = (reasoningOpts as { maxOutputTokens?: number }).maxOutputTokens === undefined;
    onOutputLimit?.({
      cut,
      retried: outputLimitRetried,
      ...(needsExplicitMaxOutput && ownLimit ? { limit: compatMaxOutputTokens } : {}),
    });
  }

  const stats = turnCacheStats(st, model);
  onCacheStats?.(stats);
  if (import.meta.env?.DEV && (st.cacheReadTokens || st.cacheCreateTokens)) {
    const pct = st.totalInputTokens ? Math.round((st.cacheReadTokens / st.totalInputTokens) * 100) : 0;
    console.debug(
      `[prompt-cache] read ${st.cacheReadTokens} / written ${st.cacheCreateTokens} / input ${st.totalInputTokens} tokens (${pct}% from cache)`,
    );
  }

  if (!signal?.aborted) {
    await hooks.fire({ hook_event_name: "Stop", cwd: workspace ?? undefined });
  }

  if (timingEnabled()) {
    reportTurnTiming({
      marks,
      totalMs: Date.now() - turnStart,
      modelId: model.id,
      outputTokens: st.outputTokens,
      reasoningChars: st.reasoningChars,
      textChars: st.textChars,
      steps: st.stepCount,
      promptChars: mainSystem.length,
      toolChars: hasTools ? toolPromptChars(tools) : 0,
      arrivalChars,
      arrivalMs: arrivalLastAt > arrivalFirstAt ? arrivalLastAt - arrivalFirstAt : 0,
    });
  }

  return full;
}
