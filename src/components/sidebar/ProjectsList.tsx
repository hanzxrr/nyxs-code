import { Suspense, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Ellipsis } from "lucide-react";
import { ProjectBadge } from "@/components/projects/ProjectIcon";
import { ProjectMenuPanel } from "@/components/projects/ProjectMenu";
import { letterKeys, PROJECT_KEYS, toggleArchived, useMenuDismiss, type ProjectAction } from "@/components/projects/projectMenuKit";
import { useTranslations } from "@/lib/i18n";
import { stripKeyChars } from "@/lib/macKeyGuard";
import { setUnread, useSessionMarks } from "@/lib/sessionMarks";
import { useConfirm } from "@/lib/useConfirm";
import { cn } from "@/lib/utils";
import { useProjectDirectory } from "@/lib/projects/projectDirectory";
import { lazyRetry } from "@/lib/lazyRetry";
import { GROUP_DOT } from "@/lib/projects/threadStatus";
import { isPinned, type Project } from "@/lib/projects/types";

// Loads when the user opens a project's settings, not with the sidebar.
const ProjectSettingsDialog = lazyRetry(() => import("@/components/projects/ProjectSettingsDialog").then((m) => ({ default: m.ProjectSettingsDialog })));

/** What a project row's menu needs from the app. */
export interface ProjectRowActions {
  onSave: (project: Project) => Promise<unknown>;
  onDelete: (projectId: string) => Promise<unknown>;
  models: { id: string; name: string; provider?: string }[];
  defaultModel: string;
}

/** The sidebar's "Proyectos" section: one row per pinned, unarchived project, with a dot when
 *  something there waits on the user (amber) or works (blue), and on hover a "⋯" with the
 *  project's menu. The rest are on the Projects page. Nothing when none is pinned. */
export function ProjectsList({ activeProjectId, onOpen, actions }: { activeProjectId?: string; onOpen: (projectId: string) => void; actions?: ProjectRowActions }) {
  const t = useTranslations().projects;
  const tm = useTranslations().modals;
  const entries = useProjectDirectory().filter((e) => isPinned(e.project) && !e.project.archivedAt);
  const marks = useSessionMarks();
  const [menu, setMenu] = useState<{ id: string; top: number; left: number } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const menuRef = useRef<HTMLDivElement>(null);
  const menuProject = menu ? entries.find((e) => e.project.id === menu.id)?.project : undefined;
  const settingsProject = settingsId ? entries.find((e) => e.project.id === settingsId)?.project : undefined;

  const askDelete = async (project: Project) => {
    if (!actions) return;
    const ok = await confirm({ title: t.deleteTitle.replace("{name}", project.name), message: t.deleteBody, confirmLabel: t.deleteProject, cancelLabel: tm.cancel, danger: true });
    if (!ok) return;
    setSettingsId(null);
    await actions.onDelete(project.id).catch((e) =>
      confirm({ title: t.cloudDeleteFailedTitle, message: t.cloudDeleteFailed.replace("{error}", e instanceof Error ? e.message : String(e)), confirmLabel: t.ok }),
    );
  };
  const run = (a: ProjectAction) => {
    const project = menuProject;
    setMenu(null);
    if (!project || !actions) return;
    if (a === "pin") void actions.onSave({ ...project, pinned: !isPinned(project) });
    else if (a === "unread") setUnread(project.coordinatorChatId, !marks.unread.includes(project.coordinatorChatId));
    else if (a === "rename") setRenaming({ id: project.id, name: project.name });
    else if (a === "settings") setSettingsId(project.id);
    else if (a === "archive") void actions.onSave(toggleArchived(project)); else if (a === "delete") void askDelete(project);
  };
  useMenuDismiss(!!menu, menuRef, () => setMenu(null), letterKeys(PROJECT_KEYS, run));
  const commitRename = () => {
    const project = renaming && entries.find((e) => e.project.id === renaming.id)?.project;
    const name = renaming ? stripKeyChars(renaming.name).trim() : "";
    if (project && actions && name && name !== project.name) void actions.onSave({ ...project, name });
    setRenaming(null);
  };

  if (!entries.length) return null;
  return (
    <div className="pb-4">
      <p className="px-2 pb-1 text-[13px] text-text-400">{t.sidebarSection}</p>
      {entries.map((e) => {
        const active = e.project.id === activeProjectId;
        const open = menu?.id === e.project.id;
        if (renaming?.id === e.project.id) {
          return (
            <div key={e.project.id} className="flex items-center gap-2.5 px-2 py-1">
              <ProjectBadge project={e.project} size={16} bare />
              <input
                autoFocus
                value={renaming.name}
                onChange={(ev) => setRenaming({ id: e.project.id, name: ev.target.value })}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter") commitRename();
                  if (ev.key === "Escape") setRenaming(null);
                }}
                onBlur={commitRename}
                aria-label={t.page.rename}
                maxLength={80}
                className="min-w-0 flex-1 rounded-[5px] border border-accent bg-bg-0 px-1.5 py-[1px] text-sm leading-5 text-text-100 outline-none"
              />
            </div>
          );
        }
        return (
          <div key={e.project.id} className="group/project relative">
            <button
              type="button"
              onClick={() => onOpen(e.project.id)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "w-full flex items-center gap-2.5 px-2 py-1 rounded-[5px] text-sm leading-5 transition-colors",
                active || open ? "bg-bg-200 text-text-100" : "text-text-300 hover:bg-bg-200",
                actions && "pr-8",
              )}
            >
              <ProjectBadge project={e.project} size={16} bare />
              <span className="flex-1 min-w-0 truncate text-left">{e.project.name}</span>
              {e.dot && <span className={cn("h-2 w-2 shrink-0 rounded-full transition-opacity", GROUP_DOT[e.dot], actions && "group-hover/project:opacity-0", open && "opacity-0")} />}
            </button>
            {actions && (
              <button
                type="button"
                aria-label={t.page.moreOptions.replace("{name}", e.project.name)}
                aria-haspopup="menu"
                aria-expanded={open}
                onMouseDown={(ev) => open && ev.stopPropagation()}
                onClick={(ev) => {
                  if (open) return setMenu(null);
                  const r = ev.currentTarget.getBoundingClientRect();
                  setMenu({ id: e.project.id, top: r.bottom + 4, left: r.right - 240 });
                }}
                className={cn(
                  "absolute right-1 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-[5px] text-text-400 transition-opacity hover:bg-bg-300 hover:text-text-100",
                  open ? "opacity-100 bg-bg-300 text-text-100" : "opacity-0 group-hover/project:opacity-100 focus-visible:opacity-100",
                )}
              >
                <Ellipsis className="h-4 w-4" />
              </button>
            )}
          </div>
        );
      })}
      {menu && menuProject && actions &&
        createPortal(
          // Fixed, over the sidebar: its scrolling list would cut an absolute menu off.
          <div ref={menuRef} className="fixed z-[80]" style={{ top: menu.top, left: Math.max(8, menu.left) }}>
            <ProjectMenuPanel
              project={menuProject}
              unread={marks.unread.includes(menuProject.coordinatorChatId)}
              middle="settings"
              submenuSide="right"
              onRun={run}
              onNotify={(notify) => {
                setMenu(null);
                void actions.onSave({ ...menuProject, notify });
              }}
            />
          </div>,
          document.body,
        )}
      {settingsProject && actions && (
        <Suspense fallback={null}>
          <ProjectSettingsDialog
            project={settingsProject}
            models={actions.models}
            defaultModel={actions.defaultModel}
            onClose={() => setSettingsId(null)}
            onSave={actions.onSave}
            onDelete={() => void askDelete(settingsProject)}
          />
        </Suspense>
      )}
      {confirmElement}
    </div>
  );
}
