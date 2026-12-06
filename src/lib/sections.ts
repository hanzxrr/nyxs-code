import { useEffect, useRef } from "react";

export type Section = "chat" | "code" | "projects" | "routines" | "artifacts" | "customize" | "feedback" | "sessions";

const SECTION_LABELS: Record<Section, string> = {
  chat: "Chat",
  code: "Code",
  projects: "Projects",
  routines: "Scheduled",
  artifacts: "Artifacts",
  customize: "Plugins",
  feedback: "Feedback",
  sessions: "Sessions",
};

export function sectionLabel(id: Section): string {
  return SECTION_LABELS[id] ?? id;
}

const OPEN_SECTION_EVENT = "nyxs:open-section";

/** Asks the app to show one of its pages, from a part of it that can't navigate itself (the
 *  composer's + menu opens Plugins). */
export function openSection(section: Section): void {
  window.dispatchEvent(new CustomEvent<Section>(OPEN_SECTION_EVENT, { detail: section }));
}

/** App.tsx: shows the page `openSection` asks for. */
export function useOpenSectionEvent(open: (section: Section) => void): void {
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    const on = (e: Event) => openRef.current((e as CustomEvent<Section>).detail);
    window.addEventListener(OPEN_SECTION_EVENT, on);
    return () => window.removeEventListener(OPEN_SECTION_EVENT, on);
  }, []);
}
