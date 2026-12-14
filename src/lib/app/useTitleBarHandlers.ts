import { prefetchChanges } from "@/components/diff/load";
import { loadSettings as loadDiffSettings } from "@/components/diff/settings";
import { diffModeFor } from "@/lib/gitBase";
import type { MenuBarActions } from "@/components/titlebar/MenuBar";
import { runShortcutAction } from "@/lib/useAppShortcuts";
import { useStableHandlers } from "@/lib/stableProps";
import type { TitleBarHandlers } from "@/components/app/handlerTypes";
import type { ViewId } from "@/components/ViewsPanel";
import type { AppScope } from "./appScope";

/** The title bar's buttons and menu. */
export function useTitleBarHandlers({ setWhatsNewOpen, toggleViewOf, togglePanelOf, front, workDir, setSidebarOpen, goBack, goForward, shortcutsRef, chooseWorkspace, navigate, navSnapshot }: Pick<AppScope, "setWhatsNewOpen" | "toggleViewOf" | "togglePanelOf" | "front" | "workDir" | "setSidebarOpen" | "goBack" | "goForward" | "shortcutsRef" | "chooseWorkspace" | "navigate" | "navSnapshot">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  // Changes takes about a second of git runs to read: they start when the pointer reaches its
  // item (or the panel's button, when it's the view that shows), and it usually opens with them done.
  const prepareView = (v: ViewId) => { if (v === "diff" && workDir) prefetchChanges(workDir, diffModeFor(workDir), loadDiffSettings().hideWhitespace); };
  const titleBarHandlers = useStableHandlers<TitleBarHandlers>({
    onWhatsNew: () => setWhatsNewOpen(true),
    onToggleView: toggleViewOf,
    onTogglePanel: togglePanelOf,
    onPreparePanel: () => { if (front) prepareView(front); },
    onToggleSidebar: () => setSidebarOpen((o) => !o),
    onBack: goBack,
    onForward: goForward,
  });
  const titleBarMenu = useStableHandlers<MenuBarActions>({
    runShortcut: (id) => { if (shortcutsRef.current) runShortcutAction(id, shortcutsRef.current); },
    newTerminal: () => shortcutsRef.current?.openNewTerminal(),
    openFolder: chooseWorkspace,
    openSettings: (s) => navigate(navSnapshot({ settingsOpen: true, settingsSection: s })),
    whatsNew: () => setWhatsNewOpen(true),
    goBack,
    goForward,
    cycleSession: (step) => shortcutsRef.current?.cycleSession(step),
  });
  return { titleBarHandlers, titleBarMenu, prepareView };
}
