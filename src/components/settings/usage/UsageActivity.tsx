import { useMemo, type ReactNode } from "react";
import { useTranslations } from "@/lib/i18n";
import { dayKey, type UsageRecord } from "@/lib/usageLog";
import { longestStreak, recordTokens, type UsageSummary } from "@/lib/usageStats";
import { PaneGroup, PaneSegmented } from "../settingsControls";
import { CountUp } from "./usageUi";
import { useUsageFormat, type UsageRange } from "./usageFormat";

const WEEKS = 53;
const CELL = 11;
const GAP = 3;
const LEFT = 26;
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
    const today = startOfToday();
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
    <svg
      viewBox={`0 0 ${LEFT + WEEKS * (CELL + GAP)} ${TOP + 7 * (CELL + GAP)}`}
      // Scales down with the pane instead of being cut off; never past its own size.
      style={{ maxWidth: LEFT + WEEKS * (CELL + GAP) }}
      className="block h-auto w-full"
      role="img"
      aria-label={t.dailyTokens}
    >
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

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-3 text-[14px] leading-5">
      <span className="text-text-100">{label}</span>
      <span className="text-text-100 tabular-nums">{children}</span>
    </div>
  );
}

function startOfToday(): Date {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  return day;
}

/** Settings › Usage › Your activity: the tokens of the chosen range in one sentence, the year's
 *  days as a heatmap, and the range's figures as rows. */
export function UsageActivity({ records, summary, range, onRange }: { records: UsageRecord[]; summary: UsageSummary; range: UsageRange; onRange: (r: UsageRange) => void }) {
  const t = useTranslations().usage;
  const f = useUsageFormat();
  const streak = useMemo(() => longestStreak(records), [records]);
  const inRange = useMemo(() => new Set(summary.days.map((d) => d.day)), [summary]);
  const days = summary.days.length;
  const headline = (range === "all" ? t.tokensSinceStart : t.tokensInRange.replace("{n}", String(days))).split("{tokens}");
  return (
    <PaneGroup
      title={t.yourActivity}
      action={
        <PaneSegmented<UsageRange>
          ariaLabel={t.yourActivity}
          value={range}
          onChange={onRange}
          options={[
            { id: "7", label: t.range7 },
            { id: "30", label: t.range30 },
            { id: "90", label: t.range90 },
            { id: "all", label: t.rangeAll },
          ]}
        />
      }
    >
      <div className="usage-pane py-3">
        <p className="text-[15px] leading-5 font-[580] text-text-100 tabular-nums">
          {headline[0]}
          <CountUp value={summary.tokens} format={f.tokens} />
          {headline[1]}
        </p>
        <div className="mt-4">
          <Heatmap records={records} inRange={inRange} />
        </div>
      </div>
      <Fact label={t.apiCost}>{summary.costUsd ? <CountUp value={summary.costUsd} format={f.usd} /> : "—"}</Fact>
      <Fact label={t.activeDays}>{t.activeDaysOf.replace("{n}", String(summary.activeDays)).replace("{total}", String(days))}</Fact>
      <Fact label={t.peakDay}>
        {summary.peak ? (
          <>
            <CountUp value={summary.peak.tokens} format={f.tokens} /> <span className="text-text-300">· {f.day(summary.peak.day)}</span>
          </>
        ) : (
          "—"
        )}
      </Fact>
      <Fact label={t.longestTurn}>{summary.longestMs ? f.duration(summary.longestMs) : "—"}</Fact>
      <Fact label={t.longestStreak}>{t.days.replace("{n}", String(streak))}</Fact>
    </PaneGroup>
  );
}
