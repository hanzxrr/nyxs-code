import { missingIn } from "./channelCapture";
import { plansText } from "./channelPlan";
import { LESSON_METRICS, type Decision, type Idea, type LessonTrace, type Memory, type Note, type Reading, type Test, type VideoCard } from "./channelMemory";
import { AGES, curveOf, drops, factorOf, findLessons, METRIC_NAMES, narratorSeconds, nextMix, num, paceOf, percentAt, RULES, testProgress, valueAt, verdict, type Findings, type Lesson, type Verdict } from "./channelStats";

// What the agent reads about the channel, in English; it tells the user in their language.

const date = (ms: number | string) => new Date(ms).toISOString().slice(0, 10);

export const NOT_KNOWN = "Not known yet";

export const ideaLine = (i: Idea) => `${i.id} [${i.state}${i.explore ? ", explores" : ""}] "${i.title}" (${i.subject})${i.why ? ` · ${i.why}` : ""}`;

export const noteLine = (n: Note) => `${n.id} ${date(n.at)}${n.about ? ` [${n.about}]` : ""} ${n.what}${n.why ? ` · because: ${n.why}` : ""}`;

export function testLine(m: Memory, t: Test): string {
  if (!m.readings.length) return `${t.id} [${t.open ? "open" : "closed"}] ${t.question} (${t.factor} "${t.value}")`;
  const p = testProgress(m, t);
  return `${t.id} [${t.open ? "open" : "closed"}] ${t.question} (${t.factor} "${t.value}", by ${METRIC_NAMES[t.metric]}: ${p.with} with and ${p.without} without have 7-day results, ${p.need} of each are needed)`;
}

export function videoLine(m: Memory, v: VideoCard): string {
  const ages = AGES.filter((a) => valueAt(m, v.id, a, "views") !== undefined).map((a) => `${a.name} ${num(valueAt(m, v.id, a, "views") ?? 0)} views`);
  const when = v.publishedAt ? (Date.parse(v.publishedAt) > Date.now() ? `goes out ${date(v.publishedAt)}` : `out ${date(v.publishedAt)}`) : "not public";
  return `${v.id} "${v.title}" · ${when}${ages.length ? ` · ${ages.join(", ")}` : ""}`;
}

/** Between notes of the model's own making and the user's, the user's word always comes first. */
function notesText(m: Memory): string {
  return m.notes.length ? `What the user said (it goes before any lesson):\n${m.notes.slice(-30).map((n) => `- ${noteLine(n)}`).join("\n")}` : "The user hasn't corrected anything yet.";
}

const LEVEL_NAMES: Record<Lesson["level"], string> = {
  strong: "STRONG (tested on purpose, and it held)",
  likely: "LIKELY",
  hint: "HINT (may well be chance: worth a test, not a rule)",
};

function lessonLine(l: Lesson): string {
  const sure = l.p === null ? "" : ` Chance alone would do this ${l.p < 0.01 ? "less than 1" : Math.round(l.p * 100)}% of the time, counting everything that was compared.`;
  const tied = l.tiedTo.length ? ` Can't be told apart from: ${l.tiedTo.join(", ")}.` : "";
  return `- ${LEVEL_NAMES[l.level]} ${l.text}${sure}${tied} (${l.with.length + l.without.length} videos, key ${l.key})`;
}

export function lessonsText(m: Memory, found: Findings = findLessons(m)): string {
  if (!m.readings.length) return "";
  if (found.judged < RULES.videosForLessons && !found.lessons.length) {
    return `Lessons: ${NOT_KNOWN.toLowerCase()}. ${found.judged} video(s) have 7-day results and no lesson is drawn from fewer than ${RULES.videosForLessons}. Don't give any.`;
  }
  if (!found.lessons.length) return `Lessons: ${NOT_KNOWN.toLowerCase()}. ${found.compared} comparisons over ${found.judged} videos, and nothing stands out from chance.`;
  return [`Lessons, from ${found.judged} videos and ${found.compared} comparisons. They say what went together, not what caused it:`, ...found.lessons.map(lessonLine)].join("\n");
}

export function traceText(trace: LessonTrace[]): string {
  const level = (t: LessonTrace) => (t.level === "gone" ? "no longer holds" : t.level);
  return trace
    .slice(-20)
    .map((t) => `- ${date(t.at)} now ${level(t)}: ${t.text}`)
    .join("\n");
}

/** Stories that can't be proposed again, shortest way. */
function usedText(m: Memory): string {
  const made = m.videos.map((v) => `${v.subject || v.title}`);
  const ideas = m.ideas.filter((i) => i.state !== "made").map((i) => `${i.subject} (${i.state}${i.state === "rejected" && i.why ? `: ${i.why}` : ""})`);
  return made.length + ideas.length ? `Stories already made, proposed or rejected:\n${[...made, ...ideas].map((s) => `- ${s}`).join("\n")}` : "No story made or proposed yet.";
}

/** Whether the narrator can be judged at all: it takes videos with them and without. */
export function narratorText(m: Memory): string {
  const known = m.videos.filter((v) => v.cast);
  if (!known.some((v) => v.cast?.some((p) => p.narrator))) return "";
  const seen = known.filter((v) => factorOf(v, "narrator") === "on screen").length;
  const without = known.length - seen;
  const count = `The narrator is seen in ${seen} video(s) and not in ${without}`;
  if (!m.readings.length) return `${count}. Whether that helps isn't known yet: it can't be compared with YouTube's numbers.`;
  const need = RULES.likely.each;
  const short = seen < need || without < need ? `: whether being seen helps can't be known until ${need} of each have 7-day results` : "";
  return `${count}${short}.`;
}

/** The split of the next three when there are only YouTube's numbers: by how many videos, no more. */
function plainMix(videos: number): ReturnType<typeof nextMix> {
  if (videos < RULES.videosForLessons) return { safe: 0, explore: 3, why: `only ${videos} video(s) are old enough to compare, of ${RULES.videosForLessons}: make them different from each other` };
  return { safe: 2, explore: 1, why: "two like what the lists show, one that tries something new" };
}

export const decisionLine = (d: Decision) => `${d.id} ${date(d.at)} ${d.what}${d.why ? ` · ${d.why}` : ""}`;

function decisionsText(list: Decision[]): string {
  const last = [...list].sort((a, b) => a.at - b.at).slice(-5);
  return last.length ? `Decided before, to try next:\n${last.map((d) => `- ${decisionLine(d)}`).join("\n")}` : "";
}

function planText(m: Memory, found: Findings, seen: Seen): string {
  const mix = m.readings.length ? nextMix(m, found) : plainMix(seen.compared);
  const open = m.tests.filter((t) => t.open);
  const tests = open.length
    ? `Being tested (change only this in the videos of the test, and keep the rest as usual):\n${open.map((t) => `- ${testLine(m, t)}`).join("\n")}`
    : "Nothing is being tested. If one question is worth it, propose a single test to the user.";
  return [`Next three: ${mix.safe} like what works, ${mix.explore} to explore (${mix.why}).`, tests, plansText(m), narratorText(m)].filter(Boolean).join("\n");
}

const incomplete = (m: Memory) => m.videos.flatMap((v) => (missingIn(v).length ? [`- ${v.id} "${v.title}": ${missingIn(v).join(", ")}`] : []));

/** What YouTube's API said, apart from the rest. */
export interface Seen {
  /** Its numbers, or why there are none. */
  text: string;
  /** Videos with their first 7 days. */
  compared: number;
  decisions: Decision[];
}

export const nothingSeen = (): Seen => ({ text: "", compared: 0, decisions: [] });

const YOUTUBE_RULES =
  "How to use these numbers: say which ones you looked at and what you'd try because of them, in words. With few videos in a group, say it isn't known yet. Only compare the numbers shown: no scores, percentages of confidence, forecasts or guesses about the audience, and don't put them together with the script, the hook or any other label of ours; YouTube's policies don't allow it. Don't copy them into notes, ideas or decisions. Never ask the user for numbers, files or screenshots.";

const seenText = (s: Seen) => (s.text ? `--- Apart: YouTube's API ---\n${s.text}\n${YOUTUBE_RULES}` : "");

/** What to read before proposing ideas or writing a script. */
export function channelBrief(m: Memory, seen: Seen = nothingSeen()): string {
  const found = findLessons(m);
  const missing = incomplete(m);
  return [
    `Channel memory: ${m.videos.length} video(s).`,
    lessonsText(m, found),
    notesText(m),
    planText(m, found, seen),
    decisionsText([...m.decisions, ...seen.decisions]),
    usedText(m),
    missing.length ? `Cards to complete with channel_save, from what you know:\n${missing.join("\n")}` : "",
    seenText(seen),
    "What is learned changes style only. It never loosens the two sources per fact, the rights, or that each short has its own research, angle and scenes. Tell the user in one sentence which note, lesson or numbers of YouTube you are going by, or that nothing is known yet.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function verdictText(v: Verdict): string {
  const unit = v.metric === "views" ? "" : "%";
  const value = `${num(v.value)}${unit}`;
  if (v.says === "unknown") return `${METRIC_NAMES[v.metric]} ${value}: ${NOT_KNOWN.toLowerCase()} whether that is good (${v.others} other video(s) at that age, ${RULES.othersForVerdict} needed)`;
  const exception = v.exception ? ". An exception: one video alone doesn't show why, and it doesn't raise the bar for the rest" : "";
  return `${METRIC_NAMES[v.metric]} ${value}: ${v.says === "normal" ? "normal for the channel" : `${v.says} the channel's median`} (${num(v.median ?? 0)}${unit}, ${v.others} others)${exception}`;
}

const verdictsOf = (m: Memory, v: VideoCard) =>
  AGES.flatMap((age) => {
    const all = LESSON_METRICS.flatMap((metric) => verdict(m, v.id, age, metric) ?? []);
    return all.length ? [`- ${age.name}: ${all.map(verdictText).join("; ")}`] : [];
  });

function dropsText(m: Memory, v: VideoCard): string {
  const curve = curveOf(m, v.id);
  if (!curve) return "";
  const hook = percentAt(curve, 3);
  const lost = drops(v.script, curve).slice(0, 3);
  const lines = lost.map((d) => `  - ${d.line.start.toFixed(1)} s${d.line.part ? ` (${d.line.part})` : ""}: "${d.line.text}" ${num(d.from)}% → ${num(d.to)}%`);
  const head = hook === null ? "" : `${num(hook)}% still there at 3 s. `;
  if (!v.script.length) return `${head}The script isn't saved, so it isn't known which line people left at.`;
  return lines.length ? `${head}People left most while these were said (what was on screen may be the reason, not the words):\n${lines.join("\n")}` : `${head}No line loses clearly more people than the rest.`;
}

const readingText = (r: Reading) => {
  const { id, video: _video, hours, curve, at: _at, ...numbers } = r;
  return `- ${id}, at ${num(hours)} h: ${Object.entries(numbers).map(([k, n]) => `${k} ${num(n as number)}`).join(", ")}${curve ? `${Object.keys(numbers).length ? ", " : ""}curve of ${curve.length} points` : ""}`;
};

/** Everything about one video. */
export function cardText(m: Memory, v: VideoCard): string {
  const pace = paceOf(v);
  const shown = narratorSeconds(v);
  const facts = {
    idea: v.idea,
    subject: v.subject,
    topic: v.topic,
    hook: v.hook,
    structure: v.structure,
    voice: v.voice,
    language: v.language,
    seconds: v.durationSecs ? num(v.durationSecs) : "",
    "words/s": pace ? num(pace) : "",
    cast: v.cast?.map((p) => `${p.name}${p.look ? `@${p.look}` : ""}${p.seconds === null ? "" : ` ${num(p.seconds)} s`}${p.narrator ? " (narrator)" : ""}`).join(", ") ?? "",
    "narrator on screen": shown === null ? "" : `${num(shown)} s`,
    places: v.places?.join(", ") ?? "",
    "public at": v.publishedAt ?? "",
    youtube: v.videoId ?? "",
    package: v.packageId ?? "",
    notes: v.notes,
  };
  const readings = m.readings.filter((r) => r.video === v.id).sort((a, b) => a.hours - b.hours);
  const verdicts = verdictsOf(m, v);
  const missing = missingIn(v);
  return [
    `${v.id} "${v.title}"\n${Object.entries(facts).filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`).join("\n")}`,
    v.script.length ? `Script:\n${v.script.map((l, i) => `${i + 1}. ${l.start.toFixed(2)}–${l.end.toFixed(2)}${l.part ? ` [${l.part}]` : ""} ${l.text}`).join("\n")}` : "",
    readings.length ? `Numbers given by the user:\n${readings.map(readingText).join("\n")}` : "",
    verdicts.length ? `Against the channel:\n${verdicts.join("\n")}` : "",
    dropsText(m, v),
    missing.length ? `Missing: ${missing.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const RECENT_MS = 30 * 86_400_000;

/** The state of the channel. */
export function channelReview(m: Memory, seen: Seen = nothingSeen(), now = Date.now()): string {
  const found = findLessons(m);
  const out = m.videos.filter((v) => v.publishedAt && Date.parse(v.publishedAt) <= now).sort((a, b) => Date.parse(a.publishedAt ?? "") - Date.parse(b.publishedAt ?? ""));
  const judged = m.videos.filter((v) => verdictsOf(m, v).length);
  const changed = m.trace.filter((t) => now - t.at < RECENT_MS);
  return [
    `Channel: ${m.videos.length} video(s) remembered, ${out.length} public.`,
    out.length || judged.length ? "" : `${NOT_KNOWN}: nothing is public, so there is nothing to review. Don't guess how it will go.`,
    judged.length
      ? `Each video against the channel's own median at the same age (numbers the user gave; medians and verdicts by Nyxs, not by YouTube):\n${judged.map((v) => [`"${v.title}" (${v.id})`, ...verdictsOf(m, v), dropsText(m, v)].filter(Boolean).join("\n")).join("\n\n")}`
      : "",
    lessonsText(m, found),
    changed.length ? `Lessons that changed in 30 days:\n${traceText(changed)}` : "",
    notesText(m),
    planText(m, found, seen),
    decisionsText([...m.decisions, ...seen.decisions]),
    seenText(seen),
    "Say what is known and how sure it is, in these words. Going together isn't being the cause, and a normal result isn't a failure.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
