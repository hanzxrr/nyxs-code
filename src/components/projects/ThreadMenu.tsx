import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getLanguage, useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useNow } from "@/lib/useNow";
import { localInputValue, REMINDER_PRESETS, reminderLabel, reminderTime, THREAD_KEYS, type ReminderPreset, type ThreadAction } from "@/lib/projects/threadPanel";
import type { ThreadEntry } from "@/lib/projects/projectDirectory";
import { letterKeys, MENU_ITEM, MENU_PANEL, MENU_ROW, MENU_SEPARATOR, useMenuDismiss } from "./projectMenuKit";

/** Where a menu opens: at the pointer (a right click), or under a button with their right edges
 *  lined up (`alignRight`). */
export interface MenuAnchor {
  x: number;
  y: number;
  alignRight?: boolean;
}

/** A menu drawn over the whole app at `anchor`, kept inside the window: the panel's scroll
 *  would clip one drawn inside it. */
export function FloatingMenu({ anchor, width, label, panelRef, children }: { anchor: MenuAnchor; width: number; label?: string; panelRef: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    setHeight(panelRef.current?.offsetHeight ?? 0);
  }, [panelRef]);
  const left = Math.max(8, Math.min(anchor.alignRight ? anchor.x - width : anchor.x, window.innerWidth - width - 8));
  const top = Math.max(8, Math.min(anchor.y, window.innerHeight - height - 8));
  return createPortal(
    <div ref={panelRef} data-mod-menu role="menu" aria-label={label} className={cn("fixed", MENU_PANEL, "z-[200]")} style={{ left, top, width }}>
      {children}
    </div>,
    document.body,
  );
}

/** A thread's options, as Claude's: read state, rename, pin | reminder, resolve | settings |
 *  feedback | delete. */
export function ThreadMenu({
  thread,
  anchor,
  unread,
  pinned,
  onRun,
  onRemind,
  onClose,
}: {
  thread: ThreadEntry;
  anchor: MenuAnchor;
  unread: boolean;
  pinned: boolean;
  onRun: (a: ThreadAction) => void;
  /** A time to be reminded at, or null to drop the reminder. */
  onRemind: (at: number | null) => void;
  onClose: () => void;
}) {
  const t = useTranslations().projects;
  const tp = t.panel;
  const now = useNow();
  const ref = useRef<HTMLDivElement>(null);
  const [remindOpen, setRemindOpen] = useState(false);
  const [custom, setCustom] = useState<string | null>(null);
  const remindAt = thread.settings?.remindAt;
  useMenuDismiss(true, ref, onClose, letterKeys(THREAD_KEYS, onRun));
  const presetLabel: Record<ReminderPreset, string> = { tomorrow: tp.tomorrow, in3Days: tp.in3Days, nextWeek: tp.nextWeek };

  const item = (a: ThreadAction, label: string, danger = false) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => onRun(a)}
      onMouseEnter={() => setRemindOpen(false)}
      className={cn(MENU_ITEM, danger ? "text-red-400 hover:bg-red-500/10" : "text-text-200 hover:bg-bg-200 hover:text-text-100")}
    >
      <span>{label}</span>
      {THREAD_KEYS[a] && <span className="text-[12px] text-text-500">{THREAD_KEYS[a]}</span>}
    </button>
  );
  const customAt = custom ? new Date(custom).getTime() : NaN;

  return (
    <FloatingMenu anchor={anchor} width={248} label={tp.threadOptions.replace("{title}", thread.title)} panelRef={ref}>
      {item("unread", unread ? tp.markRead : tp.markUnread)}
      {item("rename", tp.rename)}
      {item("pin", pinned ? tp.unpin : tp.pin)}
      <div className={MENU_SEPARATOR} />
      <div className="relative">
        <button
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={remindOpen}
          onClick={() => setRemindOpen((o) => !o)}
          onMouseEnter={() => setRemindOpen(true)}
          className={cn(MENU_ROW, remindOpen && "bg-bg-200 text-text-100")}
        >
          <span>{tp.addReminder}</span>
          <span className="flex min-w-0 items-center gap-1 text-[12px]">
            {remindAt && <span className="truncate text-accent">{reminderLabel(remindAt, getLanguage())}</span>}
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-400" />
          </span>
        </button>
        {remindOpen && (
          // The panel sits at the window's right edge: the submenu opens to its left.
          <div data-mod-menu role="menu" aria-label={tp.addReminder} className={cn("absolute right-full top-0 mr-1.5 w-[260px]", MENU_PANEL)}>
            {REMINDER_PRESETS.map((p) => (
              <button key={p} type="button" role="menuitem" onClick={() => onRemind(reminderTime(p, Date.now()))} className={MENU_ROW}>
                <span>{presetLabel[p]}</span>
                <span className="text-[12px] text-text-400">{reminderLabel(reminderTime(p, now), getLanguage())}</span>
              </button>
            ))}
            <button
              type="button"
              role="menuitem"
              aria-expanded={custom !== null}
              onClick={() => setCustom((c) => (c === null ? localInputValue(remindAt ?? now + 60 * 60_000) : null))}
              className={MENU_ROW}
            >
              <span>{tp.customTime}</span>
            </button>
            {custom !== null && (
              <div className="flex flex-col gap-1.5 px-2.5 pb-1.5 pt-1">
                <input
                  type="datetime-local"
                  aria-label={tp.customTime}
                  value={custom}
                  min={localInputValue(now)}
                  onChange={(e) => setCustom(e.target.value)}
                  className="h-7 w-full rounded-[6px] border border-bg-300 bg-bg-0 px-2 text-[12px] text-text-100 outline-none focus:border-accent"
                />
                <Button variant="primary" className="w-full text-[12px]" disabled={!Number.isFinite(customAt)} onClick={() => onRemind(customAt)}>
                  {tp.setReminder}
                </Button>
              </div>
            )}
            {remindAt && (
              <>
                <div className={MENU_SEPARATOR} />
                <button type="button" role="menuitem" onClick={() => onRemind(null)} className={MENU_ROW}>
                  <span>{tp.removeReminder}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {item("resolve", thread.group === "resolved" ? tp.reopen : tp.resolve)}
      <div className={MENU_SEPARATOR} />
      {item("settings", t.threadSettings)}
      <div className={MENU_SEPARATOR} />
      {item("feedback", t.header.sendFeedback)}
      <div className={MENU_SEPARATOR} />
      {item("delete", tp.delete, true)}
    </FloatingMenu>
  );
}
