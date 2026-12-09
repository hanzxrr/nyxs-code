import { dayKey, type UsageRecord } from "@/lib/usageLog";
import { costFromPrice, type ModelPrice } from "@/lib/pricing";

export interface TokenSplit {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface UsageGroup {
  /** Provider id, or "provider|model" for models. Empty for sessions counted before the log. */
  id: string;
  provider: string;
  model: string;
  label?: string;
  tokens: number;
  turns: number;
  costUsd: number;
}

export interface UsageSummary {
  /** One entry per day of the range, oldest first. */
  days: { day: string; tokens: number; costUsd: number }[];
  tokens: number;
  split: TokenSplit;
  turns: number;
  costUsd: number;
  activeDays: number;
  peak: { day: string; tokens: number } | null;
  longestMs: number;
  byProvider: UsageGroup[];
  byModel: UsageGroup[];
}

export const recordTokens = (r: TokenSplit) => r.input + r.output + r.cacheRead + r.cacheWrite;

/** The days from `count - 1` days before `today` up to `today`, as day keys. */
export function dayRange(count: number, today: Date): string[] {
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    out.push(dayKey(d));
  }
  return out;
}

function group(records: UsageRecord[], keyOf: (r: UsageRecord) => string): UsageGroup[] {
  const map = new Map<string, UsageGroup>();
  for (const r of records) {
    const id = keyOf(r);
    const g = map.get(id) ?? { id, provider: r.provider, model: r.model, tokens: 0, turns: 0, costUsd: 0 };
    g.tokens += recordTokens(r);
    g.turns += r.turns;
    g.costUsd += r.costUsd;
    if (r.label) g.label = r.label;
    map.set(id, g);
  }
  return [...map.values()].filter((g) => g.tokens > 0).sort((a, b) => b.tokens - a.tokens);
}

/** What the Usage page shows for the last `count` days up to `today`. */
export function summarize(records: UsageRecord[], count: number, today: Date): UsageSummary {
  const days = dayRange(count, today);
  const inRange = new Set(days);
  const rs = records.filter((r) => inRange.has(r.day));
  const perDay = new Map<string, { tokens: number; costUsd: number }>();
  const split: TokenSplit = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let turns = 0;
  let costUsd = 0;
  let longestMs = 0;
  for (const r of rs) {
    const d = perDay.get(r.day) ?? { tokens: 0, costUsd: 0 };
    d.tokens += recordTokens(r);
    d.costUsd += r.costUsd;
    perDay.set(r.day, d);
    split.input += r.input;
    split.output += r.output;
    split.cacheRead += r.cacheRead;
    split.cacheWrite += r.cacheWrite;
    turns += r.turns;
    costUsd += r.costUsd;
    longestMs = Math.max(longestMs, r.longestMs);
  }
  const series = days.map((day) => ({ day, tokens: perDay.get(day)?.tokens ?? 0, costUsd: perDay.get(day)?.costUsd ?? 0 }));
  const peak = series.reduce<{ day: string; tokens: number } | null>((p, d) => (d.tokens > 0 && (!p || d.tokens > p.tokens) ? { day: d.day, tokens: d.tokens } : p), null);
  return {
    days: series,
    tokens: recordTokens(split),
    split,
    turns,
    costUsd,
    activeDays: series.filter((d) => d.tokens > 0).length,
    peak,
    longestMs,
    byProvider: group(rs, (r) => r.provider),
    byModel: group(rs, (r) => `${r.provider}|${r.model}`),
  };
}

/** Every token ever logged. */
export function lifetimeTokens(records: UsageRecord[]): number {
  return records.reduce((s, r) => s + recordTokens(r), 0);
}

/** The longest run of consecutive days with any use. */
export function longestStreak(records: UsageRecord[]): number {
  const days = [...new Set(records.filter((r) => recordTokens(r) > 0).map((r) => r.day))].sort();
  let best = 0;
  let run = 0;
  let prev: number | null = null;
  for (const d of days) {
    const [y, m, dd] = d.split("-").map(Number);
    const t = Date.UTC(y, m - 1, dd) / 86_400_000;
    run = prev !== null && t - prev === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
}

/** How far through its window a plan limit is, 0-1, for the pace mark: a window of `windowMs`
 *  that ends at `resetsAt`. Null when the reset time isn't known. */
export function windowElapsed(resetsAt: string | null, windowMs: number, now = Date.now()): number | null {
  if (!resetsAt) return null;
  const end = new Date(resetsAt).getTime();
  if (!Number.isFinite(end)) return null;
  return Math.max(0, Math.min(1, 1 - (end - now) / windowMs));
}

/** Spanish-style compact counts as the page shows them: "3,22 mil M", "808,8 M", "257,9 k". The
 *  words come from the locale so each language reads its own way. */
export function compactTokens(n: number, units: { k: string; m: string; b: string }, locale: string): string {
  const f = (v: number, digits: number) => v.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (n >= 1e9) return `${f(n / 1e9, 2)} ${units.b}`;
  if (n >= 1e6) return `${f(n / 1e6, 1)} ${units.m}`;
  if (n >= 1e3) return `${f(n / 1e3, 1)} ${units.k}`;
  return f(Math.round(n), 0);
}

/** The records with a cost for the ones logged without one: a turn whose model had no known
 *  price then (or a model the log learns the price of later) is priced from its tokens with
 *  today's list price. A cost the turn reported itself stays: it was worked out from what the
 *  provider said (Claude Code's one-hour cache writes, for one). Sessions counted before the log
 *  have no model and stay unpriced. */
export function withCosts(records: UsageRecord[], priceOf: (provider: string, model: string) => ModelPrice | null): UsageRecord[] {
  return records.map((r) => {
    if (r.costUsd > 0 || !r.model) return r;
    const price = priceOf(r.provider, r.model);
    if (!price) return r;
    const costUsd = costFromPrice(price, {
      inputTokens: r.input + r.cacheRead + r.cacheWrite,
      outputTokens: r.output,
      cacheReadTokens: r.cacheRead,
      cacheWriteTokens: r.cacheWrite,
    });
    return costUsd > 0 ? { ...r, costUsd } : r;
  });
}
