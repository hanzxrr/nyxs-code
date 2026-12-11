import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import type { Settings } from "@/lib/settings";
import { dayKey, loadUsageLog, rebuildUsageHistory, usageHistoryRebuilt, USAGE_LOG_EVENT, type SessionUsageHistory, type UsageRecord } from "@/lib/usageLog";
import { summarize, withCosts } from "@/lib/usageStats";
import { priceForModel } from "@/lib/pricing";
import { REGISTRY_EVENT } from "@/lib/modelRegistry";
import { warmModelRegistry } from "@/lib/ai";
import { listSessionsByState, readSessionUsage } from "@/lib/sessionStorage";
import { getModel } from "@/lib/models";
import { loadRecentWorkspaces } from "@/lib/workspace";
import { RANGE_DAYS, type UsageRange } from "./usageFormat";
import { UsageLimits } from "./UsageLimits";
import { UsageActivity } from "./UsageActivity";
import { UsageBreakdown } from "./UsageBreakdown";

/** Every saved session's replies (four sessions read at a time), then the log's history rebuilt
 *  from them, each under its session's provider and model. */
async function readUsageHistory(settings: Settings): Promise<boolean> {
  const { active, archived } = await listSessionsByState(loadRecentWorkspaces());
  const all = [...active, ...archived];
  const history: SessionUsageHistory[] = [];
  for (let i = 0; i < all.length; i += 4) {
    const batch = await Promise.all(
      all.slice(i, i + 4).map(async (s) => {
        const read = await readSessionUsage(s.workspace ?? null, s.id);
        return { model: read?.model, replies: read?.replies ?? [], fallback: { modifiedAt: s.modifiedAt, usageTotals: s.usageTotals } };
      }),
    );
    history.push(...batch);
  }
  return rebuildUsageHistory(history, (id) => {
    const m = getModel(id, settings);
    if (m) return { provider: m.provider, model: m.apiModel, label: m.name };
    const cut = id.indexOf(":");
    return cut > 0 ? { provider: id.slice(0, cut), model: id.slice(cut + 1) } : { provider: "", model: id };
  });
}

/** Settings › Usage: how much of each connected plan's limits is gone and where its pace is
 *  heading, then the tokens Nyxs' turns used, by day, provider and model, and what they would cost
 *  at API prices, on one page. */
export function UsageSection({ settings }: { settings: Settings }) {
  // Read by the one-time history rebuild, started from an effect that runs once.
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  });
  const t = useTranslations().usage;
  const [range, setRange] = useState<UsageRange>("30");
  const [records, setRecords] = useState<UsageRecord[]>(loadUsageLog);
  // The day, so a page left open past midnight moves on to the new one by itself.
  const [today, setToday] = useState(() => dayKey(Date.now()));
  // Bumped when models.dev's prices arrive, so the costs are worked out again with them.
  const [prices, setPrices] = useState(0);

  useEffect(() => {
    const sync = () => setRecords(loadUsageLog());
    window.addEventListener(USAGE_LOG_EVENT, sync);
    // Turns that end in another of the app's windows write the log there.
    const fromElsewhere = (e: StorageEvent) => {
      if (e.key?.startsWith("nyxs.usageLog")) sync();
    };
    window.addEventListener("storage", fromElsewhere);
    const clock = window.setInterval(() => setToday(dayKey(Date.now())), 60_000);
    // Prices: fetched again once a day (warmModelRegistry keeps a day-old copy), also while the
    // page stays open.
    const repriced = () => setPrices((n) => n + 1);
    window.addEventListener(REGISTRY_EVENT, repriced);
    void warmModelRegistry();
    const priceClock = window.setInterval(() => void warmModelRegistry(), 3_600_000);
    // The first time, the sessions saved before the log existed fill in the days before it.
    if (!usageHistoryRebuilt()) void readUsageHistory(settingsRef.current).catch(() => false);
    return () => {
      window.removeEventListener(USAGE_LOG_EVENT, sync);
      window.removeEventListener("storage", fromElsewhere);
      window.clearInterval(clock);
      window.removeEventListener(REGISTRY_EVENT, repriced);
      window.clearInterval(priceClock);
    };
  }, []);

  const days = RANGE_DAYS[range];
  const priced = useMemo(() => {
    void prices; // only marks that new prices came: priceForModel reads them
    return withCosts(records, priceForModel);
  }, [records, prices]);
  const summary = useMemo(() => {
    const [y, m, d] = today.split("-").map(Number);
    return summarize(priced, days, new Date(y, m - 1, d));
  }, [priced, days, today]);

  return (
    <div>
      {/* The pane names its page in the menu, not over the content. */}
      <h2 className="sr-only">{t.title}</h2>
      <UsageLimits settings={settings} />
      <UsageActivity records={records} summary={summary} range={range} onRange={setRange} />
      <UsageBreakdown summary={summary} />
    </div>
  );
}
