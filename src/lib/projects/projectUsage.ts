/** A session's tokens since it started, as Claude's project Usage splits them. `input` is the
 *  uncached part only: the turns' reports count cache reads and writes inside their input. */
export interface TokenTotals {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

/** What one turn reports (CacheStats, and a reply's `usage`). */
export interface TurnUsage {
  inputTokens: number;
  outputTokens: number;
  readTokens: number;
  creationTokens: number;
}

export const NO_TOKENS: TokenTotals = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

export function totalsOfTurn(u: TurnUsage): TokenTotals {
  const cacheRead = n(u.readTokens);
  const cacheWrite = n(u.creationTokens);
  return { input: Math.max(0, n(u.inputTokens) - cacheRead - cacheWrite), output: n(u.outputTokens), cacheWrite, cacheRead };
}

export function addTotals(a: TokenTotals, b: TokenTotals): TokenTotals {
  return { input: a.input + b.input, output: a.output + b.output, cacheWrite: a.cacheWrite + b.cacheWrite, cacheRead: a.cacheRead + b.cacheRead };
}

export const tokenSum = (t: TokenTotals | null | undefined) => (t ? t.input + t.output + t.cacheWrite + t.cacheRead : 0);

/** A saved value, whatever an older or hand-edited file holds. */
export function readTotals(raw: unknown): TokenTotals | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  return { input: n(r.input), output: n(r.output), cacheWrite: n(r.cacheWrite), cacheRead: n(r.cacheRead) };
}

/** The newer of two copies of the same totals: each field only grows, so the larger is the later
 *  one (a save from a chat that hadn't seen the last turn yet keeps what that turn wrote). */
export function latestTotals(a: TokenTotals | undefined, b: TokenTotals | undefined): TokenTotals | undefined {
  if (!a || !b) return a ?? b;
  return { input: Math.max(a.input, b.input), output: Math.max(a.output, b.output), cacheWrite: Math.max(a.cacheWrite, b.cacheWrite), cacheRead: Math.max(a.cacheRead, b.cacheRead) };
}

/** What a session's replies recorded, for one saved before it kept its own totals. */
export function totalsOfMessages(messages: { usage?: TurnUsage }[]): TokenTotals | undefined {
  let total: TokenTotals | undefined;
  for (const m of messages) if (m.usage) total = addTotals(total ?? NO_TOKENS, totalsOfTurn(m.usage));
  return total;
}

/** The session's totals once this turn is counted. A session without totals of its own starts
 *  from its earlier replies (`turnIds`: this turn's, which may already carry its usage). */
export function withTurnUsage(chat: { usageTotals?: TokenTotals; messages: { id: string; usage?: TurnUsage }[] } | undefined, turn: TurnUsage, turnIds: Iterable<string>): TokenTotals {
  const ids = new Set(turnIds);
  const before = chat?.usageTotals ?? totalsOfMessages((chat?.messages ?? []).filter((m) => !ids.has(m.id))) ?? NO_TOKENS;
  return addTotals(before, totalsOfTurn(turn));
}

export interface UsageRow {
  id: string;
  title: string;
  tokens: number;
  /** Its part of the project's tokens, 0-100. */
  share: number;
}

/** The project's Usage: its totals, and one row per session with its share, biggest first. */
export function projectUsage(sessions: { id: string; title: string; totals?: TokenTotals | null }[]): { total: TokenTotals; rows: UsageRow[] } {
  const total = sessions.reduce((sum, s) => (s.totals ? addTotals(sum, s.totals) : sum), NO_TOKENS);
  const all = tokenSum(total);
  const rows = sessions
    .map((s) => ({ id: s.id, title: s.title, tokens: tokenSum(s.totals) }))
    .map((r) => ({ ...r, share: all ? (r.tokens / all) * 100 : 0 }))
    .sort((a, b) => b.tokens - a.tokens);
  return { total, rows };
}
