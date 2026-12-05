import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Camera, Check, ChevronDown, ChevronRight, CircleCheck, Clock, Ellipsis, GitBranch, Globe, Hand, ListFilter, Maximize2, MessageCircleMore, Minimize2, PanelRight, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FeedbackModal } from "@/components/FeedbackModal";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useNow } from "@/lib/useNow";
import { stripKeyChars } from "@/lib/macKeyGuard";
import { setPinned, setUnread, useSessionMarks } from "@/lib/sessionMarks";
import { ThreadAvatar } from "@/components/mascot/Mascot";
import { mascotOf } from "@/lib/projects/threadMascot";
import { threadAge } from "@/lib/projects/threadLabels";
import { openSession } from "@/lib/sessionDirectory";
import { loadRoutines, type ScheduledTask } from "@/lib/scheduledTasks";
import type { ProjectEntry, ThreadEntry } from "@/lib/projects/projectDirectory";
import { projectFolder } from "@/lib/projects/projectStore";
import type { ProjectSettingsSection } from "@/lib/projects/settingsSections";
import { GROUP_DOT } from "@/lib/projects/threadStatus";
import {
  DEFAULT_THREAD_PREFS,
  isDefaultThreadPrefs,
  loadCollapsed,
  loadPanelViews,
  loadThreadPrefs,
  loadWide,
  loadPanelWidth,
  savePanelWidth,
  clampPanelWidth,
  panelMaxWidth,
  PANEL_DEFAULT_WIDTH,
  reminderDate,
  saveCollapsed,
  savePanelViews,
  saveThreadPrefs,
  saveWide,
  threadSections,
  type PanelView,
  type ThreadAction,
  type ThreadGroupBy,
  type ThreadPanelPrefs,
  type ThreadSectionKey,
  type ThreadSortBy,
} from "@/lib/projects/threadPanel";
import type { Project, ThreadSettings, ThreadStatus } from "@/lib/projects/types";
import { MENU_ITEM, MENU_PANEL, MENU_ROW, MENU_SEPARATOR, useMenuDismiss } from "./projectMenuKit";
import { ProjectContextTab } from "./ProjectContextTab";
import { ThreadMenu, type MenuAnchor } from "./ThreadMenu";

type Tab = "threads" | "context" | PanelView;

/** A thread row's time and its options button share one spot, so they show under one condition:
 *  the button while the pointer is on the row or the keyboard is on it, the time otherwise.
 *  `:focus-visible`, not `focus-within`: closing a dialog gives the focus back to the button, and
 *  a mouse user would be left with both on top of each other. */
const ROW_TIME = "group-hover:invisible group-has-[.row-action:focus-visible]:invisible";
const ROW_ACTIONS = "opacity-0 group-hover:opacity-100 group-has-[.row-action:focus-visible]:opacity-100";
const HEADER_ICON = "flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-text-400 transition-colors hover:bg-bg-200 hover:text-text-100";

/** The project's panel, right of its conversation, as Claude's: Threads and Context tabs (and
 *  Scheduled tasks when added with "+"), the threads' search and filter, and buttons to widen or
 *  hide it. */
export function ProjectOverview({
  entry,
  activeId,
  onOpenScheduled,
  onDeleteThread,
  onThreadSettings,
  onSaveThread,
  onSetThreadStatus,
  onSaveProject,
  onOpenSettings,
  onHide,
  openThread,
}: {
  entry: ProjectEntry;
  activeId: string | null;
  /** A thread opened from the panel, as Claude opens them: its conversation takes the panel's
   *  place, under "Threads › its title", and Threads goes back to the list. */
  openThread?: { id: string; pane: ReactNode; onClose: () => void };
  onOpenScheduled: () => void;
  onDeleteThread: (id: string) => void;
  onThreadSettings: (id: string) => void;
  onSaveThread: (threadId: string, next: { title: string; settings?: ThreadSettings }) => Promise<unknown>;
  onSetThreadStatus: (threadId: string, status: ThreadStatus) => Promise<unknown>;
  onSaveProject: (project: Project) => Promise<unknown>;
  onOpenSettings: (section: ProjectSettingsSection) => void;
  onHide: () => void;
}) {
  const t = useTranslations().projects;
  const tp = t.panel;
  const tm = useTranslations().modals;
  const projectId = entry.project.id;
  const [tab, setTab] = useState<Tab>("threads");
  const [views, setViews] = useState(() => loadPanelViews(projectId));
  const [viewsOf, setViewsOf] = useState(projectId);
  // The frame stays mounted from one project to another: each has its own added tabs.
  if (viewsOf !== projectId) {
    setViewsOf(projectId);
    setViews(loadPanelViews(projectId));
    setTab("threads");
  }
  const [wide, setWide] = useState(loadWide);
  const [width, setWidth] = useState(loadPanelWidth);
  const [dragging, setDragging] = useState(false);
  const [prefs, setPrefs] = useState(loadThreadPrefs);
  /** Its left edge drags its width (expanded, a drag sets the width and leaves "expanded"). */
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = wide ? panelMaxWidth() : width;
    let latest = startW;
    setDragging(true);
    const move = (ev: MouseEvent) => {
      latest = clampPanelWidth(startW + startX - ev.clientX);
      setWidth(latest);
      if (wide) {
        setWide(false);
        saveWide(false);
      }
    };
    const up = () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      setDragging(false);
      savePanelWidth(latest);
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  };
  const resetWidth = () => {
    setWidth(PANEL_DEFAULT_WIDTH);
    savePanelWidth(PANEL_DEFAULT_WIDTH);
    setWide(false);
    saveWide(false);
  };
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [viewMenu, setViewMenu] = useState<MenuAnchor | null>(null);
  const addRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  useMenuDismiss(addOpen, addRef, () => setAddOpen(false));
  useMenuDismiss(!!viewMenu, viewRef, () => setViewMenu(null));

  const changePrefs = (next: ThreadPanelPrefs) => {
    setPrefs(next);
    saveThreadPrefs(next);
  };
  const changeViews = (next: PanelView[]) => {
    setViews(next);
    savePanelViews(projectId, next);
  };
  const addScheduled = () => {
    setAddOpen(false);
    if (!views.includes("scheduled")) changeViews([...views, "scheduled"]);
    setTab("scheduled");
  };
  const removeScheduled = () => {
    setViewMenu(null);
    changeViews(views.filter((v) => v !== "scheduled"));
    if (tab === "scheduled") setTab("threads");
  };
  const closeSearch = () => {
    setSearching(false);
    setQuery("");
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "threads", label: t.tabThreads },
    { id: "context", label: tp.tabContext },
    ...(views.includes("scheduled") ? [{ id: "scheduled" as const, label: t.tabScheduled }] : []),
  ];

  return (
    <aside className="relative shrink-0 flex flex-col min-h-0 border-l border-bg-300 bg-bg-0" style={{ width: wide ? panelMaxWidth() : width }}>
      <div
        aria-hidden
        data-panel-resize
        onMouseDown={startResize}
        onDoubleClick={resetWidth}
        className="group absolute -left-[3px] top-0 z-20 flex h-full w-1.5 cursor-col-resize items-center justify-center"
      >
        <span className={cn("h-10 w-0.5 rounded-full bg-accent/60 opacity-0 transition-opacity group-hover:opacity-100", dragging && "opacity-100")} />
      </div>
      {/* Over the chat while dragging: it would take the pointer's moves (and select text). */}
      {dragging && <div data-drag-shield className="fixed inset-0 z-[60] cursor-col-resize" />}
      <div className="flex h-11 shrink-0 items-center gap-0.5 border-b border-bg-300 px-2">
        {openThread ? (
          <OpenThreadHeader
            entry={entry}
            threadId={openThread.id}
            onBack={openThread.onClose}
            onDelete={onDeleteThread}
            onSettings={onThreadSettings}
            onSave={onSaveThread}
            onSetStatus={onSetThreadStatus}
          />
        ) : searching && tab === "threads" ? (
          <div className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-[6px] border border-accent bg-bg-0 px-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-text-400" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") closeSearch();
              }}
              onBlur={() => {
                if (!query.trim()) closeSearch();
              }}
              placeholder={tp.searchPlaceholder}
              aria-label={tp.searchThreads}
              className="min-w-0 flex-1 bg-transparent text-[13px] text-text-100 placeholder:text-text-400 outline-none"
            />
            <button type="button" aria-label={tm.close} onMouseDown={(e) => e.preventDefault()} onClick={closeSearch} className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-text-400 hover:text-text-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <>
            <div role="tablist" aria-label={entry.project.name} className="flex min-w-0 items-center gap-0.5">
              {tabs.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === x.id}
                  aria-haspopup={x.id === "scheduled" ? "menu" : undefined}
                  onMouseDown={(e) => x.id === "scheduled" && viewMenu && e.stopPropagation()}
                  onClick={(e) => {
                    // Like Claude's added views: the tab on screen opens its own menu.
                    if (x.id === "scheduled" && tab === "scheduled") {
                      const r = e.currentTarget.getBoundingClientRect();
                      setViewMenu(viewMenu ? null : { x: r.left, y: r.bottom + 4 });
                    } else setTab(x.id);
                  }}
                  onContextMenu={(e) => {
                    if (x.id !== "scheduled") return;
                    e.preventDefault();
                    setViewMenu({ x: e.clientX, y: e.clientY });
                  }}
                  className={cn(
                    "flex h-7 min-w-0 items-center gap-1 rounded-[6px] px-2.5 text-[13px] transition-colors",
                    tab === x.id ? "bg-bg-200 text-text-100" : "text-text-400 hover:bg-bg-200/60 hover:text-text-100",
                  )}
                >
                  <span className="truncate">{x.label}</span>
                  {x.id === "scheduled" && tab === "scheduled" && <ChevronDown className="h-3 w-3 shrink-0 text-text-400" />}
                </button>
              ))}
            </div>
            <div ref={addRef} className="relative shrink-0">
              <button
                type="button"
                aria-label={tp.addView}
                aria-haspopup="menu"
                aria-expanded={addOpen}
                onClick={() => setAddOpen((o) => !o)}
                className={cn(HEADER_ICON, addOpen && "bg-bg-200 text-text-100")}
              >
                <Plus className="h-4 w-4" />
              </button>
              {addOpen && (
                <div data-mod-menu role="menu" className={cn("absolute left-0 top-full mt-1 min-w-[200px]", MENU_PANEL)}>
                  <button type="button" role="menuitem" onClick={addScheduled} className={MENU_ROW}>
                    <span className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-text-400" />
                      {tp.viewScheduled}
                    </span>
                    {views.includes("scheduled") && <Check className="h-4 w-4 text-accent" />}
                  </button>
                </div>
              )}
            </div>
          </>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {!openThread && tab === "threads" && !searching && (
            <button type="button" aria-label={tp.searchThreads} onClick={() => setSearching(true)} className={HEADER_ICON}>
              <Search className="h-4 w-4" />
            </button>
          )}
          {!openThread && tab === "threads" && <ThreadsFilterMenu prefs={prefs} onChange={changePrefs} />}
          <button
            type="button"
            aria-label={wide ? tp.collapse : tp.expand}
            onClick={() => {
              setWide(!wide);
              saveWide(!wide);
            }}
            className={HEADER_ICON}
          >
            {wide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <button type="button" aria-label={t.header.hidePanel} onClick={onHide} className={HEADER_ICON}>
            <PanelRight className="h-4 w-4" />
          </button>
        </div>
      </div>
      {viewMenu && (
        <div ref={viewRef} data-mod-menu role="menu" className={cn("fixed min-w-[180px]", MENU_PANEL, "z-[200]")} style={{ left: viewMenu.x, top: viewMenu.y }}>
          <button type="button" role="menuitem" onClick={removeScheduled} className={MENU_ROW}>{tp.removeView}</button>
        </div>
      )}
      {openThread ? (
        <div className="flex-1 min-h-0 flex flex-col">{openThread.pane}</div>
      ) : (
      <div className="flex-1 min-h-0 flex flex-col overflow-y-auto custom-scrollbar">
        {tab === "threads" && (
          <ThreadsTab
            entry={entry}
            activeId={activeId}
            prefs={prefs}
            query={query}
            onDelete={onDeleteThread}
            onSettings={onThreadSettings}
            onSave={onSaveThread}
            onSetStatus={onSetThreadStatus}
          />
        )}
        {tab === "context" && <ProjectContextTab entry={entry} onOpenSettings={onOpenSettings} onSaveProject={onSaveProject} />}
        {tab === "scheduled" && <ScheduledTab folder={projectFolder(entry.project)} onOpenScheduled={onOpenScheduled} />}
      </div>
      )}
    </aside>
  );
}

/** Group by, sort by and what rows show, as Claude's panel filter; a dot on its button while any
 *  differs from the defaults. */
function ThreadsFilterMenu({ prefs, onChange }: { prefs: ThreadPanelPrefs; onChange: (p: ThreadPanelPrefs) => void }) {
  const tp = useTranslations().projects.panel;
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<"groupBy" | "sortBy" | "show" | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    setSub(null);
  };
  useMenuDismiss(open, ref, close);
  const groupLabel: Record<ThreadGroupBy, string> = { none: tp.groupNone, status: tp.groupStatus, date: tp.groupDate };
  const sortLabel: Record<ThreadSortBy, string> = { activity: tp.sortActivity, name: tp.sortName, created: tp.sortCreated };
  const active = !isDefaultThreadPrefs(prefs);

  const subRow = (id: "groupBy" | "sortBy" | "show", label: string, value?: string, changed?: boolean) => (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={sub === id}
      onClick={() => setSub(sub === id ? null : id)}
      onMouseEnter={() => setSub(id)}
      className={cn(MENU_ROW, sub === id && "bg-bg-200 text-text-100")}
    >
      <span>{label}</span>
      <span className="flex min-w-0 items-center gap-1 text-[12px]">
        {value && <span className={cn("truncate", changed ? "text-accent" : "text-text-400")}>{value}</span>}
        {!value && changed && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-400" />
      </span>
    </button>
  );
  const radio = (label: string, checked: boolean, pick: () => void) => (
    <button key={label} type="button" role="menuitemradio" aria-checked={checked} onClick={pick} className={MENU_ROW}>
      <span>{label}</span>
      {checked && <Check className="h-4 w-4 shrink-0 text-accent" />}
    </button>
  );
  const submenu = (label: string, children: ReactNode) => (
    <div data-mod-menu role="menu" aria-label={label} className={cn("absolute right-full top-0 mr-1.5 min-w-[190px]", MENU_PANEL)}>
      {children}
    </div>
  );

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-label={tp.filter}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className={cn(HEADER_ICON, "relative", open && "bg-bg-200 text-text-100")}
      >
        <ListFilter className="h-4 w-4" />
        {active && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent" />}
      </button>
      {open && (
        <div data-mod-menu role="menu" aria-label={tp.filter} className={cn("absolute right-0 top-full mt-1 w-[250px]", MENU_PANEL)}>
          <div className="relative">
            {subRow("groupBy", tp.groupBy, groupLabel[prefs.groupBy], prefs.groupBy !== DEFAULT_THREAD_PREFS.groupBy)}
            {sub === "groupBy" &&
              submenu(tp.groupBy, (["none", "status", "date"] as const).map((g) => radio(groupLabel[g], prefs.groupBy === g, () => { onChange({ ...prefs, groupBy: g }); close(); })))}
          </div>
          <div className="relative">
            {subRow("sortBy", tp.sortBy, sortLabel[prefs.sortBy], prefs.sortBy !== DEFAULT_THREAD_PREFS.sortBy)}
            {sub === "sortBy" &&
              submenu(tp.sortBy, (["activity", "name", "created"] as const).map((s) => radio(sortLabel[s], prefs.sortBy === s, () => { onChange({ ...prefs, sortBy: s }); close(); })))}
          </div>
          <div className="relative">
            {subRow("show", tp.show, undefined, prefs.mascots !== DEFAULT_THREAD_PREFS.mascots)}
            {sub === "show" &&
              submenu(
                tp.show,
                <button type="button" role="menuitemcheckbox" aria-checked={prefs.mascots} onClick={() => onChange({ ...prefs, mascots: !prefs.mascots })} className={MENU_ROW}>
                  <span>{tp.showMascots}</span>
                  {prefs.mascots && <Check className="h-4 w-4 shrink-0 text-accent" />}
                </button>,
              )}
          </div>
          <div className={MENU_SEPARATOR} />
          <button
            type="button"
            role="menuitem"
            disabled={!active}
            onMouseEnter={() => setSub(null)}
            onClick={() => {
              onChange(DEFAULT_THREAD_PREFS);
              close();
            }}
            className={cn(MENU_ITEM, "text-text-200 enabled:hover:bg-bg-200 enabled:hover:text-text-100 disabled:text-text-500")}
          >
            {tp.resetDefaults}
          </button>
        </div>
      )}
    </div>
  );
}

function ThreadsTab({
  entry,
  activeId,
  prefs,
  query,
  onDelete,
  onSettings,
  onSave,
  onSetStatus,
}: {
  entry: ProjectEntry;
  activeId: string | null;
  prefs: ThreadPanelPrefs;
  query: string;
  onDelete: (id: string) => void;
  onSettings: (id: string) => void;
  onSave: (threadId: string, next: { title: string; settings?: ThreadSettings }) => Promise<unknown>;
  onSetStatus: (threadId: string, status: ThreadStatus) => Promise<unknown>;
}) {
  const t = useTranslations().projects;
  const tp = t.panel;
  const now = useNow();
  const marks = useSessionMarks();
  const [collapsed, setCollapsed] = useState(loadCollapsed);
  const [menu, setMenu] = useState<{ id: string; anchor: MenuAnchor } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const label: Record<ThreadSectionKey, string> = {
    pinned: tp.pinnedGroup,
    all: "",
    waiting: t.groupWaiting,
    working: t.groupWorking,
    review: t.groupReview,
    resolved: t.groupResolved,
    failed: t.groupFailed,
    today: tp.today,
    yesterday: tp.yesterday,
    thisWeek: tp.thisWeek,
    thisMonth: tp.thisMonth,
    older: tp.older,
  };

  if (!entry.threads.length) return <NoThreads text={t.noThreads} />;
  const sections = threadSections(entry.threads, { prefs, pinned: marks.pinned, query, now, locale: getLanguage() });
  if (!sections.length) return <p className="px-4 py-4 text-[13px] text-text-400">{tp.noMatches}</p>;

  const toggle = (key: string) => {
    const next = collapsed.includes(key) ? collapsed.filter((k) => k !== key) : [...collapsed, key];
    setCollapsed(next);
    saveCollapsed(next);
  };
  const menuThread = menu ? entry.threads.find((x) => x.id === menu.id) : undefined;
  const run = (thread: ThreadEntry, a: ThreadAction) => {
    setMenu(null);
    if (a === "unread") setUnread(thread.id, !marks.unread.includes(thread.id));
    else if (a === "rename") setRenaming(thread.id);
    else if (a === "pin") setPinned(thread.id, !marks.pinned.includes(thread.id));
    // Reopened, it goes back to review: `idle` would keep it under Resolved.
    else if (a === "resolve") void onSetStatus(thread.id, thread.group === "resolved" ? "review" : "resolved").catch(() => {});
    else if (a === "settings") onSettings(thread.id);
    else if (a === "feedback") setFeedbackOpen(true);
    else if (a === "delete") onDelete(thread.id);
  };
  const remind = (thread: ThreadEntry, at: number | null) => {
    setMenu(null);
    const { remindAt: _old, ...rest } = thread.settings ?? {};
    const settings = at === null ? rest : { ...rest, remindAt: at };
    void onSave(thread.id, { title: thread.title, settings: Object.keys(settings).length ? settings : undefined }).catch(() => {});
  };
  const rename = (thread: ThreadEntry, title: string | null) => {
    setRenaming(null);
    const next = title === null ? "" : stripKeyChars(title).trim();
    if (next && next !== thread.title) void onSave(thread.id, { title: next, settings: thread.settings }).catch(() => {});
  };

  return (
    <div className="px-2 pb-3">
      {sections.map((s) => {
        const folded = collapsed.includes(s.key);
        return (
          <section key={s.key} aria-label={label[s.key] || undefined}>
            {s.key !== "all" && (
              <h3 className="px-1 pt-3 pb-1">
                <button
                  type="button"
                  aria-expanded={!folded}
                  onClick={() => toggle(s.key)}
                  className="flex items-center gap-1 rounded-[6px] px-1 text-[12px] font-medium text-text-400 transition-colors hover:text-text-200"
                >
                  <span>{label[s.key]} · {s.threads.length}</span>
                  <ChevronDown className={cn("h-3 w-3 transition-transform", folded && "-rotate-90")} />
                </button>
              </h3>
            )}
            {!folded &&
              s.threads.map((x) => (
                <ThreadRow
                  key={x.id}
                  thread={x}
                  active={x.id === activeId}
                  unread={marks.unread.includes(x.id)}
                  mascots={prefs.mascots}
                  now={now}
                  menuOpen={menu?.id === x.id}
                  renaming={renaming === x.id}
                  onMenu={(anchor) => setMenu(menu?.id === x.id && anchor.alignRight ? null : { id: x.id, anchor })}
                  onRename={(title) => rename(x, title)}
                />
              ))}
          </section>
        );
      })}
      {menu && menuThread && (
        <ThreadMenu
          key={menuThread.id}
          thread={menuThread}
          anchor={menu.anchor}
          unread={marks.unread.includes(menuThread.id)}
          pinned={marks.pinned.includes(menuThread.id)}
          onRun={(a) => run(menuThread, a)}
          onRemind={(at) => remind(menuThread, at)}
          onClose={() => setMenu(null)}
        />
      )}
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </div>
  );
}

function ThreadRow({
  thread: x,
  active,
  unread,
  mascots,
  now,
  menuOpen,
  renaming,
  onMenu,
  onRename,
}: {
  thread: ThreadEntry;
  active: boolean;
  unread: boolean;
  mascots: boolean;
  now: number;
  menuOpen: boolean;
  renaming: boolean;
  onMenu: (anchor: MenuAnchor) => void;
  /** The new title, or null when renaming was cancelled. */
  onRename: (title: string | null) => void;
}) {
  const t = useTranslations().projects;
  const tp = t.panel;
  const subtitle = x.preview?.split("\n").map((l) => l.trim()).find(Boolean) ?? (x.location?.kind === "cloud" ? t.cloud : t.thisComputer);
  const remindAt = x.settings?.remindAt;
  const reminder = remindAt ? tp.reminderAt.replace("{when}", reminderDate(remindAt, getLanguage())) : "";
  const avatar = mascots ? (
    <ThreadAvatar id={x.id} mascot={mascotOf(x.id, x.settings)} size={34} dot={GROUP_DOT[x.group]} ring={active ? "border-bg-200" : "border-bg-0"} />
  ) : (
    <span className="flex w-3 shrink-0 justify-center">
      <span className={cn("h-2 w-2 rounded-full", GROUP_DOT[x.group])} />
    </span>
  );
  return (
    <div
      className={cn("group relative rounded-[6px] transition-colors", active || menuOpen ? "bg-bg-200" : "hover:bg-bg-200/70")}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {renaming ? (
        <div className="flex items-center gap-[10px] px-2 py-1.5">
          {avatar}
          <RenameInput title={x.title} label={`${tp.rename}: ${x.title}`} onDone={onRename} />
        </div>
      ) : (
        <button type="button" onClick={() => openSession(x.id)} className="flex w-full items-center gap-[10px] px-2 py-1.5 text-left">
          {avatar}
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className={cn("min-w-0 truncate text-[13px] text-text-100", unread && "font-medium")}>{x.title}</span>
              {x.settings?.focus && (
                <span className="shrink-0 rounded-[4px] border border-bg-300 bg-bg-200 px-[5px] text-[11px] leading-4 text-text-300">{x.settings.focus}</span>
              )}
              {reminder && (
                <span role="img" data-tooltip={reminder} aria-label={reminder} className="shrink-0 text-text-400">
                  <Bell className="h-3 w-3" />
                </span>
              )}
              <span className={cn("ml-auto min-w-[52px] shrink-0 text-right text-[11px] text-text-500", ROW_TIME, menuOpen && "invisible")}>
                {threadAge(t, x.updatedAt, now, getLanguage())}
              </span>
            </span>
            <span className="block truncate text-[12px] text-text-400">{subtitle}</span>
          </span>
        </button>
      )}
      {!renaming && (
        <div className={cn("absolute right-1.5 top-1.5 flex items-center", ROW_ACTIONS, menuOpen && "opacity-100")}>
          <button
            type="button"
            aria-label={tp.threadOptions.replace("{title}", x.title)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            // Its menu closes on a press outside it: this press toggles it instead.
            onMouseDown={(e) => menuOpen && e.stopPropagation()}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onMenu({ x: r.right, y: r.bottom + 4, alignRight: true });
            }}
            className={cn("row-action flex h-6 w-6 items-center justify-center rounded-[6px] text-text-400 hover:bg-bg-300 hover:text-text-100", menuOpen && "bg-bg-300 text-text-100")}
          >
            <Ellipsis className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

/** The title edited in place: Enter saves, Escape cancels, leaving it saves. */
function RenameInput({ title, label, onDone }: { title: string; label: string; onDone: (title: string | null) => void }) {
  const [value, setValue] = useState(title);
  // Enter and Escape end it before the input goes, and its blur must not end it again.
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(value);
        if (e.key === "Escape") {
          e.stopPropagation();
          finish(null);
        }
      }}
      onBlur={() => finish(value)}
      aria-label={label}
      maxLength={120}
      className="min-w-0 flex-1 rounded-[6px] border border-accent bg-bg-0 px-1.5 py-0.5 text-[13px] text-text-100 outline-none"
    />
  );
}

function ScheduledTab({ folder, onOpenScheduled }: { folder: string | null; onOpenScheduled: () => void }) {
  const t = useTranslations().projects;
  const [tasks, setTasks] = useState<ScheduledTask[] | null>(null);
  useEffect(() => {
    let alive = true;
    void loadRoutines()
      .then((d) => { if (alive) setTasks(d.tasks.filter((x) => !!folder && x.workspace === folder)); })
      .catch(() => { if (alive) setTasks([]); });
    return () => { alive = false; };
  }, [folder]);
  return (
    <div className="px-2 py-3">
      <p className="px-2 pb-2 text-[12px] text-text-400">{t.scheduledHint}</p>
      {tasks && tasks.length === 0 && <p className="px-2 py-1 text-[13px] text-text-400">{t.scheduledEmpty}</p>}
      {tasks?.map((x) => (
        <div key={x.id} className="flex items-center gap-2 px-2 py-1.5">
          <Clock className={cn("h-4 w-4 shrink-0", x.enabled ? "text-text-300" : "text-text-500")} />
          <span className={cn("min-w-0 flex-1 truncate text-[13px]", x.enabled ? "text-text-100" : "text-text-400")}>{x.name}</span>
        </div>
      ))}
      <div className="px-2 pt-2">
        <Button variant="secondary" onClick={onOpenScheduled}>{t.openScheduled}</Button>
      </div>
    </div>
  );
}

/** No threads yet, as Claude shows it: three kinds of work a thread does (answer, browse, change
 *  code), each a tile with its badge, over one line, in the middle of the panel. */
function NoThreads({ text }: { text: string }) {
  const tiles = [
    { Icon: MessageCircleMore, Badge: Check, badge: "bg-[#dcf3e1] text-[#2f9e57] dark:bg-[#1f3a28] dark:text-[#5cc77f]" },
    { Icon: Hand, Badge: Globe, badge: "bg-[#fbecc7] text-[#c58a12] dark:bg-[#3d3320] dark:text-[#e0aa3e]" },
    { Icon: GitBranch, Badge: Camera, badge: "bg-[#ebe5fb] text-[#7b5bd6] dark:bg-[#2f2848] dark:text-[#a993f0]" },
  ];
  return (
    <div className="flex flex-1 min-h-[240px] flex-col items-center justify-center px-8 text-center">
      <div aria-hidden className="mb-3 flex items-center gap-3">
        {tiles.map(({ Icon, Badge, badge }, i) => (
          <span key={i} className="relative flex h-8 w-8 items-center justify-center rounded-[8px] border border-bg-300 bg-bg-100 text-text-300 shadow-sm">
            <Icon className="h-4 w-4" strokeWidth={1.75} />
            <span className={cn("absolute -bottom-1.5 -right-1.5 flex h-[18px] w-[18px] items-center justify-center rounded-[5px]", badge)}>
              <Badge className="h-3 w-3" strokeWidth={2.25} />
            </span>
          </span>
        ))}
      </div>
      <p className="max-w-[220px] text-[13px] leading-snug text-text-400">{text}</p>
    </div>
  );
}

/** An open thread's header in the panel, as Claude's: "Threads ›" back to the list, its mascot
 *  and title (a double click renames it), then Resolve and its options menu. */
function OpenThreadHeader({
  entry,
  threadId,
  onBack,
  onDelete,
  onSettings,
  onSave,
  onSetStatus,
}: {
  entry: ProjectEntry;
  threadId: string;
  onBack: () => void;
  onDelete: (id: string) => void;
  onSettings: (id: string) => void;
  onSave: (threadId: string, next: { title: string; settings?: ThreadSettings }) => Promise<unknown>;
  onSetStatus: (threadId: string, status: ThreadStatus) => Promise<unknown>;
}) {
  const t = useTranslations().projects;
  const tp = t.panel;
  const marks = useSessionMarks();
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const thread = entry.threads.find((x) => x.id === threadId);
  const resolved = thread?.group === "resolved";
  const run = (a: ThreadAction) => {
    setMenu(null);
    if (!thread) return;
    if (a === "unread") setUnread(thread.id, !marks.unread.includes(thread.id));
    else if (a === "rename") setRenaming(true);
    else if (a === "pin") setPinned(thread.id, !marks.pinned.includes(thread.id));
    else if (a === "resolve") void onSetStatus(thread.id, resolved ? "review" : "resolved").catch(() => {});
    else if (a === "settings") onSettings(thread.id);
    else if (a === "feedback") setFeedbackOpen(true);
    else if (a === "delete") onDelete(thread.id);
  };
  const remind = (at: number | null) => {
    setMenu(null);
    if (!thread) return;
    const { remindAt: _old, ...rest } = thread.settings ?? {};
    const settings = at === null ? rest : { ...rest, remindAt: at };
    void onSave(thread.id, { title: thread.title, settings: Object.keys(settings).length ? settings : undefined }).catch(() => {});
  };
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <button type="button" onClick={onBack} className="flex shrink-0 items-center gap-1 rounded-[6px] px-1.5 py-1 text-[13px] text-text-300 hover:bg-bg-200 hover:text-text-100">
        {t.tabThreads}
        <ChevronRight className="h-3.5 w-3.5 text-text-500" />
      </button>
      {thread && <ThreadAvatar id={thread.id} mascot={mascotOf(thread.id, thread.settings)} size={20} dot={GROUP_DOT[thread.group]} ring="border-bg-0" />}
      {renaming && thread ? (
        <div className="min-w-0 flex-1">
          <RenameInput
            title={thread.title}
            label={tp.rename}
            onDone={(title) => {
              setRenaming(false);
              const next = title === null ? "" : stripKeyChars(title).trim();
              if (next && next !== thread.title) void onSave(thread.id, { title: next, settings: thread.settings }).catch(() => {});
            }}
          />
        </div>
      ) : (
        <span aria-current="page" onDoubleClick={() => setRenaming(true)} className="min-w-0 flex-1 truncate px-1 text-[13px] text-text-100">
          {thread?.title ?? ""}
        </span>
      )}
      {thread && (
        <>
          <button type="button" aria-label={resolved ? tp.reopen : tp.resolve} aria-pressed={resolved} onClick={() => run("resolve")} className={cn(HEADER_ICON, resolved && "text-accent")}>
            <CircleCheck className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={tp.threadOptions.replace("{title}", thread.title)}
            aria-expanded={!!menu}
            onClick={(e) => {
              if (menu) return setMenu(null);
              const r = e.currentTarget.getBoundingClientRect();
              setMenu({ x: r.right, y: r.bottom + 4, alignRight: true });
            }}
            className={cn(HEADER_ICON, menu && "bg-bg-200 text-text-100")}
          >
            <Ellipsis className="h-4 w-4" />
          </button>
          {menu && (
            <ThreadMenu
              thread={thread}
              anchor={menu}
              unread={marks.unread.includes(thread.id)}
              pinned={marks.pinned.includes(thread.id)}
              onRun={run}
              onRemind={remind}
              onClose={() => setMenu(null)}
            />
          )}
        </>
      )}
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </div>
  );
}
