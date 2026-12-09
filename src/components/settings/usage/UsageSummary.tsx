import { useMemo } from "react";
import { useTranslations } from "@/lib/i18n";
import { dayKey, type UsageRecord } from "@/lib/usageLog";
import { lifetimeTokens, longestStreak, recordTokens, type UsageSummary as Summary } from "@/lib/usageStats";
import { CountUp, ProviderLogo } from "./usageUi";
import { providerHue, providerName, useGrown, useUsageFormat } from "./usageFormat";

const WEEKS = 53;
const CELL = 13;
const GAP = 3;
const LEFT = 30;
const TOP = 18;

/** The year as a grid of days, a column per week, today in the last one. Days outside the chosen
 *  range are dimmed. */
function Heatmap({ records, inRange }: { records: UsageRecord[]; inRange: Set<string> }) {
  const t = useTranslations().usage;
  const f = useUsageFormat();
  const locale = f.locale;
  const { cells, months, weekdays } = useMemo(() => {
    const perDay = new Map<string, number>();
    for (const r of records) perDay.set(r.day, (perDay.get(r.day) ?? 0) + recordTokens(r));
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // Weeks start on Monday; the grid ends with the week holding today.
    const dow = (today.getDay() + 6) % 7;
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - dow - (WEEKS - 1) * 7);
    const max = Math.max(1, ...perDay.values());
    const cells: { key: string; x: number; y: number; tokens: number; level: number; today: boolean }[] = [];
    const months: { x: number; label: string }[] = [];
    let lastMonth = -1;
    for (let w = 0; w < WEEKS; w++) {
      for (let d = 0; d < 7; d++) {
        const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d);
        if (day > today) continue;
        const key = dayKey(day);
        const tokens = perDay.get(key) ?? 0;
        // Square-root steps, so a few huge days don't leave every other day in the lowest one.
        const level = tokens ? Math.min(4, 1 + Math.floor(Math.sqrt(tokens / max) * 4)) : 0;
        cells.push({ key, x: LEFT + w * (CELL + GAP), y: TOP + d * (CELL + GAP), tokens, level, today: day.getTime() === today.getTime() });
        if (d === 0 && day.getMonth() !== lastMonth && day.getDate() <= 7) {
          lastMonth = day.getMonth();
          months.push({ x: LEFT + w * (CELL + GAP), label: day.toLocaleDateString(locale, { month: "short" }) });
        }
      }
    }
    const weekdays = [0, 2, 4].map((i) => ({
      y: TOP + i * (CELL + GAP) + CELL - 3,
      label: new Date(2024, 0, 1 + i).toLocaleDateString(locale, { weekday: "short" }),
    }));
    return { cells, months, weekdays };
  }, [records, locale]);

  return (
    <svg width={LEFT + WEEKS * (CELL + GAP)} height={TOP + 7 * (CELL + GAP)} className="mx-auto block max-w-full" role="img" aria-label={t.dailyTokens}>
      {months.map((m) => (
        <text key={`${m.x}`} x={m.x} y={10} className="fill-text-400 text-[11px]">{m.label}</text>
      ))}
      {weekdays.map((w) => (
        <text key={w.y} x={0} y={w.y} className="fill-text-400 text-[10px]">{w.label}</text>
      ))}
      {cells.map((c, i) => (
        <rect
          key={c.key}
          x={c.x}
          y={c.y}
          width={CELL}
          height={CELL}
          rx={3}
          className="usage-cell"
          style={{
            fill: c.level ? `color-mix(in srgb, var(--accent) ${[0, 28, 48, 72, 100][c.level]}%, var(--bg-200))` : "var(--bg-200)",
            stroke: c.today ? "var(--text-100)" : undefined,
            strokeWidth: c.today ? 1.2 : undefined,
            opacity: inRange.has(c.key) ? 1 : 0.45,
            animationDelay: `${Math.min(i * 1.4, 520)}ms`,
          }}
          data-tooltip={`${c.tokens ? t.dayTokens.replace("{tokens}", f.tokens(c.tokens)) : t.noActivity} · ${f.day(c.key)}`}
        />
      ))}
    </svg>
  );
}

export function UsageSummary({ records, summary, rangeDays, rangeControl }: { records: UsageRecord[]; summary: Summary; rangeDays: number; rangeControl: React.ReactNode }) {
  const t = useTranslations().usage;
  const f = useUsageFormat();
  const grown = useGrown();
  const lifetime = useMemo(() => lifetimeTokens(records), [records]);
  const streak = useMemo(() => longestStreak(records), [records]);
  const inRange = useMemo(() => new Set(summary.days.map((d) => d.day)), [summary]);
  const providers = summary.byProvider.slice(0, 4);

  return (
    <div className="usage-pane">
      <div className="relative mt-6 text-center">
        <h3 className="text-[18px] font-medium text-text-100">{t.tokenActivity}</h3>
        <p className="mt-1 text-[52px] font-semibold leading-[1.1] tracking-[-0.03em] text-text-100 tabular-nums">
          <CountUp value={summary.tokens} format={f.tokens} />
        </p>
        <p className="mt-1 text-[12px] text-text-400">{rangeDays >= 365 ? t.tokensAllTime : t.tokensLastDays.replace("{n}", String(rangeDays))}</p>
        <div className="absolute right-0 top-0">{rangeControl}</div>
      </div>

      <div className="mt-8 grid grid-cols-4 text-center">
        <Stat value={<CountUp value={lifetime} format={f.tokens} />} label={t.lifetimeTokens} />
        <Stat
          value={
            summary.peak ? (
              <>
                <CountUp value={summary.peak.tokens} format={f.tokens} /> <span className="text-[11px] font-normal text-text-400">· {f.day(summary.peak.day)}</span>
              </>
            ) : (
              "—"
            )
          }
          label={t.peakDay}
        />
        <Stat value={summary.longestMs ? f.duration(summary.longestMs) : "—"} label={t.longestTurn} />
        <Stat value={t.days.replace("{n}", String(streak))} label={t.longestStreak} />
      </div>

      <section className="mt-10">
        <h4 className="mb-2.5 text-center text-[13px] font-medium text-text-100">{t.dailyTokens}</h4>
        <Heatmap records={records} inRange={inRange} />
      </section>

      <section className="mt-10">
        <h3 className="mb-4 text-center text-[18px] font-medium text-text-100">{t.byProvider}</h3>
        {providers.length ? (
          <div className="grid gap-5" style={{ gridTemplateColumns: `repeat(${providers.length}, minmax(0, 1fr))` }}>
            {providers.map((p, i) => (
              <div key={p.id} className="flex flex-col items-center gap-1.5">
                <span className="flex items-center gap-2 text-[13px] text-text-300">
                  <ProviderLogo provider={p.provider} />
                  {providerName(p.provider, t.earlierSessions)}
                </span>
                <span className="text-[19px] font-semibold text-text-100 tabular-nums">
                  <CountUp value={p.tokens} format={f.tokens} />
                </span>
                <span className="h-1 w-28 overflow-hidden rounded-sm bg-bg-200">
                  <span
                    className="block h-full rounded-sm transition-[width] duration-1000 ease-out"
                    style={{ width: grown && summary.tokens ? `${(p.tokens / summary.tokens) * 100}%` : 0, background: providerHue(p.provider, i) }}
                  />
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-center text-[13px] text-text-400">{t.empty}</p>
        )}
      </section>
    </div>
  );
}

function Stat({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div>
      <p className="text-[17px] font-semibold text-text-100 tabular-nums">{value}</p>
      <p className="text-[12px] text-text-400">{label}</p>
    </div>
  );
}
