import { memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { invoke } from "@/lib/ipc";
import { listen } from "@tauri-apps/api/event";
import { Sidebar, type ChatSummary } from "@/components/Sidebar";
import { sectionLabel, useOpenSectionEvent, type Section } from "@/lib/sections";
import { type ChatMessage } from "@/components/Message";
import type { AttachedFile, PastedSnippet } from "@/components/ui/chat-input/types";
import { ViewsPanel, type ViewId } from "@/components/ViewsPanel";
import { GitBar } from "@/components/GitBar";
import { PlanLimitBar } from "@/components/PlanLimitBar";
import { SessionRecap } from "@/components/SessionRecap";
import type { DiffFocus } from "@/components/DiffPanel";
import { prefetchChanges } from "@/components/diff/load";
import { loadSettings as loadDiffSettings } from "@/components/diff/settings";
import { diffModeFor } from "@/lib/gitBase";
import { useChatPanelVisual, type PanelVisual } from "@/lib/visualPanel";
import { useArtifactNavigation } from "@/components/artifacts/useArtifactNavigation";
import { ArtifactStartGreeting } from "@/components/artifacts/ArtifactStartGreeting";
import { ArtifactSurface } from "@/components/artifacts/ArtifactSurface";
import { useArtifactOnScreen, useArtifactStart } from "@/components/artifacts/useArtifactStart";
import { VISUAL_PROMPT_EVENT } from "@/lib/visualBridge";
import { VIDEO_ASK_EVENT, type VideoAsk, type VideoSelection } from "@/lib/video/editorSelection";
import { ChangelogModal } from "@/components/ChangelogModal";
import { NEW_TERMINAL_EVENT } from "@/lib/terminalShortcut";
import { TooltipLayer } from "@/components/TooltipLayer";
import { TitleBar as TitleBarBase } from "@/components/TitleBar";
import type { MenuBarActions } from "@/components/titlebar/MenuBar";
import { useAppNavigation, type AppNavSnapshot } from "@/lib/appNavigation";
import { ClaudeChatInput, type Model, type SendPayload } from "@/components/ui/claude-style-chat-input";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { GlyphBackground } from "@/components/ui/backgrounds-glyph";
import { useAppearance, transcriptZoom, chatWidthClass } from "@/lib/appearance";
import { getActiveModels, getModel, getContextWindow, modelLogo, PROVIDERS } from "@/lib/models";
import { loadSettings, type Settings } from "@/lib/settings";
import { loadEffort, saveEffort, type EffortLevel } from "@/lib/effort";
import { loadWorkspace } from "@/lib/workspace";
import { startupSettingsSection } from "@/lib/onboarding";
import { useSettings } from "@/lib/useSettings";
import { requestSettingHighlight } from "@/lib/settingsHighlight";
import { useSessionStates } from "@/lib/sessionState";
import { runStartupAutoUpdate } from "@/lib/plugins";
import { type Chat } from "@/lib/chatStore";
import {
  claudeCodeSessionOf,
  onClaudeCodeWake,
  onClaudeCodeUnattendedPermission,
  reattachClaudeCodeRuns,
} from "@/lib/claudeCode";
import { clampTitle } from "@/lib/titles";
import { CornerNotices } from "@/components/CornerNotices";
import { DemoRecorder } from "@/components/demo/DemoRecorder";
import { RagConsentDialog } from "@/components/RagConsentDialog";
import { SshAskpassDialog } from "@/components/SshAskpassDialog";
import { PublishHost } from "@/components/video/publish/PublishHost";
import { TranscriptViewNotice } from "@/components/TranscriptViewNotice";
import { SideChatCard, SideChatPane, type SideChatInputBase } from "@/components/SideChat";
import { closeSideChat, openSideChatFor, setSideChatAvailable, setSideChatDocked, setSideChatFor, setSideChatHost, sideKey, toggleSideChat, useSideChat } from "@/lib/sideChat";
import { useSessionBridge } from "@/lib/useSessionBridge";
import { useKeepAwakeWhileWorking } from "@/lib/useKeepAwakeWhileWorking";
import { useAttentionBadge } from "@/lib/attentionBadge";
import { useSessionHost, type SessionHost } from "@/lib/sessionHost";
import { latestStep, questionAtEnd, useSessionDirectoryHost, waitingAsks } from "@/lib/sessionDirectory";
import { CliResumeDialog } from "@/components/CliResumeDialog";
import { chatFromCliSession, type CliMessage, type CliSessionSummary } from "@/lib/cliSessions";
import { type PickedElement } from "@/lib/pickedElement";
import { replyAttachTarget } from "@/lib/replyAttachTarget";
import { ChatPane as ChatPaneBase, SessionDropZone } from "@/components/ChatPane";
import { useSplitView } from "@/lib/useSplitView";
import { setVideoAgentStopper } from "@/lib/video/videoControl";
import { useChatStore } from "@/lib/useChatStore";
import { usePromptSuggestion } from "@/lib/usePromptSuggestion";
import { outgoingMessage } from "@/lib/outgoingMessage";
import { runShortcutAction, useAppShortcuts, type AppShortcutActions } from "@/lib/useAppShortcuts";
import { adjacentSession } from "@/lib/sessionOrder";
import { setShownChats } from "@/lib/streamBuffer";
import { setNotifyContext } from "@/lib/notify";
import { markScheduledChat } from "@/lib/notificationPrefs";
import { OPEN_DIFF_EVENT } from "@/lib/diffComments";
import { createSessionWorktree, worktreeSupported } from "@/lib/worktree";
import { worktreeBaseOf } from "@/lib/worktreeBase";
import { usePublishFolderSessions } from "@/lib/folderSessions";
import { moveCommandsToBackground } from "@/lib/commandBackground";
import { useSessionWorktrees } from "@/lib/useSessionWorktrees";
import { setSessionEnvironments } from "@/lib/environments";
import { allowWorkspaceAccess } from "@/lib/workspace";
import { localizedError } from "@/lib/i18n";
import { SKILL_FROM_SESSION_PROMPT } from "@/lib/skillFromSession";
import { ThemeSound } from "@/components/ThemeSound";
import { setComposerAttach } from "@/lib/composerAttach";
import { forgetMinimized, minimizeView } from "@/lib/minimizedViews";
import { MinimizedViews } from "@/components/MinimizedViews";
import { BUILTIN_COMMANDS, BUILTIN_PROMPT_COMMANDS, parseBuiltinCommand, matchBuiltinPromptCommand, localizeCommandDescription, type SlashCommand } from "@/lib/slashCommand";
import { createScheduler } from "@/lib/scheduler";
import { startRoutineDraft, type ScheduledTask } from "@/lib/scheduledTasks";
import type { PermissionMode } from "@/lib/configSchema";
import { matchCommand } from "@/lib/commands";
import { saveSession, renameSession } from "@/lib/sessionStorage";
import { useSessionAutosave } from "@/lib/useSessionAutosave";
import { clearSystemPromptCache } from "@/lib/systemPrompt";
import { BackgroundWaker, type FinishedShell } from "@/lib/backgroundWake";
import { useConfirm } from "@/lib/useConfirm";
import { useStreamingChats } from "@/lib/useStreamingChats";
import { useProjectCommands } from "@/lib/useProjectCommands";
import { useRewind } from "@/lib/useRewind";
import { useChatModeAndModel } from "@/lib/useChatModeAndModel";
import { useReviewSync } from "@/lib/review/useReview";
import { useMessageQueue } from "@/lib/useMessageQueue";
import { toggleViewGuarded } from "@/lib/viewCloseGuard";
import { releasePreviews } from "@/lib/attachmentPreviews";
import { runBuiltinCommand, type BuiltinContext } from "@/lib/builtinCommands";
import { useHeavySessionsHost } from "@/lib/heavySessions";
import { chatViewsWorkspace, toggledView, useChatViews, withView, withoutView } from "@/lib/useChatViews";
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
import { resendOf, textPayload, userMessageBefore } from "@/lib/chatMessages";
import { runAssistantTurn, type AssistantTurn, type TurnEnv } from "@/lib/assistantTurn";
import { newChatId, sendMessage, type SendEnv } from "@/lib/sendMessage";
import * as sessionActions from "@/lib/sessionActions";
import type { SessionActionsEnv } from "@/lib/sessionActions";
import { continueCutTurn, markCutBySleep, resumeInterruptedTurns, wakeChatForShells, wakeClaudeCodeChat, type WakeEnv } from "@/lib/chatWake";
import { claudeCodeJobs, goalTurnEnded, type GoalEnv } from "@/lib/goalMode";
import { GoalCard } from "@/components/goal/GoalCard";
import { WrapUpTray } from "@/components/WrapUpTray";
import { lastWrapUpOf, type WrapUp } from "@/lib/turnWrapUp";
import { proposalsOf } from "@/lib/proposeTask";
import { draftModKey, matchModCommand, modKeyOf, useMods } from "@/lib/mods/useMods";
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
import { routinePaused } from "@/lib/projects/projectPause";
import { useJsonStable, useStableHandlers, useStableSet } from "@/lib/stableProps";
import { MountWhenOpened } from "@/components/MountWhenOpened";
import { noteVoiceChatCreated, useVoiceTurns } from "@/lib/claudeVoice/voiceTurns";
import { NEW_VOICE_CHAT } from "@/lib/claudeVoice/call";
import { VOICE_EFFORT } from "@/lib/claudeVoice/speech";
import { prewarmNewChat } from "@/lib/claudeCodePrewarm";

const uid = () => Math.random().toString(36).slice(2, 11);

// Loaded the first time they show, not at start-up: Settings, the full pages and the dialogs.
const SettingsPanel = lazyRetry(() => import("@/components/SettingsPanel").then((m) => ({ default: m.SettingsPanel })));
const ManageModelsModal = lazyRetry(() => import("@/components/ManageModelsModal").then((m) => ({ default: m.ManageModelsModal })));
const DoctorModal = lazyRetry(() => import("@/components/DoctorModal").then((m) => ({ default: m.DoctorModal })));
const HelpModal = lazyRetry(() => import("@/components/HelpModal").then((m) => ({ default: m.HelpModal })));
const ShortcutsModal = lazyRetry(() => import("@/components/ShortcutsModal").then((m) => ({ default: m.ShortcutsModal })));
const SessionSearchModal = lazyRetry(() => import("@/components/SessionSearchModal").then((m) => ({ default: m.SessionSearchModal })));
const TrustWorkspaceModal = lazyRetry(() => import("@/components/TrustWorkspaceModal").then((m) => ({ default: m.TrustWorkspaceModal })));
const OpenProjectModal = lazyRetry(() => import("@/components/OpenProjectModal").then((m) => ({ default: m.OpenProjectModal })));
const ProjectOnboardingModal = lazyRetry(() => import("@/components/ProjectOnboardingModal").then((m) => ({ default: m.ProjectOnboardingModal })));
const CustomizePanel = lazyRetry(() => import("@/components/CustomizePanel").then((m) => ({ default: m.CustomizePanel })));
const RoutinesPanel = lazyRetry(() => import("@/components/RoutinesPanel").then((m) => ({ default: m.RoutinesPanel })));
const SessionsPage = lazyRetry(() => import("@/components/SessionsPage").then((m) => ({ default: m.SessionsPage })));
const ArtifactsPage = lazyRetry(() => import("@/components/artifacts/ArtifactsPage").then((m) => ({ default: m.ArtifactsPage })));
const RewindDialog = lazyRetry(() => import("@/components/RewindDialog").then((m) => ({ default: m.RewindDialog })));
const ProjectsPage = lazyRetry(() => import("@/components/projects/ProjectsPage").then((m) => ({ default: m.ProjectsPage })));

// Memoized here: App re-renders on every streaming tick and passes them the same props then.
const TitleBar = memo(TitleBarBase);
const ChatPane = memo(ChatPaneBase);

type HandlersOf<P, K extends keyof P> = Required<Pick<P, K>>;
type TitleBarHandlers = HandlersOf<ComponentProps<typeof TitleBarBase>, "onWhatsNew" | "onToggleView" | "onPrepareView" | "onToggleSidebar" | "onBack" | "onForward">;
type SidebarHandlers = HandlersOf<
  ComponentProps<typeof Sidebar>,
  | "onOpenSearch" | "onSectionChange" | "onNewChat" | "onSelectChat" | "onDeleteChat" | "onRenameChat" | "onRenameSession"
  | "onOpenSettings" | "onOpenUsage" | "onSelectSession" | "onDeleteSession" | "onRewindSession" | "onArchiveSession" | "onArchiveSessions"
  | "onDeleteSessions" | "onNewSideChat" | "onForkSession" | "onScheduleSession" | "onSkillFromSession" | "onCopySession"
  | "onMoveSession" | "uncommittedFilesOf" | "onOpenHelp" | "onOpenShortcuts" | "onOpenPrivacy" | "onOpenArchived" | "onNewSessionIn" | "onOpenFolder" | "onRemoveProject"
>;
type ViewsPanelHandlers = HandlersOf<
  ComponentProps<typeof ViewsPanel>,
  "onCloseView" | "onMinimizeView" | "onRequestDevServer" | "onAddServer" | "onPickElement" | "onAttachImage"
>;
/** What the bar over a pane's composer shows, as data (the memo of `paneTopBars` keys on it). */
interface PaneTopBar {
  id: string;
  working: boolean;
  claudeCode: boolean;
  goal: Chat["goal"] | null;
  /** The session's output tokens, for the goal card's own (GoalCard). */
  output: number | null;
  started: boolean;
  gitDir: string | null;
  sessionWorkspace: string | null;
  /** The chat's last message, which its recap belongs to (SessionRecap). */
  lastId: string | null;
  /** The wrap-up its last reply ended with, and the tasks it proposed (WrapUpTray). */
  wrapUp: WrapUp | null;
  proposals: { title: string; message: string }[];
}
const NO_VIEWS: ViewId[] = [];
const NO_PENDING: never[] = [];
const NO_SIDE_MESSAGES: ChatMessage[] = [];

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
  const { currentViews, viewsOpen, openViews, previewSlots, patchViews, setViewsOpen, showPreviewOf, openView, claimDraftViews, dropChatViews } =
    useChatViews(activeId, chatViewsWorkspace(chats, activeId, workspace), (id) => chatViewsWorkspace(chats, id, workspace));

  const [diffNonce, setDiffNonce] = useState(0);
  const { pendingRewind, revertTo, confirmRewind, cancelRewind } = useRewind({
    activeId, chats, setChats, workspace, fhRef, fhUpdater, fillInputRef, setDiffNonce,
  });
  const [section, setSection] = useState<Section>("code");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  // Runnable command blocks in the chat read this; kept stable so memoized messages don't
  // re-render each time App does.
  const commandRunEnv = useMemo(() => ({ workspace, openView: (v: string) => openView(v as ViewId) }), [workspace, openView]);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);

  const applyNav = useCallback((snap: AppNavSnapshot) => {
    setSection(snap.section);
    setSettingsOpen(snap.settingsOpen);
    setSettingsSection(snap.settingsSection);
  }, [setSection, setSettingsOpen, setSettingsSection]);
  const { canGoBack, canGoForward, navigate, goBack, goForward } = useAppNavigation(
    { settingsOpen: false, section: "code", settingsSection: undefined },
    applyNav,
  );
  const navSnapshot = useCallback(
    (patch: Partial<AppNavSnapshot>): AppNavSnapshot => ({
      settingsOpen,
      settingsSection,
      section,
      ...patch,
    }),
    [settingsOpen, settingsSection, section],
  );
  const closeSettings = useCallback(() => {
    navigate(navSnapshot({ settingsOpen: false, settingsSection: undefined }));
  }, [navigate, navSnapshot]);

  const effortRef = useRef(effort);
  useEffect(() => { effortRef.current = effort; }, [effort]);
  useEffect(() => saveEffort(effort), [effort]);

  const nyxsCfg = useSettings().settings as { allowPermissionBypass?: boolean; classifySessionStates?: boolean; promptSuggestions?: boolean; chat?: { splitView?: boolean } };
  const allowPermissionBypass = nyxsCfg.allowPermissionBypass ?? false;
  const classifyStates = nyxsCfg.classifySessionStates ?? true;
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


  const customProviderName = t.settings.customProviderName;
  const modelOptions: Model[] = useMemo(
    () =>
      getActiveModels(settings).map((m) => ({
        id: m.id,
        name: m.name,
        description: m.description,
        badge: m.badge,
        context: getContextWindow(m),
        ...modelLogo(m),
        provider: m.provider,
        providerName: m.provider === "custom" ? customProviderName : PROVIDERS[m.provider]?.name,
        providerLogo: PROVIDERS[m.provider]?.logo,
        providerLogoMono: PROVIDERS[m.provider]?.logoMono,
      })),
    [settings, customProviderName],
  );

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

  const { usesClaudeCode, contextShown, contextTotal, loadContextDetails, loadPlanUsage, cachedPlanUsage, sessionUsage, shownEffort, effortLevels, recommendedEffort } =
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

  useSessionAutosave({ ready: chatsReady, workspace, activeChat, restorableMsgIds, withFileHistory, onSaved: refreshSessions });

  const resumeSession = useCallback(
    async (sessionId: string, sessionWorkspace?: string | null) => {
      setSection("code");

      const target = sessionWorkspace ?? loadWorkspace();
      if (target && target !== loadWorkspace()) {
        if (!(await ensureWorkspaceActive(target))) return;
      }

      if (liveChatsRef.current.some((c) => c.id === sessionId)) {
        setActiveId(sessionId);
        return;
      }
      // A long session shows its last page first; it isn't saved or sent to until it's all in.
      if (target) await openSession(target, sessionId);
    },
    [ensureWorkspaceActive, openSession, liveChatsRef, setActiveId],
  );
  const showSession = useCallback(
    (id: string) => void resumeSession(id, liveChatsRef.current.find((c) => c.id === id)?.workspace),
    [resumeSession, liveChatsRef],
  );
  const computerControlled = useComputerControlLayout(sidebarOpen, setSidebarOpen, activeId, showSession);

  const [confirm, confirmElement] = useConfirm();

  /** What "Continue last session" opens: the open folder's latest, not another project's. */
  const lastHere = workspace ? lastSessionOf(sessions, workspace) : undefined;

  /** Where a chat's turns work: its worktree, else the open project. */
  const workDirOfChat = (id: string) => chats.find((c) => c.id === id)?.worktree?.path ?? workspace;

  /** The worktree a new session starts in when the composer's switch is on. Undefined: no
   *  worktree (not a git project, or the user goes on without one after it failed). Null: the
   *  user gave up sending. */
  const startSessionWorktree = async (ws: string | null, id: string) => {
    if (!ws || !(await worktreeSupported(ws))) return undefined;
    try {
      const wt = await createSessionWorktree(ws, id, undefined, worktreeBaseOf(ws));
      await allowWorkspaceAccess(wt.path);
      return wt;
    } catch (e) {
      const goOn = await confirm({
        title: t.worktree.failedTitle,
        message: t.worktree.failedBody.replace("{error}", localizedError(e)),
        confirmLabel: t.worktree.continueWithout,
        cancelLabel: t.modals.cancel,
      });
      return goOn ? undefined : null;
    }
  };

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

  /** The views menu and its shortcuts: closing a view (Files with an unsaved file) asks as its X does. */
  // The side chat has a conversation to forget on close and a minimized card besides the view.
  const toggleViewOf = (v: ViewId) => {
    // The panel belongs to the session (see panelShown): from a full page (Plugins, Routines…)
    // a view's button goes back to the session with that view open, instead of closing it
    // unseen.
    if (section !== "code") {
      navigate(navSnapshot({ section: "code", settingsOpen: false, settingsSection: undefined }));
      if (openViews.includes(v)) return;
      if (v === "sidechat") toggleSideChat();
      else patchViews((cur) => withView(cur, v));
      return;
    }
    if (v === "sidechat") toggleSideChat();
    else toggleViewGuarded(v, openViews.includes(v), () => patchViews((cur) => toggledView(cur, v)));
  };
  // The views panel (browser, previews, terminal…) shows beside a session only. Hidden, not
  // closed: back in the session its pages and terminals are as they were.
  const panelShown = viewsOpen && !computerControlled && section === "code";

  // Each session's side chat: a view of its own panel, so switching sessions hides it with the
  // rest of the panel; its minimized card shows only for the session on screen.
  useEffect(() => { setSideChatFor(activeId); }, [activeId]);
  useEffect(() => {
    setSideChatHost({
      dock: () => patchViews((cur) => withView(cur, "sidechat")),
      undock: () => patchViews((cur) => withoutView(cur, "sidechat")),
    });
    return () => setSideChatHost(null);
  }, [patchViews]);
  const sideDocked = openViews.includes("sidechat");
  // A minimized panel opened again, from its card or its title-bar button: its card goes.
  useEffect(() => {
    if (openViews.includes("preview")) forgetMinimized("preview");
    if (openViews.includes("terminal")) forgetMinimized("terminal");
  }, [openViews]);
  useEffect(() => { setSideChatDocked(sideDocked); }, [sideDocked]);
  const sideFloating = useSideChat().sessions[sideKey(activeId)]?.floating ?? false;
  // Only for a session with messages: there's nothing to ask about before, and a new session
  // only gets its id with its first message.
  const sideAvailable = (activeChat?.messages.length ?? 0) > 0;
  useEffect(() => {
    setSideChatAvailable(sideAvailable);
    // Emptied by /clear while open.
    if (!sideAvailable && (sideDocked || sideFloating)) closeSideChat();
  }, [sideAvailable, sideDocked, sideFloating]);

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

  /** /resume: a Claude Code CLI session continues here as a saved chat of the project. */
  const importCliSession = (session: CliSessionSummary, messages: CliMessage[]) => {
    if (!workspace) return;
    const chat = chatFromCliSession({
      chatId: newChatId(chats),
      workspace,
      session,
      messages,
      model: effectiveModel.startsWith("claude-code:") ? effectiveModel : "claude-code:opus",
      permissionMode: modeRef.current,
    });
    hydratedRef.current.add(chat.id);
    setChats((prev) => [chat, ...prev]);
    setActiveId(chat.id);
    setSection("code");
    void saveSession(workspace, chat, Date.now()).then(refreshSessions);
  };

  // A routine made from a session runs in that session's project: the project opens first, and
  // the routine starts once it is the open one (the chat and its turn take the open folder).
  const pendingRoutineRef = useRef<ScheduledTask | null>(null);
  const runRoutine = useCallback(
    (task: ScheduledTask) => {
      // A paused project's routines don't run (Settings › Advanced of the project).
      if (routinePaused(task.workspace)) return;
      if (!task.workspace || task.workspace === workspace) {
        startChatWithPrompt(task.name || "Routine", task.prompt, { model: task.model, permissionMode: task.permissionMode, scheduled: true });
        return;
      }
      pendingRoutineRef.current = task;
      void ensureWorkspaceActive(task.workspace).then((ok) => {
        if (!ok && pendingRoutineRef.current === task) pendingRoutineRef.current = null;
      });
    },
    [startChatWithPrompt, workspace, ensureWorkspaceActive],
  );
  useEffect(() => {
    const task = pendingRoutineRef.current;
    if (!task || task.workspace !== workspace) return;
    pendingRoutineRef.current = null;
    startChatWithPrompt(task.name || "Routine", task.prompt, { model: task.model, permissionMode: task.permissionMode, scheduled: true });
  }, [workspace, startChatWithPrompt]);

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
  const latest = useStableHandlers({ startChatWithPrompt, openFromNotification, runRoutine });
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const off = listen<string>("quick:prompt", (e) => {
      const prompt = e.payload.trim();
      if (prompt) latest.startChatWithPrompt(clampTitle(prompt), prompt);
    });
    return () => { void off.then((fn) => fn()); };
  }, [latest]);

  // The chat's session cards (a session an agent created, a message from another) read this.
  const blockedKey = blockedIds.join("\n");
  // What each waiting session asks (a voice call tells the user), keyed by its text.
  const asksKey = JSON.stringify([...waitingAsks(pending, pendingQuestion)]);
  const sessionDirectory = useMemo(() => {
    const saved = new Set(sessions.map((s) => s.id));
    const blocked = new Set(blockedKey ? blockedKey.split("\n") : []);
    const asks = new Map<string, string>(JSON.parse(asksKey) as [string, string][]);
    // What each session at work is doing now, for the card of the sessions an agent created;
    // and the question a finished one's last reply ends with.
    const activity = new Map<string, string>();
    const questions = new Map<string, string>();
    for (const c of chats) {
      const last = c.messages[c.messages.length - 1];
      if (last?.role !== "assistant") continue;
      const step = streamingIds.has(c.id) ? latestStep(last.content) : undefined;
      if (step) activity.set(c.id, step);
      const question = streamingIds.has(c.id) || last.notice ? undefined : questionAtEnd(last.content);
      if (question) questions.set(c.id, question);
    }
    const entry = (e: { id: string; title: string; parentId?: string }) => ({
      id: e.id,
      title: e.title,
      parentId: e.parentId,
      working: streamingIds.has(e.id),
      waiting: blocked.has(e.id),
      activity: activity.get(e.id),
      asks: asks.get(e.id),
      question: questions.get(e.id),
    });
    return [...sessions.map(entry), ...chats.filter((c) => !saved.has(c.id)).map(entry)];
  }, [sessions, chats, streamingIds, blockedKey, asksKey]);
  useSessionDirectoryHost(sessionDirectory, latest.openFromNotification);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const off = listen<string>("notification-open", (e) => {
      if (e.payload) latest.openFromNotification(e.payload);
    });
    return () => { void off.then((fn) => fn()); };
  }, [latest]);

  useEffect(() => {
    const sched = createScheduler((task) => latest.runRoutine(task));
    sched.start();
    return () => sched.stop();
  }, [latest]);

  const renameChat = (id: string, title: string) => {
    const t = title.trim();
    if (!t) return;
    setChats((prev) => prev.map((c) => (c.id === id ? { ...c, title: t } : c)));
  };

  const renameSavedSession = async (id: string, title: string) => {
    const t = title.trim();
    if (!t) return;
    const ws = sessions.find((s) => s.id === id)?.workspace ?? workspace;
    await renameSession(ws, id, t);
    setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title: t } : s)));
    setChats((prev) => prev.map((c) => (c.id === id ? { ...c, title: t } : c)));
  };

  const hasMessages = (activeChat?.messages.length ?? 0) > 0;
  const appCommands = useMemo<SlashCommand[]>(() => {
    const sc = t.slashCommands as unknown as Record<string, string>;
    const loc = (name: string, fallback: string) => localizeCommandDescription(name, sc, fallback);
    const builtins: SlashCommand[] = BUILTIN_COMMANDS
      // The side chat reads the session's messages: not offered before there are any.
      .filter((c) => c.name !== "btw" || hasMessages)
      .map((c) => ({ ...c, description: loc(c.name, c.description) }));
    const promptCmds: SlashCommand[] = BUILTIN_PROMPT_COMMANDS.map((c) => ({ name: c.name, description: loc(c.name, c.description) }));
    const skillCmds: SlashCommand[] = skillCommands.map((c) => ({ name: c.name, description: loc(c.name, c.description) }));
    const taken = new Set([...builtins, ...promptCmds, ...skillCmds].map((c) => c.name.toLowerCase()));
    const fileCmds = fileCommands
      .filter((c) => !taken.has(c.name.toLowerCase()))
      .map((c) => ({ name: c.name, description: c.description }));
    // A skill named like a built-in (a project's own `commit`) is listed once: as the one that runs,
    // which is the first here, since sending checks them in this order.
    const seen = new Set<string>();
    return [...builtins, ...promptCmds, ...skillCmds, ...fileCmds].filter((c) => {
      const name = c.name.toLowerCase();
      if (seen.has(name)) return false;
      seen.add(name);
      return true;
    });
  }, [skillCommands, fileCommands, t, hasMessages]);
  const appCommandNames = useMemo(() => [...BUILTIN_COMMANDS.map((c) => c.name), ...appCommands.map((c) => c.name)], [appCommands]);
  // An artifact on screen takes the plugin theme off the whole window, as the full pages do.
  const artifactOnScreen = useArtifactOnScreen();
  const { modKey, modCommands } = useMods({ activeId, workspace, chats, reservedCommands: appCommandNames, themed: section === "code" && !artifactOnScreen });
  const allCommands = useMemo<SlashCommand[]>(() => [...appCommands, ...modCommands], [appCommands, modCommands]);

  /** A message from Nyxs in `chatId`, or in a new chat when there is none. */
  const appendLocalAssistant = (content: string, chatId: string | null) => {
    let id = chatId;
    if (!id) {
      id = newChatId(chats);
      const chat: Chat = { id, title: "Comandos", workspace, messages: [], model: effectiveModel, permissionMode: modeRef.current };
      hydratedRef.current.add(id);
      setChats((prev) => [chat, ...prev]);
      claimDraftViews(id);
      setActiveId(id);
    }
    const msg: ChatMessage = { id: uid(), role: "assistant", content, createdAt: Date.now() };
    setChats((prev) => prev.map((c) => (c.id === id ? { ...c, messages: [...c.messages, msg] } : c)));
  };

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

  const queue = useMessageQueue<SendPayload>({
    activeId,
    busyIds,
    send: async (item, chatId) => {
      queuedUserMsgs.current.delete(item.id);
      await turnDoneRef.current.get(chatId);
      // To the chat it was queued in, even if the user opened another one meanwhile.
      return handleSendRef.current?.(item.payload, item.displayText, chatId);
    },
    abort: abortTurn,
    release: (item) => releasePreviews(item.payload.files),
    prepare: async (item) => {
      const p = item.payload;
      const text = p.message.trim();
      if (item.displayText || parseBuiltinCommand(text) || matchBuiltinPromptCommand(text) || matchCommand(text, commandsRef.current) || matchModCommand(text, modKey)) return null;
      const out = await outgoingMessage(p);
      if (!out) return null;
      queuedUserMsgs.current.set(item.id, out.userMessage);
      return { id: item.id, text: out.modelText, images: out.modelImages };
    },
  });
  const queuedUserMsgs = useRef(new Map<string, ChatMessage>());
  const queuedAsMessages = (items: { id: string }[]): ChatMessage[] => {
    const now = Date.now();
    return items.flatMap((it) => {
      const m = queuedUserMsgs.current.get(it.id);
      queuedUserMsgs.current.delete(it.id);
      return m ? [{ ...m, createdAt: now }] : [];
    });
  };

  useReviewSync(activeId, workspace);

  const [diffFocus, setDiffFocus] = useState<DiffFocus | null>(null);
  /** Opens the changes view, at a file when one is given. */
  const openReview = (path?: string) => {
    if (path) setDiffFocus((prev) => ({ path, nonce: (prev?.nonce ?? 0) + 1 }));
    openView("diff");
  };
  // `sendPrompt(text)` from a visual: sent like a message the user typed.
  const sendVisualPrompt = (text: string, video?: VideoSelection) => {
    const payload = { message: text, files: [], pastedContent: [], model: effectiveModel, isThinkingEnabled: false, ...(video ? { video } : {}) };
    if (busy) queue.enqueue(payload);
    else void handleSendRef.current?.(payload);
  };
  const latestUi = useStableHandlers({ openReview, sendVisualPrompt });
  // A review card's "Show in diff" and "Walk through in diff".
  useEffect(() => {
    const onOpen = (e: Event) => latestUi.openReview((e as CustomEvent<string | undefined>).detail);
    window.addEventListener(OPEN_DIFF_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_DIFF_EVENT, onOpen);
  }, [latestUi]);

  const sendGitCommand = (command: "/create-pr") =>
    void handleSendRef.current?.({ message: command, files: [], pastedContent: [], model: effectiveModel, isThinkingEnabled: false });


  // A visual moved to the side panel ("Show in another panel") gets its own view there.
  // Each chat has its own visual: going to another chat leaves both panels as they were.
  const panelVisual = useChatPanelVisual(activeId);
  // `undefined` until the first run: a view kept from the last start has no visual left to show.
  const prevPanelVisual = useRef<{ chat: string | null; visual: PanelVisual | null } | undefined>(undefined);
  useEffect(() => {
    const was = prevPanelVisual.current;
    prevPanelVisual.current = { chat: activeId, visual: panelVisual };
    if (was && was.chat !== activeId) return;
    if (panelVisual) patchViews((cur) => withView(cur, "visual"));
    else if (was && was.visual !== null) patchViews((cur) => (cur.views.includes("visual") ? withoutView(cur, "visual") : {}));
  }, [panelVisual, activeId, patchViews]);

  useEffect(() => {
    const onPrompt = (e: Event) => latestUi.sendVisualPrompt((e as CustomEvent<string>).detail);
    window.addEventListener(VISUAL_PROMPT_EVENT, onPrompt);
    // The video editor's "Ask Nyxs…": the user's words, with what was selected there.
    const onVideoAsk = (e: Event) => {
      const { text, selection } = (e as CustomEvent<VideoAsk>).detail;
      latestUi.sendVisualPrompt(text, selection);
    };
    window.addEventListener(VIDEO_ASK_EVENT, onVideoAsk);
    return () => {
      window.removeEventListener(VISUAL_PROMPT_EVENT, onPrompt);
      window.removeEventListener(VIDEO_ASK_EVENT, onVideoAsk);
    };
  }, [latestUi]);

  useEffect(() => {
    const waker = new BackgroundWaker({
      isTurnRunning: (chatId) => abortControllers.current.has(chatId),
      readTail: async (shellId) =>
        (await invoke<{ output: string }>("agent_bg_output", { id: shellId, after: 0, waitMs: 0 })).output,
      wake: (chatId, shells) => void wakeChatRef.current?.(chatId, shells),
    });
    backgroundWakerRef.current = waker;
    const unlisten = listen<{ id: string; status: string; code: number | null }>("bg-shell-exit", (e) => {
      void waker.exited(e.payload.id, e.payload.status, e.payload.code);
    });
    // A monitor's new lines wake its chat's agent (the Monitor tool).
    const unlistenOutput = listen<{ id: string; line: string }>("bg-shell-output", (e) => waker.output(e.payload.id, e.payload.line));
    return () => {
      void unlisten.then((f) => f());
      void unlistenOutput.then((f) => f());
      if (backgroundWakerRef.current === waker) backgroundWakerRef.current = null;
    };
  }, []);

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
    filesChanged: () => setDiffNonce((n) => n + 1),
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
  // A wrap-up card's or a notification's button: sent to its own session, open or not.
  const sessionHostRef = useRef<SessionHost | null>(null);
  useEffect(() => {
    sessionHostRef.current = {
      sendAsUser: (chatId, text, shown) => {
        const model = liveChatsRef.current.find((c) => c.id === chatId)?.model ?? effectiveModel;
        const payload = { message: text, files: [], pastedContent: [], model, isThinkingEnabled: false };
        if (busyIds.has(chatId)) queue.enqueue(payload, shown, chatId);
        else void handleSendRef.current?.(payload, shown, chatId);
      },
      markCutBySleep: (chatId, turn) => markCutBySleep(chatId, turn, wakeEnv()),
      continueCut: (chatId) => void continueCutTurn(chatId, wakeEnv()),
      startSession: (title, prompt) => startChatWithPrompt(clampTitle(title), prompt),
    };
  });
  useSessionHost(sessionHostRef);
  useEffect(() => {
    goalEnvRef.current = () => ({
      ...wakeEnv(),
      liveChat: (chatId) => liveChatsRef.current.find((c) => c.id === chatId),
      queued: (chatId) => queue.hasQueued(chatId),
      backgroundJobs: (chatId) => [...claudeCodeJobs(chatId), ...(backgroundWakerRef.current?.running(chatId) ?? [])],
    });
  });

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

  useEffect(() => onClaudeCodeWake(latestWake.wakeClaudeCode), [latestWake]);
  useEffect(() => {
    if (!chatsReady) return;
    void reattachClaudeCodeRuns();
    void latestWake.resumeInterrupted();
  }, [chatsReady, latestWake]);
  useEffect(
    () =>
      onClaudeCodeUnattendedPermission(async (sessionId, toolName, input) => {
        const chat = liveChatsRef.current.find(
          (c) => claudeCodeSessionOf(c.messages.map((m) => m.responseMessages)) === sessionId,
        );
        return isAllowed(chat?.id, toolName, input);
      }),
    [isAllowed, liveChatsRef],
  );

  const stop = () => {
    if (!activeId) return;
    abortTurn(activeId);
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

  const shortcutsRef = useRef<AppShortcutActions | null>(null);
  useAppShortcuts(shortcutsRef);
  useEffect(() => {
    shortcutsRef.current = {
      streaming: busy,
      stop,
      newChat,
      toggleSettings: () => navigate(navSnapshot({ settingsOpen: !settingsOpen, settingsSection: undefined })),
      toggleShortcuts: () => setShortcutsOpen((o) => !o),
      openFind: () => setFindOpen(true),
      toggleSessionSearch: () => setSessionSearchOpen((o) => !o),
      toggleSidebar: () => setSidebarOpen((o) => !o),
      closeViews: () => setViewsOpen(false),
      toggleView: toggleViewOf,
      openNewTerminal: () => {
        patchViews((cur) => withView(cur, "terminal"));
        window.dispatchEvent(new Event(NEW_TERMINAL_EVENT));
      },
      goBack,
      goForward,
      cycleSession: (step) => {
        const id = adjacentSession(activeId, step, orderedSessions.map((s) => s.id));
        if (id) void resumeSession(id, sessions.find((s) => s.id === id)?.workspace);
      },
      moveToBackground: () => moveCommandsToBackground(activeId ?? undefined),
    };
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

  const pickElementContext = (element: PickedElement) => {
    const reply = replyAttachTarget();
    if (reply) reply.element(element);
    else attachElementRef.current?.(element);
  };

  const attachPreviewImage = (file: File) => {
    const reply = replyAttachTarget();
    if (reply) reply.files([file]);
    else attachFilesRef.current?.([file]);
  };
  // The image viewer's "Add to message" (an annotated picture) lands where a page's screenshot does.
  const latestAttach = useStableHandlers({ attachPreviewImage });
  useEffect(() => {
    setComposerAttach((files) => files.forEach((f) => latestAttach.attachPreviewImage(f)));
    return () => setComposerAttach(null);
  }, [latestAttach]);

  const applyPlan = () => {
    handlePermissionModeChange("acceptEdits");
    modeRef.current = "acceptEdits";
    sendAction(applyPlanPrompt(activeChat?.plan), effectiveModel);
  };

  const resendFrom = (userMessageId: string, text?: string) => {
    if (!activeId || streaming) return;
    const chatId = activeId;
    const chat = liveChatsRef.current.find((c) => c.id === chatId);
    const resend = chat && resendOf(chat.messages, userMessageId, text, effectiveModel);
    if (!resend) return;
    liveChatsRef.current = liveChatsRef.current.map((c) => (c.id === chatId ? { ...c, messages: resend.messages } : c));
    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, messages: resend.messages } : c)));
    setTimeout(() => handleSendRef.current?.(resend.payload), 0);
  };
  const forkFrom = (messageId: string) => sessionActions.forkOpenChat(messageId, sessionActionsEnv());
  // Stable: the panes get these inside an object prop, which the React Compiler would otherwise
  // follow into the Date.now above as if it ran during render.
  const { retryAssistant, editUserMessage, forkMessage } = useStableHandlers({
    retryAssistant: (assistantId: string) => {
      const chat = liveChatsRef.current.find((c) => c.id === liveActiveIdRef.current);
      const asked = chat && userMessageBefore(chat.messages, assistantId);
      if (asked) resendFrom(asked.id);
    },
    editUserMessage: (userId: string, text: string) => resendFrom(userId, text),
    forkMessage: forkFrom,
  });

  // Handlers for the memoized children below (sidebar, title bar, views panel, chat panes and
  // composers): stable, and always the latest version, so a streaming tick (App re-renders on
  // each one) doesn't re-render them for new arrows alone.
  const h = useStableHandlers({
    send: handleSend,
    stop,
    steer,
    openSettings: () => navigate(navSnapshot({ settingsOpen: true, settingsSection: undefined })),
    manageModels: () => setManageModelsOpen(true),
    changeModel: handleModelChange,
    changePermissionMode: handlePermissionModeChange,
    // In an open session the effort is that session's alone; the app's own, the one new sessions
    // start with, changes from the composer with no session open.
    changeEffort: (level: EffortLevel) => {
      if (activeChat) setChats((prev) => prev.map((c) => (c.id === activeChat.id ? { ...c, effort: level } : c)));
      else setEffort(level);
    },
    pickWorkspace: chooseWorkspace,
    selectWorkspace: (p: string) => void selectWorkspace(p),
    closeWorkspace,
    // The chat's own files: its worktree's when it has one.
    searchFiles: (query: string) => searchProjectFiles(workDir, query),
    enqueue: queue.enqueue,
    openView: (v: string) => openView(v as ViewId),
    revert: revertTo,
    continueTurn: (chatId: string) => void continueCutTurn(chatId, wakeEnv()),
    openReview,
    createPr: () => sendGitCommand("/create-pr"),
    recapInput: (chatId: string) => {
      const chat = liveChatsRef.current.find((c) => c.id === chatId);
      return chat ? { messages: chat.messages, modelId: chat.model ?? effectiveModel, settings } : null;
    },
    replyToSelection: (message: string, { files, pastedContent, elements }: { files: AttachedFile[]; pastedContent: PastedSnippet[]; elements: PickedElement[] }) => {
      const payload = { message, files, pastedContent, model: effectiveModel, isThinkingEnabled: false, elements: elements.length ? elements : undefined };
      if (busy) queue.enqueue(payload);
      else void handleSend(payload);
    },
    applyPlan,
    respondPermission,
    respondQuestion,
    focusChat: (chatId: string) => setActiveId(chatId),
    abortTurn,
    closePane,
    highlightsChange: (chatId: string, messageId: string, next: NonNullable<ChatMessage["highlights"]>) =>
      patchMessage(chatId, messageId, (m) => ({ ...m, highlights: next.length ? next : undefined })),
    closeFind: () => setFindOpen(false),
    editGoal: (text: string) => fillInputRef.current?.(`/goal ${text}`),
    clearGoal: (chatId: string) => setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, goal: undefined } : c))),
    openSessionToSide,
  });

  // The chat box under a chat and the one on the new-chat page differ only in a few props.
  // Primitives the compiler can tell apart from objects it may see mutated later.
  const busyShown = !!busy;
  const chatInputProps = useMemo(() => ({
    widthClass: chatWidth,
    models: modelOptions,
    selectedModel: effectiveModel,
    onModelChange: h.changeModel,
    onSendMessage: h.send,
    onOpenSettings: h.openSettings,
    onManageModels: h.manageModels,
    isStreaming: busyShown,
    onStop: h.stop,
    contextUsed: contextShown,
    contextTotal: contextTotal,
    onLoadContextDetails: loadContextDetails,
    onLoadPlanUsage: loadPlanUsage,
    cachedPlanUsage: cachedPlanUsage,
    sessionUsage: sessionUsage,
    permissionMode: permissionMode,
    onPermissionModeChange: h.changePermissionMode,
    allowPermissionBypass: allowPermissionBypass,
    effort: shownEffort,
    onEffortChange: h.changeEffort,
    effortLevels: effortLevels,
    recommendedEffort: recommendedEffort,
    workspace: workspace,
    onPickWorkspace: h.pickWorkspace,
    recentWorkspaces: recentWorkspaces,
    onSelectWorkspace: h.selectWorkspace,
    onCloseWorkspace: h.closeWorkspace,
    onSearchFiles: h.searchFiles,
    commands: allCommands,
    onSteer: h.steer,
    fillRef: fillInputRef,
    attachRef: attachElementRef,
    attachFilesRef: attachFilesRef,
  }) satisfies Partial<ComponentProps<typeof ClaudeChatInput>>, [
    h, chatWidth, modelOptions, effectiveModel, busyShown, contextShown, contextTotal, loadContextDetails, loadPlanUsage, cachedPlanUsage,
    sessionUsage, permissionMode, allowPermissionBypass, shownEffort, effortLevels, recommendedEffort, workspace,
    recentWorkspaces, allCommands,
  ]);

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

  // What both panes of a split view share; the per-chat state goes to each ChatPane.
  const zoom = transcriptZoom(appearance.transcriptTextSize);
  const { items: queueItems, delivering: queueDelivering, paused: queuePaused, edit: queueEdit, remove: queueRemove, move: queueMove, sendNow: queueSendNow, resume: queueResume } = queue;
  const paneTranscript = useMemo(() => ({
    zoom,
    widthClass: chatWidth,
    commandRunEnv,
    restorableMsgIds,
    onOpenView: h.openView,
    onRevert: h.revert,
    onRetry: retryAssistant,
    onContinue: h.continueTurn,
    onEdit: editUserMessage,
    onFork: forkMessage,
    onReviewChanges: h.openReview,
    queue: { items: queueItems, delivering: queueDelivering, paused: queuePaused, onEdit: queueEdit, onRemove: queueRemove, onMove: queueMove, onSendNow: queueSendNow, onResume: queueResume },
    onReplyToSelection: h.replyToSelection,
  }), [
    h, zoom, chatWidth, commandRunEnv, restorableMsgIds, retryAssistant, editUserMessage, forkMessage, queueItems,
    queueDelivering, queuePaused, queueEdit, queueRemove, queueMove, queueSendNow, queueResume,
  ]);
  const planReady = permissionMode === "plan" && !streaming;
  const panePrompts = useMemo(() => ({
    widthClass: chatWidth,
    planReady,
    onApplyPlan: h.applyPlan,
    onRespondPermission: h.respondPermission,
    onAnswerQuestion: h.respondQuestion,
  }), [h, chatWidth, planReady]);
  const slashPlaceholder = tChat.slashCommandsPlaceholder;
  const paneInput = useMemo(
    () => ({ ...chatInputProps, placeholder: slashPlaceholder, suggestion: shownSuggestion, onQueue: h.enqueue }),
    [h, chatInputProps, slashPlaceholder, shownSuggestion],
  );
  const coordinatorPlaceholder = t.projects.composerPlaceholder;
  const coordinatorInput = useMemo(() => ({ ...paneInput, placeholder: coordinatorPlaceholder }), [paneInput, coordinatorPlaceholder]);
  // A project row's menu in the sidebar: the same object while nothing in it changes.
  const projectRowActions = useMemo(
    () => ({ onSave: projectsApi.updateProject, onDelete: projectsApi.removeProject, models: modelOptions, defaultModel: effectiveModel }),
    [projectsApi.updateProject, projectsApi.removeProject, modelOptions, effectiveModel],
  );
  const threadPlaceholder = t.projects.threadComposerPlaceholder;
  const threadInput = useMemo(() => ({ ...paneInput, placeholder: threadPlaceholder }), [paneInput, threadPlaceholder]);
  // Each pane's own handlers and prompts: the same objects while its chat stays in it.
  const paneHandlers = useMemo(
    () => new Map((shownIds ? shownIds.split("\n") : []).map((id) => [id, {
      onFocus: () => h.focusChat(id),
      onStop: () => h.abortTurn(id),
      onClose: () => h.closePane(id),
    }])),
    [h, shownIds],
  );
  const pendingByChat = useMemo(() => {
    const out = new Map<string, typeof pending>();
    for (const p of pending) out.set(p.chatId, [...(out.get(p.chatId) ?? []), p]);
    return out;
  }, [pending]);
  const usesClaudeCodeIn = (chat: Chat) => (chat.id === activeId ? usesClaudeCode : getModel(chat.model ?? effectiveModel, settings)?.provider === "claude-code");
  // The bars over each pane's composer, built again only when what they show changes.
  const topBarKey = `${JSON.stringify(paneChats.map((c): PaneTopBar => ({
    id: c.id,
    working: streamingIds.has(c.id),
    claudeCode: usesClaudeCodeIn(c),
    goal: c.goal ?? null,
    output: c.goal ? (c.usageTotals?.output ?? null) : null,
    started: c.messages.length > 0,
    gitDir: c.worktree?.path ?? workspace,
    sessionWorkspace: c.workspace ?? workspace,
    lastId: c.messages[c.messages.length - 1]?.id ?? null,
    wrapUp: lastWrapUpOf(c.messages[c.messages.length - 1]) ?? null,
    proposals: proposalsOf(c.messages[c.messages.length - 1]),
  })))}`;
  const paneTopBars = useMemo(() => {
    const bars = JSON.parse(topBarKey) as PaneTopBar[];
    return new Map(bars.map((b) => [b.id, (
      <>
        <ModBand sessionKey={b.id} isWorking={b.working} />
        {b.claudeCode && <PlanLimitBar chatId={b.id} />}
        <SessionRecap chatId={b.id} lastId={b.lastId} streaming={b.working} wrappedUp={!!b.wrapUp} read={h.recapInput} />
        {(b.wrapUp || b.proposals.length > 0) && b.lastId && !b.working && <WrapUpTray key={b.lastId} chatId={b.id} replyId={b.lastId} wrapUp={b.wrapUp} proposals={b.proposals} />}
        {b.goal && (
          <GoalCard
            chatId={b.id}
            goal={b.goal}
            working={b.working}
            sessionOutput={b.output ?? undefined}
            onEdit={() => h.editGoal(b.goal?.text ?? "")}
            onClear={() => h.clearGoal(b.id)}
          />
        )}
        {b.started && (
          <GitBar
            key={`${b.gitDir ?? ""}\n${b.id}`}
            workspace={b.gitDir}
            sessionId={b.id}
            sessionWorkspace={b.sessionWorkspace}
            refreshKey={diffNonce}
            disabled={b.working}
            onOpenChanges={() => h.openReview()}
            onCreatePr={h.createPr}
          />
        )}
      </>
    )]));
  }, [h, topBarKey, diffNonce]);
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


  const titleBarHandlers = useStableHandlers<TitleBarHandlers>({
    onWhatsNew: () => setWhatsNewOpen(true),
    onToggleView: toggleViewOf,
    // Changes takes about a second of git runs to read: they start when the pointer reaches
    // its button, and the view usually opens with them done.
    onPrepareView: (v) => { if (v === "diff" && workDir) prefetchChanges(workDir, diffModeFor(workDir), loadDiffSettings().hideWhitespace); },
    onToggleSidebar: () => setSidebarOpen((o) => !o),
    onBack: goBack,
    onForward: goForward,
  });
  const titleBarMenu = useStableHandlers<MenuBarActions>({
    runShortcut: (id) => { if (shortcutsRef.current) runShortcutAction(id, shortcutsRef.current); },
    newTerminal: () => shortcutsRef.current?.openNewTerminal(),
    openFolder: chooseWorkspace,
    openSettings: (s) => navigate(navSnapshot({ settingsOpen: true, settingsSection: s })),
    whatsNew: () => setWhatsNewOpen(true),
    goBack,
    goForward,
    cycleSession: (step) => shortcutsRef.current?.cycleSession(step),
  });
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
  const sidebarHandlers = useStableHandlers<SidebarHandlers>({
    onOpenSearch: () => setSessionSearchOpen(true),
    onSectionChange: (s) => navigate(navSnapshot({ section: s, settingsOpen: false, settingsSection: undefined })),
    onNewChat: newChat,
    onSelectChat: (id) => {
      setActiveId(id);
      navToCode();
    },
    onDeleteChat: deleteChat,
    onRenameChat: renameChat,
    onRenameSession: (id, title) => { void renameSavedSession(id, title); },
    onOpenSettings: () => navigate(navSnapshot({ settingsOpen: true, settingsSection: undefined })),
    onOpenUsage: () => navigate(navSnapshot({ settingsOpen: true, settingsSection: "uso" })),
    onSelectSession: (id) => { void resumeSession(id, sessions.find((s) => s.id === id)?.workspace); },
    onDeleteSession: (id, withNested) => {
      void sessionActions.deleteSessionsWithUndo([id], !!withNested, sessionActionsEnv).catch((e) => console.error("deleting session failed", e));
    },
    onRewindSession: (id) => { void sessionActions.rewindSavedSession(id, sessionActionsEnv()); },
    onArchiveSession: (id) => { void sessionActions.archiveSession(id, sessionActionsEnv()); },
    onArchiveSessions: (ids) => {
      // One after the other: each may ask about its uncommitted files.
      void (async () => {
        for (const id of ids) await sessionActions.archiveSession(id, sessionActionsEnv());
      })();
    },
    onDeleteSessions: (ids) => {
      void sessionActions.deleteSessionsWithUndo(ids, false, sessionActionsEnv).catch((e) => console.error("deleting sessions failed", e));
    },
    onNewSideChat: (id) => {
      openSideChatFor(id);
      void resumeSession(id, sessions.find((s) => s.id === id)?.workspace);
    },
    onForkSession: (id) => {
      void sessionActions.forkSession(id, sessionActionsEnv()).then((fork) => fork && resumeSession(fork.id, fork.workspace));
    },
    onScheduleSession: (id) => {
      const session = sessions.find((s) => s.id === id);
      startRoutineDraft({ name: session?.title || chats.find((c) => c.id === id)?.title || "", prompt: "", workspace: session?.workspace ?? workspace ?? undefined });
      setSection("routines");
    },
    onSkillFromSession: (id) => {
      // Opens the session, then its agent writes the skill from what it did there.
      // A turn running there ends first, as for a queued message.
      void (async () => {
        await resumeSession(id, sessions.find((s) => s.id === id)?.workspace);
        await turnDoneRef.current.get(id);
        const shown = t.sidebarMenu.turnIntoSkillMessage;
        await handleSendRef.current?.(textPayload(SKILL_FROM_SESSION_PROMPT, effectiveModel), shown, id);
      })();
    },
    onCopySession: (id, what) => {
      void sessionActions.sessionCopyText(id, what, sessionActionsEnv()).then((text) => {
        if (text) void navigator.clipboard.writeText(text);
      });
    },
    onMoveSession: (id, ws) => {
      void sessionActions.moveSession(id, ws, sessionActionsEnv()).then((moved) => {
        if (moved?.wasActive) void resumeSession(moved.id, moved.workspace);
      });
    },
    uncommittedFilesOf,
    onOpenHelp: () => setHelpOpen(true),
    onOpenShortcuts: () => setShortcutsOpen(true),
    onOpenPrivacy: () => navigate(navSnapshot({ settingsOpen: true, settingsSection: "privacidad" })),
    // "View all" in the organize menu: every session, archived ones included, on their own page.
    onOpenArchived: () => { refreshSessions(); navigate(navSnapshot({ section: "sessions", settingsOpen: false, settingsSection: undefined })); },
    onNewSessionIn: (ws) => {
      void ensureWorkspaceActive(ws).then((ok) => {
        if (!ok) return;
        newChat();
        navToCode();
      });
    },
    onOpenFolder: (ws) => { void invoke("agent_open_path", { path: ws }).catch(() => {}); },
    onRemoveProject: (ws) => {
      forgetWorkspace(ws);
      refreshSessions();
    },
  });
  const awaitingPermissionIds = useStableSet(pending.map((p) => p.chatId));
  const awaitingQuestionIds = useStableSet(pendingQuestion ? [pendingQuestion.chatId] : []);
  useAttentionBadge(streamingIds, awaitingPermissionIds, awaitingQuestionIds);
  // A project's sessions are reached from its page, not from Recents.
  const recentsSessions = useMemo(() => orderedSessions.filter((s) => !s.projectId), [orderedSessions]);
  const recentsArchived = useMemo(() => archivedSessions.filter((s) => !s.projectId), [archivedSessions]);
  // A project's own data folder (its coordinator's, when it has no folder) isn't one of the user's.
  const sidebarProjects = useJsonStable([...new Set([workspace, ...recentWorkspaces].filter((w): w is string => !!w && !isProjectHubDir(w)))]);
  const viewsHandlers = useStableHandlers<ViewsPanelHandlers>({
    onCloseView: (v) => (v === "sidechat" ? closeSideChat() : patchViews((cur) => withoutView(cur, v))),
    onMinimizeView: (v) => {
      patchViews((cur) => withoutView(cur, v));
      minimizeView(v);
    },
    onRequestDevServer: requestDevServer,
    onAddServer: requestAddServer,
    onPickElement: pickElementContext,
    onAttachImage: attachPreviewImage,
  });
  // After the handlers above: the compiler takes a hook given closures over the chats as one
  // that may change them, and these memos read a chat's messages.
  const sideChatInput: SideChatInputBase = useMemo(
    () => ({ models: modelOptions, onOpenSettings: h.openSettings, onManageModels: h.manageModels, workspace }),
    [h, modelOptions, workspace],
  );
  // The side chat reads the conversation only when it sends: closed, it doesn't get every tick's.
  const sideMessages = (sideDocked || sideFloating) && activeChat ? activeChat.messages : NO_SIDE_MESSAGES;
  // The compiler can't tell these messages aren't changed later in App; App isn't compiled ("use no
  // memo") and the memo only keeps the side chat from re-rendering on every tick.
  /* eslint-disable react-hooks/preserve-manual-memoization */
  const sideChatProps = useMemo(
    () => ({ chatId: activeId, messages: sideMessages, modelId: effectiveModel, settings, input: sideChatInput }),
    [activeId, sideMessages, effectiveModel, settings, sideChatInput],
  );
  /* eslint-enable react-hooks/preserve-manual-memoization */
  const sideChatView = useCallback(
    (pane: { onToggleMaximize: () => void; maximized: boolean }) => <SideChatPane key={sideKey(activeId)} {...sideChatProps} {...pane} />,
    [activeId, sideChatProps],
  );

  return (
    <div className="isolate flex flex-col h-full w-full bg-bg-0 text-text-100">
      <ModBackdrop hidden={section !== "code" || artifactOnScreen} />
      <TitleBar
        {...titleBarHandlers}
        openViews={section === "code" ? openViews : NO_VIEWS}
        showChanges={(activeChat?.messages.length ?? 0) > 0}
        divider={section === "code" && !!activeChat?.projectId}
        menu={titleBarMenu}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
      />
      <ChangelogModal open={whatsNewOpen} onClose={() => setWhatsNewOpen(false)} />
      <CornerNotices />
      <DemoRecorder model={effectiveModel} onSend={(payload, shown, chatId) => void handleSendRef.current?.(payload, shown, chatId)} />
      <ThemeSound />
      <MinimizedViews onRestore={(v) => openView(v)} />
      <RagConsentDialog workspace={workspace} onIndex={(ws) => reindexRag(ws, true)} />
      <SshAskpassDialog />
      <TranscriptViewNotice />
      <CliResumeDialog workspace={workspace} onImport={importCliSession} />
      {sideFloating && <SideChatCard key={sideKey(activeId)} {...sideChatProps} />}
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
      />
      )}


      <main data-side-chat-area className={cn("flex-1 flex flex-col min-w-0", panelMaximized && panelShown && "hidden")}>
        {section === "customize" ? (
          <Suspense fallback={null}><CustomizePanel workspace={workspace} onStartChat={startChatWithPrompt} /></Suspense>
        ) : section === "projects" ? (
          <Suspense fallback={null}>
            <ProjectsPage
              loaded={projectsApi.loaded}
              models={modelOptions}
              defaultModel={effectiveModel}
              onOpen={projectsApi.openProject}
              onCreate={projectsApi.createProject}
              onSave={projectsApi.updateProject}
              onDelete={projectsApi.removeProject}
            />
          </Suspense>
        ) : section === "sessions" ? (
          <Suspense fallback={null}>
            <SessionsPage
              sessions={recentsSessions}
              archived={recentsArchived}
              onOpen={(s) => { void resumeSession(s.id, s.workspace); }}
              onOpenArchived={(s) => { void sessionActions.unarchiveSession(s, { refreshSessions }).then(() => resumeSession(s.id, s.workspace)); }}
              onNewSession={() => { newChat(); navToCode(); }}
              onRename={(id, title) => { void renameSavedSession(id, title); }}
              onFork={sidebarHandlers.onForkSession}
              onArchive={sidebarHandlers.onArchiveSession}
              onUnarchive={(s) => { void sessionActions.unarchiveSession(s, { refreshSessions }); }}
              onDelete={(id) => sidebarHandlers.onDeleteSession(id, false)}
            />
          </Suspense>
        ) : section === "artifacts" ? (
          <Suspense fallback={null}>
            <ArtifactsPage
              onOpen={(a) => { void artifactNav.open(a); }}
              onStartType={(k) => { void artifactNav.startType(k); }}
              onPromptType={artifactNav.startPrompt}
              onNewChat={() => { newChat(); navToCode(); }}
            />
          </Suspense>
        ) : section === "routines" ? (
          <Suspense fallback={null}>
            <RoutinesPanel
              onRun={runRoutine}
              onStartChat={startChatWithPrompt}
              models={modelOptions}
              defaultModel={effectiveModel}
            />
          </Suspense>
        ) : section !== "code" ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-4">
            <h2 className="text-2xl font-serif font-light text-text-200 mb-2">
              {(t.sidebarMenu as Record<string, string>)[section] ?? sectionLabel(section)}{" "}
              <span className="text-accent">·</span> {tApp.comingSoon}
            </h2>
            <p className="text-sm text-text-400">{tApp.sectionReserved}</p>
          </div>
        ) : (
        <>
        {activeChat ? (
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
          <NewChatGround artifact={artifactStart}>
            <div className="relative flex-1 min-h-0 overflow-y-auto custom-scrollbar px-4 pt-6">
              {artifactStart && <ArtifactStartGreeting />}
              {workspace && lastHere && !artifactStart && (
                <div className="max-w-2xl mx-auto px-2 mt-3 flex justify-center">
                  <button
                    onClick={() => void resumeSession(lastHere.id, lastHere.workspace ?? workspace)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] border border-bg-300 bg-bg-100 text-sm text-text-200 hover:bg-bg-200 transition-colors"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-accent" />
                    <span className="truncate max-w-[20rem]">
                      {tApp.continueLastSession}
                      {lastHere.title ? ` · ${lastHere.title}` : ""}
                    </span>
                  </button>
                </div>
              )}
            </div>
            <div className="relative px-4 pb-2 pt-2 shrink-0">
              <div className={cn("relative mx-auto", chatWidth)}>
                <ClaudeChatInput
                  {...chatInputProps}
                  placeholder={tChat.codingRequestPlaceholder}
                  lockWorkspace={false}
                  mascot="intro"
                  topBar={draftTopBar}
                  draftKey={`new:${workspace ?? ""}`}
                  voiceChatId={usesClaudeCode && workspace ? NEW_VOICE_CHAT : undefined}
                />
              </div>
            </div>
          </NewChatGround>
        )}
        </>
        )}
      </main>

      <ViewsPanel
        {...viewsHandlers}
        open={panelShown}
        views={openViews}
        sideChat={sideChatView}
        plan={activeChat?.plan ?? ""}
        workspace={workDir}
        previews={previewSlots}
        activePreviewSlot={currentViews?.slot}
        diffNonce={diffNonce}
        diffFocus={diffFocus}
        chatId={activeChat?.id}
        onMaximizedChange={setPanelMaximized}
      />
      </div>

      <MountWhenOpened open={settingsOpen}>
      <SettingsPanel
        open={settingsOpen}
        settings={settings}
        workspace={workspace}
        onClose={closeSettings}
        onSectionChange={setSettingsSection}
        onChange={setSettings}
        rules={rules}
        onDeleteRule={deleteRule}
        onClearRules={clearRules}
        onWhatsNew={() => { closeSettings(); setWhatsNewOpen(true); }}
        initialSection={settingsSection}
      />
      </MountWhenOpened>

      <MountWhenOpened open={manageModelsOpen}>
      <ManageModelsModal
        open={manageModelsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={() => setManageModelsOpen(false)}
        onConnectProvider={() => navigate(navSnapshot({ settingsOpen: true, settingsSection: "providers" }))}
      />
      </MountWhenOpened>

      <MountWhenOpened open={doctorOpen}>
      <DoctorModal
        open={doctorOpen}
        onClose={() => setDoctorOpen(false)}
        settings={settings}
        workspace={workspace}
        permissionMode={permissionMode}
        selectedModel={effectiveModel}
      />
      </MountWhenOpened>

      <MountWhenOpened open={helpOpen}>
      <HelpModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        skillCommands={skillCommands}
        fileCommands={fileCommands}
      />
      </MountWhenOpened>

      <MountWhenOpened open={shortcutsOpen}>
        <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      </MountWhenOpened>
      <Suspense fallback={null}>
      {sessionSearchOpen && (
        <SessionSearchModal
          onClose={() => setSessionSearchOpen(false)}
          workspaces={[workspace, ...recentWorkspaces]}
          onOpen={(hit) => { void resumeSession(hit.sessionId, hit.workspace); }}
        />
      )}
      </Suspense>

      <Suspense fallback={null}>
      {pendingOpenProject && (
        <OpenProjectModal
          onOpen={() => respondOpenProject(true)}
          onCancel={() => respondOpenProject(false)}
        />
      )}

      {pendingRewind && (
        <RewindDialog
          prompt={pendingRewind.prompt}
          preview={pendingRewind.preview}
          onConfirm={(mode) => void confirmRewind(mode)}
          onCancel={cancelRewind}
        />
      )}
      </Suspense>
      {confirmElement}
      <Suspense fallback={null}>
      {pendingTrust && (
        <TrustWorkspaceModal
          path={pendingTrust.path}
          kind={pendingTrust.kind}
          status={pendingTrust.status}
          findings={pendingTrust.findings}
          onTrust={() => respondTrust(true)}
          onCancel={() => respondTrust(false)}
        />
      )}

      {pendingOnboarding && (
        <ProjectOnboardingModal
          name={pendingOnboarding.name}
          onCreate={() => void createProjectMemory()}
          onDismiss={dismissProjectOnboarding}
        />
      )}
      </Suspense>

      <PublishHost />
      <TooltipLayer />
    </div>
  );
}

/** The new session's ground: drifting glyphs, or for an artifact's new chat the artifact's own
 *  plain surface (ArtifactSurface). */
function NewChatGround({ artifact, children }: { artifact: boolean; children: ReactNode }) {
  if (artifact) return <ArtifactSurface className="flex-1 flex flex-col min-h-0">{children}</ArtifactSurface>;
  return (
    <GlyphBackground className="flex-1 flex flex-col min-h-0" glowColor="var(--text-400)" shapeColor="var(--accent)">
      {children}
    </GlyphBackground>
  );
}
