import { useSyncExternalStore } from "react";
import { useCustomTheme, type ActiveCustomTheme } from "@/themes";
import { modHost } from "./io";

/**
 * The theme chosen in Settings › Appearance, unless the open session has a look of its own: a theme
 * a mod sets (one the agent wrote for the user) is the more specific choice and is drawn instead.
 */
export function useShownCustomTheme(): ActiveCustomTheme | null {
  const custom = useCustomTheme();
  const sessionLook = useSyncExternalStore(modHost.subscribe, () => modHost.theme(modHost.activeKey) !== null);
  return sessionLook ? null : custom;
}
