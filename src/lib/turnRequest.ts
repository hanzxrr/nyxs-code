import type { LanguageModel, ModelMessage, ToolSet } from "ai";
import { invoke } from "@/lib/ipc";
import { userSkillsDir, userAttachmentsDir, userForeignSkillsDirs } from "@/lib/paths";
import { getModel, supportsImages, supportsPdf, supportsVideo, videoModelKey, PROVIDERS, type ModelInfo } from "./models";
import { buildTools, usesApplyPatch, type AgentPathScope } from "./agentTools";
import { detectReplyLanguage } from "./replyLanguage";
import { currentUserProfilePrompt } from "./prompts/userProfile";
import { notesToolsFor } from "./memory/memoryPrompt";
import { buildSystemPromptCacheBlocks, modelFamilyOf } from "./systemPrompt";
import { projectFilesDirFor, projectPromptFor } from "./projects/projectPrompt";
import { projectRoleOf } from "./projects/projectDirectory";
import { scanInjectedState, stripProviderExecutedParts, type InjectedState } from "./promptPrefix";
import { getMergedSnapshot, settingsFor } from "./settingsRuntime";
import { getOutputStyle } from "./outputStyles";
import { sessionSettingsFor, type SessionSettings } from "./sessionSettings";
import { buildSkillsListing } from "./skills";
import { loadMergedMcpServers, loadMcpTools, isMcpServerConfigured } from "./mcp";
import { isGoogleWorkspaceMcp } from "./mcpElicitation";
import { googleDataProviderOptions, historyHasGoogleData, keepsGoogleData, withheldGoogleNote } from "./googleDataPolicy";
import { cachedGitContext, cachedPreflight, EMPTY_PREFLIGHT } from "./preflight";
import { liveToolResultFingerprints } from "./microcompact";
import { closeOrphanToolCalls } from "./orphanToolCalls";
import { seenNestedDirs } from "../tools/Read/nested";
import { loadShellInfo } from "../tools/env";
import { FileStateCache, fileStateFor, type ToolSession } from "./fileStateCache";
import { MAX_API_RETRIES, COMPAT_MAX_OUTPUT_TOKENS, providerSdkReady, streamTimeout, subagentModelExamples, thinkingOptions, withPromptCacheKey } from "./modelClient";
import { toolResultTexts, buildSystemMessages, usesCacheBreakpoints } from "./turnSupport";
import { localDate } from "./localDate";
import { toModelMessage, describeAttachedImages } from "./turnInput";
import type { TurnCallOptions } from "./turnContext";
import { collectExtraAgents, createSubagentRunner, type ParentRequest } from "./turnSubagents";
import { connectMcpTools, createExtractor, createWorkflowTool, deferTools, sortToolsInPlace } from "./turnTools";
import { branchOfGitContext, prAutoFixOn } from "./prAutoFix";
import { turnEnv } from "./settingsEnv";
import { remoteHostOf } from "./remote";
import { sessionFolders } from "./sessionFolders";
import { loadVideoTools } from "./videoToolCatalog";
import { inlineVisualsEnabled } from "./capabilitySettings";
import { VISUALS_SKILL } from "./prompts/visualsSkill";
import type { AgentTurnDeps, StreamChatOptions } from "./agentTurn";

/** What the request's prefix depends on: the options a turn is started with that change the
 *  system prompt or the tools. */
export type TurnRequestOptions = Pick<
  StreamChatOptions,
  | "modelId"
  | "history"
  | "settings"
  | "signal"
  | "workspace"
  | "extraRoots"
  | "planMode"
  | "permissionMode"
  | "gate"
  | "onFileEdit"
  | "confirmBeforeWrite"
  | "askUser"
  | "outputStylePrompt"
  | "thinking"
  | "effort"
  | "sessionKey"
  | "recallSession"
  | "onChunk"
  | "onUsage"
  | "onSubagentEdit"
> & {
  /** The messages a fork of the turn sees: the turn's history and its finished steps. */
  getMessages: () => ModelMessage[];
  /** The turn's last request, which a fork on the same model repeats to read its cache. */
  getParentRequest?: () => ParentRequest | null;
  mark?: (name: string) => void;
};

/** Everything a turn's requests start with: the system prompt, the tools and the history as
 *  model messages. A request built from it has the same prefix as the turn's, so it hits the
 *  prompt cache the turn wrote. */
export interface TurnRequest {
  model: ModelInfo;
  languageModel: LanguageModel;
  /** The history as model messages; `turnStarts` indexes each history turn's first one. */
  messages: ModelMessage[];
  turnStarts: number[];
  injectedState: InjectedState;
  allowImages: boolean;
  reasoningOpts: ReturnType<typeof thinkingOptions>;
  toolSession: ToolSession;
  gitContext: string;
  sessionSettings: SessionSettings;
  systemBlocks: string[];
  cacheIndex: number;
  systemReminders: ReturnType<typeof buildSystemPromptCacheBlocks>["reminders"];
  mainSystem: string;
  systemMessages: ModelMessage[];
  tools: ToolSet;
  hasTools: boolean;
  deferredNames: Set<string>;
  activeToolNames: Set<string>;
  deferActive: boolean;
  isAnthropic: boolean;
  /** Requests carry cache breakpoints (usesCacheBreakpoints). */
  cacheMarks: boolean;
  compatMaxOutputTokens: number;
  needsExplicitMaxOutput: boolean;
  callOptions: TurnCallOptions;
}

/** The roots of the whole file system, for the native file commands' scope: `/`, or every drive
 *  letter on Windows. Only the project's drive would leave the TypeScript check letting `D:\…`
 *  through and the native command refusing it; a letter with no drive behind it matches nothing. */
export function fileSystemRoots(folder: string): string[] {
  if (!/^[a-zA-Z]:/.test(folder)) return ["/"];
  return Array.from({ length: 26 }, (_, i) => `${String.fromCharCode(65 + i)}:\\`);
}

/** Builds a turn's request prefix. Shared by the turn itself and by `/compact`, which sends the
 *  same system prompt and the same (inert) tools so its summary request reads them from cache. */
export async function prepareTurnRequest(o: TurnRequestOptions, deps: AgentTurnDeps): Promise<TurnRequest> {
  const { modelId, history, settings, signal, workspace, planMode = false, gate, onFileEdit, askUser, sessionKey } = o;
  const { confirmBeforeWrite = false, outputStylePrompt = "", thinking = false, effort = "medium" } = o;
  const model = getModel(modelId, settings);
  if (!model) throw new Error(`Unknown model: ${modelId}`);
  const { isTauri, buildModel } = deps;

  const languageModel = buildModel(model, settings);
  const toolsEnabled = isTauri && !!workspace;

  // What the request waits on starts here, all at once: each used to wait for the one before.
  const allowImages = supportsImages(model);
  const visionP = allowImages ? Promise.resolve(undefined) : describeAttachedImages(history);
  // The video tools load apart from the app; buildTools needs them in.
  const toolCodeP = toolsEnabled ? Promise.all([loadShellInfo(), loadVideoTools()]) : Promise.resolve();
  // The settings of the turn's own folder: a chat of another project (a session woken in the
  // background) runs with its own MCP servers and options, not those of the folder open in the app.
  const settingsP = settingsFor(workspace ?? undefined).catch(() => null);
  const profileP = currentUserProfilePrompt();
  // Anthropic's native tool search comes from its SDK, which loads on demand.
  const sdkP = providerSdkReady(model);

  // ── Workspace, project config and MCP, loaded in parallel ────────────────
  const pathScope: AgentPathScope = { id: workspace ?? "", extraRoots: [] };
  // The folders the user added to the session (the composer's "Add folder"), on this PC only.
  const extraFolders = toolsEnabled && !remoteHostOf(workspace) ? [...sessionFolders(sessionKey)] : [];
  // With the prompts skipped the file tools reach the whole PC, as the shell already does.
  const anywhere = toolsEnabled && !!workspace && !remoteHostOf(workspace) && o.permissionMode === "skip";
  pathScope.anywhere = anywhere;
  const setupPathScope = async (): Promise<void> => {
    if (!toolsEnabled) return;
    try {
      const foreign = await userForeignSkillsDirs();
      // A project's sessions also read its context files, kept in the app's data.
      const projectFilesDir = projectFilesDirFor(sessionKey);
      pathScope.extraRoots = [await userSkillsDir(), await userAttachmentsDir(), ...foreign, ...(projectFilesDir ? [projectFilesDir] : []), ...extraFolders, ...(o.extraRoots ?? [])].map((p) => p.replace(/\//g, "\\"));
    } catch {
      pathScope.extraRoots = [];
    }
    await invoke("agent_set_path_scope", { scope: pathScope.id, roots: [workspace!, ...pathScope.extraRoots, ...(anywhere ? fileSystemRoots(workspace!) : [])] });
  };

  // Gmail and Calendar only reach models that don't train on what they receive (googleDataPolicy).
  const keepsGoogle = keepsGoogleData(model, settings);
  const configuredMcpServers = isTauri ? loadMergedMcpServers(workspace ?? undefined).filter((s) => s.enabled && isMcpServerConfigured(s)) : [];
  const enabledMcpServers = configuredMcpServers.filter((s) => keepsGoogle || !isGoogleWorkspaceMcp(s.url));
  const withheldGoogle = keepsGoogle ? [] : configuredMcpServers.filter((s) => isGoogleWorkspaceMcp(s.url)).map((s) => s.name);
  const googleData = keepsGoogle && (enabledMcpServers.some((s) => isGoogleWorkspaceMcp(s.url)) || historyHasGoogleData(history));

  const gatherP = Promise.all([
    toolsEnabled ? cachedPreflight(workspace!) : Promise.resolve(EMPTY_PREFLIGHT),
    isTauri && workspace ? cachedGitContext(workspace) : Promise.resolve(""),
    isTauri && enabledMcpServers.length > 0
      ? // A server slower than this keeps connecting in the background for the next turn.
        // OpenAI-compatible endpoints get a tool's images too, moved into a user message (withToolMedia).
        loadMcpTools(enabledMcpServers, { toolImages: allowImages }, { waitMs: 10_000 })
      : Promise.resolve({ tools: {} as ToolSet, errors: [] as string[] }),
    setupPathScope(),
  ]);
  // Each is awaited below; this only keeps one that fails first from being reported as unhandled.
  for (const p of [visionP, toolCodeP, profileP, sdkP, gatherP]) p.catch(() => undefined);

  // ── History as model messages ────────────────────────────────────────────
  const allowPdf = supportsPdf(model);
  const nativeToolImages = PROVIDERS[model.provider].kind !== "openai-compatible";
  const nativeVideo = supportsVideo(model) ? videoModelKey(model) : undefined;
  const keepProviderParts = PROVIDERS[model.provider]?.kind === "anthropic";
  const turnStarts: number[] = [];
  const messages: ModelMessage[] = [];
  const visionDescriptions = await visionP;
  for (const t of history) {
    turnStarts.push(messages.length);
    const raw = t.messages && t.messages.length ? t.messages : [toModelMessage(t, allowImages, visionDescriptions)];
    const kept = keepProviderParts ? raw : stripProviderExecutedParts(raw);
    // Replies saved before cut calls were closed hold calls with no result, which providers
    // refuse on every later turn ("Tool result is missing for tool call …").
    messages.push(...closeOrphanToolCalls(kept));
  }
  const injectedState = scanInjectedState(messages);
  const toolSession: ToolSession = {
    fileState: sessionKey ? fileStateFor(sessionKey) : new FileStateCache(),
    visibleReads: liveToolResultFingerprints(messages, "Read"),
    nestedInstructions: seenNestedDirs(toolResultTexts(messages, "Read")),
  };

  const baseReasoningOpts = withPromptCacheKey(thinkingOptions(model, effort, thinking), model, sessionKey);
  // A gateway carrying Google data is told to route only to providers that don't train.
  const gatewayOpts = googleData ? googleDataProviderOptions(model) : undefined;
  const reasoningOpts: typeof baseReasoningOpts = gatewayOpts
    ? {
        ...baseReasoningOpts,
        providerOptions: Object.fromEntries(
          [...new Set([...Object.keys(baseReasoningOpts.providerOptions ?? {}), ...Object.keys(gatewayOpts)])].map((k) => [
            k,
            { ...(baseReasoningOpts.providerOptions?.[k] ?? {}), ...(gatewayOpts[k] ?? {}) },
          ]),
        ),
      }
    : baseReasoningOpts;

  await toolCodeP;
  const turnSettings = (await settingsP)?.merged ?? getMergedSnapshot();
  // The settings' `env` (the project's only once trusted), and a saved environment's over it.
  const sessionEnv = await turnEnv(workspace, sessionKey, turnSettings);
  const [preflight, gitContext, mcpLoaded] = await gatherP;

  o.mark?.("preflight");

  const { skills: allSkills, plugins: pluginComps, agents: fileAgents, memory: projectMemory, claudeMemory } = preflight;

  const wfCfg = (turnSettings as { workflow?: { enabled?: boolean; maxAgents?: number } }).workflow;
  const wfEnabled = toolsEnabled && Boolean(wfCfg?.enabled);

  const baseSkills = wfEnabled ? allSkills.filter((s) => s.name !== "review") : allSkills;
  // The chat's visuals guide is a skill the agent reads when it needs it, not 3,300 tokens of
  // every request. A skill of the user's with that name stands in for it.
  const visualsSkill = toolsEnabled && inlineVisualsEnabled(workspace);
  const skills = visualsSkill && !baseSkills.some((s) => s.name.toLowerCase() === VISUALS_SKILL.name) ? [...baseSkills, VISUALS_SKILL] : baseSkills;
  const extraAgents = collectExtraAgents(fileAgents, pluginComps);

  // ── System prompt ────────────────────────────────────────────────────────
  const mcpInstructions = [
    enabledMcpServers.length
      ? `# MCP servers (external tools)
You are connected to these MCP servers. Their tools are named \`mcp__<server>__<tool>\`; use them when relevant to the task:
${enabledMcpServers.map((s) => `- ${s.name}`).join("\n")}`
      : "",
    withheldGoogleNote(withheldGoogle),
  ]
    .filter(Boolean)
    .join("\n\n");

  const workflowInstructions = wfEnabled
    ? `# Workflow tool
For a multi-dimension code review, or whenever the user asks to "use Workflow", call the \`Workflow\` tool DIRECTLY in one step (mode "review" for reviews, "parallel" for fan-out over items). Do NOT first explore the project manually and do NOT run a separate "review" skill — that duplicates the sub-agent fan-out. Each workflow agent inspects the code it needs on its own; just pass the target as \`task\`.`
    : "";

  const mergedSettings = turnSettings;
  const replyLanguage = (mergedSettings.language ?? "").toString();
  const today = localDate();
  const sessionSettings = sessionSettingsFor(sessionKey, mergedSettings);
  const effectiveOutputStylePrompt = getOutputStyle(sessionSettings.outputStyle).prompt || outputStylePrompt;

  const compatMaxOutputTokens =
    (mergedSettings as { generation?: { maxOutputTokens?: number } }).generation?.maxOutputTokens ??
    COMPAT_MAX_OUTPUT_TOKENS;

  const patchEdits = toolsEnabled && usesApplyPatch(model.apiModel);
  const { blocks: systemBlocks, cacheIndex, reminders: systemReminders } = buildSystemPromptCacheBlocks({
    workspace: workspace ?? null,
    extraFolders,
    anywhere,
    skillsListing: buildSkillsListing(skills),
    planMode,
    projectMemory,
    projectHub: projectPromptFor(sessionKey),
    claudeMemory,
    notesTools: toolsEnabled && !!sessionKey && notesToolsFor(workspace, sessionKey),
    outputStylePrompt: effectiveOutputStylePrompt,
    language: replyLanguage,
    gitRepo: Boolean(gitContext.trim()),
    confirmBeforeWrite,
    mcpInstructions,
    workflowInstructions,
    autoPullRequest:
      (mergedSettings as { pullRequests?: { autoCreate?: boolean } }).pullRequests?.autoCreate ?? false,
    autoPullRequestDraft:
      (mergedSettings as { pullRequests?: { draft?: boolean } }).pullRequests?.draft ?? true,
    autoFixPullRequest:
      ((mergedSettings as { pullRequests?: { autoFix?: boolean } }).pullRequests?.autoFix ?? false) ||
      prAutoFixOn(workspace ?? null, branchOfGitContext(gitContext)),
    date: today,
    leanReasoning: model.provider === "minimax-anthropic",
    modelFamily: modelFamilyOf(model.provider, model.apiModel),
    patchEdits,
    visualsSkill,
    userProfile: await profileP,
    // A project's coordinator and threads hand out work through the project instead.
    unrelatedTask: projectRoleOf(sessionKey) ? null : undefined,
  });
  const mainSystem = systemBlocks.join("\n\n");

  // ── Tools ────────────────────────────────────────────────────────────────
  const extract = createExtractor({
    model,
    languageModel,
    settings,
    buildModel,
    helperModelId: (mergedSettings as { helperModel?: string }).helperModel,
    signal,
  });

  const runSubagent = toolsEnabled
    ? createSubagentRunner({
        isTauri,
        workspace: workspace!,
        model,
        languageModel,
        settings,
        buildModel,
        mainSystem,
        getMessages: o.getMessages,
        getParentRequest: o.getParentRequest,
        extraAgents,
        toolSession,
        tools: { planMode, gate, onFileEdit, confirmBeforeWrite, allowPdf, allowImages, nativeToolImages, nativeVideo, pathScope, extract, env: sessionEnv, browserChat: sessionKey },
        compatMaxOutputTokens,
        maxSteps: (mergedSettings as { generation?: { subagentMaxSteps?: number } }).generation?.subagentMaxSteps,
        isolateSubagents:
          (turnSettings as { worktree?: { isolateSubagents?: boolean } }).worktree?.isolateSubagents ?? false,
        onSubagentEdit: o.onSubagentEdit,
        signal,
        chatId: sessionKey,
        googleData,
        parentContext: {
          projectInstructions: projectMemory,
          date: today,
          language: detectReplyLanguage([...history].reverse().find((t) => t.role === "user")?.content ?? ""),
        },
      })
    : undefined;

  const localTools = toolsEnabled
    ? buildTools({
        workspace: workspace!,
        skills,
        planMode,
        gate,
        onFileEdit,
        runSubagent,
        subagentModels: subagentModelExamples(model, settings),
        askUser,
        confirmBeforeWrite,
        extraAgents,
        allowPdf,
        allowImages,
        nativeToolImages,
        nativeVideo,
        pathScope,
        session: toolSession,
        extract,
        recall: o.recallSession,
        env: sessionEnv,
        sessionKey,
        patchEdits,
      })
    : {};

  const mcpTools = isTauri && enabledMcpServers.length > 0 ? connectMcpTools(mcpLoaded, gate, askUser) : {};

  const tools: ToolSet = { ...localTools, ...mcpTools, ...(deps.extraTools ?? {}) };

  if (wfEnabled && runSubagent) {
    tools.Workflow = createWorkflowTool(
      runSubagent,
      { modelId, settings, workspace: workspace ?? null, gate, effort, onUsage: o.onUsage },
      wfCfg?.maxAgents ?? 12,
      signal,
      sessionKey,
    );
  }

  await sdkP;
  const { deferredNames, activeToolNames, deferActive } = deferTools(
    tools,
    Object.keys(mcpTools),
    model,
    injectedState.activatedTools,
    sessionSettings.toolAccessMode,
  );
  sortToolsInPlace(tools);

  const isAnthropic = PROVIDERS[model.provider]?.kind === "anthropic";
  const cacheMarks = usesCacheBreakpoints(model);
  const systemMessages = buildSystemMessages(systemBlocks, cacheIndex, cacheMarks);
  const needsExplicitMaxOutput = PROVIDERS[model.provider]?.kind === "openai-compatible" || model.provider === "minimax-anthropic";
  const compatMaxOutput = needsExplicitMaxOutput ? { maxOutputTokens: compatMaxOutputTokens } : {};
  const callOptions: TurnCallOptions = { maxRetries: MAX_API_RETRIES, timeout: streamTimeout(model), ...compatMaxOutput, abortSignal: signal, ...reasoningOpts };

  return {
    model,
    languageModel,
    messages,
    turnStarts,
    injectedState,
    allowImages,
    reasoningOpts,
    toolSession,
    gitContext,
    sessionSettings,
    systemBlocks,
    cacheIndex,
    systemReminders,
    mainSystem,
    systemMessages,
    tools,
    hasTools: Object.keys(tools).length > 0,
    deferredNames,
    activeToolNames,
    deferActive,
    isAnthropic,
    cacheMarks,
    compatMaxOutputTokens,
    needsExplicitMaxOutput,
    callOptions,
  };
}
