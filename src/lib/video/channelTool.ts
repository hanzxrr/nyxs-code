import type { VideoToolDef, VideoToolResult } from "@/lib/videoTools";
import { VideoToolError } from "./agentEdits";
import { missingIn, syncChannel } from "./channelCapture";
import { readChannel, writeChannel } from "./channelApi";
import { changeMemory, clearChannel, FACTORS, LESSON_METRICS, newCard, type Factor, type Idea, type IdeaState, type LessonMetric, type Memory, type CastMember, type Decision, type Reading, type ScriptLine, type Test, type VideoCard } from "./channelMemory";
import { channelBrief, channelReview, cardText, decisionLine, ideaLine, lessonsText, noteLine, NOT_KNOWN, testLine, traceText, videoLine, type Seen } from "./channelReview";
import { AGES, RULES, sameStory } from "./channelStats";
import { alternating, claimForIdea, claimForVideo, releaseIdea, settlePlans } from "./channelPlan";
import { curveBeside, curveText, withYouTubeResults, youtubeText } from "./channelView";
import { setWeeklyReview } from "./channelWeekly";
import { saveYouTubeDecision, storedYouTube, youtubeNow, type RefreshResult, type YouTubeProblem } from "./channelYouTube";
import { newId } from "./timelineSchema";
import { workspaceFor, type VideoCallContext } from "./videoControl";

// The agent's side of the channel's memory: what was made and why, what the user said, the results
// and what they teach. Everything by chat; nothing here publishes or changes anything on YouTube.

type Json = Record<string, unknown>;

const schema = (properties: Json, required?: string[]): VideoToolDef["inputSchema"] => ({ type: "object", properties, ...(required ? { required } : {}), additionalProperties: false });

const READS = ["brief", "videos", "video", "ideas", "lessons", "notes", "tests", "decisions", "changes"] as const;
const KINDS = ["video", "idea", "note", "test", "decision"] as const;
const DELETES = ["video", "idea", "note", "test", "decision", "reading", "lesson", "youtube", "everything"] as const;
const IDEA_STATES: IdeaState[] = ["proposed", "chosen", "rejected", "made"];

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** A video by any of its names: card, package or YouTube id, or its exact title. */
export function findVideo(m: Memory, name: unknown): VideoCard {
  const wanted = text(name);
  const found = wanted ? m.videos.filter((v) => [v.id, v.packageId, v.videoId].includes(wanted) || v.title.toLowerCase() === wanted.toLowerCase()) : [];
  if (found.length === 1) return found[0];
  const all = m.videos.map((v) => `${v.id} "${v.title}"`).join(", ") || "none yet";
  throw new VideoToolError(found.length ? `More than one video is called "${wanted}": use its id.` : `No video "${wanted}". Videos: ${all}.`);
}

function byId<T extends { id: string }>(list: T[], id: unknown, what: string): T {
  const found = list.find((x) => x.id === id);
  if (!found) throw new VideoToolError(`No ${what} "${String(id)}". There are: ${list.map((x) => x.id).join(", ") || "none"}.`);
  return found;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], name: string): T {
  if (allowed.includes(value as T)) return value as T;
  throw new VideoToolError(`${name} is one of: ${allowed.join(", ")}.`);
}

function number(value: unknown, name: string, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(n) || n < min || n > max) throw new VideoToolError(`${name} must be a number from ${min} to ${max}.`);
  return n;
}

/** YouTube's numbers stay where YouTube's policies want them: not copied into what isn't deleted. */
function noNumbers(value: string, name: string): string {
  if (/\d[\d.,]*\s*(%|k\b|m\b|mil\b|percent|por ciento|views?\b|vistas|visualiz|likes?\b|me gusta|subs)/i.test(value)) throw new VideoToolError(`Write ${name} in words, without views, likes or percentages: YouTube's numbers aren't copied outside its own data.`);
  return value;
}

// Saving.

function readScript(value: unknown): ScriptLine[] {
  if (!Array.isArray(value)) throw new VideoToolError("script is a list of {start, end, text, part}, in seconds.");
  return value.map((v, i) => {
    const o = (v ?? {}) as Json;
    const start = number(o.start, `script[${i}].start`, 0, 3600);
    const end = number(o.end, `script[${i}].end`, start, 3600);
    if (!text(o.text)) throw new VideoToolError(`script[${i}].text is missing.`);
    return { start, end, text: text(o.text), ...(text(o.part) ? { part: text(o.part) } : {}) };
  });
}

/** One spelling for each character and place: "Conan Doyle" and "conan_doyle" are "conan-doyle". */
const slug = (v: unknown) =>
  text(v)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");

function readCast(value: unknown, m: Memory, seconds: number | null): CastMember[] {
  if (!Array.isArray(value)) throw new VideoToolError("cast is a list of {name, seconds, narrator}: the characters seen in the video. [] if there are none.");
  const narrators = new Set(m.videos.flatMap((v) => v.cast ?? []).filter((p) => p.narrator).map((p) => p.name));
  return value.map((v, i) => {
    const o = (typeof v === "string" ? { name: v } : (v ?? {})) as Json;
    const [name, look] = text(o.name).split("@").map(slug);
    if (!name) throw new VideoToolError(`cast[${i}].name is missing.`);
    const shown = o.seconds === undefined || o.seconds === null ? null : number(o.seconds, `cast[${i}].seconds`, 0, seconds ?? 3600);
    return { name, ...(look ? { look } : {}), seconds: shown, narrator: typeof o.narrator === "boolean" ? o.narrator : narrators.has(name) };
  });
}

const CARD_TEXTS = ["title", "idea", "subject", "topic", "hook", "structure", "language", "voice", "notes", "project"] as const;

function saveVideo(m: Memory, input: Json): VideoCard {
  const card = input.id === undefined ? newCard() : findVideo(m, input.id);
  const fixed = new Set(card.fixed);
  for (const key of CARD_TEXTS) {
    if (input[key] === undefined) continue;
    card[key] = text(input[key]);
    if (["title", "language", "voice", "project"].includes(key)) fixed.add(key);
  }
  if (input.script !== undefined) {
    card.script = readScript(input.script);
    fixed.add("script");
  }
  if (input.parts !== undefined) {
    const parts = Array.isArray(input.parts) ? input.parts.map(text) : [];
    if (parts.length !== card.script.length) throw new VideoToolError(`parts needs one name per script line: there are ${card.script.length}, in order: ${card.script.map((l, i) => `${i + 1}. ${l.text}`).join(" ")}`);
    card.script = card.script.map((l, i) => ({ ...l, part: parts[i] }));
  }
  if (input.duration_seconds !== undefined) {
    card.durationSecs = number(input.duration_seconds, "duration_seconds", 1, 3600);
    fixed.add("durationSecs");
  }
  if (input.cast !== undefined) card.cast = readCast(input.cast, m, card.durationSecs);
  if (input.places !== undefined) {
    if (!Array.isArray(input.places)) throw new VideoToolError("places is a list of names.");
    card.places = [...new Set(input.places.map(slug).filter(Boolean))];
  }
  if (input.published_at !== undefined) {
    const at = Date.parse(text(input.published_at));
    if (Number.isNaN(at)) throw new VideoToolError('published_at is a moment like "2027-01-05T10:00:00+01:00".');
    card.publishedAt = new Date(at).toISOString();
    card.publishHour = Number(/T(\d\d):/.exec(text(input.published_at))?.[1] ?? new Date(at).getHours());
    fixed.add("publishedAt").add("publishHour");
  }
  if (input.youtube_id !== undefined) {
    const id = text(input.youtube_id);
    if (id && !/^[\w-]{11}$/.test(id)) throw new VideoToolError(`"${id}" isn't a YouTube video id (11 characters).`);
    card.videoId = id || null;
    fixed.add("videoId");
  }
  card.fixed = [...fixed];
  card.updatedAt = Date.now();
  if (!m.videos.includes(card)) {
    if (!card.title) throw new VideoToolError("A new video needs at least its title.");
    m.videos.push(card);
  }
  // First the place its own story took, if it took one.
  settlePlans(m);
  claimForVideo(m, card);
  return card;
}

/** What an idea repeats: a video made, or an idea proposed, chosen or rejected before. */
export function repeats(m: Memory, idea: { title: string; subject: string }, except?: string): string | null {
  const video = m.videos.find((v) => sameStory(idea, v) || sameStory(idea, { title: v.idea, subject: v.subject }));
  if (video) return `the video "${video.title || video.idea}"`;
  const old = m.ideas.find((i) => i.id !== except && i.state !== "made" && sameStory(idea, i));
  return old ? `the idea "${old.title}" (${old.state}${old.why ? `: ${old.why}` : ""})` : null;
}

/** A story that will be made takes its place in the plans under way; one that won't gives it back. */
function placeOf(m: Memory, idea: Idea): string {
  if (idea.state === "chosen" || idea.state === "made") return ` ${claimForIdea(m, idea)}`.trimEnd();
  releaseIdea(m, idea.id);
  return "";
}

function saveIdeas(m: Memory, input: Json): string {
  if (input.id !== undefined) {
    const idea = byId(m.ideas, input.id, "idea");
    if (input.state !== undefined) idea.state = oneOf(input.state, IDEA_STATES, "state");
    for (const key of ["title", "subject", "pitch", "why"] as const) if (input[key] !== undefined) idea[key] = key === "why" ? noNumbers(text(input[key]), key) : text(input[key]);
    return `Saved ${ideaLine(idea)}${placeOf(m, idea)}`;
  }
  const list = Array.isArray(input.ideas) ? (input.ideas as Json[]) : [input];
  const lines: string[] = [];
  for (const o of list) {
    const idea: Idea = {
      id: newId("idea"),
      title: text(o.title),
      subject: text(o.subject),
      pitch: text(o.pitch),
      state: o.state === undefined ? "proposed" : oneOf(o.state, IDEA_STATES, "state"),
      why: noNumbers(text(o.why), "why"),
      explore: o.explore === true,
      at: Date.now(),
    };
    if (!idea.title || !idea.subject) throw new VideoToolError("Each idea needs title and subject (who or what it is about, by name).");
    const repeated = o.allow_repeat === true ? null : repeats(m, idea);
    if (repeated) {
      lines.push(`NOT SAVED "${idea.title}": it looks like ${repeated}. Take another, or pass allow_repeat if it really is a different story.`);
      continue;
    }
    m.ideas.push(idea);
    lines.push(`Saved ${ideaLine(idea)}${placeOf(m, idea)}`);
  }
  return lines.join("\n");
}

function saveNote(m: Memory, input: Json): string {
  const old = input.id === undefined ? null : byId(m.notes, input.id, "note");
  const note = old ?? { id: newId("note"), about: "", what: "", why: "", videoId: null, at: Date.now() };
  for (const key of ["about", "what", "why"] as const) if (input[key] !== undefined) note[key] = text(input[key]);
  if (input.video !== undefined) note.videoId = findVideo(m, input.video).id;
  if (!note.what) throw new VideoToolError("A note needs what: what the user corrected, rejected or asked for.");
  if (!old) m.notes.push(note);
  return `Saved ${noteLine(note)}`;
}

function saveTest(m: Memory, input: Json): string {
  if (input.id !== undefined) {
    const test = byId(m.tests, input.id, "test");
    if (typeof input.open === "boolean") test.open = input.open;
    if (input.question !== undefined) test.question = text(input.question);
    return `Saved ${testLine(m, test)}`;
  }
  const factor: Factor = oneOf(input.factor, FACTORS, "factor");
  const metric: LessonMetric = input.metric === undefined ? "views" : oneOf(input.metric, LESSON_METRICS, "metric");
  const value = text(input.value).toLowerCase();
  if (!value || !text(input.question)) throw new VideoToolError("A test needs value (what is tried) and question.");
  const open = m.tests.filter((t) => t.open);
  if (open.length >= RULES.openTests) throw new VideoToolError(`There are already ${open.length} open tests, and more can't be told apart. Close one first: ${open.map((t) => testLine(m, t)).join("; ")}`);
  const test: Test = { id: newId("test"), factor, value, metric, question: text(input.question), open: true, at: Date.now() };
  if (input.alternate !== undefined) {
    const o = (input.alternate ?? {}) as Json;
    const other = text(o.other).toLowerCase();
    const count = number(o.count, "alternate.count", 2, 40);
    if (!other || other === value || count % 2) throw new VideoToolError("alternate needs other (the second value) and an even count.");
    test.plan = alternating([value, other], count);
  }
  m.tests.push(test);
  return `Saved ${testLine(m, test)}. Only videos made from now on count for it.`;
}

async function saveDecision(workspace: string, input: Json): Promise<string> {
  const decision: Decision = { id: newId("decision"), what: noNumbers(text(input.what), "what"), why: noNumbers(text(input.why), "why"), at: Date.now() };
  if (!decision.what) throw new VideoToolError("A decision needs what: what the next video will try.");
  // With YouTube's numbers in view it may come from them, so it's kept and deleted with them.
  if (!(await saveYouTubeDecision(workspace, decision))) await changeMemory(workspace, (m) => void m.decisions.push(decision));
  return `Saved ${decisionLine(decision)}`;
}

async function saveTool(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const workspace = workspaceFor(ctx);
  const kind = oneOf(input.kind, KINDS, "kind");
  // So a package's video is known by its id even before anything read the memory.
  await syncChannel(workspace);
  if (kind === "decision") return { text: await saveDecision(workspace, input) };
  const out = await changeMemory(workspace, (m) => {
    if (kind === "idea") return saveIdeas(m, input);
    if (kind === "note") return saveNote(m, input);
    if (kind === "test") return saveTest(m, input);
    const card = saveVideo(m, input);
    const missing = missingIn(card);
    return `Saved ${videoLine(m, card)}${missing.length ? `\nStill missing: ${missing.join(", ")}.` : ""}`;
  });
  return { text: out };
}

// Deleting.

async function deleteTool(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const workspace = workspaceFor(ctx);
  const kind = oneOf(input.kind, DELETES, "kind");
  if (kind === "decision") {
    const { youtube } = await readChannel(workspace);
    const data = youtube.data as { decisions?: Decision[] } | null;
    if (data?.decisions?.some((d) => d.id === input.id)) {
      await writeChannel(workspace, "youtube", youtube.revision, { ...data, decisions: data.decisions.filter((d) => d.id !== input.id) });
      return { text: `Deleted decision ${text(input.id)}.` };
    }
  }
  if (kind === "everything") {
    if (input.confirm !== true) throw new VideoToolError("This deletes the whole memory of the channel (cards, ideas, notes, results, lessons) and can't be undone. Ask the user, and pass confirm: true only if they said yes.");
    await clearChannel(workspace);
    return { text: "Deleted the channel's memory on this computer. Nothing changed on YouTube: what is there is deleted in YouTube Studio. The publish list is kept (publish_delete)." };
  }
  if (kind === "youtube") {
    const { youtube } = await readChannel(workspace);
    await writeChannel(workspace, "youtube", youtube.revision, null);
    await changeMemory(workspace, (m) => void (m.youtubeOff = true));
    return { text: "Deleted what was read from YouTube and what was decided from it, and it won't be read again until the user asks for it (channel_results with from: \"youtube\"). The weekly review, if it's on, stays: channel_weekly. Nothing changed on YouTube. Google's permission is taken back in Nyxs' publish dialog (Disconnect) or at https://security.google.com/settings/security/permissions." };
  }
  if (kind === "video") {
    await syncChannel(workspace);
    const card = await changeMemory(workspace, (m) => {
      const found = findVideo(m, input.id);
      m.videos = m.videos.filter((v) => v !== found);
      m.readings = m.readings.filter((r) => r.video !== found.id);
      for (const n of m.notes) if (n.videoId === found.id) n.videoId = null;
      if (found.packageId) m.forgotten.push(found.packageId);
      return found;
    });
    const { youtube } = await readChannel(workspace);
    const data = youtube.data as { videos: { card: string }[] } | null;
    if (data?.videos.some((v) => v.card === card.id)) await writeChannel(workspace, "youtube", youtube.revision, { ...data, videos: data.videos.filter((v) => v.card !== card.id) });
    return { text: `Deleted the card of "${card.title}" and its results. The file, the publish list and YouTube stay as they are.` };
  }
  const out = await changeMemory(workspace, (m) => {
    if (kind === "lesson") {
      const key = text(input.id);
      if (!key) throw new VideoToolError("Pass the lesson's key as id.");
      m.ignored = [...m.ignored.filter((i) => i.key !== key), { key, why: text(input.why) }];
      return `Lesson "${key}" won't be used again.`;
    }
    const list = kind === "decision" ? m.decisions : kind === "idea" ? m.ideas : kind === "note" ? m.notes : kind === "test" ? m.tests : m.readings;
    const found = byId<{ id: string }>(list, input.id, kind);
    (list as { id: string }[]).splice((list as { id: string }[]).indexOf(found), 1);
    return `Deleted ${kind} ${found.id}.`;
  });
  return { text: out };
}

// Results.

const READING_NUMBERS: [string, keyof Reading, number][] = [
  ["views", "views", 1e11],
  ["engaged_views", "engagedViews", 1e11],
  ["stayed_percent", "stayedPercent", 100],
  // A loop counts again, so a Short can pass 100 %.
  ["avg_percent", "avgPercent", 1000],
  ["avg_seconds", "avgSeconds", 3600],
  ["likes", "likes", 1e10],
  ["comments", "comments", 1e10],
  ["shares", "shares", 1e10],
  ["subscribers", "subscribers", 1e9],
];

/** Same age within this: a new reading replaces the old one. */
const SAME_HOURS = 1;

function readReading(m: Memory, o: Json): Reading {
  const card = findVideo(m, o.video);
  let hours: number;
  if (o.age !== undefined) {
    hours = AGES.find((a) => a.name === oneOf(o.age, AGES.map((x) => x.name), "age"))?.hours ?? 0;
  } else if (o.hours !== undefined) {
    hours = number(o.hours, "hours", 1, 24 * 3650);
  } else {
    if (!card.publishedAt) throw new VideoToolError(`"${card.title}" has no publication moment: pass age or hours, or save published_at on its card.`);
    const seen = o.seen_at === undefined ? Date.now() : Date.parse(text(o.seen_at));
    hours = Math.round(((seen - Date.parse(card.publishedAt)) / 3_600_000) * 10) / 10;
    if (!(hours >= 1)) throw new VideoToolError(`"${card.title}" wasn't public an hour before that reading: check seen_at and its published_at (${card.publishedAt}).`);
  }
  const reading: Reading = { id: newId("read"), video: card.id, hours, at: Date.now() };
  for (const [key, field, max] of READING_NUMBERS) {
    if (o[key] !== undefined && o[key] !== null) Object.assign(reading, { [field]: number(o[key], key, 0, max) });
  }
  if (o.curve !== undefined && o.curve !== null) {
    if (!Array.isArray(o.curve)) throw new VideoToolError("curve is a list of [second, percent].");
    reading.curve = o.curve.map((p, i) => {
      const [at, percent] = Array.isArray(p) ? (p as unknown[]) : [];
      return { at: number(at, `curve[${i}] second`, 0, 3600), percent: number(percent, `curve[${i}] percent`, 0, 1000) };
    });
  }
  if (Object.keys(reading).length === 4) throw new VideoToolError(`The reading of "${card.title}" has no numbers.`);
  return reading;
}

const PROBLEMS: Record<YouTubeProblem, string> = {
  turnedOff: "The user asked not to read YouTube here, so its numbers aren't shown. Don't bring it up.",
  notConnected: "YouTube isn't connected, so how the videos did isn't known yet. The user can connect it once in the publish dialog (\"Publish to YouTube\" on a finished MP4); say it at most once, and go on without numbers.",
  noPermission: "YouTube is connected without the permission to see results, so how the videos did isn't known yet. The user can disconnect and connect again in the publish dialog leaving it ticked; say it at most once, and go on without numbers.",
  apiOff: "The \"YouTube Analytics API\" is off in the user's Google project: they turn it on there with the button of the connect dialog, and it works in a few minutes. Go on without numbers.",
  quota: "Google's daily allowance ran out: it starts again at midnight Pacific time. What was read before is shown.",
  offline: "YouTube couldn't be reached. What was read before is shown.",
  other: "YouTube answered an error. What was read before is shown.",
};

const titleIn = (m: Memory) => (id: string) => m.videos.find((v) => v.id === id)?.title ?? id;

/** What the agent is told of YouTube's numbers. */
function seenOf(m: Memory, r: RefreshResult): Seen {
  const problem = r.problem ? `${PROBLEMS[r.problem.problem]}${r.problem.problem === "other" ? ` (${r.problem.message})` : ""}` : "";
  return {
    text: [problem, r.data ? youtubeText(r.data, titleIn(m), m.videos) : ""].filter(Boolean).join("\n\n"),
    compared: r.data?.videos.filter((v) => v.windows[7]).length ?? 0,
    decisions: r.data?.decisions ?? [],
  };
}

async function resultsTool(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const workspace = workspaceFor(ctx);
  const synced = await syncChannel(workspace);
  if (input.readings !== undefined) {
    if (!Array.isArray(input.readings) || !input.readings.length) throw new VideoToolError("readings is a list of {video, age, views…}.");
    const given = input.readings as Json[];
    const saved = await changeMemory(workspace, (m) => {
      const before = m.trace.length;
      const added = given.map((o) => readReading(m, o));
      for (const r of added) {
        const same = m.readings.find((x) => x.video === r.video && Math.abs(x.hours - r.hours) < SAME_HOURS);
        if (same) Object.assign(same, r, { id: same.id });
        else m.readings.push(r);
      }
      return { m, before, count: added.length };
    });
    return { text: `Saved ${saved.count} reading(s).\n${traceText(saved.m.trace.slice(saved.before)) || "No lesson changed."}` };
  }
  if (input.from !== "youtube") throw new VideoToolError("Pass from: \"youtube\" to read the channel.");
  if (synced.youtubeOff) await changeMemory(workspace, (m) => void (m.youtubeOff = false));
  return { text: seenOf(synced, await youtubeNow(workspace, { ...synced, youtubeOff: false }, true)).text };
}

async function weeklyTool(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  if (typeof input.on !== "boolean") throw new VideoToolError("on is true or false: what the user said.");
  await setWeeklyReview(workspaceFor(ctx), input.on, text(input.name) || undefined);
  return { text: input.on ? "The weekly review is on: Mondays at 10:00, while Nyxs is open. It uses the model's usage, and it's in Scheduled, where the user can change or delete it." : "The weekly review is off." };
}

// Reading.

/** The memory and what YouTube says right now, read without asking the user for anything. */
async function lookAt(workspace: string, m: Memory): Promise<[Memory, Seen]> {
  const read = await youtubeNow(workspace, m);
  return [withYouTubeResults(m, read.data), seenOf(m, read)];
}

async function readTool(input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const workspace = workspaceFor(ctx);
  const about = input.about === undefined ? "brief" : oneOf(input.about, READS, "about");
  const m = await syncChannel(workspace);
  const list = <T>(items: T[], line: (x: T) => string, none: string) => ({ text: items.length ? items.map(line).join("\n") : none });
  switch (about) {
    case "brief":
      return { text: channelBrief(...(await lookAt(workspace, m))) };
    case "videos":
      return list(m.videos, (v) => videoLine(m, v), "No videos yet.");
    case "ideas":
      return list(m.ideas, ideaLine, "No ideas saved yet.");
    case "notes":
      return list(m.notes, noteLine, "The user hasn't corrected anything yet.");
    case "tests":
      return list(m.tests, (t) => testLine(m, t), "Nothing is being tested.");
    case "lessons":
      return { text: lessonsText(m) || `Lessons: ${NOT_KNOWN.toLowerCase()}.` };
    case "decisions":
      return list([...m.decisions, ...((await storedYouTube(workspace))?.decisions ?? [])], decisionLine, "Nothing decided yet.");
    case "changes":
      return { text: traceText(m.trace) || "No lesson has appeared or changed yet." };
    case "video": {
      const card = findVideo(m, input.id);
      const { data } = await youtubeNow(workspace, m);
      const v = data?.videos.find((x) => x.card === card.id);
      return { text: [cardText(m, card), data && v ? youtubeText({ ...data, videos: [v] }, () => card.title) : "", v ? curveText(v) : "", v ? curveBeside(card, v) : ""].filter(Boolean).join("\n\n") };
    }
  }
}

async function reviewTool(_input: Json, ctx: VideoCallContext): Promise<VideoToolResult> {
  const workspace = workspaceFor(ctx);
  const m = await syncChannel(workspace);
  return { text: channelReview(...(await lookAt(workspace, m))) };
}

export const CHANNEL_TOOLS: VideoToolDef[] = [
  {
    name: "channel_read",
    description:
      "The channel's memory. Read it first whenever the user asks for a short (\"make a short\", \"crea un short\"), with or without a topic, and before writing a script: how the videos did (read from the connected YouTube on its own), what the user corrected, what was decided and is being tested, stories already used or rejected, and how to split the next three. about: brief (default), videos, video (with id: its script, results and where people left), ideas, lessons, notes, tests, decisions, changes (lessons that appeared, changed or went away). guide topic \"channel\" says how to use it.",
    inputSchema: schema({ about: { type: "string", enum: [...READS] }, id: { type: "string", description: "A video: its card, package or YouTube id, or its title." } }),
    readOnly: true,
    run: readTool,
  },
  {
    name: "channel_save",
    description:
      "Writes in the channel's memory, or corrects what is there (with id). kind video: the card (publish_save makes it; fill idea, subject, topic, hook, structure, parts, cast and places). kind idea: ideas proposed (several in ideas; one that repeats a story isn't saved), or the state the user gave one, with why. kind note: what the user corrected, rejected or asked for, and why, in their words. kind test: one thing to try on purpose, decided before making the videos (at most two open). kind decision: what the next video will try and why, in words, after looking at YouTube's numbers; never the numbers.",
    inputSchema: schema(
      {
        kind: { type: "string", enum: [...KINDS] },
        id: { type: "string", description: "The one to correct." },
        title: { type: "string" },
        idea: { type: "string", description: "video: the story in one sentence." },
        subject: { type: "string", description: "Who or what it is about, by name: \"Cottingley fairies\"." },
        topic: { type: "string", description: "video: its family, in the same few words every time: \"photo hoax\", \"con artist\"." },
        hook: { type: "string", description: "video: the kind of first line, same words every time: \"paradox\", \"question\", \"number\", \"threat\"." },
        structure: { type: "string", description: "video: \"story\" for the recipe of topic shorts, or the name of another." },
        parts: { type: "array", items: { type: "string" }, description: "video: one per script line, in order: hook, place, doubt, step, blow, explain, reveal." },
        script: { type: "array", items: { type: "object" }, description: "video: [{start, end, text, part}] in seconds, only if it wasn't taken from the project." },
        cast: {
          type: "array",
          items: { type: "object", properties: { name: { type: "string" }, seconds: { type: "number" }, narrator: { type: "boolean" } }, required: ["name"], additionalProperties: false },
          description: "video: the characters SEEN, by their id in the library of characters (\"elsie\", or \"elsie@old\" for another look), with seconds on screen from the shot plan. narrator marks the channel's fixed one; a voice alone isn't on screen. [] if nobody is seen.",
        },
        places: { type: "array", items: { type: "string" }, description: "video: the sets, by their id in the library." },
        language: { type: "string" },
        voice: { type: "string" },
        project: { type: "string" },
        duration_seconds: { type: "number" },
        published_at: { type: "string", description: "video: with its time zone, \"2027-01-05T10:00:00+01:00\", if Nyxs didn't schedule it." },
        youtube_id: { type: "string" },
        notes: { type: "string" },
        ideas: { type: "array", items: { type: "object", properties: { title: { type: "string" }, subject: { type: "string" }, pitch: { type: "string" }, why: { type: "string" }, explore: { type: "boolean" }, allow_repeat: { type: "boolean" } }, additionalProperties: false } },
        pitch: { type: "string", description: "idea: one sentence." },
        state: { type: "string", enum: IDEA_STATES },
        why: { type: "string", description: "idea, note, decision: the reason." },
        explore: { type: "boolean", description: "idea: it tries something new." },
        allow_repeat: { type: "boolean" },
        about: { type: "string", description: "note: idea, script, voice, look, sound, title…" },
        what: { type: "string", description: "note, decision." },
        video: { type: "string", description: "note: the video it's about." },
        factor: { type: "string", enum: [...FACTORS], description: "test: what changes." },
        value: { type: "string", description: "test: the value tried, as the cards write it." },
        metric: { type: "string", enum: [...LESSON_METRICS], description: "test: views by default." },
        question: { type: "string", description: "test." },
        open: { type: "boolean", description: "test: false closes it." },
        alternate: { type: "object", properties: { other: { type: "string" }, count: { type: "number" } }, additionalProperties: false, description: "test: lays the next count videos out in turns, value first and then other. Each story takes the next place when its idea is saved as chosen." },
      },
      ["kind"],
    ),
    readOnly: false,
    run: saveTool,
  },
  {
    name: "channel_results",
    description:
      "Reads YouTube again right now (from: \"youtube\"), official API and read-only. Seldom needed: channel_read and channel_review read it on their own. readings saves numbers the user gave without being asked; never ask for them. Never take numbers from YouTube's pages with the browser or a script.",
    inputSchema: schema({
      from: { type: "string", enum: ["youtube"] },
      readings: {
        type: "array",
        items: {
          type: "object",
          properties: {
            video: { type: "string" },
            age: { type: "string", enum: AGES.map((a) => a.name), description: "Or hours, or seen_at." },
            hours: { type: "number", description: "Since it became public." },
            seen_at: { type: "string", description: "When the numbers were seen; now by default." },
            views: { type: "number" },
            engaged_views: { type: "number" },
            stayed_percent: { type: "number", description: "\"Stayed to watch\" (viewed against swiped away)." },
            avg_percent: { type: "number", description: "Average percentage viewed." },
            avg_seconds: { type: "number" },
            likes: { type: "number" },
            comments: { type: "number" },
            shares: { type: "number" },
            subscribers: { type: "number" },
            curve: { type: "array", items: { type: "array", items: { type: "number" } }, description: "Retention: [[second, percent], …]." },
          },
          required: ["video"],
          additionalProperties: false,
        },
      },
    }),
    readOnly: false,
    run: resultsTool,
  },
  {
    name: "channel_review",
    description:
      "The state of the channel (\"how is the channel going?\"), reading the connected YouTube on its own: videos by views and likes, the channel's averages and groups of videos at the same age, what the user said, what was decided and how to split the next three. Tell the user what it says without adding causes, scores, forecasts or certainty, and never ask them for numbers.",
    inputSchema: schema({}),
    readOnly: true,
    run: reviewTool,
  },
  {
    name: "channel_weekly",
    description: "Turns the weekly review of the channel on or off: a scheduled task that reads the results and says what to try, without making or publishing anything. Only when the user says yes or asks for it.",
    inputSchema: schema({ on: { type: "boolean" }, name: { type: "string", description: "The task's name, in the user's language: \"Repaso semanal del canal\"." } }, ["on"]),
    readOnly: false,
    run: weeklyTool,
  },
  {
    name: "channel_delete",
    description: "Deletes from the channel's memory what the user asks: a video's card and results, an idea, note, test, decision or reading; lesson (id is its key) stops using it; youtube deletes what was read from YouTube and stops reading it; everything needs confirm after the user said yes. It changes nothing on YouTube.",
    inputSchema: schema({ kind: { type: "string", enum: [...DELETES] }, id: { type: "string" }, why: { type: "string" }, confirm: { type: "boolean" } }, ["kind"]),
    readOnly: false,
    run: deleteTool,
  },
];
