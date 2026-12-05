import { useRef, useState } from "react";
import { ChevronRight, ExternalLink, FileText, Folder, GitFork, Plus, ScrollText, X } from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { useTranslations, localizedError } from "@/lib/i18n";
import { invoke } from "@/lib/ipc";
import { cn } from "@/lib/utils";
import { openExternalUrl } from "@/lib/openExternal";
import { pickWorkspace, workspaceName } from "@/lib/workspace";
import type { ProjectEntry } from "@/lib/projects/projectDirectory";
import { addProjectFiles, projectFilesDir, removeProjectFile, useProjectFiles } from "@/lib/projects/projectStore";
import { repoLabel } from "@/lib/projects/repoSuggestions";
import type { ProjectSettingsSection } from "@/lib/projects/settingsSections";
import type { Project, ProjectRepo } from "@/lib/projects/types";
import { MENU_PANEL, MENU_ROW, useMenuDismiss } from "./projectMenuKit";

/** The project's repositories with `folder` as its linked folder, as its settings save them:
 *  the folder first, then its repository URLs. */
function linkedRepos(project: Project, folder: string): ProjectRepo[] {
  const urls = project.repos.filter((r) => r.gitUrl).map((r) => ({ gitUrl: r.gitUrl!, ...(r.branch ? { branch: r.branch } : {}) }));
  return [{ path: folder }, ...urls];
}

const openPath = (path: string) => void invoke("agent_open_path", { path }).catch(() => {});

/** Claude's Context tab: the project's instructions (opening its settings), then everything its
 *  threads read, as one list: the linked folder, its repositories and its context files. */
export function ProjectContextTab({
  entry,
  onOpenSettings,
  onSaveProject,
}: {
  entry: ProjectEntry;
  onOpenSettings: (section: ProjectSettingsSection) => void;
  onSaveProject: (project: Project) => Promise<unknown>;
}) {
  const t = useTranslations().projects;
  const tp = t.panel;
  const project = entry.project;
  const id = project.id;
  const files = useProjectFiles(id);
  const dir = projectFilesDir(id);
  const [error, setError] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const addRef = useRef<HTMLDivElement>(null);
  useMenuDismiss(addOpen, addRef, () => setAddOpen(false));

  const upload = async (directory: boolean) => {
    setAddOpen(false);
    const picked = await open({ multiple: true, directory }).catch(() => null);
    const paths = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
    setError("");
    await addProjectFiles(id, paths).catch((e) => setError(localizedError(e)));
  };
  const link = async () => {
    setAddOpen(false);
    const folder = await pickWorkspace().catch(() => null);
    if (!folder) return;
    setError("");
    await onSaveProject({ ...project, repos: linkedRepos(project, folder) }).catch((e) => setError(localizedError(e)));
  };

  const folders = project.repos.filter((r) => r.path);
  const repos = project.repos.filter((r) => r.gitUrl);
  const empty = !folders.length && !repos.length && !files.length;
  const row = "group flex w-full items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-left hover:bg-bg-200/70";
  const name = "block truncate text-[13px] text-text-100";
  const sub = "block truncate text-[12px] text-text-400";
  const side = "w-[96px] shrink-0 truncate text-right text-[12px] text-text-400";

  return (
    <div className="px-2 py-3">
      <button type="button" onClick={() => onOpenSettings("memory")} className="flex w-full items-center gap-2.5 rounded-[8px] border border-bg-300 px-3 py-2.5 text-left transition-colors hover:bg-bg-200/60">
        <ScrollText className="h-4 w-4 shrink-0 text-text-400" />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium text-text-100">{tp.instructions}</span>
          <span className="block text-[12px] leading-snug text-text-400">{tp.instructionsHint}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-text-400" />
      </button>

      <div className="mt-4 flex items-center gap-0.5 px-2 pb-1">
        <h3 className="flex-1 text-[13px] font-medium text-text-100">{tp.allFiles}</h3>
        {dir && files.length > 0 && (
          <button type="button" aria-label={t.openFolder} onClick={() => openPath(dir)} className="flex h-6 w-6 items-center justify-center rounded-[6px] text-text-400 hover:bg-bg-200 hover:text-text-100">
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        )}
        <div ref={addRef} className="relative">
          <button
            type="button"
            aria-label={tp.addContext}
            aria-haspopup="menu"
            aria-expanded={addOpen}
            onClick={() => setAddOpen((o) => !o)}
            className={cn("flex h-6 w-6 items-center justify-center rounded-[6px] text-text-400 hover:bg-bg-200 hover:text-text-100", addOpen && "bg-bg-200 text-text-100")}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          {addOpen && (
            <div data-mod-menu role="menu" className={cn("absolute right-0 top-full mt-1 min-w-[210px]", MENU_PANEL)}>
              <button type="button" role="menuitem" onClick={() => void upload(false)} className={MENU_ROW}>{t.look.uploadFiles}</button>
              <button type="button" role="menuitem" onClick={() => void upload(true)} className={MENU_ROW}>{t.look.uploadFolder}</button>
              <button type="button" role="menuitem" onClick={() => void link()} className={MENU_ROW}>{t.linkFolder}</button>
            </div>
          )}
        </div>
      </div>

      <div>
        <div aria-hidden className="flex items-center gap-2.5 border-b border-bg-300 px-2 pb-1 text-[11px] text-text-500">
          <span className="flex-1">{tp.nameColumn}</span>
          <span className="w-[96px] text-right">{tp.editedColumn}</span>
        </div>
        {empty && <p className="px-2 py-3 text-[12px] text-text-400">{tp.noFiles}</p>}
        {folders.map((r, i) => (
          <button key={`f-${i}`} type="button" onClick={() => openPath(r.path!)} className={row}>
            <Folder className="h-4 w-4 shrink-0 text-text-400" />
            <span className="min-w-0 flex-1">
              <span className={name}>{workspaceName(r.path!)}</span>
              <span className={sub}>{i === 0 ? tp.thisComputerDefault : t.thisComputer}</span>
            </span>
            <span className={side}>{tp.linkedFolder}</span>
          </button>
        ))}
        {repos.map((r, i) => (
          <button key={`r-${i}`} type="button" onClick={() => openExternalUrl(r.gitUrl!)} className={row}>
            <GitFork className="h-4 w-4 shrink-0 text-text-400" />
            <span className="min-w-0 flex-1">
              <span className={name}>{repoLabel(r.gitUrl!)}</span>
              {r.branch && <span className={sub}>{t.branch.replace("{branch}", r.branch)}</span>}
            </span>
            <span className={side}>{tp.repository}</span>
          </button>
        ))}
        {files.map((f) => (
          <div key={f.rel} className={row}>
            <FileText className="h-4 w-4 shrink-0 text-text-400" />
            <span className="min-w-0 flex-1">
              <span className={name}>{f.rel}</span>
              <span className={sub}>{tp.contextFile}</span>
            </span>
            {/* The size and the remove button share the spot, as a thread's time and its options. */}
            <span className={cn(side, "relative")}>
              <span className="group-hover:invisible group-has-[.row-action:focus-visible]:invisible">{Math.max(1, Math.round(f.size / 1024))} KB</span>
              <button
                type="button"
                aria-label={`${t.remove}: ${f.rel}`}
                onClick={() => void removeProjectFile(id, f.rel).catch((e) => setError(localizedError(e)))}
                className="row-action absolute right-0 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-[6px] text-text-400 opacity-0 hover:bg-bg-300 hover:text-text-100 group-hover:opacity-100 focus-visible:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          </div>
        ))}
      </div>
      {error && <p role="alert" className="px-2 pt-1 text-[12px] text-red-400">{error}</p>}
    </div>
  );
}
