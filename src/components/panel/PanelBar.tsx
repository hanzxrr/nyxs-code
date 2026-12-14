import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent } from "react";
import type { ViewId } from "@/components/ViewsPanel";
import { useTranslations } from "@/lib/i18n";
import { useCloseOnBlur } from "@/lib/useCloseOnBlur";
import { cn } from "@/lib/utils";
import { AddGlyph, CloseGlyph, CollapseGlyph, ExpandGlyph, MinimizeGlyph } from "./icons";
import { PANEL_BUTTON } from "./panelSlot";
import { useTabDrag } from "./useTabDrag";
import { ViewMenuItems } from "./ViewList";

/** A tab as the bar draws it: a view, a page of the browser or a terminal. */
export interface BarTab {
  id: string;
  label: string;
  Icon: ComponentType<{ className?: string }>;
  /** A page's own icon, in place of the browser's. */
  image?: string;
}

const MENU_WIDTH = 240;
const MENU = "rounded-[8px] border border-bg-300 bg-bg-100 p-1 shadow-xl";

/** A page's icon, or the view's while there is none or it doesn't load. */
function TabIcon({ tab }: { tab: BarTab }) {
  const [failed, setFailed] = useState("");
  if (!tab.image || failed === tab.image) return <tab.Icon className="h-4 w-4 shrink-0" />;
  return <img src={tab.image} alt="" draggable={false} onError={() => setFailed(tab.image ?? "")} className="h-4 w-4 shrink-0 object-contain" />;
}

/** Closes a menu on a click outside it, on Escape and when the window loses the focus (a click on
 *  the browser's page goes to its native webview, not to this document). */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });
  useCloseOnBlur(open, close);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) closeRef.current(); };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Before the app's own Escape, which stops the reply.
      e.preventDefault();
      e.stopPropagation();
      closeRef.current();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  return ref;
}

/** Up and down move through an open menu's items. */
function moveInMenu(e: KeyboardEvent<HTMLDivElement>) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const at = items.indexOf(document.activeElement as HTMLElement);
  items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
}

interface PanelBarProps {
  tabs: BarTab[];
  activeId: string | null;
  onActivate: (id: string) => void;
  onClose: (ids: string[]) => void;
  onReorder: (ids: string[]) => void;
  started: boolean;
  onOpenView: (view: ViewId) => void;
  onPrepareView?: (view: ViewId) => void;
  /** The element the view in front draws its buttons into. */
  actionsRef: (el: HTMLElement | null) => void;
  onMinimize?: () => void;
  maximized: boolean;
  onToggleMaximize: () => void;
}

/** The side panel's bar: a tab for everything open in it, "+" to open more, the buttons of the
 *  view in front, and the panel's own (minimize, expand). The title bar, right above, hides it. */
export function PanelBar({ tabs, activeId, onActivate, onClose, onReorder, started, onOpenView, onPrepareView, actionsRef, onMinimize, maximized, onToggleMaximize }: PanelBarProps) {
  const t = useTranslations().views;
  const listRef = useRef<HTMLDivElement>(null);
  /** The "+" menu is open, and on which side of the button it fits in the window. */
  const [adding, setAdding] = useState<"left" | "right" | null>(null);
  const [tabMenu, setTabMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const addRef = useDismiss(!!adding, () => setAdding(null));
  const tabMenuRef = useDismiss(!!tabMenu, () => setTabMenu(null));

  // The tab in front is always in sight, with more tabs than fit.
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "instant" });
  }, [activeId, tabs.length]);

  const ids = tabs.map((tab) => tab.id);
  const [moved, setMoved] = useState("");
  const { order, dragging, startDrag, nudge } = useTabDrag({
    listRef,
    ids,
    onReorder,
    onActivate,
    onMoved: (id, now) =>
      setMoved(
        t.movedTab
          .replace("{name}", tabs.find((tab) => tab.id === id)?.label ?? "")
          .replace("{place}", String(now.indexOf(id) + 1))
          .replace("{total}", String(now.length)),
      ),
  });

  const onTabKey = (id: string) => (e: KeyboardEvent) => {
    const at = ids.indexOf(id);
    if (e.ctrlKey && e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      nudge(id, e.key === "ArrowRight" ? 1 : -1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const to = (at + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length;
      onActivate(ids[to]);
      listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onActivate(id);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onClose([id]);
    }
  };

  const menuAt = tabMenu ? ids.indexOf(tabMenu.id) : -1;
  const tabMenuItems = tabMenu
    ? [
        { label: t.closeTab, close: [tabMenu.id] },
        { label: t.closeOtherTabs, close: ids.filter((id) => id !== tabMenu.id) },
        { label: t.closeTabsToRight, close: ids.slice(menuAt + 1) },
        { label: t.closeAllTabs, close: ids },
      ].filter((item) => item.close.length > 0)
    : [];

  return (
    <div className="relative z-30 flex h-11 shrink-0 items-center gap-1 border-b border-bg-300 bg-bg-200/70 px-2">
      {tabs.length > 0 && (
        // Padded so the tab in front's shadow isn't cut by the scroller.
        <div ref={listRef} role="tablist" aria-label={t.panelTabs} className="relative -mx-1 flex min-w-0 items-center gap-[3px] overflow-x-auto no-scrollbar px-1 py-1">
          {order.flatMap((id) => tabs.find((tab) => tab.id === id) ?? []).map((tab) => {
            const on = tab.id === activeId;
            return (
              <div
                key={tab.id}
                data-tab-id={tab.id}
                role="tab"
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                onClick={() => onActivate(tab.id)}
                onPointerDown={startDrag(tab.id)}
                onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); onClose([tab.id]); } }}
                onContextMenu={(e) => { e.preventDefault(); setTabMenu({ id: tab.id, x: e.clientX, y: e.clientY }); }}
                onKeyDown={onTabKey(tab.id)}
                className={cn(
                  "group relative flex h-8 min-w-[4.5rem] max-w-[12.5rem] shrink cursor-default select-none items-center gap-1.5 rounded-[6px] border pl-2.5 pr-1 text-[13.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent",
                  on ? "border-bg-300 bg-bg-100 text-text-100 shadow-sm dark:bg-bg-300/60" : "border-transparent text-text-300 hover:bg-bg-300/50",
                  dragging === tab.id && "z-10 shadow-md dark:bg-bg-300",
                )}
              >
                <TabIcon tab={tab} />
                {/* The close button has its room after the name, in every tab. Only when they don't
                    fit does that room go to the name, which then fades under the button. */}
                <span className={cn("flex min-w-0 flex-1", !on && "group-hover:[mask-image:linear-gradient(to_right,#000_calc(100%-30px),transparent_calc(100%-22px))]")}>
                  <span className="min-w-0 truncate">{tab.label}</span>
                  <span aria-hidden className={cn("ml-auto w-[26px]", on ? "shrink-0" : "shrink-[999]")} />
                </span>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => { e.stopPropagation(); onClose([tab.id]); }}
                  aria-label={t.closeTab}
                  className={cn(
                    "absolute right-1 flex h-[22px] w-[22px] items-center justify-center rounded-[4px] text-text-100 hover:bg-bg-300/70",
                    !on && "opacity-0 group-hover:opacity-100",
                  )}
                >
                  <CloseGlyph className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div ref={addRef} className="relative shrink-0">
        <button
          type="button"
          onClick={(e) => {
            const left = e.currentTarget.getBoundingClientRect().left;
            setAdding(adding ? null : left + MENU_WIDTH + 8 > window.innerWidth ? "right" : "left");
          }}
          aria-label={t.newTab}
          aria-haspopup="menu"
          aria-expanded={!!adding}
          data-tooltip={adding ? undefined : t.newTab}
          className={cn(PANEL_BUTTON, adding && "bg-bg-300 text-text-100")}
        >
          <AddGlyph className="h-[18px] w-[18px]" />
        </button>
        {adding && (
          <div data-mod-menu role="menu" aria-label={t.newTab} data-webview-hole onKeyDown={moveInMenu} style={{ width: MENU_WIDTH }} className={cn("absolute top-full z-50 mt-1", adding === "left" ? "left-0" : "right-0", MENU)}>
            <ViewMenuItems started={started} onPrepare={onPrepareView} onOpen={(v) => { setAdding(null); onOpenView(v); }} />
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1" />

      <div ref={actionsRef} className="peer flex shrink-0 items-center gap-0.5 empty:hidden" />
      <span className="mx-1 h-4 w-px shrink-0 bg-bg-300 peer-empty:hidden" />
      {onMinimize && (
        <button type="button" onClick={onMinimize} aria-label={t.minimizePanel} data-tooltip={t.minimizePanel} className={PANEL_BUTTON}>
          <MinimizeGlyph className="h-4 w-4" />
        </button>
      )}
      <button
        type="button"
        onClick={onToggleMaximize}
        aria-label={maximized ? t.showChat : t.diffExpandPanel}
        data-tooltip={maximized ? t.showChat : t.diffExpandPanel}
        className={PANEL_BUTTON}
      >
        {maximized ? <CollapseGlyph className="h-4 w-4" /> : <ExpandGlyph className="h-4 w-4" />}
      </button>
      <span role="status" className="sr-only">{moved}</span>
      {tabMenu && (
        <div
          ref={tabMenuRef}
          data-mod-menu
          role="menu"
          data-webview-hole
          onKeyDown={moveInMenu}
          style={{ left: Math.min(tabMenu.x, window.innerWidth - 264), top: tabMenu.y }}
          className={cn("fixed z-[70] w-64", MENU)}
        >
          {tabMenuItems.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => { setTabMenu(null); onClose(item.close); }}
              className="block w-full truncate rounded-[6px] px-2 py-1 text-left text-[13px] text-text-100 hover:bg-bg-200"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
