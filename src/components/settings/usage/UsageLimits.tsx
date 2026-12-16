import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { getLanguage, useTranslations } from "@/lib/i18n";
import type { Settings } from "@/lib/settings";
import type { PlanLimit, PlanUsage } from "@/lib/claudeCode";
import { cachedClaudePlanUsage, fetchClaudePlanUsage, onClaudePlanUsage } from "@/lib/claudeCode";
import { USAGE_LOG_EVENT } from "@/lib/usageLog";
import { agentCliOf, cachedAgentCliPlanUsage, fetchAgentCliPlanUsage } from "@/lib/agentCli";
import { lastClaudeCodePlan } from "@/lib/useClaudeCodeStatus";
import { planName } from "@/lib/planNames";
import type { ProviderId } from "@/lib/models";
import { planLimitLabel, resetLabel } from "@/lib/planLimits";
import { PLAN_WINDOW_MS, accountPace, planLimitPace, windowElapsed, type LimitPace } from "@/lib/usageStats";
import { PaneBadge, PaneGroup } from "../settingsControls";
import { ProviderLogo } from "./usageUi";
import { providerName, useGrown } from "./usageFormat";

/** The accounts whose plan limits Nyxs can read. */
const QUOTA_PROVIDERS: ProviderId[] = ["claude-code", "codex-cli", "antigravity-cli", "grok-cli"];
/** How often the accounts are read again while the page is open and in front. Without a Claude
 *  Code chat running, each reading starts a CLI of its own (up to four, with network), and each
 *  turn already reports Claude's limits as it goes. */
const POLL_MS = 5 * 60_000;

/** Whether someone can be looking at the page: a reading for a window behind another app or in
 *  the tray waits until it comes back, when the focus reads it once. */
const watched = () => !document.hidden && document.hasFocus();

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

function LimitRow({ limit }: { limit: PlanLimit }) {
  const t = useTranslations().usage;
  const tc = useTranslations().chatInput;
  const grown = useGrown();
  // Codex can report more than 100 % once a window is overrun.
  const used = Math.max(0, Math.min(100, limit.utilization));
  const windowMs = PLAN_WINDOW_MS[limit.kind];
  const elapsed = windowMs ? windowElapsed(limit.resetsAt, windowMs) : null;
  const pace = planLimitPace(limit);
  const tone = used >= 100 ? "var(--danger)" : pace?.state === "ahead" || used >= 80 ? "var(--warning)" : "var(--accent)";
  return (
    <div className="grid grid-cols-[190px_minmax(0,1fr)_64px] items-center gap-6 py-3">
      <div className="min-w-0">
        <p className="truncate text-[14px] leading-5 text-text-100">{planLimitLabel(limit, tc)}</p>
        {limit.resetsAt && <p className="truncate text-[13px] leading-[17px] text-text-300">{resetLabel(limit.kind, limit.resetsAt, tc)}</p>}
      </div>
      <div
        className="relative h-2 rounded-full"
        style={{ background: `color-mix(in srgb, ${tone} 14%, transparent)` }}
        role="progressbar"
        aria-label={planLimitLabel(limit, tc)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(used)}
      >
        <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out" style={{ width: grown ? `${used}%` : 0, background: tone }} />
        {elapsed !== null && (
          <span
            className="absolute -top-[3px] h-3.5 w-0.5 rounded-[1px] bg-text-300"
            style={{ left: `calc(${elapsed * 100}% - 1px)` }}
            data-tooltip={t.paceMark}
            aria-label={t.paceMark}
          />
        )}
      </div>
      <p className="text-right text-[13px] text-text-300 tabular-nums">{Math.round(limit.utilization)} %</p>
    </div>
  );
}

function paceSentence(pace: LimitPace, t: ReturnType<typeof useTranslations>["usage"]): string {
  const day = (ms: number) => new Date(ms).toLocaleDateString(getLanguage(), { weekday: "long" });
  if (pace.state === "hit") return t.paceHit.replace("{day}", day(pace.resetsAt));
  if (pace.state === "ahead") return t.paceAhead.replace("{day}", day(pace.hitsAt));
  return t.paceOk.replace("{day}", day(pace.resetsAt));
}

/** Settings › Usage › Your limits: each connected subscription's limits, with where its pace is
 *  heading in one sentence, like a plan's own usage page. */
export function UsageLimits({ settings }: { settings: Settings }) {
  const t = useTranslations().usage;
  const connected = QUOTA_PROVIDERS.filter((id) => !!settings[id]?.apiKey);
  const connectedKey = connected.join(",");
  const [readings, setReadings] = useState<Record<string, Reading>>(() =>
    Object.fromEntries(connected.map((id) => [id, { usage: cached(id), loading: true }])),
  );
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  // Each account read again in the background; what it showed stays until the new reading comes.
  const load = useCallback(
    (force = false) => {
      const ids = connectedKey ? (connectedKey.split(",") as ProviderId[]) : [];
      for (const id of ids) {
        void fetchUsage(id, force)
          .catch(() => null)
          .then((usage) => {
            setReadings((prev) => ({ ...prev, [id]: { usage: usage ?? prev[id]?.usage ?? null, loading: false } }));
            if (usage) setUpdatedAt(Date.now());
          });
      }
    },
    [connectedKey],
  );

  useEffect(() => {
    load();
    // Not forced, so a reading under a minute old is reused instead of asked again.
    const again = () => load();
    const ifWatched = () => {
      if (watched()) again();
    };
    const timer = window.setInterval(ifWatched, POLL_MS);
    // A turn that just ended moved the limits; so may time spent away from the window.
    window.addEventListener(USAGE_LOG_EVENT, ifWatched);
    window.addEventListener("focus", again);
    // Claude Code tells every change at once, during turns too.
    const off = onClaudePlanUsage((usage) => {
      setReadings((prev) => ({ ...prev, "claude-code": { usage, loading: false } }));
      setUpdatedAt(Date.now());
    });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(USAGE_LOG_EVENT, ifWatched);
      window.removeEventListener("focus", again);
      off();
    };
  }, [load]);

  const time = updatedAt ? new Date(updatedAt).toLocaleTimeString(getLanguage(), { hour: "numeric", minute: "2-digit" }) : null;

  return (
    <PaneGroup
      title={t.yourLimits}
      action={
        connected.length > 0 ? (
          <span className="flex items-center gap-1.5 text-[13px] leading-5 text-text-300">
            {time && <span>{t.updatedAt.replace("{time}", time)} ·</span>}
            <button type="button" onClick={() => load(true)} className="text-accent hover:underline underline-offset-2">{t.refresh}</button>
          </span>
        ) : undefined
      }
    >
      {connected.length === 0 ? (
        <p className="py-3 text-[14px] leading-5 text-text-300">{t.noAccounts}</p>
      ) : (
        connected.map((id) => {
          const r = readings[id] ?? { usage: null, loading: true };
          const limits = r.usage?.limits ?? [];
          const pace = accountPace(limits);
          // Claude Code's usage reading says "max" for both upper tiers; its status tells them apart.
          const plan = (id === "claude-code" && lastClaudeCodePlan()) || planName(r.usage?.subscription);
          return (
            <div key={id} className="py-3">
              <div className="flex items-center gap-2.5">
                <ProviderLogo provider={id} className="size-4" />
                <span className="text-[14px] leading-5 text-text-100">{providerName(id, "")}</span>
                {plan && <PaneBadge>{plan}</PaneBadge>}
              </div>
              {limits.length === 0 ? (
                <p className="pt-2 text-[14px] leading-5 text-text-300">
                  {r.loading ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="size-3.5 animate-spin" /> {t.quotaLoading}
                    </span>
                  ) : (
                    t.quotaUnavailable
                  )}
                </p>
              ) : (
                <>
                  {pace && <p className="mt-2.5 text-[15px] leading-5 font-[580] text-text-100">{paceSentence(pace, t)}</p>}
                  <div className="mt-1 divide-y divide-text-100/[0.07]">
                    {limits.map((l, i) => (
                      <LimitRow key={`${l.kind}-${l.model ?? ""}-${i}`} limit={l} />
                    ))}
                  </div>
                </>
              )}
            </div>
          );
        })
      )}
    </PaneGroup>
  );
}
