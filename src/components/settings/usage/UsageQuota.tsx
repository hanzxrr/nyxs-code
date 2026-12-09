import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslations } from "@/lib/i18n";
import type { Settings } from "@/lib/settings";
import type { PlanLimit, PlanUsage } from "@/lib/claudeCode";
import { cachedClaudePlanUsage, fetchClaudePlanUsage, onClaudePlanUsage } from "@/lib/claudeCode";
import { USAGE_LOG_EVENT } from "@/lib/usageLog";
import { agentCliOf, cachedAgentCliPlanUsage, fetchAgentCliPlanUsage } from "@/lib/agentCli";
import type { ProviderId } from "@/lib/models";
import { planLimitLabel, resetLabel } from "@/lib/planLimits";
import { windowElapsed } from "@/lib/usageStats";
import { SegmentedControl } from "../settingsControls";
import { ProviderLogo } from "./usageUi";
import { providerName, useGrown } from "./usageFormat";

/** The accounts whose plan limits Nyxs can read. */
const QUOTA_PROVIDERS: ProviderId[] = ["claude-code", "codex-cli", "antigravity-cli", "grok-cli"];
const HOUR = 3_600_000;
/** How often the other accounts are read again while the page is open: their readings are kept
 *  for a minute anyway. */
const POLL_MS = 60_000;
const WINDOW_MS: Record<PlanLimit["kind"], number | null> = { session: 5 * HOUR, weekly: 168 * HOUR, model: 168 * HOUR, period: null };

type Reading = { usage: PlanUsage | null; loading: boolean };

function cached(id: ProviderId): PlanUsage | null {
  if (id === "claude-code") return cachedClaudePlanUsage();
  const cli = agentCliOf(id);
  return cli ? cachedAgentCliPlanUsage(cli) : null;
}

function fetchUsage(id: ProviderId, force: boolean): Promise<PlanUsage | null> {
  if (id === "claude-code") return fetchClaudePlanUsage(force);
  const cli = agentCliOf(id);
  return cli ? fetchAgentCliPlanUsage(cli, force) : Promise.resolve(null);
}

function LimitBar({ limit, mode }: { limit: PlanLimit; mode: "used" | "available" }) {
  const t = useTranslations().usage;
  const tc = useTranslations().chatInput;
  const grown = useGrown();
  // Codex can report more than 100 % once a window is overrun.
  const used = Math.max(0, Math.min(100, limit.utilization));
  const shown = mode === "used" ? used : 100 - used;
  const windowMs = WINDOW_MS[limit.kind];
  const elapsed = windowMs ? windowElapsed(limit.resetsAt, windowMs) : null;
  // Ahead of an even pace by more than a tenth of the window, once there is something to compare.
  const ahead = elapsed !== null && used >= 10 && used / 100 > elapsed + 0.1;
  const tone = used >= 100 ? "var(--danger)" : ahead || used >= 80 ? "var(--warning)" : mode === "used" ? "var(--text-300)" : "var(--accent)";
  const mark = elapsed === null ? null : mode === "used" ? elapsed : 1 - elapsed;
  return (
    <div className="max-w-[240px]">
      <div className="flex justify-between gap-3 text-[12.5px]">
        <span className="min-w-0 truncate text-text-200">{planLimitLabel(limit, tc)}</span>
        <span className="shrink-0 font-medium text-text-100 tabular-nums">
          {(mode === "used" ? t.pctUsed : t.pctFree).replace("{n}", String(Math.round(mode === "used" ? limit.utilization : shown)))}
        </span>
      </div>
      <div className="relative my-1.5 h-1 rounded-sm bg-bg-200">
        <span className="absolute inset-y-0 left-0 rounded-sm transition-[width] duration-700 ease-out" style={{ width: grown ? `${shown}%` : 0, background: tone }} />
        {mark !== null && (
          <span
            className="absolute -top-[3px] h-2.5 w-0.5 rounded-[1px] bg-text-300"
            style={{ left: `calc(${mark * 100}% - 1px)` }}
            data-tooltip={t.paceMark}
            aria-label={t.paceMark}
          />
        )}
      </div>
      {limit.resetsAt && (
        <p className="text-[12px] text-text-400">
          {resetLabel(limit.kind, limit.resetsAt, tc)}
          {ahead && <span style={{ color: "var(--warning)" }}> · {t.aheadOfPace}</span>}
        </p>
      )}
    </div>
  );
}

export function UsageQuota({ settings }: { settings: Settings }) {
  const t = useTranslations().usage;
  const [mode, setMode] = useState<"used" | "available">("available");
  const connected = QUOTA_PROVIDERS.filter((id) => !!settings[id]?.apiKey);
  const connectedKey = connected.join(",");
  const [readings, setReadings] = useState<Record<string, Reading>>(() =>
    Object.fromEntries(connected.map((id) => [id, { usage: cached(id), loading: true }])),
  );

  // Each account read again in the background; what it showed stays until the new reading comes.
  const load = useCallback(() => {
    const ids = connectedKey ? (connectedKey.split(",") as ProviderId[]) : [];
    for (const id of ids) {
      void fetchUsage(id, false)
        .catch(() => null)
        .then((usage) => setReadings((prev) => ({ ...prev, [id]: { usage: usage ?? prev[id]?.usage ?? null, loading: false } })));
    }
  }, [connectedKey]);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, POLL_MS);
    // A turn that just ended moved the limits; so may time spent away from the window.
    window.addEventListener(USAGE_LOG_EVENT, load);
    window.addEventListener("focus", load);
    // Claude Code tells every change at once, during turns too.
    const off = onClaudePlanUsage((usage) => setReadings((prev) => ({ ...prev, "claude-code": { usage, loading: false } })));
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(USAGE_LOG_EVENT, load);
      window.removeEventListener("focus", load);
      off();
    };
  }, [load]);

  return (
    <section className="mt-12">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center">
        <div className="flex">
          <SegmentedControl<"used" | "available">
            value={mode}
            options={[{ id: "available", label: t.available }, { id: "used", label: t.used }]}
            onChange={setMode}
          />
        </div>
        <h3 className="text-[18px] font-medium text-text-100">{t.weeklyQuota}</h3>
        <div />
      </div>

      {connected.length === 0 ? (
        <p className="mt-6 text-center text-[13px] text-text-400">{t.noAccounts}</p>
      ) : (
        <table className="mt-4 w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-bg-300 text-[12px] text-text-300">
              <th className="w-[30%] pb-2 font-medium">{t.colAccount}</th>
              <th className="w-[32%] pb-2 font-medium">{t.colWeekly}</th>
              <th className="pb-2 font-medium">{t.colOther}</th>
            </tr>
          </thead>
          <tbody>
            {connected.map((id) => {
              const r = readings[id] ?? { usage: null, loading: true };
              const limits = r.usage?.limits ?? [];
              const weekly = limits.find((l) => l.kind === "weekly") ?? limits.find((l) => l.kind === "model" && limits.every((x) => x.kind !== "weekly"));
              const others = limits.filter((l) => l !== weekly);
              const empty = !r.usage || limits.length === 0;
              return (
                <tr key={id} className="border-b border-bg-300 align-top last:border-0">
                  <td className="py-3 pr-4">
                    <div className="flex gap-2.5">
                      <span className="mt-0.5">
                        <ProviderLogo provider={id} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-text-100">{providerName(id, "")}</p>
                        <p className="text-[12px] text-text-400 capitalize">
                          {r.usage?.subscription ? `${t.subscription} · ${r.usage.subscription}` : t.subscription}
                        </p>
                      </div>
                    </div>
                  </td>
                  {empty ? (
                    <td colSpan={2} className="py-3 text-[12.5px] text-text-400">
                      {r.loading ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Loader2 className="h-3 w-3 animate-spin" /> {t.quotaLoading}
                        </span>
                      ) : (
                        t.quotaUnavailable
                      )}
                    </td>
                  ) : (
                    <>
                      <td className="py-3 pr-4">{weekly ? <LimitBar limit={weekly} mode={mode} /> : <span className="text-[12.5px] text-text-400">{t.noWeekly}</span>}</td>
                      <td className="py-3">
                        {others.length ? (
                          <div className="space-y-2.5">
                            {others.map((l, i) => (
                              <LimitBar key={`${l.kind}-${l.model ?? ""}-${i}`} limit={l} mode={mode} />
                            ))}
                          </div>
                        ) : (
                          <span className="text-[12.5px] text-text-400">—</span>
                        )}
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
