import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { listen } from "@tauri-apps/api/event";
import { Sidebar, type ChatSummary } from "@/components/Sidebar";
import { useOpenSectionEvent, type Section } from "@/lib/sections";
import { ViewsPanel, type ViewId } from "@/components/ViewsPanel";
import { ViewErrorBoundary } from "@/components/ViewErrorBoundary";
import { useReportContext } from "@/lib/reportContext";
import { PlanLimitBar } from "@/components/PlanLimitBar";
import { useArtifactNavigation } from "@/components/artifacts/useArtifactNavigation";
import { useArtifactStart } from "@/components/artifacts/useArtifactStart";
import { ChangelogModal } from "@/components/ChangelogModal";
import { TooltipLayer } from "@/components/TooltipLayer";
import { TitleBar as TitleBarBase } from "@/components/TitleBar";
import { type SendPayload } from "@/components/ui/claude-style-chat-input";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useAppearance, chatWidthClass } from "@/lib/appearance";
import { loadSettings, type Settings } from "@/lib/settings";
import { loadEffort, saveEffort, type EffortLevel } from "@/lib/effort";
import { startupSettingsSection } from "@/lib/onboarding";
import { useSettings } from "@/lib/useSettings";
import { requestSettingHighlight } from "@/lib/settingsHighlight";
import { useSessionStates } from "@/lib/sessionState";
import { runStartupAutoUpdate } from "@/lib/plugins";
import { type Chat } from "@/lib/chatStore";
import { stopDetachedAgents } from "@/lib/detachedAgents";
import { clampTitle } from "@/lib/titles";
import { CornerNotices } from "@/components/CornerNotices";
import { DemoRecorder } from "@/components/demo/DemoRecorder";
import { SshAskpassDialog } from "@/components/SshAskpassDialog";
import { PublishHost } from "@/components/video/publish/PublishHost";
import { TranscriptViewNotice } from "@/components/TranscriptViewNotice";
import { SideChatCard } from "@/components/SideChat";
import { closeSideChat, dockSideChat, minimizeSideChat, sideKey } from "@/lib/sideChat";
import { useSessionBridge } from "@/lib/useSessionBridge";
import { useKeepAwakeWhileWorking } from "@/lib/useKeepAwakeWhileWorking";
import { bumpDiffNonce } from "@/lib/diffNonce";
import { useAttentionBadge } from "@/lib/attentionBadge";
import { CliResumeDialog } from "@/components/CliResumeDialog";
import { type CliMessage, type CliSessionSummary } from "@/lib/cliSessions";
import { type PickedElement } from "@/lib/pickedElement";
import { ChatPane as ChatPaneBase, SessionDropZone } from "@/components/ChatPane";
import { useSplitView } from "@/lib/useSplitView";
import { setVideoAgentStopper } from "@/lib/video/videoChats";
import { useChatStore } from "@/lib/useChatStore";
import { usePromptSuggestion } from "@/lib/usePromptSuggestion";
import { setShownChats } from "@/lib/streamBuffer";
import { setNotifyContext } from "@/lib/notify";
import { markScheduledChat } from "@/lib/notificationPrefs";
import { usePublishFolderSessions } from "@/lib/folderSessions";
import { useSessionWorktrees } from "@/lib/useSessionWorktrees";
import { setSessionEnvironments } from "@/lib/environments";
import { ThemeSound } from "@/components/ThemeSound";
import { minimizeView } from "@/lib/minimizedViews";
import { MinimizedViews } from "@/components/MinimizedViews";
import { useRoutineRuns } from "@/lib/useRoutineRuns";
import { type ScheduledTask } from "@/lib/scheduledTasks";
import type { PermissionMode } from "@/lib/configSchema";
import { useSessionAutosave } from "@/lib/useSessionAutosave";
import { clearSystemPromptCache } from "@/lib/systemPrompt";
import { BackgroundWaker, type FinishedShell } from "@/lib/backgroundWake";
import { useConfirm } from "@/lib/useConfirm";
import { useStreamingChats } from "@/lib/useStreamingChats";
import { useProjectCommands } from "@/lib/useProjectCommands";
import { useRewind } from "@/lib/useRewind";
import { useChatModeAndModel } from "@/lib/useChatModeAndModel";
import { useReviewSync } from "@/lib/review/useReview";
import { runBuiltinCommand, type BuiltinContext } from "@/lib/builtinCommands";
import { useHeavySessionsHost } from "@/lib/heavySessions";
import { chatViewsWorkspace, useChatViews, withoutView } from "@/lib/useChatViews";
import { useModelContext } from "@/lib/useModelContext";
import { useSessionList } from "@/lib/useSessionList";
import { lastSessionOf } from "@/lib/lastSession";
import { useLspFoldersInUse } from "@/lib/useLspFoldersInUse";
import { useWorkspace } from "@/lib/useWorkspace";
import { useProviderModels } from "@/lib/useProviderModels";
import { useRagAutoIndex } from "@/lib/useRagAutoIndex";
import { usePermissionPrompts } from "@/lib/usePermissionPrompts";
import { chatHistory } from "@/lib/chatHistory";
import { ADD_DEV_SERVER_PROMPT, applyPlanPrompt, START_DEV_SERVER_PROMPT } from "@/lib/prompts/appActions";
import { textPayload } from "@/lib/chatMessages";
import { runAssistantTurn, type AssistantTurn, type TurnEnv } from "@/lib/assistantTurn";
import { newChatId, sendMessage, type SendEnv } from "@/lib/sendMessage";
import * as sessionActions from "@/lib/sessionActions";
import type { SessionActionsEnv } from "@/lib/sessionActions";
import { resumeInterruptedTurns, wakeChatForShells, wakeClaudeCodeChat, type WakeEnv } from "@/lib/chatWake";
import { goalTurnEnded, type GoalEnv } from "@/lib/goalMode";
import { draftModKey, matchModCommand, modKeyOf } from "@/lib/mods/useMods";
import { useComputerControlLayout } from "@/lib/useComputerControlLayout";
import { modHost } from "@/lib/mods/io";
import { ModBackdrop } from "@/components/mods/ModBackdrop";
import { ModBand } from "@/components/mods/ModBand";
import { ProjectFrame } from "@/components/projects/ProjectFrame";
import { useProjects, type ProjectAppActions } from "@/lib/projects/useProjects";
import { useThreadReminders } from "@/lib/projects/threadReminders";
import { projectTurnEnded } from "@/lib/projects/projectHost";
import { isProjectHubDir } from "@/lib/projects/projectStore";
import { findThread, projectRoleOf } from "@/lib/projects/projectDirectory";
import { projectById } from "@/lib/projects/projectStore";
import { useJsonStable, useStableHandlers, useStableSet } from "@/lib/stableProps";
import { noteVoiceChatCreated, useVoiceTurns } from "@/lib/claudeVoice/voiceTurns";
import { VOICE_EFFORT } from "@/lib/claudeVoice/speech";
import { prewarmNewChat } from "@/lib/claudeCodePrewarm";
import { worktreeForNewSession, continueCliSession, replyFromNyxs } from "@/lib/app/chatStarts";
import { renameSaved } from "@/lib/app/sessionNaming";
import { togglePanel, toggleSessionView } from "@/lib/app/viewToggle";
import { watchBackgroundShells } from "@/lib/app/backgroundShells";
import { SectionPage } from "@/components/app/SectionPage";
import { NewSessionScreen } from "@/components/app/NewSessionScreen";
import { AppDialogs } from "@/components/app/AppDialogs";
import { useNavSnapshots } from "@/lib/app/useNavSnapshots";
import { useModelOptions } from "@/lib/app/useModelOptions";
import { useResumeSession } from "@/lib/app/useResumeSession";
import { useSideChatDock } from "@/lib/app/useSideChatDock";
import { useAppSessionDirectory } from "@/lib/app/useAppSessionDirectory";
import { useAppCommands } from "@/lib/app/useAppCommands";
import { useQueuedMessages } from "@/lib/app/useQueuedMessages";
import { useVisualPrompts } from "@/lib/app/useVisualPrompts";
import { useSessionHostActions } from "@/lib/app/useSessionHostActions";
import { useClaudeCodeWakes } from "@/lib/app/useClaudeCodeWakes";
import { useShortcutActions } from "@/lib/app/useShortcutActions";
import { useComposerAttach } from "@/lib/app/useComposerAttach";
import { useResend } from "@/lib/app/useResend";
import { useChatHandlers } from "@/lib/app/useChatHandlers";
import { useChatInputProps } from "@/lib/app/useChatInputProps";
import { usePaneProps } from "@/lib/app/usePaneProps";
import { usePaneTopBars } from "@/components/app/usePaneTopBars";
import { useTitleBarHandlers } from "@/lib/app/useTitleBarHandlers";
import { SessionTitle } from "@/components/titlebar/SessionTitle";
import { useSidebarHandlers } from "@/lib/app/useSidebarHandlers";
import { useSideChatProps } from "@/components/app/useSideChatProps";
import type { ViewsPanelHandlers } from "@/components/app/handlerTypes";

// Memoized here: App re-renders on every streaming tick and passes them the same props then.
const TitleBar = memo(TitleBarBase);
const ChatPane = memo(ChatPaneBase);

const NO_VIEWS: ViewId[] = [];
const NO_PENDING: never[] = [];

export default function App() {
  // Too big for the React Compiler (it bails out on it anyway): App memoizes by hand what it
  // passes to its memoized children (`useStableHandlers`, `useMemo`).
  "use no memo";
  const t = useTranslations();
  const appearance = useAppearance();
  const chatWidth = chatWidthClass(appearance.chatWidth);
  const tChat = t.chatInput;
  const tApp = t.app;
  const {
    chats,
    setChats,
    activeId,
    setActiveId,
    liveChatsRef,
    liveActiveIdRef,
    patchMessage,
    chatsReady,
    hydratedRef,
    ensureHydrated,
    openSession,
    keepShown,
    fhRef,
    restorableMsgIds,
    fhUpdater,
    withFileHistory,
  } = useChatStore();
  const [effort, setEffort] = useState<EffortLevel>(() => loadEffort());

  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  // The welcome's last page can ask for a Settings section on the way in (adding API keys).
  const [settingsSection, setSettingsSection] = useState<string | undefined>(startupSettingsSection);
  const [settingsOpen, setSettingsOpen] = useState(() => settingsSection !== undefined);
  const [manageModelsOpen, setManageModelsOpen] = useState(false);
  const [doctorOpen, setDoctorOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  // The views panel maximized over the chat, which stays mounted but hidden.
  const [panelMaximized, setPanelMaximized] = useState(false);
  const [sessionSearchOpen, setSessionSearchOpen] = useState(false);

  const { streamingIds, streamingIdsRef, startStreaming, stopStreaming, turnSide, patchTurnSide, compactingIds, compactingSince, busyIds, setCompacting, startCompact, abortCompact } =
    useStreamingChats();
  useKeepAwakeWhileWorking(busyIds.size > 0);
  const streaming = activeId != null && streamingIds.has(activeId);
  // Also while `/compact` runs outside a turn: the chat box shows Stop, Esc stops it, and new
  // messages wait in the queue for the compacted conversation.
  const busy = streaming || (activeId != null && compactingIds.has(activeId));
  const {
    workspace,
    recentWorkspaces,
    ensureWorkspaceActive,
    pickAndTrustWorkspace,
    closeWorkspace: closeRecentWorkspace,
    forgetWorkspace,
    pendingTrust,
    respondTrust,
    pendingOpenProject,
    confirmOpenProject,
    respondOpenProject,
    pendingOnboarding,
    createProjectMemory,
    dismissProjectOnboarding,
  } = useWorkspace(() => setActiveId(null));

  const fillInputRef = useRef<((value: string | SendPayload) => void) | null>(null);

  const attachElementRef = useRef<((el: PickedElement) => void) | null>(null);
  const attachFilesRef = useRef<((files: File[]) => void) | null>(null);
  const { currentViews, viewsOpen, openViews, previewSlots, patchViews, front, showPreviewOf, openView, claimDraftViews, dropChatViews } =
    useChatViews(activeId, chatViewsWorkspace(chats, activeId, workspace), (id) => chatViewsWorkspace(chats, id, workspace), busyIds);

  const { pendingRewind, revertTo, confirmRewind, cancelRewind } = useRewind({
    activeId, chats, setChats, workspace, fhRef, fhUpdater, fillInputRef,
  });
  const [section, setSection] = useState<Section>("code");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  // Runnable command blocks in the chat read this; kept stable so memoized messages don't
  // re-render each time App does.
  const commandRunEnv = useMemo(() => ({ workspace, openView: (v: string) => openView(v as ViewId) }), [workspace, openView]);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);

  const { canGoBack, canGoForward, navigate, goBack, goForward, navSnapshot, closeSettings } = useNavSnapshots({ setSection, setSettingsOpen, setSettingsSection, settingsOpen, settingsSection, section });

  const effortRef = useRef(effort);
  useEffect(() => { effortRef.current = effort; }, [effort]);
  useEffect(() => saveEffort(effort), [effort]);

  const nyxsCfg = useSettings().settings as { allowPermissionBypass?: boolean; classifySessionStates?: boolean; promptSuggestions?: boolean; chat?: { splitView?: boolean } };
  const allowPermissionBypass = nyxsCfg.allowPermissionBypass ?? false;
  const classifyStates = nyxsCfg.classifySessionStates ?? false;
  const promptSuggestionsOn = nyxsCfg.promptSuggestions ?? true;
  const splitViewOn = nyxsCfg.chat?.splitView ?? true;

  const promptEnableBypass = useCallback(() => {
    navigate(navSnapshot({ settingsOpen: true, settingsSection: "code" }));
    requestSettingHighlight("permissionBypass");
  }, [navigate, navSnapshot]);
  const { selectedModel, permissionMode, modeRef, chatModeOf, handlePermissionModeChange, handleModelChange } =
    useChatModeAndModel({ activeId, liveChatsRef, liveActiveIdRef, setChats, allowPermissionBypass, promptEnableBypass });

  const {
    rules,
    deleteRule,
    clearRules,
    pending,
    pendingQuestion,
    gate,
    isAllowed,
    askUser,
    respondPermission,
    respondQuestion,
    cancelPrompts,
    clearPreapproval,
  } = usePermissionPrompts(activeId, chatModeOf, liveChatsRef);

  const abortControllers = useRef<Map<string, AbortController>>(new Map());

  const turnDoneRef = useRef<Map<string, Promise<void>>>(new Map());
  const handleSendRef = useRef<((payload: SendPayload, displayText?: string, chatId?: string | null) => Promise<void>) | null>(null);
  const wakeChatRef = useRef<((chatId: string, shells: FinishedShell[]) => Promise<void>) | null>(null);
  const goalEnvRef = useRef<() => GoalEnv>(() => { throw new Error("goal env not ready"); });
  const backgroundWakerRef = useRef<BackgroundWaker | null>(null);

  const { searchProjectFiles, skillCommands, fileCommands, commandsRef } = useProjectCommands(workspace);

  const { sessions, sessionsLoaded, setSessions, orderedSessions, archivedSessions, refreshSessions, dropSessions, bumpRecent } =
    useSessionList(workspace, streamingIds.size === 0, (id) => id === liveActiveIdRef.current || streamingIdsRef.current.has(id));

  const modelOptions = useModelOptions({ t, settings });

  const effectiveModel = modelOptions.some((m) => m.id === selectedModel)
    ? selectedModel
    : modelOptions[0]?.id ?? "";

  const activeChat = chats.find((c) => c.id === activeId) ?? null;
  /** Where the open session works: its own worktree when it has one, else the project. */
  const workDir = activeChat?.worktree?.path ?? workspace;
  useSessionWorktrees({ activeChat, workspace, archivedSessions, setChats });
  usePublishFolderSessions(chats, sessions, busyIds, workspace);
  useLspFoldersInUse(workspace, chats, activeId, streamingIds);
  // Which saved environment each session's turns take their variables from.
  useEffect(() => { setSessionEnvironments(chats); }, [chats]);
  const chatIds = useMemo(() => new Set(chats.map((c) => c.id)), [chats]);
  const { split, openToSide, closePane } = useSplitView({ enabled: splitViewOn, activeId, setActiveId, chatIds });
  // A thread opened from its project (its panel or its card in the coordinator) shows in the
  // panel while the coordinator stays on the left; either can be the open
  // chat. Opening anything else takes it out of the panel.
  const [panelThreadId, setPanelThreadId] = useState<string | null>(null);
  const panelProjectId = panelThreadId ? chats.find((c) => c.id === panelThreadId)?.projectId : undefined;
  const panelCoordinatorId = panelProjectId ? projectById(panelProjectId)?.coordinatorChatId : undefined;
  if (panelThreadId && panelCoordinatorId && activeId !== panelThreadId && activeId !== panelCoordinatorId) setPanelThreadId(null);
  const pairCoordinator = panelCoordinatorId ? chats.find((c) => c.id === panelCoordinatorId) : undefined;
  const pairThread = panelThreadId ? chats.find((c) => c.id === panelThreadId) : undefined;
  const projectPair = pairCoordinator && pairThread ? { coordinator: pairCoordinator, thread: pairThread } : null;

  const { usesClaudeCode, contextShown, contextTotal, loadContextDetails, cachedContextDetails, loadPlanUsage, cachedPlanUsage, shownEffort, effortLevels, recommendedEffort } =
    useModelContext({
      model: effectiveModel,
      settings,
      workspace,
      // A session shows its own effort; one from before sessions kept theirs, the app's.
      effort: activeChat?.effort ?? effort,
      messages: activeChat?.messages,
      contextUsed: activeChat?.contextTokens ?? 0,
      streaming,
    });

  useProviderModels(settings, setSettings);

  const reindexRag = useRagAutoIndex(workspace, streamingIds.size === 0);

  const shownSuggestion = usePromptSuggestion({
    activeId,
    streaming,
    enabled: promptSuggestionsOn,
    chats,
    settings,
    model: effectiveModel,
  });

  const blockedIds = [...pending.map((p) => p.chatId), ...(pendingQuestion ? [pendingQuestion.chatId] : [])];
  const sessionStates = useSessionStates(classifyStates, sessions, blockedIds, streamingIds);
  // Projects: a coordinator conversation with threads (src/lib/projects). App's actions reach it
  // through a ref filled below.
  const projectAppRef = useRef<ProjectAppActions | null>(null);
  const projectsApi = useProjects({ chats, setChats, liveChatsRef, hydratedRef, ensureHydrated, patchMessage, sessions, streamingIds, blockedIds, effectiveModel, settings, appRef: projectAppRef });
  useThreadReminders(projectsApi.updateThread);

  useSessionAutosave({ ready: chatsReady, chats, activeId, restorableMsgIds, withFileHistory, onSaved: refreshSessions });

  const { resumeSession, showSession } = useResumeSession({ setSection, ensureWorkspaceActive, liveChatsRef, setActiveId, openSession });
  const computerControlled = useComputerControlLayout(sidebarOpen, setSidebarOpen, activeId, showSession);

  const [confirm, confirmElement] = useConfirm();

  /** What "Continue last session" opens: the open folder's latest, not another project's. */
  const lastHere = workspace ? lastSessionOf(sessions, workspace) : undefined;

  /** Where a chat's turns work: its worktree, else the open project. */
  const workDirOfChat = (id: string) => chats.find((c) => c.id === id)?.worktree?.path ?? workspace;

  const startSessionWorktree = (ws: string | null, id: string) => worktreeForNewSession(ws, id, { confirm, t });

  // What the session actions (archive, rewind, delete, fork) read and change; built when one runs.
  const sessionActionsEnv = (): SessionActionsEnv => ({
    t,
    workspace,
    // Archived ones too: they can be deleted from Recents and still need their own folder.
    sessions: [...sessions, ...archivedSessions],
    chats,
    liveChats: () => liveChatsRef.current,
    activeId,
    liveFileHistory: (id) => fhRef.current.get(id),
    confirm,
    setChats,
    setActiveId,
    refreshSessions,
    dropSessions,
    hydrated: hydratedRef.current,
    dropChatViews,
    streaming: (id) => streamingIdsRef.current.has(id),
    abortTurn,
  });
  const uncommittedFilesOf = (id: string) => sessionActions.uncommittedFilesOf(id, sessionActionsEnv());

  useEffect(() => {
    void runStartupAutoUpdate();
  }, []);

  const chooseWorkspace = () => { void pickAndTrustWorkspace(); };

  const toggleViewOf = (v: ViewId) => toggleSessionView(v, { section, navigate, navSnapshot, openViews, patchViews });
  const togglePanelOf = () => togglePanel({ section, navigate, navSnapshot, patchViews });
  // The views panel (browser, previews, terminal…) shows beside a session only. Hidden, not
  // closed: back in the session its pages and terminals are as they were.
  const panelShown = viewsOpen && !computerControlled && section === "code";

  const { sideDocked, sideFloating } = useSideChatDock({ activeId, patchViews, openViews, currentViews, activeChat });

  const selectWorkspace = useCallback(async (path: string) => {
    if (path === workspace) return;
    if (await ensureWorkspaceActive(path)) setActiveId(null);
  }, [workspace, ensureWorkspaceActive, setActiveId]);

  const closeWorkspace = useCallback((path: string) => {
    // Closing another folder only changes which sessions the sidebar lists.
    if (!closeRecentWorkspace(path)) refreshSessions();
  }, [closeRecentWorkspace, refreshSessions]);

  useEffect(() => {
    if (activeId) void ensureHydrated(activeId);
  }, [activeId, ensureHydrated]);

  const sessionIds = useMemo(() => new Set(sessions.map((s) => s.id)), [sessions]);
  const summaries: ChatSummary[] = useJsonStable(chats
    // Only in-memory chats belonging to the active workspace (a chat tagged with
    // another folder must not show here), and not already saved as a session.
    .filter((c) => (c.workspace ?? null) === (workspace ?? null) && !sessionIds.has(c.id))
    .map((c) => ({ id: c.id, title: c.title })));

  const newChat = () => {
    clearSystemPromptCache();
    setActiveId(null);
    setSection("code");
  };

  const deleteChat = (id: string) => sessionActions.deleteChat(id, sessionActionsEnv());

  const startChatWithPrompt = useCallback((
    title: string,
    prompt: string,
    // A scheduled task can pick its own model and permission mode.
    opts: { model?: string; permissionMode?: PermissionMode; scheduled?: boolean } = {},
  ) => {
    const id = newChatId(chats);
    // Its alerts go by Settings › Notifications › Scheduled tasks.
    if (opts.scheduled) markScheduledChat(id);
    const model = opts.model && modelOptions.some((m) => m.id === opts.model) ? opts.model : effectiveModel;
    const chat: Chat = { id, title, workspace, messages: [], model, permissionMode: opts.permissionMode ?? modeRef.current };
    hydratedRef.current.add(id);
    setChats((prev) => [chat, ...prev]);
    setActiveId(id);
    setSection("code");
    // To this chat by id: the open one may have changed by the time it is sent.
    setTimeout(
      () => handleSendRef.current?.({ message: prompt, files: [], pastedContent: [], model, isThinkingEnabled: false }, undefined, id),
      0,
    );
  }, [chats, workspace, effectiveModel, modelOptions, hydratedRef, modeRef, setChats, setActiveId]);

  const importCliSession = (session: CliSessionSummary, messages: CliMessage[]) => continueCliSession(session, messages, { workspace, chats, effectiveModel, modeRef, hydratedRef, setChats, setActiveId, setSection, refreshSessions });

  const startRoutine = (task: ScheduledTask) =>
    startChatWithPrompt(task.name || "Routine", task.prompt, { model: task.model, permissionMode: task.permissionMode, scheduled: true });

  // A clicked notification opens its session, Settings closed (see agent/notify.rs).
  const openFromNotification = (id: string) => {
    navigate(navSnapshot({ section: "code", settingsOpen: false, settingsSection: undefined }));
    // A thread of the project on screen opens in its panel, beside the coordinator.
    const role = projectRoleOf(id);
    if (role?.role === "thread" && section === "code" && activeChat?.projectId === role.projectId) setPanelThreadId(id);
    // A project's thread may live in a folder the app hasn't listed: its project knows.
    void resumeSession(id, sessions.find((s) => s.id === id)?.workspace ?? findThread(id)?.workspace ?? undefined);
  };
  // For listeners subscribed once: the latest version of each, under a fixed identity.
  const latest = useStableHandlers({ startChatWithPrompt, openFromNotification, startRoutine });
  const runRoutine = useRoutineRuns({ ready: chatsReady, models: modelOptions, selectedModel: effectiveModel, settings, workspace, start: latest.startRoutine, openFolder: ensureWorkspaceActive });
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const off = listen<string>("quick:prompt", (e) => {
      const prompt = e.payload.trim();
      if (prompt) latest.startChatWithPrompt(clampTitle(prompt), prompt);
    });
    return () => { void off.then((fn) => fn()); };
  }, [latest]);

  useAppSessionDirectory({ blockedIds, pending, pendingQuestion, sessions, chats, streamingIds, latest });

  const renameChat = (id: string, title: string) => {
    const t = title.trim();
    if (!t) return;
    setChats((prev) => prev.map((c) => (c.id === id ? { ...c, title: t } : c)));
  };

  const renameSavedSession = (id: string, title: string) => renameSaved(id, title, { sessions, workspace, setSessions, setChats });

  const { artifactOnScreen, modKey, allCommands } = useAppCommands({ activeChat, t, skillCommands, fileCommands, activeId, workspace, chats, section });

  const appendLocalAssistant = (content: string, chatId: string | null) => replyFromNyxs(content, chatId, { chats, workspace, effectiveModel, modeRef, hydratedRef, setChats, claimDraftViews, setActiveId });

  // Runs against the chat that issued the command, which may no longer be the open one when
  // the command waited in that chat's queue.
  const runBuiltin = (name: string, args: string, chatId: string | null, own?: Partial<BuiltinContext>): Promise<void> => {
    const chat = chatId ? liveChatsRef.current.find((c) => c.id === chatId) : undefined;
    return runBuiltinCommand(name, args, {
      chat,
      modelId: effectiveModel,
      selectedModelId: effectiveModel,
      settings,
      workspace,
      permissionMode,
      allowPermissionBypass,
      effort: chat?.effort ?? effort,
      startCompact,
      reply: (content) => appendLocalAssistant(content, chatId),
      send: (payload, displayText) => void handleSendRef.current?.(payload, displayText, chatId),
      patchChat: (chatId, patch) => setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, ...patch } : c))),
      setCompacting,
      newChat,
      openDialog: (dialog) =>
        ({ help: setHelpOpen, shortcuts: setShortcutsOpen, models: setManageModelsOpen, doctor: setDoctorOpen })[dialog](true),
      openSettings: (settingsSection) => navigate(navSnapshot({ settingsOpen: true, settingsSection })),
      openView,
      setPermissionMode: handlePermissionModeChange,
      promptEnableBypass,
      ...own,
    });
  };
  useHeavySessionsHost({
    settings,
    chats: () => liveChatsRef.current,
    busy: (id) => busyIds.has(id),
    savedAt: (id) => sessions.find((s) => s.id === id)?.modifiedAt,
    // Any chat, not just the open one: with its own model, folder and mode.
    compact: async (id) => {
      await ensureHydrated(id);
      const chat = liveChatsRef.current.find((c) => c.id === id);
      if (!chat) return;
      await runBuiltin("compact", "", id, {
        modelId: chat.model ?? effectiveModel,
        workspace: chat.worktree?.path ?? chat.workspace ?? null,
        permissionMode: chat.permissionMode ?? permissionMode,
      });
    },
    abortCompact,
  });

  const abortTurn = (chatId: string) => {
    abortControllers.current.get(chatId)?.abort();
    abortCompact(chatId);
    stopStreaming(chatId);
    setCompacting(chatId, false);
    cancelPrompts(chatId);
  };
  useEffect(() => setVideoAgentStopper(abortTurn));

  const { queue, queuedAsMessages } = useQueuedMessages({ activeId, busyIds, turnDoneRef, handleSendRef, abortTurn, commandsRef, modKey });

  useReviewSync(activeId, workspace);

  const { diffFocus, openReview, sendGitCommand } = useVisualPrompts({ openView, effectiveModel, busy, queue, handleSendRef, activeId, patchViews });

  useEffect(() => watchBackgroundShells({ abortControllers, wakeChatRef, backgroundWakerRef }), []);

  // What a turn reads and changes in the app; built when the turn starts.
  const turnEnv = (): TurnEnv => ({
    settings,
    permissionMode: () => modeRef.current,
    effort: () => effortRef.current,
    setChats,
    patchMessage,
    liveChat: (chatId) => liveChatsRef.current.find((c) => c.id === chatId),
    abortControllers: abortControllers.current,
    turnsDone: turnDoneRef.current,
    startStreaming,
    stopStreaming,
    patchTurnSide,
    setCompacting,
    bumpRecent,
    gate,
    askUser,
    clearPreapproval,
    cancelPrompts,
    fileHistory: fhUpdater,
    queue,
    queuedAsMessages,
    showPreview: showPreviewOf,
    filesChanged: bumpDiffNonce,
    backgroundShell: (chatId, event) => backgroundWakerRef.current?.onEvent(chatId, event),
    turnEnded: (chatId, outcome, failure) => {
      backgroundWakerRef.current?.turnEnded(chatId);
      // A project's thread that ended without reporting is ready for review.
      projectTurnEnded(chatId, outcome);
      // A goal set with /goal: checked, and another turn while it isn't met.
      void goalTurnEnded(chatId, outcome, goalEnvRef.current(), failure);
      // The session's mods hear the reply, and the ones the agent wrote load now.
      const last = liveChatsRef.current.find((c) => c.id === chatId)?.messages.at(-1);
      void (async () => {
        if (last?.role === "assistant" && typeof last.content === "string") await modHost.responded(chatId, last.content);
        await modHost.turnEnded(chatId);
      })();
    },
    reindexRag,
    openProviderSettings: () => navigate(navSnapshot({ settingsOpen: true, settingsSection: "providers" })),
  });
  const streamAssistantTurn = (turn: AssistantTurn) => runAssistantTurn(turn, turnEnv());

  const buildChatHistory = async (chatId: string) => {
    const msgs = await ensureHydrated(chatId);
    const current = liveChatsRef.current.find((c) => c.id === chatId);
    const built = chatHistory(msgs, current?.summary, current?.compactedUpTo);
    if (built.summaryDropped) {
      setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, summary: "", compactedUpTo: 0 } : c)));
    }
    return built;
  };

  // What waking a chat (finished background shells, Claude Code, a reload) reads; built then.
  const wakeEnv = (): WakeEnv => ({
    settings,
    effectiveModel,
    workspace,
    liveChats: () => liveChatsRef.current,
    turnRunning: (chatId) => abortControllers.current.has(chatId),
    streaming: (chatId) => streamingIdsRef.current.has(chatId),
    ensureHydrated,
    setChats,
    buildChatHistory,
    streamTurn: streamAssistantTurn,
  });
  useEffect(() => { wakeChatRef.current = (chatId, shells) => wakeChatForShells(chatId, shells, wakeEnv()); });
  useSessionHostActions({ liveChatsRef, effectiveModel, busyIds, queue, handleSendRef, wakeEnv, startChatWithPrompt, goalEnvRef, backgroundWakerRef });

  useSessionBridge({
    streamAssistantTurn,
    chats,
    sessions,
    setChats,
    abortControllers,
    turnsDone: turnDoneRef,
    hydratedRef,
    refreshSessions,
    workspace,
    settings,
    effectiveModel,
    effort: () => effortRef.current,
    buildChatHistory,
    liveChatsRef,
    askUser,
  });

  const latestWake = useStableHandlers({
    resumeInterrupted: () => resumeInterruptedTurns(wakeEnv()),
    wakeClaudeCode: (sessionId: string, opts: { chatKey?: string; resumed: boolean }) => wakeClaudeCodeChat(sessionId, opts, wakeEnv()),
  });

  // What sending a message reads and changes in the app; built when it's sent.
  const sendEnv = (): SendEnv => ({
    activeId,
    workspace,
    settings,
    chats,
    effectiveModel,
    permissionMode: () => modeRef.current,
    effort: () => effortRef.current,
    fileCommands: () => commandsRef.current,
    runBuiltin,
    runModCommand: async (text, chatId) => {
      const key = modKeyOf(chatId, workspace);
      const cmd = matchModCommand(text, key);
      if (!cmd) return false;
      // Its answer is a toast: no session is made for it and nothing goes in the chat.
      await modHost.runCommand(key, cmd.name, cmd.args);
      return true;
    },
    modPrompt: (text, chatId) => modHost.submitPrompt(modKeyOf(chatId, workspace), text),
    modNotice: (chatId) => modHost.takeNotice(chatId),
    chatCreated: (chatId) => {
      modHost.adopt(draftModKey(workspace), chatId);
      noteVoiceChatCreated(chatId);
    },
    resend: (payload, displayText, chatId) => handleSendRef.current?.(payload, displayText, chatId),
    askForWorkspace: async () => ((await confirmOpenProject()) ? pickAndTrustWorkspace() : null),
    refillInput: (payload) => fillInputRef.current?.(payload),
    openProviderSettings: () => navigate(navSnapshot({ settingsOpen: true, settingsSection: "providers" })),
    startSessionWorktree,
    buildChatHistory,
    workDirOfChat,
    setChats,
    openNewChat: (chat) => {
      hydratedRef.current.add(chat.id);
      setChats((prev) => [chat, ...prev]);
      claimDraftViews(chat.id);
      setActiveId(chat.id);
    },
    refreshSessions,
    streamTurn: streamAssistantTurn,
  });
  /** `chatId`: where the message goes (default: the open chat). */
  const handleSend = (payload: SendPayload, displayText?: string, chatId?: string | null): Promise<void> =>
    sendMessage(payload, displayText, sendEnv(), chatId);
  useEffect(() => { handleSendRef.current = handleSend; });
  // A voice call's first sentence in a new session goes as the new-session composer sends it.
  useVoiceTurns(setChats, liveChatsRef, {
    start: (text) => void handleSend({ message: text, files: [], pastedContent: [], model: effectiveModel, isThinkingEnabled: false, voice: true }, undefined, null),
    prewarm: () => void prewarmNewChat({ modelId: effectiveModel, effort: VOICE_EFFORT, planMode: permissionMode === "plan", workspace }),
  });

  useClaudeCodeWakes({ latestWake, chatsReady, liveChatsRef, isAllowed });

  const stop = () => {
    if (!activeId) return;
    abortTurn(activeId);
    stopDetachedAgents(activeId);
    queue.pause(activeId);
  };

  useEffect(() => {
    projectAppRef.current = {
      send: async (payload, displayText, chatId) => { await handleSendRef.current?.(payload, displayText, chatId); },
      openSession: (id, ws) => {
        navigate(navSnapshot({ section: "code", settingsOpen: false, settingsSection: undefined }));
        void resumeSession(id, ws);
      },
      abortTurn,
      dropSessions: (ids) => dropSessions(ids, "", undefined),
      refreshSessions,
    };
  });

  // Notifications skip the session on screen and are titled with the session's name.
  useEffect(() => {
    setNotifyContext(activeId, (id) => sessions.find((s) => s.id === id)?.title ?? summaries.find((c) => c.id === id)?.title);
  });

  const shortcutsRef = useShortcutActions({
    busy, stop, newChat, navigate, navSnapshot, settingsOpen, setShortcutsOpen, setFindOpen, setSessionSearchOpen, setSidebarOpen, togglePanelOf,
    toggleViewOf, patchViews, currentViews, workDir, goBack, goForward, activeId, orderedSessions, resumeSession, sessions,
  });

  const steer = (payload: SendPayload, displayText?: string) => {
    if (!busy || !activeId) {
      void handleSend(payload, displayText);
      return;
    }
    queue.steer(payload, displayText);
  };

  const sendAction = ([message, shown]: readonly [string, string], model = effectiveModel) =>
    void handleSend(textPayload(message, model), shown);
  const requestAddServer = () => { if (!streaming) sendAction(ADD_DEV_SERVER_PROMPT); };
  const requestDevServer = () => { if (!streaming) sendAction(START_DEV_SERVER_PROMPT); };

  const { pickElementContext, attachPreviewImage } = useComposerAttach({ attachElementRef, attachFilesRef });

  const applyPlan = () => {
    handlePermissionModeChange("acceptEdits");
    modeRef.current = "acceptEdits";
    sendAction(applyPlanPrompt(activeChat?.plan), effectiveModel);
  };

  const { retryAssistant, editUserMessage, forkMessage } = useResend({ activeId, streaming, liveChatsRef, effectiveModel, setChats, handleSendRef, sessionActionsEnv, liveActiveIdRef });

  const h = useChatHandlers({
    handleSend, stop, steer, navigate, navSnapshot, setManageModelsOpen, handleModelChange, handlePermissionModeChange, activeChat, setChats,
    setEffort, chooseWorkspace, selectWorkspace, closeWorkspace, searchProjectFiles, workDir, queue, openView, revertTo, wakeEnv, openReview,
    sendGitCommand, liveChatsRef, effectiveModel, settings, busy, applyPlan, respondPermission, respondQuestion, setActiveId, abortTurn, closePane,
    patchMessage, setFindOpen, fillInputRef, openSessionToSide,
  });

  const chatInputProps = useChatInputProps({
    busy, chatWidth, modelOptions, effectiveModel, h, contextShown, contextTotal, loadContextDetails, cachedContextDetails,
    permissionMode, allowPermissionBypass, shownEffort, effortLevels, recommendedEffort, workspace, recentWorkspaces, allCommands, fillInputRef,
    attachElementRef, attachFilesRef,
  });

  /** Opens a session next to the open one; without an open chat, or for another folder's
   *  session, it just opens. */
  function openSessionToSide(id: string) {
    const ws = sessions.find((s) => s.id === id)?.workspace ?? chats.find((c) => c.id === id)?.workspace ?? workspace;
    const sameFolder = (ws ?? null) === (workspace ?? null);
    if (sameFolder) openToSide(id);
    void resumeSession(id, ws);
  }

  const paneChats = projectPair
    ? [projectPair.coordinator, projectPair.thread]
    : split
      ? [split.left, split.right].flatMap((id) => chats.filter((c) => c.id === id))
      : activeChat ? [activeChat] : [];
  const shownIds = paneChats.map((c) => c.id).join("\n");
  useEffect(() => {
    const ids = shownIds ? shownIds.split("\n") : [];
    setShownChats(ids);
    // Both panes of a split view keep their messages in memory, whatever was opened since.
    keepShown(ids);
  }, [shownIds, keepShown]);

  const { paneTranscript, panePrompts, paneInput, coordinatorInput, projectRowActions, threadInput, paneHandlers, pendingByChat } = usePaneProps({
    appearance, queue, chatWidth, commandRunEnv, restorableMsgIds, h, retryAssistant, editUserMessage, forkMessage, permissionMode, streaming, tChat,
    chatInputProps, shownSuggestion, t, projectsApi, modelOptions, effectiveModel, shownIds, pending,
  });
  const paneTopBars = usePaneTopBars({ activeId, usesClaudeCode, effectiveModel, settings, paneChats, streamingIds, workspace, h, shownSuggestion });
  /** One session's conversation and composer: a pane of the chat area, or the thread open in
   *  its project's panel ("Steer this thread…"). */
  function renderPane(chat: Chat, key: string | number, inSplit: boolean) {
    const handlers = paneHandlers.get(chat.id);
    if (!handlers) return null;
    return (
      <ChatPane
        key={key}
        chat={chat}
        split={inSplit}
        focused={chat.id === activeId}
        streaming={streamingIds.has(chat.id)}
        side={turnSide[chat.id]}
        compacting={compactingIds.has(chat.id)}
        compactingSince={compactingSince.get(chat.id)}
        pending={pendingByChat.get(chat.id) ?? NO_PENDING}
        question={pendingQuestion?.chatId === chat.id ? pendingQuestion : null}
        onFocus={handlers.onFocus}
        onStop={handlers.onStop}
        onClose={handlers.onClose}
        onHighlightsChange={h.highlightsChange}
        findOpen={findOpen}
        onCloseFind={h.closeFind}
        transcript={paneTranscript}
        prompts={panePrompts}
        input={key === "panel" ? threadInput : chat.projectRole === "coordinator" ? coordinatorInput : paneInput}
        topBar={paneTopBars.get(chat.id)}
      />
    );
  }
  const draftTopBar = useMemo(
    () => <><ModBand sessionKey={draftModKey(workspace)} isWorking={false} />{usesClaudeCode && <PlanLimitBar />}</>,
    [workspace, usesClaudeCode],
  );

  const { titleBarHandlers, titleBarMenu, prepareView } = useTitleBarHandlers({ setWhatsNewOpen, toggleViewOf, togglePanelOf, front, workDir, setSidebarOpen, goBack, goForward, shortcutsRef, chooseWorkspace, navigate, navSnapshot });
  const navToCode = () => navigate(navSnapshot({ section: "code", settingsOpen: false, settingsSection: undefined }));
  useOpenSectionEvent((s) => navigate(navSnapshot({ section: s, settingsOpen: false, settingsSection: undefined })));
  const artifactStart = useArtifactStart();
  const artifactNav = useArtifactNavigation({
    activeId,
    hasSession: (id) => liveChatsRef.current.some((c) => c.id === id) || sessions.some((s) => s.id === id),
    resumeSession,
    newChat: () => {
      newChat();
      navToCode();
    },
    openPage: () => navigate(navSnapshot({ section: "artifacts", settingsOpen: false, settingsSection: undefined })),
  });
  const sidebarHandlers = useSidebarHandlers({
    setSessionSearchOpen, navigate, navSnapshot, newChat, setActiveId, navToCode, deleteChat, renameChat, renameSavedSession, resumeSession,
    sessions, sessionActionsEnv, chats, workspace, setSection, turnDoneRef, t, handleSendRef, effectiveModel, uncommittedFilesOf, setHelpOpen,
    setShortcutsOpen, refreshSessions, ensureWorkspaceActive, forgetWorkspace,
  });
  const awaitingPermissionIds = useStableSet(pending.map((p) => p.chatId));
  const awaitingQuestionIds = useStableSet(pendingQuestion ? [pendingQuestion.chatId] : []);
  useAttentionBadge(streamingIds, awaitingPermissionIds, awaitingQuestionIds);
  useReportContext(settingsOpen ? "settings" : section, section === "code" ? openViews : NO_VIEWS, streamingIds.size);
  // A project's sessions are reached from its page, not from Recents.
  const recentsSessions = useMemo(() => orderedSessions.filter((s) => !s.projectId), [orderedSessions]);
  const recentsArchived = useMemo(() => archivedSessions.filter((s) => !s.projectId), [archivedSessions]);
  // A project's own data folder (its coordinator's, when it has no folder) isn't one of the user's.
  const sidebarProjects = useJsonStable([...new Set([workspace, ...recentWorkspaces].filter((w): w is string => !!w && !isProjectHubDir(w)))]);
  const viewsHandlers = useStableHandlers<ViewsPanelHandlers>({
    onCloseView: (v) => (v === "sidechat" ? closeSideChat() : patchViews((cur) => withoutView(cur, v))),
    onOpenView: (v) => (v === "sidechat" ? dockSideChat() : openView(v)),
    onPrepareView: prepareView,
    onRequestClosed: () => patchViews(() => ({ previewFile: "" })),
    onMinimizeView: (v) => {
      if (v === "sidechat") {
        minimizeSideChat();
        return;
      }
      patchViews((cur) => withoutView(cur, v));
      minimizeView(v);
    },
    onRequestDevServer: requestDevServer,
    onAddServer: requestAddServer,
    onPickElement: pickElementContext,
    onAttachImage: attachPreviewImage,
  });
  const { sideChatProps, sideChatView } = useSideChatProps({ modelOptions, h, workspace, sideDocked, sideFloating, activeChat, activeId, effectiveModel, settings });

  return (
    <div className="isolate flex flex-col h-full w-full bg-bg-0 text-text-100">
      <ModBackdrop hidden={section !== "code" || artifactOnScreen} />
      {/* The frame's glass with a theme's backdrop (index.css): one layer for title bar and sidebar. */}
      <div aria-hidden className="frame-glass" style={{ "--card-r": sidebarOpen ? "10px" : "0px" } as CSSProperties} />
      <TitleBar
        {...titleBarHandlers}
        panelOpen={panelShown}
        showChanges={(activeChat?.messages.length ?? 0) > 0}
        menu={titleBarMenu}
        // A project's header and the panes of a split view say their own.
        title={section === "code" && activeChat && !activeChat.projectId && !split ? (
          <SessionTitle
            key={activeChat.id}
            {...sidebarHandlers}
            id={activeChat.id}
            title={sessions.find((s) => s.id === activeChat.id)?.title ?? activeChat.title}
            chats={summaries}
            activeChatId={activeId}
            streamingChatIds={streamingIds}
            sessions={recentsSessions}
            archivedSessions={recentsArchived}
            projects={sidebarProjects}
            currentWorkspace={workspace}
          />
        ) : undefined}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
      />
      <ChangelogModal open={whatsNewOpen} onClose={() => setWhatsNewOpen(false)} />
      <CornerNotices />
      <DemoRecorder model={effectiveModel} onSend={(payload, shown, chatId) => void handleSendRef.current?.(payload, shown, chatId)} />
      <ThemeSound />
      <MinimizedViews onRestore={(v) => openView(v)} />
      <SshAskpassDialog />
      <TranscriptViewNotice />
      <CliResumeDialog workspace={workspace} onImport={importCliSession} />
      {sideFloating && (
        <ViewErrorBoundary view="sidechat card" resetKey={sideKey(activeId)} fallback={() => null}>
          <SideChatCard key={sideKey(activeId)} {...sideChatProps} />
        </ViewErrorBoundary>
      )}
      <div className="flex flex-1 min-h-0 w-full">
      {sidebarOpen && (
      <Sidebar
        {...sidebarHandlers}
        chats={summaries}
        activeChatId={activeId}
        streamingChatIds={streamingIds}
        awaitingPermissionChatIds={awaitingPermissionIds}
        awaitingQuestionChatIds={awaitingQuestionIds}
        section={section}
        sessions={recentsSessions}
        archivedSessions={recentsArchived}
        sessionStates={sessionStates}
        onOpenProject={projectsApi.openProject}
        activeProjectId={activeChat?.projectId}
        projectActions={projectRowActions}
        onOpenToSide={splitViewOn && activeChat ? h.openSessionToSide : undefined}
        sessionsLoaded={sessionsLoaded}
        projects={sidebarProjects}
        currentWorkspace={workspace}
        loadPlanUsage={loadPlanUsage}
        cachedPlanUsage={cachedPlanUsage}
      />
      )}

      {/* The main area is a card set in the window's frame (title bar and sidebar): a line on top,
          which the side panel carries on with its own, and beside the sidebar a line and a round
          corner. The corner's outside is painted in the frame's color (.app-card-corner), since the
          root under it is the page's. */}
      <main data-side-chat-area className={cn("relative flex-1 flex flex-col min-w-0 border-t border-bg-300", sidebarOpen && "border-l rounded-tl-[10px]", panelMaximized && panelShown && "hidden")}>
        {sidebarOpen && <span aria-hidden className="app-card-corner" />}
        <SectionPage
          section={section} workspace={workspace} startChatWithPrompt={startChatWithPrompt} projectsApi={projectsApi} modelOptions={modelOptions}
          effectiveModel={effectiveModel} recentsSessions={recentsSessions} recentsArchived={recentsArchived} resumeSession={resumeSession}
          refreshSessions={refreshSessions} newChat={newChat} navToCode={navToCode} renameSavedSession={renameSavedSession} sidebarHandlers={sidebarHandlers}
          artifactNav={artifactNav} runRoutine={runRoutine} t={t} tApp={tApp}
        />
        {section === "code" && (activeChat ? (
          <SessionDropZone enabled={splitViewOn} onOpenSession={openSessionToSide}>
            <ProjectFrame
              chat={projectPair ? projectPair.coordinator : activeChat}
              models={modelOptions}
              defaultModel={effectiveModel}
              onOpenProject={projectsApi.openProject}
              onOpenScheduled={() => navigate(navSnapshot({ section: "routines", settingsOpen: false, settingsSection: undefined }))}
              onOpenCloudSettings={() => navigate(navSnapshot({ settingsOpen: true, settingsSection: "nube" }))}
              onSave={projectsApi.updateProject}
              onDelete={projectsApi.removeProject}
              onDeleteThread={projectsApi.removeThread}
              onSaveThread={projectsApi.updateThread}
              onSetThreadStatus={projectsApi.setThreadStatus}
              openThread={projectPair ? {
                id: projectPair.thread.id,
                pane: renderPane(projectPair.thread, "panel", false),
                onClose: () => {
                  setPanelThreadId(null);
                  if (activeId === projectPair.thread.id) h.focusChat(projectPair.coordinator.id);
                },
              } : undefined}
            >
            <div className={cn("flex-1 flex min-h-0 min-w-0", split && !projectPair && "gap-2 p-2")}>
              {/* Keyed by position, so the single view keeps its composer and scroll when the open
                  chat changes, as before split view existed. */}
              {paneChats.filter((c) => c.id !== projectPair?.thread.id).map((chat, i) => renderPane(chat, i, !!split && !projectPair))}
            </div>
            </ProjectFrame>
          </SessionDropZone>
        ) : (
          // A new session with no messages yet: drifting glyphs behind the empty screen.
          <NewSessionScreen
            artifactStart={artifactStart} workspace={workspace} lastHere={lastHere} resumeSession={resumeSession} tApp={tApp} chatWidth={chatWidth}
            chatInputProps={chatInputProps} tChat={tChat} draftTopBar={draftTopBar} usesClaudeCode={usesClaudeCode}
          />
        ))}
      </main>

      <ViewsPanel
        {...viewsHandlers}
        open={panelShown}
        views={currentViews?.views ?? NO_VIEWS}
        front={front}
        started={(activeChat?.messages.length ?? 0) > 0}
        sideChat={sideChatView}
        plan={activeChat?.plan ?? ""}
        workspace={workDir}
        previews={previewSlots}
        activePreviewSlot={currentViews?.slot}
        diffFocus={diffFocus}
        chatId={activeChat?.id}
        onMaximizedChange={setPanelMaximized}
      />
      </div>

      <AppDialogs
        settingsOpen={settingsOpen} settings={settings} workspace={workspace} closeSettings={closeSettings} setSettingsSection={setSettingsSection}
        setSettings={setSettings} rules={rules} deleteRule={deleteRule} clearRules={clearRules} setWhatsNewOpen={setWhatsNewOpen} settingsSection={settingsSection}
        manageModelsOpen={manageModelsOpen} setManageModelsOpen={setManageModelsOpen} navigate={navigate} navSnapshot={navSnapshot} doctorOpen={doctorOpen}
        setDoctorOpen={setDoctorOpen} permissionMode={permissionMode} effectiveModel={effectiveModel} helpOpen={helpOpen} setHelpOpen={setHelpOpen}
        skillCommands={skillCommands} fileCommands={fileCommands} shortcutsOpen={shortcutsOpen} setShortcutsOpen={setShortcutsOpen} sessionSearchOpen={sessionSearchOpen}
        setSessionSearchOpen={setSessionSearchOpen} recentWorkspaces={recentWorkspaces} resumeSession={resumeSession} pendingOpenProject={pendingOpenProject}
        respondOpenProject={respondOpenProject} pendingRewind={pendingRewind} confirmRewind={confirmRewind} cancelRewind={cancelRewind} confirmElement={confirmElement}
        pendingTrust={pendingTrust} respondTrust={respondTrust} pendingOnboarding={pendingOnboarding} createProjectMemory={createProjectMemory}
        dismissProjectOnboarding={dismissProjectOnboarding}
      />

      <PublishHost />
      <TooltipLayer />
    </div>
  );
}
