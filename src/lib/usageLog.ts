import { accountKey } from "@/lib/accountScope";
import type { TokenTotals } from "@/lib/projects/projectUsage";

/** One day's use of one model: the turns that ended that day, their tokens split as the
 *  project's Usage splits them, what they would cost at API prices, and the longest turn. */
export interface UsageRecord {
  /** Local calendar day, "2026-12-09". */
  day: string;
  provider: string;
  model: string;
  /** The model's name as the model picker shows it, when it was known. */
  label?: string;
  turns: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  costUsd: number;
  longestMs: number;
  /** Filled in from a session's saved totals (before the log existed): its day is the session's
   *  last change and its model is unknown. */
  backfilled?: boolean;
}

const KEY = "nyxs.usageLog.v1";
export const USAGE_LOG_EVENT = "nyxs:usage-log-changed";
/** Enough for the year the Usage page draws, with room for the "lifetime" figures. */
const KEEP_DAYS = 800;

export function dayKey(at: number | Date): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

function read(): Record<string, UsageRecord> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = JSON.parse(localStorage.getItem(accountKey(KEY)) ?? "{}") as Record<string, Partial<UsageRecord>>;
    const out: Record<string, UsageRecord> = {};
    for (const [k, r] of Object.entries(raw ?? {})) {
      if (!r || typeof r.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.day)) continue;
      out[k] = {
        day: r.day,
        provider: typeof r.provider === "string" ? r.provider : "",
        model: typeof r.model === "string" ? r.model : "",
        ...(typeof r.label === "string" && r.label ? { label: r.label } : {}),
        turns: num(r.turns),
        input: num(r.input),
        output: num(r.output),
        cacheRead: num(r.cacheRead),
        cacheWrite: num(r.cacheWrite),
        costUsd: num(r.costUsd),
        longestMs: num(r.longestMs),
        ...(r.backfilled ? { backfilled: true } : {}),
      };
    }
    return out;
  } catch {
    return {};
  }
}

function write(map: Record<string, UsageRecord>): void {
  if (typeof localStorage === "undefined") return;
  const oldest = dayKey(Date.now() - KEEP_DAYS * 86_400_000);
  for (const [k, r] of Object.entries(map)) if (r.day < oldest) delete map[k];
  try {
    localStorage.setItem(accountKey(KEY), JSON.stringify(map));
  } catch {
    /* storage full: the page keeps what it had */
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(USAGE_LOG_EVENT));
}

export function loadUsageLog(): UsageRecord[] {
  return Object.values(read());
}

/** Counts a finished turn on the day it ended. */
export function recordTurnUsage(t: { provider: string; model: string; label?: string; totals: TokenTotals; costUsd: number; durationMs: number; at?: number }): void {
  const day = dayKey(t.at ?? Date.now());
  const key = `${day}|${t.provider}|${t.model}`;
  const map = read();
  const r = map[key] ?? { day, provider: t.provider, model: t.model, turns: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0, longestMs: 0 };
  map[key] = {
    ...r,
    ...(t.label ? { label: t.label } : {}),
    turns: r.turns + 1,
    input: r.input + num(t.totals.input),
    output: r.output + num(t.totals.output),
    cacheRead: r.cacheRead + num(t.totals.cacheRead),
    cacheWrite: r.cacheWrite + num(t.totals.cacheWrite),
    costUsd: r.costUsd + num(t.costUsd),
    longestMs: Math.max(r.longestMs, num(t.durationMs)),
  };
  write(map);
}

const BACKFILL_KEY = "nyxs.usageLog.backfilled.v1";

/** Once per account: the sessions saved before the log existed, each counted on the day it last
 *  changed, so the page doesn't start empty. Turns and cost aren't known for them. */
export function backfillUsageLog(sessions: { modifiedAt: number; usageTotals?: TokenTotals }[]): boolean {
  if (localStorage.getItem(accountKey(BACKFILL_KEY))) return false;
  const map = read();
  for (const s of sessions) {
    const t = s.usageTotals;
    if (!t) continue;
    const day = dayKey(s.modifiedAt);
    const key = `${day}||`;
    const r = map[key] ?? { day, provider: "", model: "", turns: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0, longestMs: 0, backfilled: true };
    map[key] = { ...r, input: r.input + num(t.input), output: r.output + num(t.output), cacheRead: r.cacheRead + num(t.cacheRead), cacheWrite: r.cacheWrite + num(t.cacheWrite) };
  }
  localStorage.setItem(accountKey(BACKFILL_KEY), "1");
  write(map);
  return true;
}
