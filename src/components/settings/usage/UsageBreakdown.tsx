import { useState } from "react";
import { Info } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import type { UsageGroup, UsageSummary } from "@/lib/usageStats";
import { PaneGroup } from "../settingsControls";
import { ProviderLogo } from "./usageUi";
import { providerHue, providerName, useGrown, useUsageFormat } from "./usageFormat";

/** How many models show before "Show all". */
const MODELS_SHOWN = 4;
const GRID = "grid grid-cols-[minmax(0,220px)_minmax(0,1fr)_88px_128px] items-center gap-5";

function ColumnHeads() {
  const t = useTranslations().usage;
  return (
    <div className={`${GRID} pt-2 pb-1 text-[13px] text-text-300`} aria-hidden>
      <span />
      <span />
      <span className="truncate text-right">{t.metricTokens}</span>
      <span className="truncate text-right">{t.colApiCost}</span>
    </div>
  );
}

function ShareRow({ group, total, name, hue, note }: { group: UsageGroup; total: number; name: string; hue: string; note?: string }) {
  const f = useUsageFormat();
  const grown = useGrown();
  const share = total ? (group.tokens / total) * 100 : 0;
  return (
    <div className={`${GRID} py-3 text-[14px] leading-5`}>
      <span className="flex min-w-0 items-center gap-2.5">
        <ProviderLogo provider={group.provider} className="size-4" />
        <span className="truncate text-text-100">{name}</span>
        {note && (
          <span className="shrink-0 text-text-400" data-tooltip={note} aria-label={note}>
            <Info className="size-3.5" strokeWidth={1.75} />
          </span>
        )}
      </span>
      <span className="relative h-2 rounded-full bg-text-100/[0.06]">
        <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-1000 ease-out" style={{ width: grown ? `${Math.max(share, share ? 1 : 0)}%` : 0, background: hue }} />
      </span>
      <span className="text-right text-text-100 tabular-nums">{f.tokens(group.tokens)}</span>
      <span className="text-right text-text-300 tabular-nums">{group.costUsd ? f.usd(group.costUsd) : "—"}</span>
    </div>
  );
}

/** Settings › Usage › By provider and By model: each one's share of the range's tokens as a bar,
 *  with its tokens and what they'd cost at API prices. */
export function UsageBreakdown({ summary }: { summary: UsageSummary }) {
  const tr = useTranslations();
  const t = tr.usage;
  const [allModels, setAllModels] = useState(false);
  // The custom endpoint is named in the app's language, like in Providers.
  const nameOf = (provider: string) => (provider === "custom" ? tr.settings.customProviderName : providerName(provider, t.earlierSessions));
  const models = allModels ? summary.byModel : summary.byModel.slice(0, MODELS_SHOWN);
  return (
    <>
      <PaneGroup title={t.byProviderShort}>
        {summary.byProvider.length === 0 ? (
          <p className="py-3 text-[14px] leading-5 text-text-300">{t.empty}</p>
        ) : (
          <>
            <ColumnHeads />
            {summary.byProvider.map((g, i) => (
              <ShareRow
                key={g.id}
                group={g}
                total={summary.tokens}
                name={nameOf(g.provider)}
                hue={providerHue(g.provider, i)}
                note={g.provider ? undefined : t.earlierNote}
              />
            ))}
          </>
        )}
      </PaneGroup>

      {summary.byModel.length > 0 && (
        <PaneGroup title={t.byModelShort} action={<span className="text-[13px] leading-5 text-text-300">{t.modelsCount.replace("{n}", String(summary.byModel.length))}</span>}>
          <ColumnHeads />
          {models.map((g, i) => (
            <ShareRow
              key={g.id}
              group={g}
              total={summary.tokens}
              name={g.label ?? (g.model || t.earlierSessions)}
              hue={providerHue(g.provider, i)}
              note={g.provider ? undefined : t.earlierNote}
            />
          ))}
          {summary.byModel.length > MODELS_SHOWN && !allModels && (
            <div className="py-3">
              <button type="button" onClick={() => setAllModels(true)} className="text-[14px] leading-5 text-accent hover:underline underline-offset-2">
                {t.showAllModels.replace("{n}", String(summary.byModel.length))}
              </button>
            </div>
          )}
        </PaneGroup>
      )}
      <p className="text-[13px] leading-5 text-text-300">{t.apiCostFootnote}</p>
    </>
  );
}
