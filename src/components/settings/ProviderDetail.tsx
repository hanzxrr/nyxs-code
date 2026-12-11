import { type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { PROVIDERS, type ModelInfo, type ProviderId } from "@/lib/models";
import { useTranslations } from "@/lib/i18n";
import { ProviderIcon } from "./ProviderApiKeyModal";
import { ModelSwitchRow } from "./ModelSwitchRow";
import { PaneBadge, PaneGroup } from "./settingsControls";

/** The top of a provider's page in Settings › Providers: its icon, name, kind and what it is,
 *  with its main step (connect, disconnect, install) at the right. */
export function ProviderDetailHeader({ id, name, desc, tag, children }: { id: ProviderId; name?: string; desc: ReactNode; tag?: string; children?: ReactNode }) {
  return (
    <div className="mb-8 flex items-center gap-3">
      <ProviderIcon id={id} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h3 className="flex min-w-0 items-center gap-2 text-[15px] leading-5 font-[580] text-text-100">
          <span className="truncate">{name ?? PROVIDERS[id].name}</span>
          {tag && <PaneBadge>{tag}</PaneBadge>}
        </h3>
        <p className="truncate text-[14px] leading-5 text-text-300">{desc}</p>
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

/** A provider's models as switch rows under "Models", with how many are on. */
export function ModelsGroup({
  models,
  enabled,
  refreshing,
  firstRead,
  error,
  onToggle,
}: {
  models: ModelInfo[];
  enabled: Set<string>;
  /** A read the user started: the heading spins. */
  refreshing: boolean;
  /** A quiet read is under way: an empty list says it's loading rather than empty. */
  firstRead: boolean;
  error?: string;
  onToggle: (modelId: string) => void;
}) {
  const tr = useTranslations();
  const t = tr.settings;
  const count = models.length ? t.providersPane.modelsCount.replace("{enabled}", String(enabled.size)).replace("{total}", String(models.length)) : "";
  return (
    <PaneGroup
      title={
        <>
          {t.providerModels}
          {refreshing && <Loader2 className="size-3.5 shrink-0 animate-spin text-text-400" aria-label={tr.models.loading} />}
        </>
      }
      action={count ? <span className="text-[14px] leading-5 text-text-300">{count}</span> : undefined}
    >
      {error && <p className="py-3 text-[13px] text-red-400 break-words">{error}</p>}
      {models.length === 0 ? (
        <p className="py-3 text-[14px] leading-5 text-text-300">{refreshing || firstRead ? tr.models.loading : tr.models.noModelsFound}</p>
      ) : (
        models.map((m) => <ModelSwitchRow key={m.id} pane name={m.name} checked={enabled.has(m.id)} onToggle={() => onToggle(m.id)} />)
      )}
    </PaneGroup>
  );
}
