import { useEffect, useRef, useState } from "react";
import { Ellipsis, Plus, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { relativeTime, useMinuteClock } from "@/lib/time";
import { workspaceName } from "@/lib/workspace";
import { setUnread, useSessionMarks } from "@/lib/sessionMarks";
import { stripKeyChars } from "@/lib/macKeyGuard";
import type { SessionSummary } from "@/lib/sessionStorage";
import { PillTabs, SearchBox } from "@/components/customize/ui";
import { ConfirmDialog } from "@/components/ConfirmDialog";

type Tab = "active" | "archived";
type Action = "unread" | "rename" | "fork" | "archive" | "delete";

/** The letter that runs each action while the row's menu is open, as in Claude's desktop app. */
const KEYS: Record<Action, string> = { unread: "U", rename: "R", fork: "F", archive: "A", delete: "D" };

export interface SessionsPageProps {
  sessions: SessionSummary[];
  archived: SessionSummary[];
  onOpen: (session: SessionSummary) => void;
  onOpenArchived: (session: SessionSummary) => void;
  onNewSession: () => void;
  onRename: (id: string, title: string) => void;
  onFork: (id: string) => void;
  onArchive: (id: string) => void;
  onUnarchive: (session: SessionSummary) => void;
  onDelete: (id: string) => void;
}

/**
 * Every session, active and archived, on one page, as Claude's desktop app has it ("View all" in
 * the sidebar's organize menu): two tabs, a search, New session, and a row per session with its
 * project and when it last moved; its menu marks it unread, renames, forks, archives or deletes it.
 */
export function SessionsPage(props: SessionsPageProps) {
  const t = useTranslations().sessionsPage;
  const [tab, setTab] = useState<Tab>("active");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState<SessionSummary | null>(null);
  const marks = useSessionMarks();
  const now = useMinuteClock();
  const locale = getLanguage();

  const list = tab === "active" ? props.sessions : props.archived;
  const q = query.trim().toLowerCase();
  const shown = (q ? list.filter((s) => `${s.title} ${s.workspace ?? ""}`.toLowerCase().includes(q)) : list)
    .slice()
    .sort((a, b) => (tab === "archived" ? (b.archivedAt ?? b.modifiedAt) - (a.archivedAt ?? a.modifiedAt) : b.modifiedAt - a.modifiedAt));

  const run = (s: SessionSummary, a: Action) => {
    setMenu(null);
    if (a === "unread") setUnread(s.id, !marks.unread.includes(s.id));
    else if (a === "rename") setRenaming({ id: s.id, title: s.title });
    else if (a === "fork") props.onFork(s.id);
    else if (a === "archive" && tab === "active") props.onArchive(s.id);
    else if (a === "archive") props.onUnarchive(s);
    else setDeleting(s);
  };

  const commitRename = () => {
    const title = renaming ? stripKeyChars(renaming.title).trim() : "";
    if (renaming && title) props.onRename(renaming.id, title);
    setRenaming(null);
  };

  return (
    <div className="flex-1 overflow-y-auto custom-scrollbar">
      <div className="max-w-[960px] mx-auto px-8 pt-14 pb-16">
        <h1 className="text-[28px] font-serif text-text-100 mb-6">{t.title}</h1>

        <div className="flex items-center gap-2 mb-6">
          <PillTabs
            value={tab}
            onChange={(v) => { setTab(v); setMenu(null); }}
            items={[
              { id: "active", label: t.active },
              { id: "archived", label: t.archived },
            ]}
          />
          <div className="ml-auto flex items-center gap-1">
            {searchOpen ? (
              <SearchBox value={query} onChange={setQuery} placeholder={t.search} autoFocus className="w-56 mr-1" />
            ) : (
              <button
                type="button"
                aria-label={t.search}
                onClick={() => setSearchOpen(true)}
                className="w-8 h-8 rounded-md flex items-center justify-center text-text-200 hover:bg-bg-200 hover:text-text-100"
              >
                <Search className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={props.onNewSession}
              className="ml-1 inline-flex items-center gap-1.5 h-8 pl-3 pr-3 rounded-md bg-text-100 text-bg-0 text-[14px] font-medium hover:opacity-90"
            >
              <Plus className="w-4 h-4" />
              {t.newSession}
            </button>
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="py-12 text-center text-[13px] text-text-400">{q ? t.noMatches : tab === "active" ? t.emptyActive : t.emptyArchived}</p>
        ) : (
          <ul className="flex flex-col">
            {shown.map((s) => {
              const open = menu === s.id;
              const unread = marks.unread.includes(s.id);
              return (
                <li key={`${s.workspace ?? ""}:${s.id}`} className="group relative border-b border-bg-300/50 last:border-b-0">
                  {renaming?.id === s.id ? (
                    <input
                      autoFocus
                      value={renaming.title}
                      onChange={(e) => setRenaming({ id: s.id, title: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitRename();
                        if (e.key === "Escape") setRenaming(null);
                      }}
                      onBlur={commitRename}
                      aria-label={t.rename}
                      className="my-1.5 w-full rounded-[6px] border border-accent bg-bg-0 px-3 py-2 text-[14px] text-text-100 outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => (tab === "active" ? props.onOpen(s) : props.onOpenArchived(s))}
                      className={cn(
                        "w-full flex items-center gap-4 rounded-[8px] px-3 py-3.5 text-left transition-colors hover:bg-bg-200",
                        open && "bg-bg-200",
                      )}
                    >
                      <span className={cn("min-w-0 flex-1 truncate text-[14px]", unread ? "font-medium text-text-100" : "text-text-200")}>
                        {s.title || t.untitled}
                      </span>
                      <span className={cn("flex shrink-0 items-center gap-3 text-[12px] text-text-400 transition-opacity", open ? "opacity-0" : "group-hover:opacity-0")}>
                        {s.workspace && <span className="max-w-[220px] truncate">{workspaceName(s.workspace)}</span>}
                        <span className="tabular-nums">{relativeTime(s.modifiedAt, locale, now)}</span>
                      </span>
                    </button>
                  )}
                  {renaming?.id !== s.id && (
                    <RowMenu
                      open={open}
                      archived={tab === "archived"}
                      unread={unread}
                      onToggle={() => setMenu(open ? null : s.id)}
                      onClose={() => setMenu(null)}
                      onRun={(a) => run(s, a)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {deleting && (
        <ConfirmDialog
          title={t.deleteTitle}
          message={t.deleteMessage.replace("{title}", deleting.title || t.untitled)}
          confirmLabel={t.delete}
          cancelLabel={t.cancel}
          danger
          onConfirm={() => { props.onDelete(deleting.id); setDeleting(null); }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function RowMenu({
  open,
  archived,
  unread,
  onToggle,
  onClose,
  onRun,
}: {
  open: boolean;
  archived: boolean;
  unread: boolean;
  onToggle: () => void;
  onClose: () => void;
  onRun: (a: Action) => void;
}) {
  const t = useTranslations().sessionsPage;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    // While the menu is open, its letters run its actions.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const hit = (Object.keys(KEYS) as Action[]).find((a) => KEYS[a] === e.key.toUpperCase());
      if (hit) {
        e.preventDefault();
        onRun(hit);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, onRun]);

  const item = (a: Action, label: string, danger = false) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => onRun(a)}
      className={cn(
        "w-full flex items-center justify-between gap-6 px-2.5 py-1.5 rounded-[6px] text-left text-[13px] whitespace-nowrap transition-colors",
        danger ? "text-red-400 hover:bg-red-500/10" : "text-text-200 hover:bg-bg-200 hover:text-text-100",
      )}
    >
      <span>{label}</span>
      <span className="text-[12px] text-text-500">{KEYS[a]}</span>
    </button>
  );

  return (
    <div ref={ref} className="absolute right-2 top-1/2 -translate-y-1/2">
      <button
        type="button"
        aria-label={t.options}
        aria-expanded={open}
        onClick={onToggle}
        className={cn(
          "w-7 h-7 rounded-[6px] flex items-center justify-center text-text-300 hover:bg-bg-300 hover:text-text-100 transition-opacity",
          open ? "opacity-100 bg-bg-300" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        )}
      >
        <Ellipsis className="w-4 h-4" />
      </button>
      {open && (
        <div
          data-mod-menu
          role="menu"
          className="absolute right-0 top-full z-30 mt-1.5 min-w-[220px] rounded-[8px] border border-bg-300 bg-bg-100 p-1.5 shadow-xl"
        >
          {item("unread", unread ? t.markRead : t.markUnread)}
          {item("rename", t.rename)}
          {!archived && item("fork", t.fork)}
          <div className="h-px bg-bg-300 my-1.5 -mx-1.5" />
          {item("archive", archived ? t.unarchive : t.archive)}
          {item("delete", t.delete, true)}
        </div>
      )}
    </div>
  );
}
