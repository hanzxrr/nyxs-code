import { Suspense, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Cloud, Folder, GitPullRequest, Laptop, Megaphone, PanelRight, Settings, ListFilter, Square } from "lucide-react";
import { FeedbackModal } from "@/components/FeedbackModal";
import { stripKeyChars } from "@/lib/macKeyGuard";
import { setUnread, useSessionMarks } from "@/lib/sessionMarks";
import { isPinned } from "@/lib/projects/types";
import type { ProjectSettingsSection } from "@/lib/projects/settingsSections";
import { ProjectBadge } from "./ProjectIcon";
import { ProjectMenuPanel } from "./ProjectMenu";
import { letterKeys, PROJECT_KEYS, toggleArchived, useMenuDismiss, type ProjectAction } from "./projectMenuKit";
import { openExternalUrl } from "@/lib/openExternal";
import { projectHost } from "@/lib/projects/projectHost";
import { Button } from "@/components/ui/button";
import { GithubMark } from "@/components/customize/logos";
import { useTranslations } from "@/lib/i18n";
import { useConfirm } from "@/lib/useConfirm";
import { cn } from "@/lib/utils";
import { workspaceName } from "@/lib/workspace";
import type { Chat } from "@/lib/chatStore";
import { projectEntry, useProjectDirectory } from "@/lib/projects/projectDirectory";
import type { Project, ThreadSettings, ThreadStatus } from "@/lib/projects/types";
import { mascotOf } from "@/lib/projects/threadMascot";
import { AnimatedMascot } from "@/components/mascot/Mascot";
import { repoLabel } from "@/lib/projects/repoSuggestions";
import { lazyRetry } from "@/lib/lazyRetry";

// Only a project's session draws these, so they load with the first one, not with the app.
const ProjectOverview = lazyRetry(() => import("./ProjectOverview").then((m) => ({ default: m.ProjectOverview })));
const ProjectSettingsDialog = lazyRetry(() => import("./ProjectSettingsDialog").then((m) => ({ default: m.ProjectSettingsDialog })));
const ThreadSettingsDialog = lazyRetry(() => import("./ThreadSettingsDialog").then((m) => ({ default: m.ThreadSettingsDialog })));

const PANEL_KEY = "nyxs.projectOverview.hidden";


/** A project's session on screen: the header (project › thread, its repos and where it runs),
 *  the conversation, and the overview panel at its right. */
export function ProjectFrame({
  chat,
  children,
  models,
  defaultModel,
  onOpenProject,
  onOpenScheduled,
  onOpenCloudSettings,
  onSave,
  onDelete,
  onDeleteThread,
  onSaveThread,
  onSetThreadStatus,
  openThread,
}: {
  chat: Chat;
  children: ReactNode;
  /** A thread open in the panel beside the coordinator (`chat`), with its conversation. */
  openThread?: { id: string; pane: ReactNode; onClose: () => void };
  models: { id: string; name: string; provider?: string }[];
  defaultModel: string;
  onOpenProject: (projectId: string) => void;
  onOpenScheduled: () => void;
  onOpenCloudSettings: () => void;
  onSave: (project: Project) => Promise<unknown>;
  onDelete: (projectId: string) => Promise<unknown>;
  onDeleteThread: (threadId: string) => Promise<unknown>;
  onSaveThread: (threadId: string, next: { title: string; settings?: ThreadSettings }) => Promise<unknown>;
  onSetThreadStatus: (threadId: string, status: ThreadStatus) => Promise<unknown>;
}) {
  const t = useTranslations().projects;
  const tm = useTranslations().modals;
  useProjectDirectory();
  const entry = projectEntry(chat.projectId);
  const [editing, setEditing] = useState<ProjectSettingsSection | null>(null);
  const [threadSettingsId, setThreadSettingsId] = useState<string | null>(null);
  const [panelHidden, setPanelHidden] = useState(() => localStorage.getItem(PANEL_KEY) === "1");
  const [confirm, confirmElement] = useConfirm();
  const th = useTranslations().projects.header;
  const marks = useSessionMarks();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const project = entry?.project;
  const unread = !!project && marks.unread.includes(project.coordinatorChatId);

  /** The project menu's actions (the chevron beside its name), as on its card. */
  const runAction = (a: ProjectAction) => {
    setMenuOpen(false);
    if (!project) return;
    if (a === "pin") void onSave({ ...project, pinned: !isPinned(project) });
    else if (a === "unread") setUnread(project.coordinatorChatId, !unread);
    else if (a === "rename") setRenaming(project.name);
    else if (a === "feedback") setFeedbackOpen(true);
    else if (a === "settings") setEditing("general");
    else if (a === "archive") void onSave(toggleArchived(project)); else if (a === "delete") void askDelete();
  };
  useMenuDismiss(menuOpen, menuRef, () => setMenuOpen(false), letterKeys(PROJECT_KEYS, runAction));

  const commitRename = () => {
    const name = renaming === null ? "" : stripKeyChars(renaming).trim();
    if (project && name && name !== project.name) void onSave({ ...project, name });
    setRenaming(null);
  };

  if (!entry || !project) return <>{children}</>;
  const isThread = chat.projectRole === "thread";
  const thread = isThread ? entry.threads.find((x) => x.id === chat.id) : undefined;
  const settingsThread = threadSettingsId ? entry.threads.find((x) => x.id === threadSettingsId) : undefined;
  // A thread shows where it runs; the coordinator, where the project's threads run by default.
  const inCloud = isThread ? chat.threadLocation?.kind === "cloud" : project.defaults.where === "cloud";
  const cloudWorking = isThread && chat.threadLocation?.kind === "cloud" && thread?.group === "working";
  const togglePanel = () => {
    setPanelHidden((h) => {
      localStorage.setItem(PANEL_KEY, h ? "0" : "1");
      return !h;
    });
  };
  async function askDelete() {
    if (!project) return;
    const ok = await confirm({
      title: t.deleteTitle.replace("{name}", project.name),
      message: t.deleteBody,
      confirmLabel: t.deleteProject,
      cancelLabel: tm.cancel,
      danger: true,
    });
    if (!ok) return;
    setEditing(null);
    await onDelete(project.id).catch((e) => showFailure(e));
  }
  /** The cloud refused to delete: nothing was deleted, and the user is told why. */
  const showFailure = (e: unknown) =>
    confirm({ title: t.cloudDeleteFailedTitle, message: t.cloudDeleteFailed.replace("{error}", e instanceof Error ? e.message : String(e)), confirmLabel: t.ok });
  const askDeleteThread = async (id: string) => {
    const thread = entry.threads.find((x) => x.id === id);
    const ok = await confirm({
      title: t.deleteTitle.replace("{name}", thread?.title ?? id),
      message: thread?.location?.kind === "cloud" ? t.deleteCloudThreadBody : t.deleteThreadBody,
      confirmLabel: t.deleteThread,
      cancelLabel: tm.cancel,
      danger: true,
    });
    if (!ok) return;
    try {
      await onDeleteThread(id);
      // The thread on screen is gone: back to the project's conversation.
      if (id === chat.id) onOpenProject(project.id);
    } catch (e) {
      await showFailure(e);
    }
  };

  // The panel runs the window's full height, its tabs level with the project's
  // header, which spans the conversation's column only.
  return (
    <div className="flex-1 flex min-h-0 min-w-0">
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className="h-11 shrink-0 flex items-center gap-2 px-4 border-b border-bg-300">
          <nav aria-label={t.navLabel} className="flex min-w-0 items-center gap-1 text-[14px]">
            <ProjectBadge project={project} size={22} className="mr-1" />
            {isThread ? (
              <button type="button" onClick={() => onOpenProject(project.id)} className="shrink-0 max-w-[16rem] truncate rounded-[6px] px-1 text-text-300 hover:text-text-100">
                {project.name}
              </button>
            ) : renaming !== null ? (
              <input
                autoFocus
                value={renaming}
                onChange={(e) => setRenaming(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") setRenaming(null);
                }}
                onBlur={commitRename}
                aria-label={th.renameProject}
                maxLength={80}
                className="w-[16rem] rounded-[6px] border border-accent bg-bg-0 px-1.5 py-0.5 text-[14px] text-text-100 outline-none"
              />
            ) : (
              <button
                type="button"
                aria-label={`${project.name}, ${th.renameProject}`}
                onClick={() => setRenaming(project.name)}
                className="shrink-0 max-w-[20rem] truncate rounded-[6px] px-1 font-medium text-text-100 hover:bg-bg-200"
              >
                {project.name}
              </button>
            )}
            {!isThread && (
              <div ref={menuRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-label={th.projectOptions}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((o) => !o)}
                  className={cn("flex h-6 w-6 items-center justify-center rounded-[6px] text-text-300 hover:bg-bg-200 hover:text-text-100", menuOpen && "bg-bg-200 text-text-100")}
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
                {menuOpen && (
                  <ProjectMenuPanel
                    project={project}
                    unread={unread}
                    middle="feedback"
                    submenuSide="right"
                    className="absolute left-0 top-full mt-1.5"
                    onRun={runAction}
                    onNotify={(notify) => {
                      setMenuOpen(false);
                      void onSave({ ...project, notify });
                    }}
                  />
                )}
              </div>
            )}
            {isThread && (
              <>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-500" />
                <AnimatedMascot id={chat.id} mascot={mascotOf(chat.id, thread?.settings ?? chat.threadSettings)} size={18} className="ml-1" />
                <span aria-current="page" className="min-w-0 truncate px-1 font-medium text-text-100">{chat.title || chat.threadTitle}</span>
              </>
            )}
          </nav>
          <div className="ml-2 flex min-w-0 items-center gap-1.5 overflow-hidden">
            {project.repos.map((r, i) => (
              <span key={i} className="inline-flex h-6 min-w-0 shrink items-center gap-1 rounded-[6px] bg-bg-200 px-2 text-[12px] text-text-300">
                {r.gitUrl ? <GithubMark className="h-3.5 w-3.5 shrink-0" /> : <Folder className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate">{r.gitUrl ? repoLabel(r.gitUrl) : workspaceName(r.path ?? "")}</span>
              </span>
            ))}
            {inCloud ? (
              // The cloud's settings (which credentials it may use) are a click away from here.
              <button type="button" onClick={onOpenCloudSettings} aria-label={`${t.cloud}: ${t.openCloudSettings}`} className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[6px] bg-bg-200 px-2 text-[12px] text-text-300 hover:bg-bg-300 hover:text-text-100">
                <Cloud className="h-3.5 w-3.5" />
                {t.cloud}
              </button>
            ) : (
              <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[6px] bg-bg-200 px-2 text-[12px] text-text-300">
                <Laptop className="h-3.5 w-3.5" />
                {t.thisComputer}
              </span>
            )}
            {thread?.prUrl && (
              <button type="button" onClick={() => openExternalUrl(thread.prUrl!)} className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[6px] bg-bg-200 px-2 text-[12px] text-text-300 hover:text-text-100">
                <GitPullRequest className="h-3.5 w-3.5" />
                {t.openPr}
              </button>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {project.paused && (
              <span className="mr-1 inline-flex h-6 items-center rounded-[6px] bg-amber-500/15 px-2 text-[12px] text-amber-600 dark:text-amber-400">{th.paused}</span>
            )}
            {cloudWorking && (
              <Button variant="secondary" className="mr-1" onClick={() => void projectHost()?.stopThread(chat.id).catch((e: unknown) => confirm({ title: t.stopThread, message: e instanceof Error ? e.message : String(e), confirmLabel: t.ok }))}>
                <Square className="h-3 w-3" />
                {t.stopThread}
              </Button>
            )}
            {thread && (
              <Button variant="ghost" icon aria-label={t.threadSettings} onClick={() => setThreadSettingsId(thread.id)}>
                <ListFilter className="h-4 w-4" />
              </Button>
            )}
            <Button variant="ghost" icon aria-label={th.reportProblem} onClick={() => setFeedbackOpen(true)}>
              <Megaphone className="h-4 w-4" />
            </Button>
            <Button variant="ghost" icon aria-label={t.settings} onClick={() => setEditing("general")}>
              <Settings className="h-4 w-4" />
            </Button>
            {/* Open, the panel carries its own hide button. */}
            {panelHidden && (
              <Button variant="ghost" icon aria-label={th.showPanel} onClick={togglePanel}>
                <PanelRight className="h-4 w-4" />
              </Button>
            )}
          </div>
        </header>
        <div className="flex-1 flex flex-col min-w-0 min-h-0">{children}</div>
      </div>
      {/* A thread opened from the panel shows there even while the list was hidden. */}
      {(!panelHidden || openThread) && (
        <Suspense fallback={null}>
          <ProjectOverview
            entry={entry}
            activeId={chat.id}
            onOpenScheduled={onOpenScheduled}
            onDeleteThread={(id) => void askDeleteThread(id)}
            onThreadSettings={setThreadSettingsId}
            onSaveThread={onSaveThread}
            onSetThreadStatus={onSetThreadStatus}
            onSaveProject={onSave}
            onOpenSettings={(s) => setEditing(s)}
            onHide={openThread ? () => { openThread.onClose(); if (!panelHidden) togglePanel(); } : togglePanel}
            openThread={openThread}
          />
        </Suspense>
      )}
      {settingsThread && (
        <Suspense fallback={null}>
          <ThreadSettingsDialog
            key={settingsThread.id}
            thread={settingsThread}
            models={models}
            onClose={() => setThreadSettingsId(null)}
            onSave={onSaveThread}
            onDelete={() => {
              setThreadSettingsId(null);
              void askDeleteThread(settingsThread.id);
            }}
          />
        </Suspense>
      )}
      {editing && (
        <Suspense fallback={null}>
          <ProjectSettingsDialog project={project} models={models} defaultModel={defaultModel} initialSection={editing} onClose={() => setEditing(null)} onSave={onSave} onDelete={() => void askDelete()} />
        </Suspense>
      )}
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      {confirmElement}
    </div>
  );
}
