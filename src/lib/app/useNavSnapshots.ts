import { useCallback } from "react";
import { useAppNavigation, type AppNavSnapshot } from "@/lib/appNavigation";
import type { AppScope } from "./appScope";

/** Where the user is (section, Settings), and going back and forward. */
export function useNavSnapshots({ setSection, setSettingsOpen, setSettingsSection, settingsOpen, settingsSection, section }: Pick<AppScope, "setSection" | "setSettingsOpen" | "setSettingsSection" | "settingsOpen" | "settingsSection" | "section">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  const applyNav = useCallback((snap: AppNavSnapshot) => {
    setSection(snap.section);
    setSettingsOpen(snap.settingsOpen);
    setSettingsSection(snap.settingsSection);
  }, [setSection, setSettingsOpen, setSettingsSection]);
  const { canGoBack, canGoForward, navigate, goBack, goForward } = useAppNavigation(
    { settingsOpen: false, section: "code", settingsSection: undefined },
    applyNav,
  );
  const navSnapshot = useCallback(
    (patch: Partial<AppNavSnapshot>): AppNavSnapshot => ({
      settingsOpen,
      settingsSection,
      section,
      ...patch,
    }),
    [settingsOpen, settingsSection, section],
  );
  const closeSettings = useCallback(() => {
    navigate(navSnapshot({ settingsOpen: false, settingsSection: undefined }));
  }, [navigate, navSnapshot]);
  return { canGoBack, canGoForward, navigate, goBack, goForward, navSnapshot, closeSettings };
}
