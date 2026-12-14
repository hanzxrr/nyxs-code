import { useEffect, useRef } from "react";
import { addPanelTab, terminalTabsKey } from "@/lib/panelTabs";
import { useAppShortcuts, type AppShortcutActions } from "@/lib/useAppShortcuts";
import { adjacentSession } from "@/lib/sessionOrder";
import { moveCommandsToBackground } from "@/lib/commandBackground";
import { withView } from "@/lib/useChatViews";
import type { AppScope } from "./appScope";

/** What the keyboard shortcuts do. */
export function useShortcutActions({
  busy, stop, newChat, navigate, navSnapshot, settingsOpen, setShortcutsOpen, setFindOpen, setSessionSearchOpen, setSidebarOpen, togglePanelOf,
  toggleViewOf, patchViews, currentViews, workDir, goBack, goForward, activeId, orderedSessions, resumeSession, sessions,
}: Pick<AppScope, "busy" | "stop" | "newChat" | "navigate" | "navSnapshot" | "settingsOpen" | "setShortcutsOpen" | "setFindOpen" | "setSessionSearchOpen" | "setSidebarOpen" | "togglePanelOf" | "currentViews" | "workDir" | "toggleViewOf" | "patchViews" | "goBack" | "goForward" | "activeId" | "orderedSessions" | "resumeSession" | "sessions">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  const shortcutsRef = useRef<AppShortcutActions | null>(null);
  useAppShortcuts(shortcutsRef);
  useEffect(() => {
    shortcutsRef.current = {
      streaming: busy,
      stop,
      newChat,
      toggleSettings: () => navigate(navSnapshot({ settingsOpen: !settingsOpen, settingsSection: undefined })),
      toggleShortcuts: () => setShortcutsOpen((o) => !o),
      openFind: () => setFindOpen(true),
      toggleSessionSearch: () => setSessionSearchOpen((o) => !o),
      toggleSidebar: () => setSidebarOpen((o) => !o),
      togglePanel: togglePanelOf,
      toggleView: toggleViewOf,
      openNewTerminal: () => {
        // A terminal view that opens now comes with a shell of its own.
        if (currentViews?.views.includes("terminal")) addPanelTab(terminalTabsKey(workDir));
        patchViews((cur) => withView(cur, "terminal"));
      },
      goBack,
      goForward,
      cycleSession: (step) => {
        const id = adjacentSession(activeId, step, orderedSessions.map((s) => s.id));
        if (id) void resumeSession(id, sessions.find((s) => s.id === id)?.workspace);
      },
      moveToBackground: () => moveCommandsToBackground(activeId ?? undefined),
    };
  });
  return shortcutsRef;
}
