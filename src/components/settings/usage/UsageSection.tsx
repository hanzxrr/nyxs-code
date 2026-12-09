import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "@/lib/i18n";
import type { Settings } from "@/lib/settings";
import { backfillUsageLog, dayKey, loadUsageLog, USAGE_LOG_EVENT, type UsageRecord } from "@/lib/usageLog";
import { summarize, withCosts } from "@/lib/usageStats";
import { priceForModel } from "@/lib/pricing";
import { REGISTRY_EVENT } from "@/lib/modelRegistry";
import { warmModelRegistry } from "@/lib/ai";
import { listSessionsByState } from "@/lib/sessionStorage";
import { loadRecentWorkspaces } from "@/lib/workspace";
import { SegmentedControl } from "../settingsControls";
import { RANGE_DAYS, type UsageRange } from "./usageFormat";
import { UsageSummary } from "./UsageSummary";
import { UsageAnalytics } from "./UsageAnalytics";
import { UsageQuota } from "./UsageQuota";

/** Settings › Usage and limits: the tokens Nyxs' turns used, by day, provider and model, what they
 *  would cost at API prices, and how much of each connected plan's limits is gone. */
export function UsageSection({ settings }: { settings: Settings }) {
  const t = useTranslations().usage;
  const [tab, setTab] = useState<"summary" | "analytics">("summary");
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
    // The first time, the sessions saved before the log existed fill it in.
    void listSessionsByState(loadRecentWorkspaces())
      .then(({ active, archived }) => backfillUsageLog([...active, ...archived]))
      .catch(() => false);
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

  const rangeControl = (
    <SegmentedControl<UsageRange>
      value={range}
      options={[
        { id: "7", label: t.range7 },
        { id: "30", label: t.range30 },
        { id: "90", label: t.range90 },
        { id: "all", label: t.rangeAll },
      ]}
      onChange={setRange}
    />
  );

  return (
    <div className="pb-6">
      <h2 className="text-[18px] font-semibold text-text-100">{t.title}</h2>
      <div className="mt-3 flex">
        <SegmentedControl<"summary" | "analytics">
          value={tab}
          options={[
            { id: "summary", label: t.tabSummary },
            { id: "analytics", label: t.tabAnalytics },
          ]}
          onChange={setTab}
        />
      </div>

      {tab === "summary" ? (
        <>
          <UsageSummary key={`s-${range}`} records={records} summary={summary} rangeDays={days} rangeControl={rangeControl} />
          <UsageQuota settings={settings} />
        </>
      ) : (
        <UsageAnalytics key={`a-${range}`} summary={summary} rangeControl={rangeControl} />
      )}
    </div>
  );
}
