import { useState, type ReactNode } from "react";
import { ChevronRight, Cloud, Folder, GitPullRequest, Laptop, PanelRight, Settings2, SlidersHorizontal, Square } from "lucide-react";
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
import type { Project, ThreadSettings } from "@/lib/projects/types";
import { mascotOf } from "@/lib/projects/threadMascot";
import { AnimatedMascot } from "@/components/mascot/Mascot";
import { ProjectDialog } from "./ProjectDialog";
import { ProjectOverview } from "./ProjectOverview";
import { ThreadSettingsDialog } from "./ThreadSettingsDialog";
import { repoLabel } from "@/lib/projects/repoSuggestions";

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
}: {
  chat: Chat;
  children: ReactNode;
  models: { id: string; name: string; provider?: string }[];
  defaultModel: string;
  onOpenProject: (projectId: string) => void;
  onOpenScheduled: () => void;
  onOpenCloudSettings: () => void;
  onSave: (project: Project) => Promise<unknown>;
  onDelete: (projectId: string) => Promise<unknown>;
  onDeleteThread: (threadId: string) => Promise<unknown>;
  onSaveThread: (threadId: string, next: { title: string; settings?: ThreadSettings }) => Promise<unknown>;
}) {
  const t = useTranslations().projects;
  const tm = useTranslations().modals;
  useProjectDirectory();
  const entry = projectEntry(chat.projectId);
  const [editing, setEditing] = useState(false);
  const [threadSettingsId, setThreadSettingsId] = useState<string | null>(null);
  const [panelHidden, setPanelHidden] = useState(() => localStorage.getItem(PANEL_KEY) === "1");
  const [confirm, confirmElement] = useConfirm();
  if (!entry) return <>{children}</>;
  const { project } = entry;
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
  const askDelete = async () => {
    const ok = await confirm({
      title: t.deleteTitle.replace("{name}", project.name),
      message: t.deleteBody,
      confirmLabel: t.deleteProject,
      cancelLabel: tm.cancel,
      danger: true,
    });
    if (!ok) return;
    setEditing(false);
    await onDelete(project.id).catch((e) => showFailure(e));
  };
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

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0">
      <header className="h-11 shrink-0 flex items-center gap-2 px-4 border-b border-bg-300">
        <nav aria-label={t.navLabel} className="flex min-w-0 items-center gap-1 text-[14px]">
          {isThread ? (
            <button type="button" onClick={() => onOpenProject(project.id)} className="shrink-0 max-w-[16rem] truncate rounded-[6px] px-1 text-text-300 hover:text-text-100">
              {project.name}
            </button>
          ) : (
            <span className="shrink-0 max-w-[20rem] truncate px-1 font-medium text-text-100">{project.name}</span>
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
          {cloudWorking && (
            <Button variant="secondary" className="mr-1" onClick={() => void projectHost()?.stopThread(chat.id).catch((e: unknown) => confirm({ title: t.stopThread, message: e instanceof Error ? e.message : String(e), confirmLabel: t.ok }))}>
              <Square className="h-3 w-3" />
              {t.stopThread}
            </Button>
          )}
          {thread && (
            <Button variant="ghost" icon aria-label={t.threadSettings} onClick={() => setThreadSettingsId(thread.id)}>
              <SlidersHorizontal className="h-4 w-4" />
            </Button>
          )}
          <Button variant="ghost" icon aria-label={t.settings} onClick={() => setEditing(true)}>
            <Settings2 className="h-4 w-4" />
          </Button>
          <Button variant="ghost" icon aria-label={t.tabThreads} aria-pressed={!panelHidden} onClick={togglePanel}>
            <PanelRight className={cn("h-4 w-4", !panelHidden && "text-text-100")} />
          </Button>
        </div>
      </header>
      <div className="flex-1 flex min-h-0">
        <div className="flex-1 flex flex-col min-w-0 min-h-0">{children}</div>
        {!panelHidden && (
          <ProjectOverview entry={entry} activeId={chat.id} onOpenScheduled={onOpenScheduled} onDeleteThread={(id) => void askDeleteThread(id)} onThreadSettings={setThreadSettingsId} />
        )}
      </div>
      {settingsThread && (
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
      )}
      {editing && (
        <ProjectDialog project={project} models={models} defaultModel={defaultModel} onClose={() => setEditing(false)} onSave={onSave} onDelete={() => void askDelete()} />
      )}
      {confirmElement}
    </div>
  );
}
