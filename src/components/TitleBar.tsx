import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Minus, Square, X, Ellipsis } from "lucide-react";
import { PanelGlyph } from "@/components/panel/icons";
import { MusicPlayerBar } from "@/components/music/MusicPlayerBar";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { subscribeSettings } from "@/lib/settingsRuntime";
import { keepAwakeEnabled, setDesktopSettings } from "@/lib/desktopSettings";
import { useTranslations } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useBindings } from "@/lib/keyBindings";
import { useRoomUnseen } from "@/lib/room/roomSeen";
import { MenuBar, type MenuBarActions } from "@/components/titlebar/MenuBar";
import { BackGlyph, ForwardGlyph, SidebarGlyph } from "@/components/titlebar/icons";

/** The views the View menu opens. */
export type TitleBarView = "terminal" | "diff" | "preview" | "files" | "sidechat" | "room";

/** Changes: a square with a plus over a minus. */
export function ChangesIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" className={className} aria-hidden>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
      <path d="M8 4.8v4M6 6.8h4M6 11h4" />
    </svg>
  );
}


const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const appWindow = isTauri ? getCurrentWindow() : null;
/** macOS draws its own close/minimise/full-screen buttons over the title bar (see
 *  tauri.macos.conf.json), so the bar leaves room for them instead of drawing its own. */
const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent);

export function TitleBar({
  onToggleSidebar,
  menu,
  onBack,
  onForward,
  canGoBack = false,
  canGoForward = false,
  minimal = false,
  onWhatsNew,
  onToggleView,
  onTogglePanel,
  onPreparePanel,
  panelOpen = false,
  showChanges = false,
  divider = false,
  title,
}: {
  /** The open session's name, over the start of the chat. */
  title?: ReactNode;
  /** A line under the bar across the window (over a project's header and panel). */
  divider?: boolean;
  onToggleSidebar?: () => void;
  /** The ☰ menu (File, Edit, View, Go, Help); none without it. */
  menu?: MenuBarActions;
  onBack?: () => void;
  onForward?: () => void;
  canGoBack?: boolean;
  canGoForward?: boolean;
  minimal?: boolean;
  onWhatsNew?: () => void;
  onToggleView?: (view: TitleBarView) => void;
  onTogglePanel?: () => void;
  /** The pointer or focus is on the panel's button: what it shows can start loading before the click. */
  onPreparePanel?: () => void;
  /** The side panel is on screen. */
  panelOpen?: boolean;
  /** The chat has messages: the View menu's Changes and side chat are about them. */
  showChanges?: boolean;
}) {
  const t = useTranslations().titleBar;
  const tViews = useTranslations().views;
  const tChangelog = useTranslations().changelog;
  const roomUnseen = useRoomUnseen();
  const panelLabel = panelOpen ? tViews.hidePanel : tViews.showPanel;
  const keys = useBindings();
  const [optionsOpen, setOptionsOpen] = useState(false);
  // In full screen macOS hides its window buttons, so their room goes back to the bar.
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    if (!isMac || !appWindow) return;
    let alive = true;
    const check = () => void appWindow.isFullscreen().then((on) => { if (alive) setFullscreen(on); }, () => {});
    check();
    const unlisten = appWindow.onResized(check);
    return () => { alive = false; void unlisten.then((off) => off()); };
  }, []);
  // Keep-awake is the saved setting of Settings › Desktop app (desktopIntegration.ts sends it to
  // the backend), so it lasts across restarts and both switches show the same.
  const awake = useSyncExternalStore(subscribeSettings, keepAwakeEnabled, keepAwakeEnabled);
  const toggleAwake = () => void setDesktopSettings({ keepAwake: !awake }).catch(() => undefined);
  const optionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!optionsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!optionsRef.current?.contains(e.target as Node)) setOptionsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOptionsOpen(false); };
    // A click on a page open in the built-in browser goes to its native webview, not to this
    // document: the app only sees its window lose focus.
    const onBlur = () => setOptionsOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, [optionsOpen]);
  const buttons = [
    { id: "panel", icon: SidebarGlyph, label: t.togglePanel, onClick: onToggleSidebar, disabled: false },
    { id: "back", icon: BackGlyph, label: t.back, onClick: onBack, disabled: !canGoBack, kbd: "Alt+Left" },
    { id: "forward", icon: ForwardGlyph, label: t.forward, onClick: onForward, disabled: !canGoForward, kbd: "Alt+Right" },
  ];

  return (
    <div
      data-tauri-drag-region
      data-mod-panel="titlebar"
      // No padding on the right where the window buttons are: the close button reaches the edge,
      // as Windows' own does.
      className={cn("relative z-[60] flex items-center justify-between h-9 shrink-0 pl-2 select-none bg-bg-frame", divider && "border-b border-bg-300", isMac ? "pr-2" : "pr-0", isMac && appWindow && !fullscreen && "pl-[78px]")}
    >
      {/* As wide as the sidebar under it (Sidebar sets its width), less the bar's own padding. */}
      <div data-tauri-drag-region className="flex shrink-0 items-center gap-0.5" style={title ? { minWidth: `calc(var(--sidebar-width, 0px) - ${isMac && appWindow && !fullscreen ? 78 : 8}px)` } : undefined}>
        {!minimal && menu && onToggleView && (
          <MenuBar actions={menu} onToggleView={onToggleView} hasMessages={showChanges} canGoBack={canGoBack} canGoForward={canGoForward} />
        )}
        {!minimal && buttons.map((b) => (
          <button
            key={b.id}
            type="button"
            data-tooltip={b.label}
            data-tooltip-kbd={"kbd" in b ? b.kbd : undefined}
            aria-label={b.label}
            aria-keyshortcuts={"kbd" in b ? b.kbd : undefined}
            onClick={b.onClick}
            disabled={b.disabled}
            // In a narrow window (Nyxs beside the agent using the computer) the history arrows
            // give way first, so the bar never runs wider than the window.
            className={`inline-flex items-center justify-center w-8 h-7 rounded-md transition-colors ${
              b.id === "back" || b.id === "forward" ? "max-[559px]:hidden" : ""
            } ${
              b.disabled
                ? "text-text-500 opacity-40 cursor-default"
                : "text-text-300 hover:text-text-100 hover:bg-bg-200"
            }`}
          >
            <b.icon className="w-5 h-5" />
          </button>
        ))}
      </div>

      {title}

      {!minimal && <MusicPlayerBar />}

      <div className="flex items-center gap-0.5">
        {/* Only on a session with no messages yet: once it has started, the bar stays quiet. */}
        {!minimal && onWhatsNew && !showChanges && (
          <button
            type="button"
            onClick={onWhatsNew}
            className="inline-flex items-center h-7 px-2 mr-1 rounded-md text-[13px] text-[color:var(--link)] hover:bg-bg-200 transition-colors max-[639px]:hidden"
          >
            {tChangelog.whatsNew}
          </button>
        )}
        {!minimal && onToggleView && (
          <div ref={optionsRef} className="relative">
            <button
              type="button"
              onClick={() => setOptionsOpen((o) => !o)}
              aria-label={t.viewOptions}
              aria-haspopup="menu"
              aria-expanded={optionsOpen}
              data-tooltip={optionsOpen ? undefined : t.viewOptions}
              className={cn(
                "inline-flex items-center justify-center w-8 h-7 rounded-md transition-colors",
                optionsOpen ? "bg-bg-200 text-text-100" : "text-text-300 hover:text-text-100 hover:bg-bg-200",
              )}
            >
              <Ellipsis className="w-4 h-4" />
            </button>
            {optionsOpen && (
              <div data-mod-menu role="menu" aria-label={t.viewOptions} data-webview-hole className="absolute right-0 top-full mt-1 z-[70] w-60 rounded-[5px] border border-bg-300 bg-bg-100 shadow-lg p-1">
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={awake}
                  onClick={toggleAwake}
                  className="flex items-center gap-3 w-full text-left px-2 py-1 rounded-[5px] transition-colors hover:bg-bg-200"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-text-100">{t.keepAwake}</span>
                    <span className="block truncate text-[11.5px] text-text-400">{t.keepAwakeHint}</span>
                  </span>
                  <span aria-hidden className={cn("relative w-8 h-[18px] shrink-0 rounded-full transition-colors", awake ? "bg-accent" : "bg-bg-300")}>
                    <span className={cn("absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-white shadow transition-transform", awake && "translate-x-3.5")} />
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
        {/* Right over the panel, in the same place whether it is open or not. */}
        {!minimal && onTogglePanel && (
          <button
            type="button"
            data-tooltip={panelLabel}
            data-tooltip-kbd={keys.closePanel ?? undefined}
            aria-label={panelLabel}
            aria-expanded={panelOpen}
            aria-keyshortcuts={keys.closePanel ?? undefined}
            onClick={onTogglePanel}
            onMouseEnter={panelOpen ? undefined : onPreparePanel}
            onFocus={panelOpen ? undefined : onPreparePanel}
            className={cn("relative inline-flex items-center justify-center w-8 h-7 rounded-md transition-colors hover:text-text-100 hover:bg-bg-200", panelOpen ? "text-text-100" : "text-text-300")}
          >
            <PanelGlyph className="h-[18px] w-[18px]" />
            {roomUnseen && !panelOpen && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent" />}
          </button>
        )}
        {appWindow && !isMac && (
        <div className="flex items-center ml-2">
          <button
            type="button"
            aria-label={t.minimize}
            onClick={() => appWindow.minimize()}
            className="inline-flex items-center justify-center w-11 h-9 rounded-none text-text-300 hover:text-text-100 hover:bg-bg-200 transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label={t.maximize}
            onClick={() => appWindow.toggleMaximize()}
            className="inline-flex items-center justify-center w-11 h-9 rounded-none text-text-300 hover:text-text-100 hover:bg-bg-200 transition-colors"
          >
            <Square className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label={t.close}
            onClick={() => appWindow.close()}
            className="inline-flex items-center justify-center w-11 h-9 rounded-none text-text-300 hover:text-white hover:bg-red-600 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        )}
      </div>
    </div>
  );
}

export default TitleBar;
