import { useMemo } from "react";
import type { Model } from "@/components/ui/claude-style-chat-input";
import { getActiveModels, getContextWindow, modelLogo, PROVIDERS } from "@/lib/models";
import type { AppScope } from "./appScope";

/** The active models, as the pickers list them. */
export function useModelOptions({ t, settings }: Pick<AppScope, "t" | "settings">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  const customProviderName = t.settings.customProviderName;
  const modelOptions: Model[] = useMemo(
    () =>
      getActiveModels(settings).map((m) => ({
        id: m.id,
        name: m.name,
        description: m.description,
        badge: m.badge,
        context: getContextWindow(m),
        ...modelLogo(m),
        provider: m.provider,
        providerName: m.provider === "custom" ? customProviderName : PROVIDERS[m.provider]?.name,
        providerLogo: PROVIDERS[m.provider]?.logo,
        providerLogoMono: PROVIDERS[m.provider]?.logoMono,
      })),
    [settings, customProviderName],
  );
  return modelOptions;
}
