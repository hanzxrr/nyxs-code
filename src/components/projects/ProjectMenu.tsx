import { useEffect, useState, type RefObject } from "react";
import { Check, ChevronRight } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { isPinned, PROJECT_NOTIFY, type Project, type ProjectNotify } from "@/lib/projects/types";

/** A menu's panel and its rows, as the house menus (nyxs-menus). */
export const MENU_PANEL = "z-30 rounded-[8px] border border-bg-300 bg-bg-100 p-1.5 shadow-xl";
export const MENU_ITEM = "w-full flex items-center justify-between gap-6 px-2.5 py-1.5 rounded-[6px] text-left text-[13px] whitespace-nowrap transition-colors";
export const MENU_ROW = cn(MENU_ITEM, "text-text-200 hover:bg-bg-200 hover:text-text-100");
export const MENU_SEPARATOR = "h-px bg-bg-300 my-1.5 -mx-1.5";

/** Closes on a click outside `ref` and on Escape; while open, `onKey` gets the other keys. */
export function useMenuDismiss(open: boolean, ref: RefObject<HTMLElement | null>, onClose: () => void, onKey?: (e: KeyboardEvent) => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      onKey?.(e);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", key);
    };
  }, [open, ref, onClose, onKey]);
}

/** Runs `onRun` for the letter pressed while a menu is open (Claude's shortcuts). */
export function letterKeys<A extends string>(keys: Partial<Record<A, string>>, onRun: (a: A) => void) {
  return (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    const hit = (Object.keys(keys) as A[]).find((a) => keys[a] === e.key.toUpperCase());
    if (hit) {
      e.preventDefault();
      onRun(hit);
    }
  };
}

export type ProjectAction = "pin" | "unread" | "rename" | "settings" | "feedback" | "archive" | "delete";
/** The letter that runs each action while a project's menu is open, as in Claude's desktop app. */
export const PROJECT_KEYS: Partial<Record<ProjectAction, string>> = { pin: "P", unread: "U", rename: "R", settings: "S", archive: "A", delete: "D" };

/** A project's options, as Claude's (its card on the Projects page and its name's chevron):
 *  pin, unread, rename | notifications, then settings (the card) or send feedback (the header) |
 *  archive, delete. Claude's open-in-browser, copy link and members have no Nyxs counterpart. */
export function ProjectMenuPanel({
  project,
  unread,
  middle,
  submenuSide = "left",
  className,
  onRun,
  onNotify,
}: {
  project: Project;
  unread: boolean;
  middle: "settings" | "feedback";
  /** Where Notifications opens: left of a menu at the window's right edge, right otherwise. */
  submenuSide?: "left" | "right";
  className?: string;
  onRun: (a: ProjectAction) => void;
  onNotify: (n: ProjectNotify) => void;
}) {
  const tp = useTranslations().projects.page;
  const th = useTranslations().projects.header;
  const [notifyOpen, setNotifyOpen] = useState(false);
  const pinned = isPinned(project);
  const notify = project.notify ?? "coordinator";
  const notifyLabel: Record<ProjectNotify, string> = { all: tp.notifyAll, coordinator: tp.notifyCoordinator, needsYou: tp.notifyNeedsYou, none: tp.notifyNone };
  const notifyHint: Partial<Record<ProjectNotify, string>> = { all: tp.notifyAllHint, coordinator: tp.notifyCoordinatorHint, needsYou: tp.notifyNeedsYouHint };
  const notifyShort: Record<ProjectNotify, string> = { all: tp.shortAll, coordinator: tp.shortCoordinator, needsYou: tp.shortNeedsYou, none: tp.shortNone };

  const item = (a: ProjectAction, label: string, danger = false) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => onRun(a)}
      onMouseEnter={() => setNotifyOpen(false)}
      className={cn(MENU_ITEM, danger ? "text-red-400 hover:bg-red-500/10" : "text-text-200 hover:bg-bg-200 hover:text-text-100")}
    >
      <span>{label}</span>
      {PROJECT_KEYS[a] && <span className="text-[12px] text-text-500">{PROJECT_KEYS[a]}</span>}
    </button>
  );

  return (
    <div data-mod-menu role="menu" className={cn("min-w-[240px]", MENU_PANEL, className)}>
      {item("pin", pinned ? tp.unpin : tp.pin)}
      {item("unread", unread ? tp.markRead : tp.markUnread)}
      {item("rename", tp.rename)}
      <div className={MENU_SEPARATOR} />
      <div className="relative">
        <button
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={notifyOpen}
          onClick={() => setNotifyOpen((o) => !o)}
          onMouseEnter={() => setNotifyOpen(true)}
          className={cn(MENU_ROW, notifyOpen && "bg-bg-200 text-text-100")}
        >
          <span>{tp.notifications}</span>
          <span className="flex min-w-0 items-center gap-1 text-[12px]">
            <span className={cn("truncate", notify === "coordinator" ? "text-text-400" : "text-accent")}>{notifyShort[notify]}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0 text-text-400" />
          </span>
        </button>
        {notifyOpen && (
          <div data-mod-menu role="menu" className={cn("absolute top-0 w-[290px]", submenuSide === "left" ? "right-full mr-1.5" : "left-full ml-1.5", MENU_PANEL)}>
            {PROJECT_NOTIFY.map((n) => (
              <button
                key={n}
                type="button"
                role="menuitemradio"
                aria-checked={n === notify}
                onClick={() => onNotify(n)}
                className="w-full flex items-start justify-between gap-4 px-2.5 py-1.5 rounded-[6px] text-left text-[13px] text-text-200 transition-colors hover:bg-bg-200 hover:text-text-100"
              >
                <span className="min-w-0">
                  <span className="block">{notifyLabel[n]}</span>
                  {notifyHint[n] && <span className="block text-[12px] leading-4 text-text-400">{notifyHint[n]}</span>}
                </span>
                {n === notify && <Check className="mt-0.5 w-4 h-4 shrink-0 text-accent" />}
              </button>
            ))}
          </div>
        )}
      </div>
      {middle === "settings" ? item("settings", tp.settings) : item("feedback", th.sendFeedback)}
      <div className={MENU_SEPARATOR} />
      {item("archive", project.archivedAt ? tp.unarchive : tp.archive)}
      {item("delete", tp.delete, true)}
    </div>
  );
}
