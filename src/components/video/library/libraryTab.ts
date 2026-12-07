import { useSyncExternalStore } from "react";

/** The media bin's tabs. The agent's `library` tool opens one, as a click on its icon would. */
export const LIBRARY_TABS = ["media", "sounds", "motion", "transitions", "text", "captions", "color"] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number];

let tab: LibraryTab = "media";
const listeners = new Set<() => void>();

export function setLibraryTab(next: LibraryTab): void {
  if (next === tab) return;
  tab = next;
  for (const l of listeners) l();
}

export const getLibraryTab = () => tab;

export const useLibraryTab = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => tab,
  );
