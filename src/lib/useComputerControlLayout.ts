import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { listen } from "@tauri-apps/api/event";

/** The `computer-control` event (`src-tauri/src/computer/compact.rs`): whether an agent has the
 *  computer, and while it has, the chat whose agent it is (null when it couldn't be told). */
export interface ComputerControlEvent {
  on: boolean;
  chat: string | null;
}

/**
 * While the agent uses the computer the window steps aside to a narrow strip
 * (`src-tauri/src/computer/compact.rs`): the sidebar closes so the chat fills it, and opens again
 * as the user had it once the agent lets go. Returns whether the agent has the computer, so the
 * side panel steps aside too: it is never narrower than 600 px, so in the strip it pushed the
 * chat out and its page stuck out past the window.
 *
 * The strip shows the session using the computer, not the one the user had open: that one comes
 * back when the agent lets go, unless the user opened another meanwhile.
 */
export function useComputerControlLayout(
  sidebarOpen: boolean,
  setSidebarOpen: Dispatch<SetStateAction<boolean>>,
  activeId: string | null,
  showSession: (id: string) => void,
): boolean {
  const openRef = useRef(sidebarOpen);
  const activeRef = useRef(activeId);
  const showRef = useRef(showSession);
  const [controlled, setControlled] = useState(false);
  useEffect(() => {
    openRef.current = sidebarOpen;
    activeRef.current = activeId;
    showRef.current = showSession;
  });
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let before: boolean | null = null;
    // The session the user had open, and the one shown in its place, while an agent works.
    let swapped: { from: string; to: string } | null = null;
    const unlisten = listen<ComputerControlEvent>("computer-control", (e) => {
      const { on, chat } = e.payload;
      setControlled(on);
      if (on) {
        if (before === null) before = openRef.current;
        setSidebarOpen(false);
        const from = activeRef.current;
        if (chat && chat !== from) {
          // A new session not sent yet has no id to come back to: the agent's stays.
          swapped = from ? { from: swapped?.from ?? from, to: chat } : null;
          showRef.current(chat);
        }
        return;
      }
      if (before !== null) {
        setSidebarOpen(before);
        before = null;
      }
      if (swapped && activeRef.current === swapped.to) showRef.current(swapped.from);
      swapped = null;
    });
    return () => {
      void unlisten.then((f) => f());
    };
  }, [setSidebarOpen]);
  return controlled;
}
