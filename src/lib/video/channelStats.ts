import { FACTORS, LESSON_METRICS, type Factor, type LessonMetric, type Memory, type Reading, type ScriptLine, type Test, type VideoCard } from "./channelMemory";

// What the channel's own numbers say, and how sure. Pure functions, on the numbers the user gave.
//
// YouTube's API data doesn't come in here: its policies (III.E.4.h) don't allow making new metrics
// or scores from it without a permission Google gives to audited developers. `channelView` shows it
// with the sums and averages they do allow, and brings it here if that ever changes
// (`channelPolicy`).
//
// Shorts' views are wild: the same channel makes a 2,000 and a 2,000,000 with nothing to explain
// it. So everything goes by order (medians, ranks), never by averages, and says nothing early.

/** Ages at which videos are compared, and how far from them a reading may be, in hours. */
export const AGES = [
  { name: "24 h", hours: 24, within: 4 },
  { name: "3 days", hours: 72, within: 8 },
  { name: "7 days", hours: 168, within: 12 },
  { name: "28 days", hours: 672, within: 48 },
] as const;
export type Age = (typeof AGES)[number];

export const DAYS_7 = AGES[2];
const DAYS_28 = AGES[3];

/** The thresholds. `channelStats.test.ts` checks how often chance alone passes them. */
export const RULES = {
  /** Other videos at the same age before one can be called good or bad. */
  othersForVerdict: 4,
  /** Times the median. Between them it's a normal video. */
  viewsAbove: 1.5,
  viewsBelow: 1 / 1.5,
  /** Points over or under the median, for percentages. */
  percentApart: 5,
  /** Times the median from which a video is an exception that shows nothing by itself. */
  exception: 5,
  /** Videos with a 7-day result before any lesson. */
  videosForLessons: 8,
  hint: { each: 3, better: 0.75, p: 0.1 },
  /** Far under the usual 0.05: the results are looked at after every video, and each look is one
   *  more chance to be wrong. */
  likely: { each: 5, better: 0.75, p: 0.005 },
  strong: { each: 8, better: 0.75, p: 0.001 },
  /** Two things that go together this much can't be told apart. */
  tied: 0.75,
  maxHints: 3,
  /** Views a retention curve needs: Studio's own minimum. */
  curveViews: 100,
  /** A line loses people when it loses this many times the video's usual rate, and this many points. */
  dropTimes: 2,
  dropPoints: 3,
  /** Videos with a curve before saying which part of the stories loses people. */
  partVideos: 5,
  partShare: 0.6,
  openTests: 2,
} as const;

export type LessonLevel = "hint" | "likely" | "strong";

export interface Lesson {
  key: string;
  level: LessonLevel;
  text: string;
  /** Videos on each side. */
  with: string[];
  without: string[];
  /** Made from a test decided beforehand. */
  tested: boolean;
  /** How often chance alone would split them this much, counting everything that was compared.
   *  Null for what isn't a comparison of two groups. */
  p: number | null;
  /** What else those videos share, so it could be that instead. */
  tiedTo: string[];
}

export const median = (values: number[]): number => {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** The video's number nearest that age, when there is one close enough. */
export function valueAt(m: Memory, video: string, age: Age, metric: LessonMetric): number | undefined {
  return m.readings
    .filter((r) => r.video === video && r[metric] !== undefined && Math.abs(r.hours - age.hours) <= age.within)
    .sort((a, b) => Math.abs(a.hours - age.hours) - Math.abs(b.hours - age.hours) || b.at - a.at)[0]?.[metric];
}

export interface Verdict {
  age: Age;
  metric: LessonMetric;
  value: number;
  /** The other videos' median at the same age. */
  median: number | null;
  others: number;
  says: "above" | "normal" | "below" | "unknown";
  exception: boolean;
}

/** A video against the rest of the channel at the same age. */
export function verdict(m: Memory, video: string, age: Age, metric: LessonMetric): Verdict | null {
  const value = valueAt(m, video, age, metric);
  if (value === undefined) return null;
  const rest = m.videos.filter((v) => v.id !== video).flatMap((v) => valueAt(m, v.id, age, metric) ?? []);
  const base = { age, metric, value, others: rest.length };
  if (rest.length < RULES.othersForVerdict) return { ...base, median: null, says: "unknown", exception: false };
  const mid = median(rest);
  const views = metric === "views";
  const above = views ? value >= mid * RULES.viewsAbove && value > mid : value >= mid + RULES.percentApart;
  const below = views ? value <= mid * RULES.viewsBelow && value < mid : value <= mid - RULES.percentApart;
  return { ...base, median: mid, says: above ? "above" : below ? "below" : "normal", exception: views && mid > 0 && value >= mid * RULES.exception };
}

const wordsOf = (c: VideoCard) => c.script.reduce((n, l) => n + l.text.split(/\s+/).filter(Boolean).length, 0);

/** Words per second. */
export const paceOf = (c: VideoCard): number | null => (c.durationSecs && c.script.length ? wordsOf(c) / c.durationSecs : null);

/** Seconds the narrator is seen; 0 when not at all, null when it isn't known. */
export function narratorSeconds(c: VideoCard): number | null {
  if (!c.cast) return null;
  const seen = c.cast.filter((p) => p.narrator);
  return seen.some((p) => p.seconds === null) ? null : seen.reduce((s, p) => s + (p.seconds ?? 0), 0);
}

const band = (value: number | null, cuts: [number, string][], last: string): string => (value === null ? "" : (cuts.find(([top]) => value < top)?.[1] ?? last));

/** The video's value of something that could explain its result; empty when it isn't known. */
export function factorOf(c: VideoCard, factor: Factor): string {
  switch (factor) {
    case "length":
      return band(c.durationSecs, [[45, "under 45 s"], [55, "45 to 55 s"], [65, "55 to 65 s"]], "over 65 s");
    case "pace":
      return band(paceOf(c), [[3.3, "under 3.3 words/s"], [3.8, "3.3 to 3.8 words/s"]], "over 3.8 words/s");
    case "hour": {
      if (c.publishHour === null) return "";
      const from = Math.floor(c.publishHour / 4) * 4;
      return `${from}:00 to ${from + 4}:00`;
    }
    case "weekday": {
      if (!c.publishedAt) return "";
      const day = new Date(c.publishedAt).getDay();
      return day === 0 || day === 6 ? "weekend" : "weekday";
    }
    case "narrator":
      return c.cast ? (c.cast.some((p) => p.narrator && p.seconds !== 0) ? "on screen" : "not on screen") : "";
    case "narratorTime": {
      // Only among the videos where they are seen: "not at all" is the other factor's.
      const seconds = narratorSeconds(c);
      return seconds && c.durationSecs ? band(seconds / c.durationSecs, [[0.05, "under 5% of the video"], [0.15, "5 to 15% of the video"]], "over 15% of the video") : "";
    }
    default:
      return c[factor].trim().toLowerCase();
  }
}

/** How often a value of `a` beats one of `b`, ties counting half. */
export function superiority(a: number[], b: number[]): number {
  let won = 0;
  for (const x of a) for (const y of b) won += x > y ? 1 : x === y ? 0.5 : 0;
  return won / (a.length * b.length);
}

const EXACT_UP_TO = 40;
const CACHED = 400;
const exactTables = new Map<string, Float64Array>();

/** How many choices of `k` of these ranks add up to each total. */
function rankTotals(ranks: number[], k: number): Float64Array {
  const key = `${k}|${[...ranks].sort((x, y) => x - y).join(",")}`;
  const known = exactTables.get(key);
  if (known) return known;
  const total = ranks.reduce((s, r) => s + r, 0);
  const ways = Array.from({ length: k + 1 }, () => new Float64Array(total + 1));
  ways[0][0] = 1;
  for (const r of ranks) {
    for (let j = k; j >= 1; j--) {
      for (let s = total; s >= r; s--) ways[j][s] += ways[j - 1][s - r];
    }
  }
  if (exactTables.size >= CACHED) exactTables.clear();
  exactTables.set(key, ways[k]);
  return ways[k];
}

/** Two-sided p of a rank-sum test: exact for a small channel (ties included), approximate after. */
export function rankP(a: number[], b: number[]): number {
  const all = [...a, ...b];
  const sorted = [...all].sort((x, y) => x - y);
  // Twice the average rank, so ties stay whole numbers.
  const ranks = all.map((v) => sorted.indexOf(v) + 1 + sorted.lastIndexOf(v) + 1);
  const n = all.length;
  const k = a.length;
  const centre = k * (n + 1);
  const off = Math.abs(ranks.slice(0, k).reduce((s, r) => s + r, 0) - centre);
  if (n <= EXACT_UP_TO) {
    let every = 0;
    let far = 0;
    rankTotals(ranks, k).forEach((ways, s) => {
      every += ways;
      if (Math.abs(s - centre) >= off) far += ways;
    });
    return far / every;
  }
  const spread = ranks.reduce((s, r) => s + (r - (n + 1)) ** 2, 0);
  const sd = Math.sqrt((k * (n - k) * spread) / (n * (n - 1)));
  return sd ? Math.min(1, 2 * upperTail(Math.max(0, off - 1) / sd)) : 1;
}

/** Area beyond z of the normal curve (Abramowitz and Stegun 26.2.17). */
function upperTail(z: number): number {
  const t = 1 / (1 + 0.2316419 * z);
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return poly * Math.exp((-z * z) / 2) * 0.3989422804;
}

/** Holm's correction: what each p is worth after having looked at all of them. */
export function holm(ps: number[]): number[] {
  const order = ps.map((p, i) => [p, i] as const).sort((x, y) => x[0] - y[0]);
  const out = new Array<number>(ps.length);
  let top = 0;
  order.forEach(([p, i], k) => {
    top = Math.max(top, Math.min(1, p * (ps.length - k)));
    out[i] = top;
  });
  return out;
}

type Side = { card: VideoCard; x: number }[];

interface Split {
  factor: Factor;
  value: string;
  metric: LessonMetric;
  a: Side;
  b: Side;
  tested: boolean;
}

function splitOf(m: Memory, cards: VideoCard[], what: { factor: Factor; value: string; metric: LessonMetric }, age: Age = DAYS_7, tested = false): Split {
  const value = what.value.trim().toLowerCase();
  const known: Side = cards.flatMap((card) => {
    const x = factorOf(card, what.factor) ? valueAt(m, card.id, age, what.metric) : undefined;
    return x === undefined ? [] : [{ card, x }];
  });
  const side = (yes: boolean) => known.filter((k) => (factorOf(k.card, what.factor) === value) === yes);
  return { factor: what.factor, value, metric: what.metric, a: side(true), b: side(false), tested };
}

const testSplit = (m: Memory, t: Test) => splitOf(m, m.videos.filter((c) => c.createdAt >= t.at), t, DAYS_7, true);

const xs = (side: Side) => side.map((s) => s.x);
const keyOf = (s: { factor: string; value: string; metric: string }) => `${s.factor}|${s.value}|${s.metric}`;

/** Being seen and for how long are one thing measured twice, not two explanations. */
const sameThing = (x: Factor, y: Factor) => x.startsWith("narrator") && y.startsWith("narrator");

/** What else tells the two sides apart, when it does about as well as the factor itself. */
function tiedTo(s: Split): string[] {
  const out: string[] = [];
  const when = (side: Side) => side.map((k) => Date.parse(k.card.publishedAt ?? "") || k.card.createdAt);
  const later = superiority(when(s.a), when(s.b));
  if (later >= 0.9) out.push("they are the newest videos");
  if (later <= 0.1) out.push("they are the oldest videos");
  for (const f of FACTORS) {
    if (f === s.factor || sameThing(f, s.factor)) continue;
    const share = (side: Side, v: string) => side.filter((k) => factorOf(k.card, f) === v).length / side.length;
    const values = new Set([...s.a, ...s.b].map((k) => factorOf(k.card, f)).filter(Boolean));
    // Either side may be the one that is all alike.
    const apart = [...values].filter((v) => Math.abs(share(s.a, v) - share(s.b, v)) >= RULES.tied);
    if (apart.length) out.push(`${f} ${apart.map((v) => `"${v}"`).join(" or ")}`);
  }
  return out;
}

/** Whether it still holds without the one video that helps it most, on either side. */
function holdsWithoutBest(s: Split, better: number): boolean {
  const up = better >= 0.5;
  const without = (side: Side, highest: boolean) => {
    const v = xs(side).sort((p, q) => p - q);
    return highest ? v.slice(0, -1) : v.slice(1);
  };
  const left = [superiority(without(s.a, up), xs(s.b)), superiority(xs(s.a), without(s.b, !up))];
  const edge = RULES.likely.better - 0.05;
  return left.every((v) => (up ? v >= edge : v <= 1 - edge));
}

/** Whether what happened by 28 days, when known, goes the other way. */
function laterDenies(m: Memory, s: Split, better: number): boolean {
  const late = splitOf(m, [...s.a, ...s.b].map((k) => k.card), s, DAYS_28);
  if (late.a.length < RULES.hint.each || late.b.length < RULES.hint.each) return false;
  const v = superiority(xs(late.a), xs(late.b));
  return better >= 0.5 ? v < 0.5 : v > 0.5;
}

export const METRIC_NAMES: Record<LessonMetric, string> = { views: "views", stayedPercent: "people who stay past the first seconds (%)", avgPercent: "average percentage watched" };

export const num = (n: number) => (Math.abs(n) >= 100 ? Math.round(n).toLocaleString("en-US") : String(Math.round(n * 10) / 10));

function lessonText(s: Split, better: number): string {
  const side = better >= 0.5 ? "higher" : "lower";
  return `Videos with ${s.factor} "${s.value}" had ${side} ${METRIC_NAMES[s.metric]} at ${DAYS_7.name}: median ${num(median(xs(s.a)))} (${s.a.length} videos) against ${num(median(xs(s.b)))} (${s.b.length}).`;
}

export interface Findings {
  lessons: Lesson[];
  /** Videos with 7-day views. */
  judged: number;
  /** How many comparisons were made to find them. */
  compared: number;
}

/**
 * What the results teach so far. Two ways in:
 *
 * - A test decided beforehand counts only the videos made after it, and can become "strong".
 * - Everything else is looking around: the more comparisons, the more look good by chance, so they
 *   pay for all of them (Holm) to be "likely" and are at most "hints" otherwise.
 *
 * It starts from scratch every time, so new results lower or remove what old ones said.
 */
export function findLessons(m: Memory): Findings {
  const judged = m.videos.filter((c) => valueAt(m, c.id, DAYS_7, "views") !== undefined).length;
  const lessons: Lesson[] = [];
  const enough = (s: Split) => s.a.length >= RULES.hint.each && s.b.length >= RULES.hint.each;
  let compared = 0;
  if (judged >= RULES.videosForLessons) {
    const tests = m.tests.map((t) => testSplit(m, t)).filter(enough);
    const tested = new Set(tests.map(keyOf));
    const around = FACTORS.flatMap((factor) => {
      const values = [...new Set(m.videos.map((c) => factorOf(c, factor)).filter(Boolean))];
      // With two values, one against the other says it all; the second would repeat the first.
      const onTest = m.tests.find((t) => t.factor === factor)?.value.trim().toLowerCase();
      const shown = values.length === 2 ? [values.find((v) => v === onTest) ?? values[0]] : values;
      return shown.flatMap((value) => LESSON_METRICS.map((metric) => splitOf(m, m.videos, { factor, value, metric })));
    }).filter((s) => enough(s) && !tested.has(keyOf(s)));
    compared = tests.length + around.length;
    lessons.push(...judge(m, tests), ...judge(m, around));
  }
  lessons.push(...partLessons(m));
  const ignored = new Set(m.ignored.map((i) => i.key));
  const order: LessonLevel[] = ["strong", "likely", "hint"];
  const kept = lessons.filter((l) => !ignored.has(l.key)).sort((x, y) => order.indexOf(x.level) - order.indexOf(y.level) || (x.p ?? 1) - (y.p ?? 1));
  let hints = 0;
  return { lessons: kept.filter((l) => l.level !== "hint" || ++hints <= RULES.maxHints), judged, compared };
}

/** The lessons of a group of comparisons, each paying for the whole group. */
function judge(m: Memory, group: Split[]): Lesson[] {
  const raw = group.map((s) => rankP(xs(s.a), xs(s.b)));
  const paid = holm(raw);
  return group.flatMap((s, i) => {
    const better = superiority(xs(s.a), xs(s.b));
    const reaches = (p: number, rule: { each: number; better: number; p: number }) =>
      s.a.length >= rule.each && s.b.length >= rule.each && Math.max(better, 1 - better) >= rule.better && p <= rule.p;
    const tied = tiedTo(s);
    const solid = !tied.length && holdsWithoutBest(s, better) && !laterDenies(m, s, better);
    let level: LessonLevel | null = reaches(raw[i], RULES.hint) ? "hint" : null;
    if (solid && reaches(paid[i], RULES.likely)) level = "likely";
    if (solid && s.tested && reaches(paid[i], RULES.strong)) level = "strong";
    if (!level) return [];
    return [{ key: keyOf(s), level, text: lessonText(s, better), with: s.a.map((k) => k.card.id), without: s.b.map((k) => k.card.id), tested: s.tested, p: paid[i], tiedTo: tied }];
  });
}

// Where people leave.

export interface CurvePoint {
  at: number;
  percent: number;
}

export interface LineOnCurve {
  line: ScriptLine;
  /** The curve's own points nearest the line's start and end: nothing is guessed in between. */
  from: number;
  to: number;
  lost: number;
}

/** The script's lines with the retention curve where each is said. */
export function linesOnCurve(script: ScriptLine[], curve: CurvePoint[]): LineOnCurve[] {
  if (curve.length < 2) return [];
  const points = [...curve].sort((a, b) => a.at - b.at);
  const near = (t: number) => points.reduce((best, p) => (Math.abs(p.at - t) < Math.abs(best.at - t) ? p : best));
  const step = (points[points.length - 1].at - points[0].at) / (points.length - 1);
  return script.flatMap((line) => {
    const [a, b] = [near(line.start), near(line.end)];
    // Past the curve's end, or a curve too coarse to fall inside the line: it says nothing of it.
    if (a === b || Math.abs(a.at - line.start) > step || Math.abs(b.at - line.end) > step) return [];
    return [{ line, from: a.percent, to: b.percent, lost: a.percent - b.percent }];
  });
}

/** The lines that lose clearly more people than the rest of that video, worst first. */
export function drops(script: ScriptLine[], curve: CurvePoint[]): LineOnCurve[] {
  const lines = linesOnCurve(script, curve);
  if (lines.length < 4) return [];
  const rate = (l: LineOnCurve) => l.lost / Math.max(0.1, l.line.end - l.line.start);
  const usual = Math.max(0, median(lines.map(rate)));
  return lines.filter((l) => l.lost >= RULES.dropPoints && rate(l) >= usual * RULES.dropTimes).sort((a, b) => rate(b) - rate(a));
}

/** The latest curve the user gave of a video, if enough people saw it. */
export function curveOf(m: Memory, video: string): CurvePoint[] | null {
  const known: Reading[] = m.readings.filter((r) => r.video === video);
  const seen = Math.max(0, ...known.map((r) => r.views ?? 0));
  const last = known.filter((r) => r.curve?.length).sort((a, b) => b.hours - a.hours || b.at - a.at)[0];
  return last?.curve && seen >= RULES.curveViews ? last.curve : null;
}

/** Percent of viewers at a second of the video; null when the curve has no point close to it. */
export function percentAt(curve: CurvePoint[], seconds: number): number | null {
  const near = [...curve].sort((a, b) => Math.abs(a.at - seconds) - Math.abs(b.at - seconds))[0];
  return near && Math.abs(near.at - seconds) <= 1 ? near.percent : null;
}

/** The part of the stories where people leave, when it's the same one in most videos. */
function partLessons(m: Memory): Lesson[] {
  const worst = m.videos.flatMap((card) => {
    const curve = curveOf(m, card.id);
    // Without a part on every line, "the worst part" would be one of the few that have a name.
    if (!curve || card.script.length < 4 || card.script.some((l) => !l.part)) return [];
    return [{ video: card.id, part: drops(card.script, curve)[0]?.line.part?.trim().toLowerCase() ?? "" }];
  });
  if (worst.length < RULES.partVideos) return [];
  return [...new Set(worst.map((w) => w.part).filter(Boolean))].flatMap((part): Lesson[] => {
    const yes = worst.filter((w) => w.part === part);
    const share = yes.length / worst.length;
    if (share < RULES.partShare) return [];
    return [
      {
        key: `part|${part}|lost`,
        level: worst.length >= 2 * RULES.partVideos && share >= 0.7 ? "likely" : "hint",
        text: `The line that lost most people was in the "${part}" in ${yes.length} of ${worst.length} videos with a retention curve.`,
        with: yes.map((w) => w.video),
        without: worst.filter((w) => w.part !== part).map((w) => w.video),
        tested: false,
        p: null,
        tiedTo: [],
      },
    ];
  });
}

// What to make next.

/** How the next three videos are split: part of them always tries something new. */
export function nextMix(m: Memory, found: Findings = findLessons(m)): { safe: number; explore: number; why: string } {
  if (found.judged < RULES.videosForLessons) {
    return { safe: 0, explore: 3, why: `only ${found.judged} video(s) have 7-day results and lessons need ${RULES.videosForLessons}: nothing to repeat yet, so make them different from each other` };
  }
  if (!found.lessons.some((l) => l.level !== "hint")) return { safe: 1, explore: 2, why: "no lesson is more than a hint: one like the channel's best so far, two that try something" };
  return { safe: 2, explore: 1, why: "two follow the lessons and one tries something new, so a lesson that stops being true is noticed" };
}

/** How a test goes: videos on each side with a 7-day result, and how many each needs. */
export function testProgress(m: Memory, t: Test): { with: number; without: number; need: number } {
  const s = testSplit(m, t);
  return { with: s.a.length, without: s.b.length, need: RULES.likely.each };
}

// Repeated ideas.

const EMPTY_WORDS = new Set(
  "the a an of in on at to for and or that this who was were is are be been his her its their he she it they with from by as how why when what man men woman women people one two real fake hoax great story history famous first last ever never".split(" "),
);

const keyWords = (text: string) =>
  new Set(
    text
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 2 && !EMPTY_WORDS.has(w)),
  );

/** Whether two ideas look like the same story: most of the shorter one's own words are in the other. */
export function sameStory(a: { title: string; subject: string }, b: { title: string; subject: string }): boolean {
  const shared = (x: Set<string>, y: Set<string>) => [...x].filter((w) => y.has(w)).length;
  const [sa, sb] = [keyWords(a.subject), keyWords(b.subject)];
  if (sa.size && sb.size && shared(sa, sb) >= Math.min(sa.size, sb.size)) return true;
  const [x, y] = [keyWords(`${a.title} ${a.subject}`), keyWords(`${b.title} ${b.subject}`)];
  const n = shared(x, y);
  return n >= 2 && n / Math.min(x.size, y.size) >= 0.6;
}
