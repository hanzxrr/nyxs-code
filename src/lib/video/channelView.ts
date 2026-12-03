import type { Factor, Memory, Reading, VideoCard } from "./channelMemory";
import { GROUP_ENOUGH, GROUP_MIN, YOUTUBE_POLICY, type YouTubePolicy } from "./channelPolicy";
import { factorOf, linesOnCurve } from "./channelStats";
import { WINDOWS, type Numbers, type Window, type YouTubeData, type YouTubeVideo } from "./channelYouTube";

// YouTube's own numbers, as the agent reads them: in order, with sums, averages and differences.
// Nothing else may be calculated here (see `channelPolicy`): a test reads this file to check.

/** The window groups are compared by. */
const COMPARED: Window = 7;

const total = (values: number[]) => values.reduce((s, v) => s + v, 0);
const average = (values: number[]) => total(values) / values.length;

export const show = (n: number | undefined, unit = "") => (n === undefined ? "–" : `${Math.abs(n) >= 100 ? Math.round(n).toLocaleString("en-US") : Math.round(n * 10) / 10}${unit}`);

type Title = (card: string) => string;
interface Row {
  v: YouTubeVideo;
  n: Numbers;
}

const rowsAt = (data: YouTubeData, window: Window): Row[] => data.videos.flatMap((v) => (v.windows[window] ? [{ v, n: v.windows[window] }] : []));

const values = (rows: Row[], metric: keyof Numbers) => rows.flatMap((r) => r.n[metric] ?? []);

/** Only when every video has it: an average of some would look like an average of all. */
const averageOf = (rows: Row[], metric: keyof Numbers): number | undefined => {
  const known = values(rows, metric);
  return rows.length && known.length === rows.length ? average(known) : undefined;
};

function numbersText(n: Numbers): string {
  return [
    `views ${show(n.views)}`,
    `engaged ${show(n.engagedViews)}`,
    `watched ${show(n.averageViewDuration, " s")} (${show(n.averageViewPercentage, "%")})`,
    `likes ${show(n.likes)}`,
    `comments ${show(n.comments)}`,
    `shares ${show(n.shares)}`,
    `subscribers +${show(n.subscribersGained)}`,
  ].join(", ");
}

const averagesText = (rows: Row[]) =>
  `average views ${show(averageOf(rows, "views"))}, watched ${show(averageOf(rows, "averageViewPercentage"), "%")}, likes ${show(averageOf(rows, "likes"))}, subscribers +${show(averageOf(rows, "subscribersGained"))}`;

const from = (n: number, unit = "") => `${show(Math.abs(n), unit)} ${n < 0 ? "under" : "over"}`;

// Groups.

/** The groups made only with what YouTube says of each video. */
function youtubeGroups(v: YouTubeVideo): Record<string, string> {
  const at = new Date(v.publishedAt);
  const hour = at.getHours() - (at.getHours() % 4);
  const s = v.durationSecs;
  return {
    length: s === undefined ? "" : s < 45 ? "under 45 s" : s < 55 ? "45 to 54 s" : s < 65 ? "55 to 64 s" : "65 s or more",
    "day it went out": at.getDay() % 6 === 0 ? "weekend" : "Monday to Friday",
    "hour it went out": `${hour}:00 to ${hour + 4}:00`,
  };
}

const OWN_LABELS: Factor[] = ["hook", "topic", "structure", "voice", "narrator", "narratorTime"];

const namesOf = (policy: YouTubePolicy) => ["length", "day it went out", "hour it went out", ...(policy.ownLabels ? OWN_LABELS : [])];

function groupLine(name: string, rows: Row[], all: Row[]): string {
  const views = values(rows, "views");
  const mean = averageOf(rows, "views");
  const channel = averageOf(all, "views");
  const compared = mean === undefined || channel === undefined ? "" : ` (${from(mean - channel)} the average of all ${all.length})`;
  const best = [...rows].sort((a, b) => (b.n.views ?? 0) - (a.n.views ?? 0));
  const rest = averageOf(best.slice(1), "views");
  return `  - ${name}: ${rows.length} videos, ${show(total(views))} views in total, ${averagesText(rows)}${compared}. Without its most viewed one, average views ${show(rest)}.${rows.length < GROUP_ENOUGH ? ` Few videos: look, but not known yet (${GROUP_ENOUGH} are needed to decide by).` : ""}`;
}

/** The videos in groups, at the same age. */
export function groupsText(data: YouTubeData, cards: VideoCard[], policy: YouTubePolicy = YOUTUBE_POLICY): string {
  const all = rowsAt(data, COMPARED);
  if (!all.length) return "";
  const labelsOf = (r: Row): Record<string, string> => {
    const card = cards.find((c) => c.id === r.v.card);
    const own = policy.ownLabels && card ? Object.fromEntries(OWN_LABELS.map((f) => [f, factorOf(card, f)])) : {};
    return { ...youtubeGroups(r.v), ...own };
  };
  const labelled = all.map((r) => ({ r, labels: labelsOf(r) }));
  const parts = namesOf(policy).map((by) => {
    const groups = new Map<string, Row[]>();
    for (const { r, labels } of labelled) {
      const label = labels[by];
      if (label) groups.set(label, [...(groups.get(label) ?? []), r]);
    }
    const big = [...groups].filter(([, rows]) => rows.length >= GROUP_MIN);
    if (big.length < 2) return `- By ${by}: not known yet (${[...groups].map(([name, rows]) => `${name}: ${rows.length}`).join(", ") || "no data"}; two groups of ${GROUP_MIN} are needed).`;
    return [`- By ${by}:`, ...big.map(([name, rows]) => groupLine(name, rows, all))].join("\n");
  });
  return `Groups, by what YouTube says of each video, first ${COMPARED} days:\n${parts.join("\n")}`;
}

// Lists.

const PER_LIST = 30;

/** What YouTube said, in order, with the sums and averages its policies allow. */
export function youtubeText(data: YouTubeData, title: Title, cards: VideoCard[] = [], policy: YouTubePolicy = YOUTUBE_POLICY): string {
  const out = [
    `From YouTube's API, channel "${data.channelTitle}", read ${new Date(data.readAt).toISOString().slice(0, 16).replace("T", " ")} UTC. Order, sums, averages and differences by Nyxs; everything else is YouTube's own number.`,
    "Days are Pacific and count the publication day as the first. YouTube has them 2 to 3 days later. It doesn't give who swiped away, nor impressions in the Shorts feed.",
  ];
  for (const window of WINDOWS) {
    const rows = rowsAt(data, window).sort((a, b) => (b.n.views ?? 0) - (a.n.views ?? 0));
    if (!rows.length) continue;
    out.push(`\nFirst ${window} day${window === 1 ? "" : "s"}, most viewed first:`, ...rows.slice(0, PER_LIST).map(({ v, n }) => `- "${title(v.card)}": ${numbersText(n)}`));
    if (rows.length > 1) out.push(`  All ${rows.length}: ${show(total(values(rows, "views")))} views in total, ${averagesText(rows)}.`);
    if (window === COMPARED && rows.length > 1) {
      const liked = [...rows].sort((a, b) => (b.n.likes ?? 0) - (a.n.likes ?? 0)).slice(0, PER_LIST);
      out.push(`Most liked first: ${liked.map(({ v, n }) => `"${title(v.card)}" ${show(n.likes)}`).join(", ")}.`);
    }
  }
  const groups = groupsText(data, cards, policy);
  if (groups) out.push(`\n${groups}`);
  const waiting = data.videos.filter((v) => !Object.keys(v.windows).length);
  if (waiting.length) out.push(`\nNo report yet (totals so far): ${waiting.map((v) => `"${title(v.card)}" ${v.privacy === "public" ? `${show(v.now.views)} views` : v.privacy}`).join(", ")}.`);
  return out.join("\n");
}

/** YouTube's retention curve on its own, every tenth of the video. */
export function curveText(v: YouTubeVideo): string {
  const points = v.curve.filter((p) => p.at === 0.01 || Math.round(p.at * 100) % 10 === 0);
  if (!points.length) return "";
  const seconds = (at: number) => (v.durationSecs === undefined ? "" : ` (${show(at * v.durationSecs, " s")})`);
  return `Audience watch ratio, from YouTube, at each part of the video: ${points.map((p) => `${Math.round(p.at * 100)}%${seconds(p.at)} → ${show(p.ratio * 100, "%")}`).join(", ")}.`;
}

// Off until Google allows it.

/** The script beside the curve. The lines are Nyxs', the percentages YouTube's. */
export function curveBeside(card: VideoCard, v: YouTubeVideo, policy: YouTubePolicy = YOUTUBE_POLICY): string {
  if (!policy.curveWithScript || !v.curve.length || !v.durationSecs || !card.script.length) return "";
  const seconds = v.durationSecs;
  const rows = linesOnCurve(card.script, v.curve.map((p) => ({ at: p.at * seconds, percent: p.ratio * 100 }))).map(
    (l) => `- ${show(l.from, "%")} → ${show(l.to, "%")} · ${l.line.start.toFixed(1)} s · "${l.line.text}"`,
  );
  return rows.length ? `Audience watch ratio from YouTube, at the start and end of each line. The script and where each line falls are from Nyxs, not YouTube:\n${rows.join("\n")}` : "";
}

const HOURS: Record<Window, number> = { 1: 24, 3: 72, 7: 168, 28: 672 };

/** The memory with YouTube's numbers as results, for the statistics of `channelStats`. */
export function withYouTubeResults(m: Memory, data: YouTubeData | null, policy: YouTubePolicy = YOUTUBE_POLICY): Memory {
  if (!policy.lessons || !data) return m;
  const readings = data.videos.flatMap((v) =>
    WINDOWS.flatMap((w): Reading[] => {
      const n = v.windows[w];
      return n ? [{ id: `yt-${v.card}-${w}`, video: v.card, hours: HOURS[w], views: n.views, avgPercent: n.averageViewPercentage, likes: n.likes, at: n.readAt }] : [];
    }),
  );
  return { ...m, readings: [...m.readings, ...readings] };
}
