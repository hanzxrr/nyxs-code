import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatMessage } from "@/components/Message";
import { agentCliEffortLevels, agentCliOf, cachedAgentCliPlanUsage, fetchAgentCliPlanUsage, reportsPlanUsage } from "@/lib/agentCli";
import {
  cachedClaudePlanUsage,
  claudeCodeDefaultEffort,
  claudeCodeEffectiveEffort,
  claudeCodeEffortLevels,
  claudeCodeSessionOf,
  fetchClaudeCodeBaseline,
  fetchClaudeCodeContext,
  fetchClaudeCodeSessionContext,
  fetchClaudePlanUsage,
  hasLiveClaudeCodeProcess,
  type ContextBreakdown,
  type PlanUsage,
} from "@/lib/claudeCode";
import { lastClaudeCodePlan } from "@/lib/useClaudeCodeStatus";
import { claudeCodeCompactWindow } from "@/lib/claudeCodeCompactWindow";
import { contextModelKey, contextUsedOf, readClaudeWindows, rememberContextReading, saveClaudeWindows, useContextReading, useRealWindow, withRealWindow } from "@/lib/claudeContextReadings";
import { EFFORT_LEVELS, type EffortLevel } from "@/lib/effort";
import { getContextWindow, getModel } from "@/lib/models";
import type { Settings } from "@/lib/settings";
import { useSettings } from "@/lib/useSettings";

/** Claude Code's usage names the plan from `subscription_type` alone, which says "max" for an
 *  Ultra account too; the account's own status tells the upper tier apart (as Settings shows it). */
const withAccountPlan = (usage: PlanUsage | null): PlanUsage | null =>
  usage && { ...usage, subscription: lastClaudeCodePlan() || usage.subscription };
const loadClaudePlanUsage = (force?: boolean) => fetchClaudePlanUsage(force).then(withAccountPlan);
const cachedClaudeAccountUsage = () => withAccountPlan(cachedClaudePlanUsage());

// Out of the hook: the React Compiler can't compile a function with `import()` in it.
const loadContextEstimate = () => import("./contextEstimate");

const RESUME_DELAY_MS = 800;

/** The last breakdown each chat's panel showed (or the background measurement read), so the
 *  panel opens on it at once while a fresh reading loads: asking Claude Code takes a moment,
 *  and resuming an exited session seconds. */
const lastDetails = new Map<string, ContextBreakdown>();
const DETAILS_MAX = 40;
/** One reading per chat at a time: the hover prefetch and the panel opening share it. */
const detailsInFlight = new Map<string, Promise<ContextBreakdown | null>>();

function rememberDetails(key: string, value: ContextBreakdown | null): void {
  if (!key || !value) return;
  lastDetails.delete(key);
  lastDetails.set(key, value);
  if (lastDetails.size > DETAILS_MAX) lastDetails.delete(lastDetails.keys().next().value!);
}

function loadShared(key: string, load: () => Promise<ContextBreakdown | null>): Promise<ContextBreakdown | null> {
  const running = detailsInFlight.get(key);
  if (running) return running;
  const promise = load()
    .then((value) => {
      rememberDetails(key, value);
      return value;
    })
    .finally(() => detailsInFlight.delete(key));
  detailsInFlight.set(key, promise);
  return promise;
}

interface ModelContextInput {
  model: string;
  settings: Settings;
  workspace: string | null;
  effort: EffortLevel;
  /** The open chat's messages. */
  messages: ChatMessage[] | undefined;
  /** The context size the open chat's last reply reported. */
  contextUsed: number;
  streaming: boolean;
}

/** What the chat box shows about the model in use: its context ring and the details behind
 *  it, the plan limits and the effort levels it takes. */
export function useModelContext({ model, settings, workspace, effort, messages, contextUsed, streaming }: ModelContextInput) {
  // `messages` and `contextUsed` change on every streaming tick; what's returned only changes
  // when what the chat box shows does, so it doesn't re-render for nothing.
  const currentModel = useMemo(() => getModel(model, settings), [model, settings]);
  const listedWindow = getContextWindow(currentModel);
  // Claude Code measures its own context and reports the account's plan limits; other
  // providers only give the total, so the panel estimates the split from the prompt it sends.
  const usesClaudeCode = currentModel?.provider === "claude-code";
  const compactWindow = claudeCodeCompactWindow(useSettings().settings);
  const contextKey = contextModelKey(model, compactWindow);
  const claudeApiModel = usesClaudeCode ? currentModel?.apiModel : undefined;
  // Antigravity CLI, Grok CLI and Codex CLI report their plan limits too.
  const modelCli = currentModel ? agentCliOf(currentModel.provider) : undefined;
  const usageCli = reportsPlanUsage(modelCli) ? modelCli : undefined;
  const claudeSession = useMemo(
    () => (usesClaudeCode ? claudeCodeSessionOf((messages ?? []).map((m) => m.responseMessages)) : undefined),
    [usesClaudeCode, messages],
  );

  // Effort: Claude Code models offer only the levels their CLI accepts (none for some), run
  // at the closest supported one, and recommend whatever level the CLI itself would pick.
  const claudeModel = usesClaudeCode ? currentModel : undefined;
  // Grok CLI and Antigravity CLI take only the levels their headless modes accept.
  const cliModel = currentModel && agentCliOf(currentModel.provider) ? currentModel : undefined;
  const levelsKey =
    (claudeModel ? claudeCodeEffortLevels(claudeModel) : cliModel ? agentCliEffortLevels(cliModel) : EFFORT_LEVELS)?.join(",") ?? null;
  const effortLevels = useMemo(() => (levelsKey === null ? null : (levelsKey.split(",") as EffortLevel[])), [levelsKey]);
  const shownEffort =
    (claudeModel && claudeCodeEffectiveEffort(claudeModel, effort)) ||
    (cliModel && effortLevels && !effortLevels.includes(effort) ? effortLevels[effortLevels.length - 1] : effort);
  const [claudeDefaultEfforts, setClaudeDefaultEfforts] = useState<Record<string, EffortLevel | null>>({});
  const defaultEffortKey = claudeApiModel && effortLevels ? `${claudeApiModel}|${workspace ?? ""}` : "";
  useEffect(() => {
    if (!defaultEffortKey || !claudeApiModel) return;
    let alive = true;
    void claudeCodeDefaultEffort(claudeApiModel, workspace).then((level) => {
      if (alive) setClaudeDefaultEfforts((prev) => (prev[defaultEffortKey] === level ? prev : { ...prev, [defaultEffortKey]: level }));
    });
    return () => { alive = false; };
  }, [defaultEffortKey, claudeApiModel, workspace]);
  const recommendedEffort: EffortLevel | undefined = claudeModel
    ? claudeDefaultEfforts[defaultEffortKey] ?? undefined
    : "high";
  // A chat with no reply yet has no Claude Code process to ask, so its panel reads what a
  // fresh process holds (system prompt, tools, memory, skills) for this model and folder.
  // A chat whose process has exited is measured by resuming its session read-only.
  // Other providers don't measure their context, so their panel gets an estimate built from
  // the same prompt and tools Nyxs would send (loaded on demand, when the panel opens).
  // Claude Code's measurement wins; only rows the CLI doesn't provide are estimated.
  const withEstimatedRows = useCallback(
    async (measured: ContextBreakdown | null) => {
      if (!measured || !currentModel) return measured;
      const { enrichMeasuredContext } = await loadContextEstimate();
      return enrichMeasuredContext(measured, { model: currentModel, workspace });
    },
    [currentModel, workspace],
  );
  // Read when the panel opens, so the loader keeps its identity while a reply streams.
  const streamed = useRef({ messages, contextUsed });
  useEffect(() => {
    streamed.current = { messages, contextUsed };
  });
  // The ring and its panel both come from here, so they can't show different sizes: the chat's
  // own process when it's alive, else its session resumed read-only.
  const measureSession = useCallback(
    async (session: string, resume: () => boolean) => {
      const stamp = streamed.current.contextUsed;
      let measured = await fetchClaudeCodeContext(session, compactWindow);
      if (measured?.windowChanged) {
        // Its process keeps the size it started with; a new one tells what the chosen size gives.
        const next = await fetchClaudeCodeBaseline(claudeApiModel, workspace, compactWindow);
        if (next) measured = { ...measured, maxTokens: next.maxTokens, windowPending: next.windowPending, compactSource: next.compactSource, autoWindow: next.autoWindow };
      }
      // A live process too busy to answer isn't replaced: the last reading stays.
      if (!measured && resume() && !hasLiveClaudeCodeProcess(session)) {
        measured = await fetchClaudeCodeSessionContext(session, claudeApiModel, workspace, stamp, compactWindow);
      }
      measured = withRealWindow(measured, session, contextKey);
      rememberContextReading(session, contextKey, measured, stamp);
      return measured;
    },
    [claudeApiModel, workspace, compactWindow, contextKey],
  );
  const detailsKey = claudeSession
    ? `s|${claudeSession}|${contextKey}`
    : usesClaudeCode
      ? `new|${contextKey}|${workspace ?? ""}`
      : currentModel
        ? `est|${model}|${workspace ?? ""}`
        : "";
  // Reads the streamed chat when called, never during render.
  const estimateContext = useCallback(
    (model: NonNullable<typeof currentModel>) =>
      loadContextEstimate().then(({ estimateProviderContext }) =>
        estimateProviderContext({ model, workspace, used: streamed.current.contextUsed, messages: streamed.current.messages }),
      ),
    [workspace],
  );
  const loadContextDetails = useMemo(() => {
    // Tested by what it measures, not by the function: one that reads a ref can't be looked at
    // during render.
    if (!claudeSession && !usesClaudeCode && !currentModel) return undefined;
    const load = claudeSession
      ? async () => withEstimatedRows(await measureSession(claudeSession, () => true))
      : usesClaudeCode
        ? async () => withEstimatedRows(withRealWindow(await fetchClaudeCodeBaseline(claudeApiModel, workspace, compactWindow), undefined, contextKey))
        : () => estimateContext(currentModel!);
    return () => loadShared(detailsKey, load);
  }, [claudeSession, usesClaudeCode, claudeApiModel, currentModel, workspace, withEstimatedRows, measureSession, compactWindow, contextKey, detailsKey, estimateContext]);
  const cachedContextDetails = useCallback(() => lastDetails.get(detailsKey) ?? null, [detailsKey]);
  const loadCliPlanUsage = useCallback(() => (usageCli ? fetchAgentCliPlanUsage(usageCli) : Promise.resolve(null)), [usageCli]);
  const cachedCliPlanUsage = useCallback(() => (usageCli ? cachedAgentCliPlanUsage(usageCli) : null), [usageCli]);
  const loadPlanUsage = usesClaudeCode ? loadClaudePlanUsage : usageCli ? loadCliPlanUsage : undefined;
  const cachedPlanUsage = usageCli ? cachedCliPlanUsage : cachedClaudeAccountUsage;
  // Asking for the plan limits spawns the CLI (a few seconds): start it as soon as one of its
  // models is in use, so the panel opens on a fresh reading.
  useEffect(() => {
    if (usesClaudeCode) void fetchClaudePlanUsage();
    else if (usageCli) void fetchAgentCliPlanUsage(usageCli);
  }, [usesClaudeCode, usageCli]);
  // Claude Code's real window (1M for some) can differ from the size in its model list. A new
  // chat's is kept per model, for the chats not measured yet.
  const [claudeWindows, setClaudeWindows] = useState(readClaudeWindows);
  useEffect(() => saveClaudeWindows(claudeWindows), [claudeWindows]);
  // After each reply, and when a chat is opened, the open chat is measured. Resuming a session
  // starts a process, so it waits a moment: flipping through chats starts none.
  useEffect(() => {
    if (!claudeSession || streaming) return;
    let alive = true;
    const timer = setTimeout(() => {
      void measureSession(claudeSession, () => alive).then(async (measured) => {
        // The panel opens on this reading next time, instead of waiting for its own.
        if (measured) {
          const key = `s|${claudeSession}|${contextKey}`;
          void withEstimatedRows(measured).then((full) => rememberDetails(key, full), () => {});
          return;
        }
        if (!alive || hasLiveClaudeCodeProcess(claudeSession)) return;
        // A session that can't be resumed still has its model's window.
        const max = (await fetchClaudeCodeBaseline(claudeApiModel, workspace, compactWindow))?.maxTokens;
        if (alive && max) setClaudeWindows((prev) => (prev[contextKey] === max ? prev : { ...prev, [contextKey]: max }));
      });
    }, RESUME_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [claudeSession, streaming, contextUsed, measureSession, contextKey, claudeApiModel, workspace, compactWindow, withEstimatedRows]);
  // Before the first message the ring shows that starting context, not zero.
  const [claudeBaseline, setClaudeBaseline] = useState<{ key: string; used: number } | null>(null);
  useEffect(() => {
    if (!usesClaudeCode || claudeSession) return;
    let alive = true;
    const key = `${contextKey}|${workspace ?? ""}`;
    void fetchClaudeCodeBaseline(claudeApiModel, workspace, compactWindow).then((d) => {
      if (!alive || !d) return;
      setClaudeBaseline((prev) => (prev?.key === key && prev.used === d.totalTokens ? prev : { key, used: d.totalTokens }));
      if (d.maxTokens) setClaudeWindows((prev) => (prev[contextKey] === d.maxTokens ? prev : { ...prev, [contextKey]: d.maxTokens }));
    });
    return () => { alive = false; };
  }, [usesClaudeCode, claudeSession, contextKey, claudeApiModel, workspace, compactWindow]);
  const reading = useContextReading(claudeSession, contextKey);
  const realWindow = useRealWindow(contextKey);
  const contextTotal = reading?.max || (usesClaudeCode && (realWindow || claudeWindows[contextKey])) || listedWindow;
  const contextShown =
    contextUsedOf(reading, contextUsed) ||
    (usesClaudeCode && !claudeSession && claudeBaseline?.key === `${contextKey}|${workspace ?? ""}` ? claudeBaseline.used : 0);

  return {
    usesClaudeCode,
    contextShown,
    contextTotal,
    loadContextDetails,
    cachedContextDetails,
    loadPlanUsage,
    cachedPlanUsage,
    shownEffort,
    effortLevels,
    recommendedEffort,
  };
}
