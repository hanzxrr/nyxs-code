import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { forgetYouTubeData, readChannel, writeChannel } from "./channelApi";
import type { Decision, Memory, VideoCard } from "./channelMemory";
import { todayIn } from "./publishPlan";
import { canReadYouTubeResults, isYouTubeConnected, YouTubeAuthError, youtubeChannel, youtubeReadToken } from "./youtubeAuth";

// What YouTube's official API says about the channel's videos, read with the user's own sign-in.
// No scraping and no browser: YouTube's terms forbid both.
//
// Its policies shape this file (developers.google.com/youtube/terms/developer-policies, III.E.4):
// - What may be made of them is in `channelPolicy`, and it's shown by `channelView`.
// - They stay while the permission holds: every read checks it, what isn't checked in a month is
//   deleted (`channel.rs`), and so is what belongs to a deleted video or another channel.
// - Only the user and the model they agreed to see them.
//
// Everything here goes with the token that only looks: nothing it can do changes the channel.

const DATA_API = "https://www.googleapis.com/youtube/v3/videos";
const ANALYTICS_API = "https://youtubeanalytics.googleapis.com/v2/reports";

/** YouTube's days are Pacific. */
const ZONE = "America/Los_Angeles";
const DAY_MS = 86_400_000;
/** Data takes 48 to 72 hours: a window is asked for once that much passed since it closed. */
const LATE_DAYS = 3;
/** A closed window is asked again after this long, as numbers are corrected for a while. */
const REFRESH_MS = 7 * DAY_MS;
const IDS_PER_CALL = 50;
const AT_ONCE = 4;
const MAX_DECISIONS = 50;

/** Days counted from the publication day, which is the first one. */
export const WINDOWS = [1, 3, 7, 28] as const;
export type Window = (typeof WINDOWS)[number];

const METRICS = ["views", "engagedViews", "averageViewDuration", "averageViewPercentage", "likes", "comments", "shares", "subscribersGained"] as const;
type Metric = (typeof METRICS)[number];
export type Numbers = Partial<Record<Metric, number>>;

export interface YouTubeVideo {
  /** The card's id. */
  card: string;
  publishedAt: string;
  privacy: string;
  durationSecs?: number;
  /** Totals right now, from the Data API. */
  now: { views?: number; likes?: number; comments?: number };
  windows: Partial<Record<Window, Numbers & { readAt: number }>>;
  /** Part of the views still watching at each hundredth of the video, as YouTube gives it. */
  curve: { at: number; ratio: number }[];
}

export interface YouTubeData {
  channelId: string;
  channelTitle: string;
  readAt: number;
  videos: YouTubeVideo[];
  /** What was decided after looking at them. */
  decisions?: Decision[];
}

export type YouTubeProblem = "turnedOff" | "notConnected" | "noPermission" | "apiOff" | "quota" | "offline" | "other";

class ReadError extends Error {
  readonly problem: YouTubeProblem;
  constructor(problem: YouTubeProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}

async function get(url: string, params: Record<string, string>, token: string): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await (tauriFetch as unknown as typeof fetch)(`${url}?${new URLSearchParams(params).toString()}`, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new ReadError("offline", "YouTube couldn't be reached.");
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok) return json;
  const error = (json.error ?? {}) as { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] };
  const reasons = [...(error.errors ?? []), ...(error.details ?? [])].map((e) => String(e.reason ?? "")).join(" ");
  const said = error.message ?? `YouTube answered ${res.status}`;
  if (res.status === 401) throw new ReadError("notConnected", "Google no longer accepts this sign-in.");
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(reasons)) throw new ReadError("apiOff", said);
  if (/insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(reasons)) throw new ReadError("noPermission", said);
  if (res.status === 429 || /quota|rateLimit/i.test(reasons)) throw new ReadError("quota", said);
  if (res.status === 403) throw new ReadError("noPermission", said);
  throw new ReadError("other", said);
}

/** A report's rows by column name: YouTube asks to go by the header, not by position. */
function rowsOf(report: Record<string, unknown>): Record<string, unknown>[] {
  const names = ((report.columnHeaders ?? []) as { name: string }[]).map((h) => h.name);
  return ((report.rows ?? []) as unknown[][]).map((row) => Object.fromEntries(names.map((n, i) => [n, row[i]])));
}

const day = (ms: number) => todayIn(ZONE, ms);
const plusDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The days of a video's window, or null while YouTube can't have them whole. */
export function windowDays(publishedAt: string, window: Window, now: number): { startDate: string; endDate: string } | null {
  const startDate = day(Date.parse(publishedAt));
  const endDate = plusDays(startDate, window - 1);
  return plusDays(endDate, LATE_DAYS) <= day(now) ? { startDate, endDate } : null;
}

const numbersOf = (row: Record<string, unknown> | undefined): Numbers => Object.fromEntries(METRICS.flatMap((m) => (typeof row?.[m] === "number" ? [[m, row[m]]] : [])));

async function readVideo(v: YouTubeVideo, videoId: string, token: string, now: number): Promise<void> {
  for (const window of WINDOWS) {
    const days = windowDays(v.publishedAt, window, now);
    const known = v.windows[window];
    if (!days || (known && now - known.readAt < REFRESH_MS)) continue;
    const report = await get(ANALYTICS_API, { ids: "channel==MINE", metrics: METRICS.join(","), filters: `video==${videoId}`, ...days }, token);
    v.windows[window] = { ...numbersOf(rowsOf(report)[0]), readAt: now };
  }
  if (!windowDays(v.publishedAt, 1, now)) return;
  const report = await get(
    ANALYTICS_API,
    {
      ids: "channel==MINE",
      metrics: "audienceWatchRatio",
      dimensions: "elapsedVideoTimeRatio",
      filters: `video==${videoId};audienceType==ORGANIC`,
      startDate: day(Date.parse(v.publishedAt)),
      endDate: day(now),
    },
    token,
  );
  v.curve = rowsOf(report).flatMap((r) => (typeof r.elapsedVideoTimeRatio === "number" && typeof r.audienceWatchRatio === "number" ? [{ at: r.elapsedVideoTimeRatio, ratio: r.audienceWatchRatio }] : []));
}

interface Item {
  id: string;
  snippet?: { channelId?: string; publishedAt?: string };
  statistics?: Record<string, string>;
  status?: { privacyStatus?: string };
  contentDetails?: { duration?: string };
}

/** The videos' totals right now. What YouTube doesn't answer for is gone from it. */
async function readTotals(ids: string[], token: string): Promise<Map<string, Item>> {
  const out = new Map<string, Item>();
  for (let i = 0; i < ids.length; i += IDS_PER_CALL) {
    const answer = await get(DATA_API, { part: "snippet,statistics,status,contentDetails", id: ids.slice(i, i + IDS_PER_CALL).join(",") }, token);
    for (const item of (answer.items ?? []) as Item[]) out.set(item.id, item);
  }
  return out;
}

const whole = (text: string | undefined) => (text === undefined || !Number.isFinite(Number(text)) ? undefined : Number(text));

/** "PT1M2S" in seconds. */
export function secondsOf(duration: string | undefined): number | undefined {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(duration ?? "");
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : undefined;
}

export interface RefreshResult {
  data: YouTubeData | null;
  problem: { problem: YouTubeProblem; message: string } | null;
}

async function save(workspace: string, data: YouTubeData | null): Promise<void> {
  const { youtube } = await readChannel(workspace);
  await writeChannel(workspace, "youtube", youtube.revision, data);
}

export async function storedYouTube(workspace: string): Promise<YouTubeData | null> {
  return ((await readChannel(workspace)).youtube.data as YouTubeData | null) ?? null;
}

/** Reads YouTube again for every card with a video there. Keeps what was read before a failure. */
export async function refreshYouTube(workspace: string, cards: VideoCard[], now = Date.now()): Promise<RefreshResult> {
  const fail = (problem: YouTubeProblem, message: string, data: YouTubeData | null = null): RefreshResult => ({ data, problem: { problem, message } });
  if (!(await isYouTubeConnected())) {
    // Disconnected: nothing of it may stay.
    await save(workspace, null);
    return fail("notConnected", "YouTube isn't connected.");
  }
  const old = await storedYouTube(workspace);
  let token: string;
  let channel: { id: string; title: string };
  try {
    token = await youtubeReadToken();
    channel = await youtubeChannel(token);
  } catch (e) {
    const gone = e instanceof YouTubeAuthError && (e.code === "signInExpired" || e.code === "notConnected");
    if (gone) await forgetYouTubeData();
    const auth = e instanceof YouTubeAuthError ? (e.code === "missingScope" ? "noPermission" : "other") : "offline";
    return fail(gone ? "notConnected" : auth, e instanceof Error ? e.message : String(e), gone ? null : old);
  }

  const kept = old?.channelId === channel.id ? old.videos : [];
  const wanted = cards.filter((c): c is VideoCard & { videoId: string } => !!c.videoId);
  const data: YouTubeData = { channelId: channel.id, channelTitle: channel.title, readAt: now, videos: [], decisions: old?.channelId === channel.id ? old.decisions : undefined };
  try {
    const items = await readTotals(wanted.map((c) => c.videoId), token);
    const jobs: { v: YouTubeVideo; videoId: string }[] = [];
    for (const c of wanted) {
      const item = items.get(c.videoId);
      // Deleted there, or another channel's: not ours to keep.
      if (!item?.snippet?.publishedAt || item.snippet.channelId !== channel.id) continue;
      const before = kept.find((k) => k.card === c.id);
      const v: YouTubeVideo = {
        card: c.id,
        publishedAt: item.snippet.publishedAt,
        privacy: item.status?.privacyStatus ?? "",
        durationSecs: secondsOf(item.contentDetails?.duration),
        now: { views: whole(item.statistics?.viewCount), likes: whole(item.statistics?.likeCount), comments: whole(item.statistics?.commentCount) },
        windows: before && before.publishedAt === item.snippet.publishedAt ? { ...before.windows } : {},
        curve: before?.curve ?? [],
      };
      data.videos.push(v);
      if (v.privacy === "public") jobs.push({ v, videoId: c.videoId });
    }
    const queue = [...jobs];
    const failures: unknown[] = [];
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let job = queue.shift(); job && !failures.length; job = queue.shift()) {
          await readVideo(job.v, job.videoId, token, now).catch((e: unknown) => failures.push(e));
        }
      }),
    );
    await save(workspace, data);
    if (failures.length) throw failures[0];
    return { data, problem: null };
  } catch (e) {
    if (!(e instanceof ReadError)) return fail("other", e instanceof Error ? e.message : String(e), data.videos.length ? data : old);
    if (e.problem === "notConnected") {
      await forgetYouTubeData();
      return fail("notConnected", e.message);
    }
    return fail(e.problem, e.message, data.videos.length ? data : kept.length ? old : null);
  }
}

// Reading on its own.

const FRESH_MS = 60 * 60 * 1000;

/**
 * YouTube's numbers when the user connected it and left reading allowed, without asking anyone for
 * anything: what was read less than an hour ago, or read again.
 */
export async function youtubeNow(workspace: string, m: Memory, again = false, now = Date.now()): Promise<RefreshResult> {
  if (m.youtubeOff) return { data: null, problem: { problem: "turnedOff", message: "The user turned it off." } };
  const connected = await isYouTubeConnected();
  if (connected && !(await canReadYouTubeResults())) return { data: null, problem: { problem: "noPermission", message: "Not allowed." } };
  const old = connected ? await storedYouTube(workspace) : null;
  if (old && !again && now - old.readAt < FRESH_MS) return { data: old, problem: null };
  return refreshYouTube(workspace, m.videos, now);
}

/** Saves what the agent decided after looking at YouTube's numbers: with them, so it goes with them. */
export async function saveYouTubeDecision(workspace: string, decision: Decision): Promise<boolean> {
  const data = await storedYouTube(workspace);
  if (!data) return false;
  await save(workspace, { ...data, decisions: [...(data.decisions ?? []), decision].slice(-MAX_DECISIONS) });
  return true;
}
