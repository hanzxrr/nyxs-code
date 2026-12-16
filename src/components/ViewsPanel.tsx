import { memo, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { keepViewsWidth, loadViewsWidth, saveViewsWidth } from "@/lib/viewsPanelWidth";
import { setPanelDragging } from "@/lib/panelDrag";
import { cn } from "@/lib/utils";
import { loadReloadState, saveReloadState } from "@/lib/reloadState";
import type { PickedElement } from "@/components/ui/claude-style-chat-input";
import { useTranslations } from "@/lib/i18n";
import { DiffPanel, type DiffFocus } from "@/components/DiffPanel";
import { getTaskRegistry } from "@/lib/taskRegistrySingleton";
import { PlanView } from "./views/PlanView";
import { ViewErrorBoundary, ViewFailure } from "./ViewErrorBoundary";
import { roomWorkspaceOf, setCurrentRoom } from "@/lib/room/roomSeen";
import { setPanelVisual, usePanelVisual } from "@/lib/visualPanel";
import { closeViewGuarded } from "@/lib/viewCloseGuard";
import { addPanelTab, browserTabsKey, orderPanelTabs, terminalTabsKey, usePanelTabs, viewOfTab } from "@/lib/panelTabs";
import { PanelBar, type BarTab } from "./panel/PanelBar";
import { PanelActionsSlot } from "./panel/panelSlot";
import { PanelLauncher } from "./panel/ViewList";
import { VIEW_ICONS, viewLabel } from "./panel/viewItems";

// Loaded the first time they open, not at start-up (the terminal brings xterm, Files the 3D
// viewer, the video editor its player). Changes stays in the main bundle: it must open at once.
// The views that stay mounted while hidden (a project's terminal, each page, the video editor)
// are memoized too, so the panel re-rendering for another view, or for the chat, doesn't
// re-render them.
const TerminalView = lazyRetry(() => import("./views/TerminalView").then((m) => ({ default: memo(m.TerminalView) })));
const PreviewView = lazyRetry(() => import("./views/PreviewView").then((m) => ({ default: memo(m.PreviewView) })));
const VideoView = lazyRetry(() => import("./video/VideoView").then((m) => ({ default: memo(m.VideoView) })));
const FilesView = lazyRetry(() => import("./views/FilesView").then((m) => ({ default: m.FilesView })));
const BackgroundTasksView = lazyRetry(() => import("./views/BackgroundTasksView").then((m) => ({ default: m.BackgroundTasksView })));
const TaskRegistryPanel = lazyRetry(() => import("@/components/TaskRegistryPanel").then((m) => ({ default: m.TaskRegistryPanel })));
const RoomView = lazyRetry(() => import("@/components/room/RoomView").then((m) => ({ default: m.RoomView })));
const VisualCanvas = lazyRetry(() => import("./views/VisualCanvas").then((m) => ({ default: m.VisualCanvas })));

export type ViewId = "preview" | "terminal" | "files" | "background" | "diff" | "plan" | "fleet" | "visual" | "video" | "sidechat" | "room";

// Narrow enough to give the panel most of the window, wide enough to keep the composer usable.
const MIN_CHAT = 380;

const MIN_PANEL = 600;
const VIDEO_KEEP_MS = 10 * 60_000;

/** Views with something to lose when they go (an unsaved file, what was done in a visual): behind
 *  another tab, or in a hidden panel, they stay mounted. The browser, the terminals and the video
 *  editor do too, each for longer (below). */
const KEPT: readonly ViewId[] = ["files", "visual"];

export interface PreviewSlot {
  slot: string;
  workspace: string | null;
  previewFile: string;
}

interface ViewsPanelProps {
  open: boolean;
  /** The views open in the panel, each with its tab. */
  views: ViewId[];
  /** The one on screen; the last of `views` by default. */
  front?: ViewId | null;
  /** Brings a view to the front, opening it when it has no tab yet. */
  onOpenView?: (view: ViewId) => void;
  onCloseView: (view: ViewId) => void;
  /** The pointer is on a view's item: a slow view can start loading before the click. */
  onPrepareView?: (view: ViewId) => void;
  /** Hides a view behind a card in a corner of the chat. */
  onMinimizeView?: (view: "preview" | "terminal" | "sidechat") => void;
  /** The file or address asked for last was in a tab the user closed. */
  onRequestClosed?: () => void;
  /** The chat has messages: the views about them (changes, plan, side chat…) are offered. */
  started?: boolean;
  plan: string;
  workspace: string | null;
  previews: PreviewSlot[];
  activePreviewSlot?: string;
  diffNonce?: number;
  /** A file the changes view should open at (a reply's "files edited" row was clicked). */
  diffFocus?: DiffFocus | null;
  onRequestDevServer?: () => void;
  onAddServer?: () => void;

  onPickElement?: (element: PickedElement) => void;
  onAttachImage?: (file: File) => void;
  chatId?: string;
  /** The panel was maximized over the chat, or brought back beside it. */
  onMaximizedChange?: (maximized: boolean) => void;
  /** The session's side chat. */
  sideChat?: () => ReactNode;
}

const nothing = () => {};

function ViewsPanelView({ open, views, front: asked, onOpenView = nothing, onCloseView, onPrepareView, onMinimizeView, onRequestClosed, started = false, plan, workspace, previews, activePreviewSlot, diffNonce, diffFocus, onRequestDevServer, onAddServer, onPickElement, onAttachImage, chatId, onMaximizedChange, sideChat }: ViewsPanelProps) {
  const t = useTranslations();
  const panelVisual = usePanelVisual();
  const asideRef = useRef<HTMLElement>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  // The width the user chose, which a window too small for it doesn't change: it comes back once
  // there is room again. `maxWidth` is the room there is now.
  const [width, setWidth] = useState(() => loadViewsWidth(chatId, MIN_PANEL));
  const [maxWidth, setMaxWidth] = useState(Infinity);
  /** Dragged as far as it goes: it keeps filling the room beside the chat as that changes. */
  const [pinned, setPinned] = useState(false);
  const shownWidth = Math.max(MIN_PANEL, pinned ? maxWidth : Math.min(width, maxWidth));
  // Each session has its own width: the one coming on screen brings its own.
  const [widthChat, setWidthChat] = useState(chatId);
  if (widthChat !== chatId) {
    setWidthChat(chatId);
    setWidth(loadViewsWidth(chatId, MIN_PANEL));
    setPinned(false);
  }
  useEffect(() => {
    if (open && chatId) keepViewsWidth(chatId, MIN_PANEL);
  }, [open, chatId]);

  const front = asked && views.includes(asked) ? asked : views.at(-1) ?? null;
  /** The view on screen. */
  const shown = open ? front : null;

  // Maximized, the panel takes the chat's place too (the chat stays mounted, just hidden).
  const [maxOn, setMaxOn] = useState(false);
  if (maxOn && !open) setMaxOn(false);
  const maximized = open && maxOn;

  // Once opened, a project's terminal stays mounted (just hidden) so its shells — and a dev
  // server running in one — survive closing the view or moving to a session in another
  // project: each project keeps its own terminal, and only the current project's is shown.
  // They also survive a reload of the app's page.
  const [terminalWorkspaces, setTerminalWorkspaces] = useState<string[]>(
    () => loadReloadState<string[]>("terminalWorkspaces") ?? [],
  );
  const wsKey = workspace ?? "";
  const showTerminal = shown === "terminal";
  const showPreview = shown === "preview";
  if (showTerminal && !terminalWorkspaces.includes(wsKey)) setTerminalWorkspaces([...terminalWorkspaces, wsKey]);
  useEffect(() => saveReloadState("terminalWorkspaces", terminalWorkspaces.length ? terminalWorkspaces : null), [terminalWorkspaces]);
  const terminalStarted = terminalWorkspaces.length > 0;

  // Once opened, the Video view stays mounted (just hidden) so coming back doesn't restart its
  // player, on the folder it was last shown for: it has one document open at a time, and
  // another project's chat without the view shouldn't replace it. After a while out of sight
  // it goes, and its server with it.
  const showVideo = shown === "video";
  const [videoKept, setVideoKept] = useState<{ workspace: string | null } | null>(null);
  if (showVideo && videoKept?.workspace !== workspace) setVideoKept({ workspace });
  const hasKeptVideo = videoKept !== null;
  useEffect(() => {
    if (showVideo || !hasKeptVideo) return;
    const id = setTimeout(() => setVideoKept(null), VIDEO_KEEP_MS);
    return () => clearTimeout(id);
  }, [showVideo, hasKeptVideo]);

  const [seen, setSeen] = useState<ViewId[]>([]);
  const kept = KEPT.filter((v) => views.includes(v) && (v === shown || seen.includes(v)));
  if (kept.join() !== seen.join()) setSeen(kept);

  // The tabs: a view has one, but for the browser and the terminal, which have their pages and
  // shells. Their order is the panel's to keep, as they come from several places.
  const slot = activePreviewSlot ?? "";
  const pages = usePanelTabs(browserTabsKey(slot));
  const shells = usePanelTabs(terminalTabsKey(workspace));
  const tabbed = (v: ViewId) => (v === "preview" ? pages : v === "terminal" ? shells : undefined);
  const barTabs = views.flatMap((v): BarTab[] => {
    const own = { Icon: VIEW_ICONS[v], label: v === "visual" ? panelVisual?.title ?? "" : viewLabel(t, v) };
    const inner = tabbed(v)?.tabs;
    return inner?.length ? inner.map((tab) => ({ ...own, id: `${v}:${tab.id}`, label: tab.label || own.label, image: tab.icon })) : [{ ...own, id: v }];
  });
  const activeTab = front && (tabbed(front)?.tabs.length ? `${front}:${tabbed(front)?.activeId}` : front);
  const [orders, setOrders] = useState<Record<string, string[]>>(() => loadReloadState<Record<string, string[]>>("panelTabOrder") ?? {});
  useEffect(() => saveReloadState("panelTabOrder", orders), [orders]);
  const orderKey = chatId ?? "";
  // A session just created had its tabs in the new chat's panel.
  const order = orderPanelTabs(orders[orderKey] ?? orders[""] ?? [], barTabs.map((tab) => tab.id));
  if (order.join() !== (orders[orderKey] ?? []).join()) setOrders({ ...orders, [orderKey]: order });
  const orderedTabs = order.flatMap((id) => barTabs.find((tab) => tab.id === id) ?? []);

  const activateTab = (id: string) => {
    const v = viewOfTab(id) as ViewId;
    if (id !== v) tabbed(v)?.activate(id.slice(v.length + 1));
    if (v !== front) onOpenView(v);
  };
  const closeView = (v: ViewId, done?: () => void) =>
    closeViewGuarded(v, () => {
      if (v === "visual") setPanelVisual(null);
      else onCloseView(v);
      done?.();
    });
  const closeTabs = (ids: string[]) => {
    const rest = order.filter((id) => !ids.includes(id));
    const at = activeTab ? order.indexOf(activeTab) : -1;
    // The tab in front goes: the nearest one left of it that stays takes its place, or the next.
    const next = activeTab && ids.includes(activeTab) ? order.slice(0, at).reverse().find((id) => rest.includes(id)) ?? rest[0] : undefined;
    const done = () => { if (next) activateTab(next); };
    const leaving = [...new Set(ids.map(viewOfTab))] as ViewId[];
    for (const v of leaving) {
      const inner = tabbed(v);
      const own = ids.filter((id) => id !== v && viewOfTab(id) === v).map((id) => id.slice(v.length + 1));
      const last = v === (front ?? "") ? done : undefined;
      if (inner && own.length) inner.close(own, last);
      else closeView(v, last);
    }
  };
  /** From the "+" menu and the list: another page or terminal when the view is open already. */
  const openView = (v: ViewId) => {
    if (views.includes(v)) {
      if (v === "preview") addPanelTab(browserTabsKey(slot));
      else if (v === "terminal") addPanelTab(terminalTabsKey(workspace));
    }
    onOpenView(v);
  };

  const maxPanelWidth = () => {
    const chatLeft = asideRef.current?.previousElementSibling?.getBoundingClientRect().left ?? 0;
    return Math.max(MIN_PANEL, window.innerWidth - chatLeft - MIN_CHAT);
  };

  const maximizedRef = useRef(false);
  /** The panel's edge is being dragged: its width lives on the element until the drag ends. */
  const panelDragRef = useRef(false);
  useEffect(() => {
    maximizedRef.current = maximized;
    onMaximizedChange?.(maximized);
  }, [maximized, onMaximizedChange]);

  useLayoutEffect(() => {
    if (!open) return;
    const adjust = () => {
      // The hidden chat measures zero; its width is fitted again once it's back.
      if (maximizedRef.current || panelDragRef.current) return;
      // Minimized, the window shrinks the app's page to nothing (the window itself never gets
      // this narrow): that isn't the room there is.
      if (window.innerWidth < MIN_CHAT || document.hidden) return;
      setMaxWidth(maxPanelWidth());
    };
    adjust();
    window.addEventListener("resize", adjust);

    const chatEl = asideRef.current?.previousElementSibling;
    const ro = chatEl ? new ResizeObserver(adjust) : null;
    if (chatEl && ro) ro.observe(chatEl);
    return () => {
      window.removeEventListener("resize", adjust);
      ro?.disconnect();
    };
  }, [open, chatId]);

  // A native webview follows its box only when the box changes size; moving between places of
  // the same size needs a nudge.
  useEffect(() => {
    const id = requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    return () => cancelAnimationFrame(id);
  }, [shown]);

  // Leaving the maximized panel, the panel takes its width back first and the chat shows again
  // a render later (App hides it from onMaximizedChange), moving the panel without resizing it:
  // the page stayed over the chat. The chat's own box changes then, so it gives the nudge.
  useEffect(() => {
    const chatEl = asideRef.current?.previousElementSibling;
    if (!open || !chatEl) return;
    // Dragging the panel's edge the page's box changes size by itself, and a resize for the whole
    // app on every frame of the drag only costs smoothness.
    const ro = new ResizeObserver(() => { if (!panelDragRef.current) window.dispatchEvent(new Event("resize")); });
    ro.observe(chatEl);
    return () => ro.disconnect();
  }, [open]);

  const roomWs = roomWorkspaceOf(chatId, workspace);
  useEffect(() => setCurrentRoom(roomWs), [roomWs]);

  const [drag, setDrag] = useState(false);
  useEffect(() => {
    if (!drag) return;
    document.body.style.userSelect = "none";
    return () => { document.body.style.userSelect = ""; };
  }, [drag]);

  const track = (onMove: (ev: MouseEvent) => void, onDone: () => void) => {
    setDrag(true);
    const up = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", up);
      setDrag(false);
      onDone();
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", up);
  };

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    let latest: number | null = null;
    const max = maxPanelWidth();
    panelDragRef.current = true;
    track(
      (ev) => {
        latest = Math.min(max, Math.max(MIN_PANEL, window.innerWidth - ev.clientX));
        // Only once it really moves: a click on the edge, or the double click that maximizes,
        // doesn't swap a website for its picture.
        setPanelDragging(true);
        // Straight on the element: a state change here renders every open view on every frame.
        if (asideRef.current) asideRef.current.style.width = `${latest}px`;
      },
      () => {
        panelDragRef.current = false;
        setPanelDragging(false);
        // A click on the edge, or the double click that maximizes, chooses no width.
        if (latest === null) return;
        setMaxWidth(max);
        setPinned(latest >= max - 1);
        setWidth(latest);
        saveViewsWidth(chatId, latest);
        requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
      },
    );
  };

  const toggleMaximize = () => setMaxOn(!maximized);

  if (!open && !terminalStarted && previews.length === 0 && !videoKept && !kept.length) return null;

  // Every view fills the panel; the ones out of sight stay in it, hidden.
  const place = (on: boolean) => (on ? "absolute inset-0 flex flex-col overflow-hidden" : "hidden");

  /** A view that fails shows it in its own place. `shows` is what it's drawn for: a failed one is
   *  tried again once that changes. */
  const guarded = (v: ViewId, shows: string, body: ReactNode) => (
    <ViewErrorBoundary
      view={v}
      resetKey={`${chatId}|${workspace}|${shows}`}
      fallback={(error, retry) => <ViewFailure error={error} onRetry={retry} onClose={() => closeView(v)} />}
    >
      {body}
    </ViewErrorBoundary>
  );

  const content = (v: ViewId): ReactNode => {
    switch (v) {
      case "files":
        return <Suspense fallback={null}><FilesView workspace={workspace} /></Suspense>;
      case "background":
        return <Suspense fallback={null}><BackgroundTasksView sessionId={chatId} workspace={workspace} /></Suspense>;
      case "diff":
        return <DiffPanel workspace={workspace} refreshKey={diffNonce ?? 0} focus={diffFocus} />;
      case "fleet":
        return <Suspense fallback={null}><TaskRegistryPanel registry={getTaskRegistry()} /></Suspense>;
      case "plan":
        return <PlanView plan={plan} />;
      case "sidechat":
        return sideChat?.() ?? null;
      case "room":
        return <Suspense fallback={null}><RoomView key={roomWs} workspace={roomWs} /></Suspense>;
      case "visual":
        return panelVisual ? (
          <Suspense fallback={null}>
            <VisualCanvas visual={panelVisual} active={shown === "visual"} onPickElement={onPickElement} onAttachImage={onAttachImage} />
          </Suspense>
        ) : null;
      default:
        return null;
    }
  };

  const mounted: ViewId[] = shown && shown !== "terminal" && shown !== "preview" && shown !== "video" && !kept.includes(shown) ? [...kept, shown] : kept;
  const minimizable = shown === "preview" || shown === "terminal" || shown === "sidechat" ? shown : null;

  return (
    <aside
      ref={asideRef}
      className={cn(
        "relative flex h-full flex-col border-l border-t border-bg-300 bg-bg-100",
        maximized ? "flex-1 min-w-0" : "shrink-0",
        !open && "hidden",
      )}
      style={maximized ? undefined : { width: shownWidth }}
    >
      {!maximized && (
        <div data-panel-resize onMouseDown={startResize} onDoubleClick={toggleMaximize} className="absolute left-0 top-0 h-full w-1.5 cursor-col-resize z-40" />
      )}
      {drag && <div data-drag-shield className="fixed inset-0 z-[60] cursor-col-resize" />}
      <PanelBar
        tabs={orderedTabs}
        activeId={activeTab}
        onActivate={activateTab}
        onClose={closeTabs}
        onReorder={(ids) => setOrders({ ...orders, [orderKey]: ids })}
        started={started}
        onOpenView={openView}
        onPrepareView={onPrepareView}
        actionsRef={setActionsSlot}
        onMinimize={minimizable && onMinimizeView ? () => onMinimizeView(minimizable) : undefined}
        maximized={maximized}
        onToggleMaximize={toggleMaximize}
      />
      <PanelActionsSlot.Provider value={actionsSlot}>
        <div className="relative flex-1 min-h-0">
          {open && !front && <PanelLauncher started={started} onOpen={openView} onPrepare={onPrepareView} />}
          {terminalWorkspaces.map((ws) => {
            const on = showTerminal && ws === wsKey;
            return (
              <div key={`terminal:${ws}`} className={cn(place(on), "dark:bg-[#1a1a18]")}>
                {guarded("terminal", `${on}`,
                  <Suspense fallback={null}>
                    <TerminalView workspace={ws || null} onClose={() => onCloseView("terminal")} visible={on} />
                  </Suspense>,
                )}
              </div>
            );
          })}
          {previews.map((p) => {
            const on = showPreview && p.slot === activePreviewSlot;
            return (
              <div key={`preview:${p.slot}`} className={place(on)}>
                {guarded("preview", `${on}|${p.previewFile}`,
                  <Suspense fallback={null}>
                    <PreviewView
                      persistKey={p.slot}
                      workspace={p.workspace}
                      requestedFile={p.previewFile}
                      onRequestClosed={onRequestClosed}
                      onRequestDevServer={onRequestDevServer}
                      onAddServer={onAddServer}
                      onClose={() => onCloseView("preview")}
                      onPickElement={onPickElement}
                      onAttachImage={onAttachImage}
                      visible={on}
                    />
                  </Suspense>,
                )}
              </div>
            );
          })}
          {videoKept && (
            <div key="video" className={place(showVideo)}>
              {guarded("video", `${showVideo}`,
                <Suspense fallback={null}>
                  <VideoView workspace={videoKept.workspace} chatId={chatId} visible={showVideo} />
                </Suspense>,
              )}
            </div>
          )}
          {mounted.map((v) => (
            <div key={v} className={place(v === shown)}>
              {guarded(v, v === "visual" ? panelVisual?.src ?? "" : "", content(v))}
            </div>
          ))}
        </div>
      </PanelActionsSlot.Provider>
    </aside>
  );
}

/** Memoized: its views (video, terminals, pages) stay mounted while hidden, and App passes the
 *  same props on each streaming tick. */
export const ViewsPanel = memo(ViewsPanelView);

export default ViewsPanel;
