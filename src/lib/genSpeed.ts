/** How fast a reply is written, in tokens per second.
 *
 *  The streams time each model call where its pieces arrive (`createCallTimer`): from its first
 *  generated piece (text, reasoning or a tool's input) to its last, with the output tokens the
 *  provider reports for it, the same measure model benchmarks use. The wait for the first token
 *  and tools running fall outside. A call the provider reports no tokens for is left out.
 *
 *  Live, tokens are only known once a call ends, so the speed of the last seconds is counted from
 *  the characters arriving, at the turn's own characters per token (four until a call ends). */

/** A finished model call: its output tokens and the ms from its first to its last piece. */
export interface ModelCall {
  tokens: number;
  ms: number;
}

/** Times the model calls of one stream; `generated` at each piece, `ended` at each call's end. */
export function createCallTimer(report: (call: ModelCall) => void, now: () => number = Date.now) {
  let first: number | null = null;
  let last = 0;
  return {
    generated() {
      const at = now();
      if (first === null) first = at;
      last = at;
    },
    ended(tokens: number) {
      if (first !== null && tokens > 0 && last > first) report({ tokens, ms: last - first });
      first = null;
    },
  };
}

const DEFAULT_CHARS_PER_TOKEN = 4;
/** The live speed reads the characters of the last few seconds. */
const WINDOW_MS = 3000;
/** Pieces this close together are the same call still writing. */
const WRITING_GAP_MS = 1500;
/** Under this much writing the speed says little yet. */
const MIN_MS = 1000;

export interface GenClock {
  /** `chars` characters of a call arrived at `at`. */
  note(chars: number, at?: number): void;
  /** A model call ended. */
  call(call: ModelCall, at?: number): void;
  /** The turn's timed calls so far. */
  writing(): ModelCall;
  /** Tokens per second over the last seconds while a call writes; otherwise the turn's average
   *  so far. Null until there's a second of writing. */
  current(at?: number): number | null;
}

export function createGenClock(): GenClock {
  let tokens = 0;
  let ms = 0;
  // Characters and tokens of the calls that streamed characters: the turn's own ratio.
  let ratioChars = 0;
  let ratioTokens = 0;
  let callChars = 0;
  let openAt: number | null = null;
  let lastAt = 0;
  let recent: { at: number; chars: number }[] = [];
  const tokensPerChar = () => (ratioChars > 0 && ratioTokens > 0 ? ratioTokens / ratioChars : 1 / DEFAULT_CHARS_PER_TOKEN);
  return {
    note(chars, at = Date.now()) {
      if (chars <= 0) return;
      if (openAt === null || at - lastAt > WRITING_GAP_MS) {
        openAt = at;
        recent = [];
      }
      lastAt = at;
      callChars += chars;
      recent.push({ at, chars });
      while (recent.length && recent[0].at < at - WINDOW_MS) recent.shift();
    },
    call(c) {
      tokens += c.tokens;
      ms += c.ms;
      if (callChars > 0) {
        ratioChars += callChars;
        ratioTokens += c.tokens;
      }
      callChars = 0;
      openAt = null;
      recent = [];
    },
    writing: () => ({ tokens, ms }),
    current(at = Date.now()) {
      if (openAt !== null && at - lastAt <= WRITING_GAP_MS && at - openAt >= MIN_MS) {
        const from = Math.max(openAt, at - WINDOW_MS);
        const chars = recent.reduce((n, r) => (r.at >= from ? n + r.chars : n), 0);
        return (chars * tokensPerChar()) / ((at - from) / 1000);
      }
      return ms >= MIN_MS ? tokens / (ms / 1000) : null;
    },
  };
}

const live = new Map<string, GenClock>();

/** The clock of the turn running in `chatId`, read by its live status line. */
export function startLiveGenClock(chatId: string, clock: GenClock): void {
  live.set(chatId, clock);
}

/** The turn that started `clock` ended; a later turn's clock stays. */
export function endLiveGenClock(chatId: string, clock: GenClock): void {
  if (live.get(chatId) === clock) live.delete(chatId);
}

export function liveGenSpeed(chatId: string | undefined, at = Date.now()): number | null {
  return chatId ? (live.get(chatId)?.current(at) ?? null) : null;
}

/** A finished reply's average: the tokens of its timed calls over their time. */
export function averageGenSpeed(writing: ModelCall | undefined): number | null {
  if (!writing || writing.ms < MIN_MS || writing.tokens <= 0) return null;
  return writing.tokens / (writing.ms / 1000);
}

/** "54 tok/s", "5.2 tok/s". */
export function speedLabel(tps: number): string {
  return `${tps >= 10 ? Math.round(tps) : tps.toFixed(1)} tok/s`;
}
