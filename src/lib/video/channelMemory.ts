import { readChannel, writeChannel } from "./channelApi";
import { settlePlans, type TestPlan } from "./channelPlan";
import { findLessons, type LessonLevel } from "./channelStats";
import type { PublishPackage } from "./publishApi";
import { slotToUtc } from "./publishPlan";
import { newId } from "./timelineSchema";

// What the channel remembers: a card per video, the ideas, what the user corrected, what is being
// tried, and the results the user gave. What YouTube's API answers is kept apart (`channelYouTube`).

export interface ScriptLine {
  /** Seconds of the video. */
  start: number;
  end: number;
  text: string;
  /** Which part of the story it is: "hook", "doubt", "blow"… */
  part?: string;
  words?: { text: string; start: number; end: number }[];
}

/** A character seen in a video, by the name it has in the library of characters. */
export interface CastMember {
  name: string;
  /** Another outfit, face or age of the same character. */
  look?: string;
  /** Seconds on screen; null when nobody counted them. A voice alone isn't on screen. */
  seconds: number | null;
  /** The one who tells the stories in every video. */
  narrator: boolean;
}

export interface VideoCard {
  id: string;
  packageId: string | null;
  project: string | null;
  title: string;
  /** The story in one sentence. */
  idea: string;
  /** Who or what it is about, by name: it's how a repeated idea is found. */
  subject: string;
  topic: string;
  hook: string;
  structure: string;
  language: string;
  voice: string;
  durationSecs: number | null;
  /** Null while it isn't known; an empty list is a video without characters. */
  cast: CastMember[] | null;
  places: string[] | null;
  script: ScriptLine[];
  /** When it became (or becomes) public, UTC. */
  publishedAt: string | null;
  /** The hour on the clock of the user's time zone, for comparing hours. */
  publishHour: number | null;
  videoId: string | null;
  notes: string;
  /** Fields the user or the agent wrote: the publish package no longer changes them. */
  fixed: string[];
  createdAt: number;
  updatedAt: number;
}

export type IdeaState = "proposed" | "chosen" | "rejected" | "made";

export interface Idea {
  id: string;
  title: string;
  subject: string;
  pitch: string;
  state: IdeaState;
  /** Why it was proposed, or why the user said no. */
  why: string;
  explore: boolean;
  at: number;
}

/** What the user corrected, rejected or asked for, with their reason. */
export interface Note {
  id: string;
  about: string;
  what: string;
  why: string;
  videoId: string | null;
  at: number;
}

/** What the next videos will try, in words. */
export interface Decision {
  id: string;
  what: string;
  why: string;
  at: number;
}

/** Something tried on purpose: videos with `value` of `factor` against the rest, by one metric. */
export interface Test {
  id: string;
  factor: Factor;
  value: string;
  metric: LessonMetric;
  question: string;
  open: boolean;
  at: number;
  /** Which value each of the next videos has, when it was laid out beforehand. */
  plan?: TestPlan;
}

/** A video's numbers at one age, given by the user (from YouTube Studio). */
export interface Reading {
  id: string;
  /** The card's id. */
  video: string;
  /** Hours since it became public. */
  hours: number;
  views?: number;
  engagedViews?: number;
  /** Stayed to watch, percent. Only YouTube Studio has it. */
  stayedPercent?: number;
  avgPercent?: number;
  avgSeconds?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  subscribers?: number;
  /** Retention: percent of viewers at each second. */
  curve?: { at: number; percent: number }[];
  at: number;
}

export const FACTORS = ["hook", "topic", "structure", "voice", "length", "pace", "hour", "weekday", "narrator", "narratorTime"] as const;
export type Factor = (typeof FACTORS)[number];

export const LESSON_METRICS = ["views", "stayedPercent", "avgPercent"] as const;
export type LessonMetric = (typeof LESSON_METRICS)[number];

/** What a lesson was the last time results changed, to say what moved. */
export interface LessonTrace {
  key: string;
  text: string;
  level: LessonLevel | "gone";
  at: number;
}

export interface Memory {
  version: 1;
  videos: VideoCard[];
  ideas: Idea[];
  notes: Note[];
  tests: Test[];
  readings: Reading[];
  /** Packages whose card the user deleted: it isn't made again. */
  forgotten: string[];
  /** Lessons the user said not to use. */
  ignored: { key: string; why: string }[];
  trace: LessonTrace[];
  /** What will be tried next and why, when nothing of it came from YouTube's numbers. */
  decisions: Decision[];
  /** The user asked not to read YouTube, though it's connected. */
  youtubeOff: boolean;
}

export const emptyMemory = (): Memory => ({ version: 1, videos: [], ideas: [], notes: [], tests: [], readings: [], forgotten: [], ignored: [], trace: [], decisions: [], youtubeOff: false });

const LISTS = ["videos", "ideas", "notes", "tests", "readings", "forgotten", "ignored", "trace", "decisions"] as const;
const MAX_TRACE = 200;
const MAX_TRIES = 4;

/** Throws rather than read a file it doesn't understand as empty: the next write would lose it. */
function parse(data: unknown): Memory {
  const o = (data && typeof data === "object" ? data : {}) as Partial<Memory>;
  for (const key of LISTS) {
    if (o[key] !== undefined && !Array.isArray(o[key])) throw new Error(`The channel's memory can't be read: "${key}" isn't a list.`);
  }
  const m: Memory = { ...emptyMemory(), ...o };
  // Cards from before there was a cast.
  m.videos = m.videos.map((v) => ({ ...v, cast: v.cast ?? null, places: v.places ?? null }));
  return m;
}

export async function loadMemory(workspace: string): Promise<Memory> {
  return parse((await readChannel(workspace)).memory.data);
}

const queues = new Map<string, Promise<unknown>>();

/** One change at a time per project, on the latest memory. `change` edits it and may throw. */
export function changeMemory<T>(workspace: string, change: (m: Memory) => T): Promise<T> {
  const job = async (): Promise<T> => {
    for (let tries = 1; ; tries++) {
      const { memory } = await readChannel(workspace);
      const m = parse(memory.data);
      const before = JSON.stringify(m);
      const out = change(m);
      settlePlans(m);
      traceLessons(m);
      if (JSON.stringify(m) === before) return out;
      try {
        await writeChannel(workspace, "memory", memory.revision, m);
        return out;
      } catch (e) {
        if (tries >= MAX_TRIES || !String(e).includes("channel-changed")) throw e;
      }
    }
  };
  const next = (queues.get(workspace) ?? Promise.resolve()).then(job, job);
  queues.set(
    workspace,
    next.catch(() => undefined),
  );
  return next;
}

export async function clearChannel(workspace: string): Promise<void> {
  const { memory, youtube } = await readChannel(workspace);
  await writeChannel(workspace, "memory", memory.revision, null);
  await writeChannel(workspace, "youtube", youtube.revision, null);
}

/** Writes down every lesson that appeared, changed level or went away. */
function traceLessons(m: Memory): void {
  const last = new Map(m.trace.map((t) => [t.key, t] as const));
  const now = findLessons(m).lessons;
  const at = Date.now();
  for (const l of now) {
    if (last.get(l.key)?.level !== l.level) m.trace.push({ key: l.key, text: l.text, level: l.level, at });
  }
  const alive = new Set(now.map((l) => l.key));
  for (const t of last.values()) {
    if (t.level !== "gone" && !alive.has(t.key)) m.trace.push({ ...t, level: "gone", at });
  }
  if (m.trace.length > MAX_TRACE) m.trace = m.trace.slice(-MAX_TRACE);
}

export function newCard(): VideoCard {
  const now = Date.now();
  return {
    id: newId("vid"),
    packageId: null,
    project: null,
    title: "",
    idea: "",
    subject: "",
    topic: "",
    hook: "",
    structure: "",
    language: "",
    voice: "",
    durationSecs: null,
    cast: null,
    places: null,
    script: [],
    publishedAt: null,
    publishHour: null,
    videoId: null,
    notes: "",
    fixed: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** When a package's video is, or will be, public. Null while nobody else can see it. */
export function publicMoment(p: PublishPackage): string | null {
  const iso = (ms: number) => new Date(ms).toISOString();
  if (p.visibility === "scheduled") {
    const slot = slotToUtc(p.publishAt);
    if (!slot || !p.uploadedAt) return slot;
    // Uploaded after its own hour: YouTube published it on arrival.
    return Date.parse(slot) < p.uploadedAt ? iso(p.uploadedAt) : slot;
  }
  return p.visibility === "public" && p.status === "uploaded" && p.uploadedAt ? iso(p.uploadedAt) : null;
}

function localHour(p: PublishPackage, moment: string | null): number | null {
  if (!moment) return null;
  if (p.visibility === "scheduled" && p.publishAt) return Number(p.publishAt.time.slice(0, 2));
  return new Date(moment).getHours();
}

/** Brings a card up to date with its package, leaving what someone wrote by hand. */
export function fillFromPackage(card: VideoCard, p: PublishPackage): void {
  const publishedAt = publicMoment(p);
  const facts = {
    packageId: p.id,
    project: p.project ?? card.project,
    title: p.title,
    language: p.language,
    videoId: p.videoId ?? card.videoId,
    publishedAt,
    publishHour: localHour(p, publishedAt),
  };
  const fresh = Object.entries(facts).filter(([key, value]) => !card.fixed.includes(key) && card[key as keyof typeof facts] !== value);
  if (fresh.length) Object.assign(card, Object.fromEntries(fresh), { updatedAt: Date.now() });
}

/** A card for every publish package, with what the package says now. */
export function syncPackages(m: Memory, packages: PublishPackage[]): void {
  for (const p of packages) {
    if (m.forgotten.includes(p.id)) continue;
    let card = m.videos.find((v) => v.packageId === p.id);
    if (!card) {
      card = newCard();
      m.videos.push(card);
    }
    fillFromPackage(card, p);
  }
}
