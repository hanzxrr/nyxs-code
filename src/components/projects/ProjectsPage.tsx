import { useRef, useState, type ComponentType, type ReactNode } from "react";
import { ArrowDownUp, Brain, Check, ChevronRight, Cloud, CornerDownLeft, Ellipsis, Laptop, MessageCircle, Pin, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SearchBox } from "@/components/customize/ui";
import { accountKey } from "@/lib/accountScope";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { stripKeyChars } from "@/lib/macKeyGuard";
import { setUnread, useSessionMarks } from "@/lib/sessionMarks";
import { relativeTime, useMinuteClock } from "@/lib/time";
import { useConfirm } from "@/lib/useConfirm";
import { cn } from "@/lib/utils";
import { useProjectDirectory, type ProjectEntry } from "@/lib/projects/projectDirectory";
import { repliesLabel } from "@/lib/projects/threadLabels";
import { DARK_BUTTON } from "@/lib/projects/projectUi";
import { GROUP_DOT } from "@/lib/projects/threadStatus";
import { isPinned, type Project, type ProjectNotify } from "@/lib/projects/types";
import { ProjectMenuPanel } from "./ProjectMenu";
import { letterKeys, MENU_PANEL, MENU_ROW, PROJECT_KEYS, toggleArchived, useMenuDismiss, type ProjectAction } from "./projectMenuKit";
import type { NewProject } from "@/lib/projects/useProjects";
import { CloudInfoPopover } from "./CloudInfoPopover";
import { NewProjectDialog } from "./NewProjectDialog";
import { ProjectSettingsDialog } from "./ProjectSettingsDialog";
import { ProjectBadge, ProjectIcon } from "./ProjectIcon";

type Sort = "updated" | "created" | "name";
const SORTS: readonly Sort[] = ["updated", "created", "name"];
const SORT_KEY = "nyxs.projects.sort";

const loadSort = (): Sort => {
  const v = localStorage.getItem(accountKey(SORT_KEY));
  return SORTS.includes(v as Sort) ? (v as Sort) : "updated";
};

/** When the project last moved: its newest thread, or its creation. */
const lastActivity = (e: ProjectEntry) => Math.max(e.threads[0]?.updatedAt ?? 0, e.project.createdAt);

export interface ProjectsPageProps {
  loaded: boolean;
  models: { id: string; name: string; provider?: string }[];
  defaultModel: string;
  onOpen: (projectId: string) => void;
  onCreate: (input: NewProject) => Promise<unknown>;
  onSave: (project: Project) => Promise<unknown>;
  onDelete: (projectId: string) => Promise<unknown>;
}

/** The Projects page (sidebar "Proyectos"), as Claude's desktop app has it: a search, a sort,
 *  New project, and the projects as cards, pinned ones first; each card's menu pins, marks
 *  unread, renames, sets its notifications, opens its settings, archives or deletes it. Before
 *  the first project, Claude's introduction with a sample conversation. */
export function ProjectsPage({ loaded, models, defaultModel, onOpen, onCreate, onSave, onDelete }: ProjectsPageProps) {
  const t = useTranslations().projects;
  const tp = t.page;
  const tm = useTranslations().modals;
  const entries = useProjectDirectory();
  const marks = useSessionMarks();
  const now = useMinuteClock();
  const locale = getLanguage();
  const [creating, setCreating] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSortState] = useState<Sort>(loadSort);
  const [sortOpen, setSortOpen] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [confirm, confirmElement] = useConfirm();
  const empty = loaded && entries.length === 0;

  const setSort = (s: Sort) => {
    setSortState(s);
    setSortOpen(false);
    localStorage.setItem(accountKey(SORT_KEY), s);
  };
  const ordered = [...entries].sort((a, b) =>
    sort === "name" ? a.project.name.localeCompare(b.project.name, locale) : sort === "created" ? b.project.createdAt - a.project.createdAt : lastActivity(b) - lastActivity(a),
  );
  const q = query.trim().toLowerCase();
  const matches = q ? ordered.filter((e) => e.project.name.toLowerCase().includes(q)) : null;
  const pinned = ordered.filter((e) => isPinned(e.project) && !e.project.archivedAt);
  // The rest, archived ones last.
  const others = [...ordered.filter((e) => !isPinned(e.project) && !e.project.archivedAt), ...ordered.filter((e) => e.project.archivedAt)];
  const settingsProject = settingsId ? entries.find((e) => e.project.id === settingsId)?.project : undefined;

  const askDelete = async (project: Project) => {
    const ok = await confirm({
      title: t.deleteTitle.replace("{name}", project.name),
      message: t.deleteBody,
      confirmLabel: t.deleteProject,
      cancelLabel: tm.cancel,
      danger: true,
    });
    if (!ok) return;
    setSettingsId(null);
    // The cloud refused to delete: nothing was deleted, and the user is told why.
    await onDelete(project.id).catch((e) =>
      confirm({ title: t.cloudDeleteFailedTitle, message: t.cloudDeleteFailed.replace("{error}", e instanceof Error ? e.message : String(e)), confirmLabel: t.ok }),
    );
  };

  const run = (project: Project, a: ProjectAction) => {
    setMenu(null);
    if (a === "pin") void onSave({ ...project, pinned: !isPinned(project) });
    else if (a === "unread") setUnread(project.coordinatorChatId, !marks.unread.includes(project.coordinatorChatId));
    else if (a === "rename") setRenaming({ id: project.id, name: project.name });
    else if (a === "settings") setSettingsId(project.id);
    else if (a === "archive") void onSave(toggleArchived(project)); else void askDelete(project);
  };

  const commitRename = () => {
    const name = renaming ? stripKeyChars(renaming.name).trim() : "";
    const project = renaming && entries.find((e) => e.project.id === renaming.id)?.project;
    if (project && name && name !== project.name) void onSave({ ...project, name });
    setRenaming(null);
  };

  const card = (e: ProjectEntry) => {
    const p = e.project;
    const open = menu === p.id;
    const unread = marks.unread.includes(p.coordinatorChatId);
    const when = relativeTime(sort === "created" ? p.createdAt : lastActivity(e), locale, now);
    return (
      // Raised while its menu is open: the menu sits in the actions' transformed box, and the
      // cards after it in the grid would paint over it.
      <li key={p.id} className={cn("group relative", open && "z-20")}>
        {renaming?.id === p.id ? (
          <div className="flex items-center gap-3 rounded-[8px] bg-bg-200 px-3.5 py-3">
            <CardIcon project={p} />
            <input
              autoFocus
              value={renaming.name}
              onChange={(ev) => setRenaming({ id: p.id, name: ev.target.value })}
              onKeyDown={(ev) => {
                if (ev.key === "Enter") commitRename();
                if (ev.key === "Escape") setRenaming(null);
              }}
              onBlur={commitRename}
              aria-label={tp.rename}
              maxLength={80}
              className="min-w-0 flex-1 rounded-[6px] border border-accent bg-bg-0 px-2 py-1 text-[14px] text-text-100 outline-none"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onOpen(p.id)}
            className={cn("w-full flex items-center gap-3 rounded-[8px] px-3.5 py-3 pr-20 text-left transition-colors", open ? "bg-bg-200" : "bg-bg-200/60 hover:bg-bg-200")}
          >
            <CardIcon project={p} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className={cn("truncate text-[14px] text-text-100", unread && "font-medium")}>{p.name}</span>
                {e.dot && <span className={cn("h-2 w-2 shrink-0 rounded-full", GROUP_DOT[e.dot])} />}
              </span>
              <span className="mt-0.5 block truncate text-[12px] text-text-400">
                {when}
                {p.archivedAt ? ` · ${tp.archived}` : ""}
              </span>
            </span>
          </button>
        )}
        {renaming?.id !== p.id && (
          <CardActions
            project={p}
            open={open}
            unread={unread}
            onToggle={() => setMenu(open ? null : p.id)}
            onClose={() => setMenu(null)}
            onRun={(a) => run(p, a)}
            onNotify={(notify) => {
              setMenu(null);
              void onSave({ ...p, notify });
            }}
          />
        )}
      </li>
    );
  };

  const grid = (list: ProjectEntry[]) => <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">{list.map(card)}</ul>;
  const sectionTitle = (label: string) => <h2 className="mt-7 mb-2 text-[13px] text-text-400">{label}</h2>;

  return (
    <div className="flex-1 flex flex-col overflow-y-auto custom-scrollbar bg-bg-100">
      <div className={cn("w-full max-w-[960px] mx-auto px-8 pt-14 pb-16", empty && "flex-1 flex flex-col")}>
        <div className="flex items-center gap-1 mb-2">
          <h1 className="text-[28px] font-serif text-text-100">{t.navLabel}</h1>
          {entries.length > 0 && (
            <div className="ml-auto flex items-center gap-1">
              {searchOpen ? (
                <SearchBox value={query} onChange={setQuery} placeholder={tp.search} autoFocus className="w-56 mr-1" />
              ) : (
                <button
                  type="button"
                  aria-label={tp.searchLabel}
                  onClick={() => setSearchOpen(true)}
                  className="w-8 h-8 rounded-[6px] flex items-center justify-center text-text-200 hover:bg-bg-200 hover:text-text-100"
                >
                  <Search className="w-4 h-4" />
                </button>
              )}
              <SortMenu value={sort} open={sortOpen} onToggle={() => setSortOpen((o) => !o)} onClose={() => setSortOpen(false)} onPick={setSort} />
              <Button className={cn("ml-1 h-8 px-3 rounded-[8px] text-[14px]", DARK_BUTTON)} onClick={() => setCreating(true)}>
                {t.newProject}
              </Button>
            </div>
          )}
        </div>

        {empty && <EmptyProjects onNew={() => setCreating(true)} />}

        {matches ? (
          matches.length ? <div className="mt-7">{grid(matches)}</div> : <p className="py-12 text-center text-[13px] text-text-400">{tp.noMatches}</p>
        ) : (
          <>
            {pinned.length > 0 && (
              <>
                {sectionTitle(tp.pinnedSection)}
                {grid(pinned)}
              </>
            )}
            {others.length > 0 && (
              <>
                {pinned.length > 0 ? sectionTitle(tp.recentSection) : <div className="mt-7" />}
                {grid(others)}
              </>
            )}
          </>
        )}
      </div>
      {creating && <NewProjectDialog onClose={() => setCreating(false)} onCreate={onCreate} />}
      {settingsProject && (
        <ProjectSettingsDialog
          project={settingsProject}
          models={models}
          defaultModel={defaultModel}
          onClose={() => setSettingsId(null)}
          onSave={onSave}
          onDelete={() => void askDelete(settingsProject)}
        />
      )}
      {confirmElement}
    </div>
  );
}

const CardIcon = ({ project }: { project: Project }) => <ProjectBadge project={project} size={32} />;

function SortMenu({ value, open, onToggle, onClose, onPick }: { value: Sort; open: boolean; onToggle: () => void; onClose: () => void; onPick: (s: Sort) => void }) {
  const tp = useTranslations().projects.page;
  const ref = useRef<HTMLDivElement>(null);
  useMenuDismiss(open, ref, onClose);
  const label: Record<Sort, string> = { updated: tp.sortUpdated, created: tp.sortCreated, name: tp.sortName };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={tp.sortLabel}
        aria-expanded={open}
        onClick={onToggle}
        className={cn("w-8 h-8 rounded-[6px] flex items-center justify-center text-text-200 hover:bg-bg-200 hover:text-text-100", open && "bg-bg-200")}
      >
        <ArrowDownUp className="w-4 h-4" />
      </button>
      {open && (
        <div data-mod-menu role="menu" className={cn("absolute right-0 top-full mt-1.5 min-w-[210px]", MENU_PANEL)}>
          <p className="px-2.5 pt-1 pb-1 text-[12px] text-text-400">{tp.sortBy}</p>
          {SORTS.map((s) => (
            <button
              key={s}
              type="button"
              role="menuitemradio"
              aria-checked={s === value}
              onClick={() => onPick(s)}
              className={MENU_ROW}
            >
              <span>{label[s]}</span>
              {s === value && <Check className="w-4 h-4 text-accent" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A card's hover buttons: its options menu and the pin. Both stay while the menu is open. */
function CardActions({
  project,
  open,
  unread,
  onToggle,
  onClose,
  onRun,
  onNotify,
}: {
  project: Project;
  open: boolean;
  unread: boolean;
  onToggle: () => void;
  onClose: () => void;
  onRun: (a: ProjectAction) => void;
  onNotify: (n: ProjectNotify) => void;
}) {
  const tp = useTranslations().projects.page;
  const ref = useRef<HTMLDivElement>(null);
  const pinned = isPinned(project);
  // While the menu is open, its letters run its actions.
  useMenuDismiss(open, ref, onClose, letterKeys(PROJECT_KEYS, onRun));
  const hoverButton = cn(
    "w-7 h-7 rounded-[6px] flex items-center justify-center text-text-300 hover:bg-bg-300 hover:text-text-100 transition-opacity",
    open ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
  );
  return (
    <div ref={ref} className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
      <button type="button" aria-label={tp.moreOptions.replace("{name}", project.name)} aria-expanded={open} onClick={onToggle} className={cn(hoverButton, open && "bg-bg-300")}>
        <Ellipsis className="w-4 h-4" />
      </button>
      <button type="button" aria-label={pinned ? tp.unpinProject : tp.pinProject} aria-pressed={pinned} onClick={() => onRun("pin")} className={hoverButton}>
        <Pin className="w-4 h-4" fill={pinned ? "currentColor" : "none"} />
      </button>
      {open && <ProjectMenuPanel project={project} unread={unread} middle="settings" className="absolute right-0 top-full mt-1.5" onRun={onRun} onNotify={onNotify} />}
    </div>
  );
}

function Feature({ icon: Icon, children }: { icon: ComponentType<{ className?: string; strokeWidth?: number }>; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-[13px] leading-5 text-text-100">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-text-400" strokeWidth={1.75} />
      <span>{children}</span>
    </li>
  );
}

/** Before the first project: what a project is, and a sample of one, as Claude shows it. */
function EmptyProjects({ onNew }: { onNew: () => void }) {
  const t = useTranslations().projects;
  const [cloudBefore, cloudAfter = ""] = t.featCloud.split("{link}");
  return (
    <div className="flex-1 flex items-center">
      <div className="flex w-full items-center justify-between gap-10">
        <div className="max-w-[480px]">
          <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-bg-200 text-text-300">
            <ProjectIcon className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <h2 className="mt-4 text-[20px] font-medium text-text-100">{t.emptyTitle}</h2>
          <p className="mt-2 max-w-[380px] text-[13px] leading-relaxed text-text-300">{t.emptyBody}</p>
          <ul className="mt-6 flex flex-col gap-[18px]">
            <Feature icon={MessageCircle}>{t.featConversation}</Feature>
            <Feature icon={Brain}>{t.featMemory}</Feature>
            <Feature icon={Cloud}>
              {cloudBefore}
              <CloudInfoPopover>{t.featCloudLink}</CloudInfoPopover>
              {cloudAfter}
            </Feature>
            <Feature icon={Laptop}>{t.featLocal}</Feature>
          </ul>
          <Button className={cn("mt-8 h-9 px-3.5 rounded-[8px]", DARK_BUTTON)} onClick={onNew}>
            <Plus className="h-4 w-4" />
            {t.newProject}
          </Button>
        </div>
        <SampleConversation />
      </div>
    </div>
  );
}

/** The illustration: a project conversation where a task becomes a thread. */
function SampleConversation() {
  const t = useTranslations().projects;
  const bubble = "ml-auto max-w-[85%] rounded-[8px] bg-bg-100 px-3 py-2 text-[13px] leading-snug text-text-100 shadow-sm";
  return (
    <div
      aria-hidden
      // Claude's barely pink wash; a warm dark one in the dark theme.
      className="hidden lg:flex w-[320px] h-[480px] shrink-0 flex-col justify-center gap-4 rounded-[8px] p-7 bg-[linear-gradient(180deg,#fbf4f2,#fdf9f8)] dark:bg-[linear-gradient(180deg,#2f2927,#292624)]"
    >
      <p className={bubble}>{t.demoUser1}</p>
      <p className="text-[13px] leading-snug text-text-100">{t.demoReply1}</p>
      <div>
        <p className={bubble}>{t.demoUser2}</p>
        <p className="mt-1.5 flex items-center justify-end gap-1 text-[12px] text-text-400">
          <CornerDownLeft className="h-3 w-3" />
          {repliesLabel(t, 4)}
        </p>
      </div>
      <p className="text-[13px] leading-snug text-text-100">{t.demoReply2}</p>
      <div className="flex items-center gap-2.5 rounded-[8px] border border-bg-300 bg-bg-100 px-3 py-2.5">
        <span className="h-2 w-2 shrink-0 rounded-full bg-text-500" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-text-100">{t.demoThreadTitle}</span>
          <span className="block truncate text-[12px] text-text-400">{t.statusOpen}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-text-400" />
      </div>
    </div>
  );
}
