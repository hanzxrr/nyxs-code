import { useEffect, useRef } from "react";
import { NEW_TERMINAL_EVENT } from "@/lib/terminalShortcut";
import { useAppShortcuts, type AppShortcutActions } from "@/lib/useAppShortcuts";
import { adjacentSession } from "@/lib/sessionOrder";
import { moveCommandsToBackground } from "@/lib/commandBackground";
import { withView } from "@/lib/useChatViews";
import type { AppScope } from "./appScope";

/** What the keyboard shortcuts do. */
export function useShortcutActions({
  busy, stop, newChat, navigate, navSnapshot, settingsOpen, setShortcutsOpen, setFindOpen, setSessionSearchOpen, setSidebarOpen, setViewsOpen,
  toggleViewOf, patchViews, goBack, goForward, activeId, orderedSessions, resumeSession, sessions,
}: Pick<AppScope, "busy" | "stop" | "newChat" | "navigate" | "navSnapshot" | "settingsOpen" | "setShortcutsOpen" | "setFindOpen" | "setSessionSearchOpen" | "setSidebarOpen" | "setViewsOpen" | "toggleViewOf" | "patchViews" | "goBack" | "goForward" | "activeId" | "orderedSessions" | "resumeSession" | "sessions">) {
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
      closeViews: () => setViewsOpen(false),
      toggleView: toggleViewOf,
      openNewTerminal: () => {
        patchViews((cur) => withView(cur, "terminal"));
        window.dispatchEvent(new Event(NEW_TERMINAL_EVENT));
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
