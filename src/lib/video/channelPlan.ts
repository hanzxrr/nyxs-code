import type { Factor, Memory, Test, VideoCard } from "./channelMemory";
import { factorOf, sameStory } from "./channelStats";

// A test laid out beforehand: which of its two values each of the next videos has, in turns. Each
// story takes the next free place when it's chosen, so nobody picks the value after seeing the story.
// Only the channel's own labels are read here, never YouTube's numbers.

export interface PlanSlot {
  value: string;
  /** The story that took it. */
  idea: string | null;
  video: string | null;
  title: string;
}

export interface TestPlan {
  values: [string, string];
  slots: PlanSlot[];
}

type PlannedTest = Test & { plan: TestPlan };

export const alternating = (values: [string, string], count: number): TestPlan => ({
  values,
  slots: Array.from({ length: count }, (_, i) => ({ value: values[i % 2], idea: null, video: null, title: "" })),
});

const isFree = (s: PlanSlot) => s.idea === null && s.video === null;

const openPlans = (m: Memory) => m.tests.filter((t): t is PlannedTest => t.open && !!t.plan);

const cardOf = (m: Memory, s: PlanSlot | undefined) => (s?.video ? m.videos.find((v) => v.id === s.video) : undefined);

/** Takes the next place of each open plan for a story. One that has its place keeps it. */
export function claimForIdea(m: Memory, idea: { id: string; title: string }): string {
  return openPlans(m)
    .flatMap((t) => {
      let i = t.plan.slots.findIndex((s) => s.idea === idea.id);
      if (i < 0) i = t.plan.slots.findIndex(isFree);
      const slot = t.plan.slots[i];
      if (!slot) return [];
      slot.idea = idea.id;
      slot.title = idea.title;
      return [`It's number ${i + 1} of ${t.plan.slots.length} in the test "${t.question}": ${t.factor} "${slot.value}".`];
    })
    .join(" ");
}

/** Gives back the place of a story that won't be made. */
export function releaseIdea(m: Memory, idea: string): void {
  for (const t of m.tests) for (const s of t.plan?.slots ?? []) if (s.idea === idea && !s.video) Object.assign(s, { idea: null, title: "" });
}

/** A video nobody saved as an idea: it takes the first place free with the value it turned out to have. */
export function claimForVideo(m: Memory, card: VideoCard): void {
  for (const t of openPlans(m)) {
    if (card.createdAt < t.at || t.plan.slots.some((s) => s.video === card.id)) continue;
    const slot = t.plan.slots.find((s) => isFree(s) && s.value === factorOf(card, t.factor));
    if (slot) Object.assign(slot, { video: card.id, title: card.title });
  }
}

/** Joins each place with the video its story became, and clears what was deleted. */
export function settlePlans(m: Memory): void {
  for (const t of m.tests) {
    for (const s of t.plan?.slots ?? []) {
      if (s.video && !cardOf(m, s)) s.video = null;
      const idea = m.ideas.find((i) => i.id === s.idea);
      if (s.idea && !idea) s.idea = null;
      if (isFree(s)) s.title = "";
      if (!idea || s.video) continue;
      const taken = new Set(t.plan?.slots.map((x) => x.video));
      const card = m.videos.find((v) => !taken.has(v.id) && v.createdAt >= t.at && (sameStory(idea, v) || sameStory(idea, { title: v.idea, subject: v.subject })));
      if (card) Object.assign(s, { video: card.id, title: card.title });
    }
  }
}

/** What may not go along with the tested value, or it couldn't be told which one counted. */
const KEPT_EVEN: Factor[] = ["hook", "topic", "structure", "voice", "length", "hour", "weekday"];
/** What can be decided beforehand to be like the other video of the pair. */
const PAIRED: Factor[] = ["hook", "length", "hour"];
const UNEVEN = 2;

function unevenText(m: Memory, t: PlannedTest): string {
  const [a, b] = t.plan.values.map((value) => t.plan.slots.filter((s) => s.value === value).flatMap((s) => cardOf(m, s) ?? []));
  const out = KEPT_EVEN.filter((f) => f !== t.factor).flatMap((f) => {
    const count = (cards: VideoCard[], v: string) => cards.filter((c) => factorOf(c, f) === v).length;
    return [...new Set([...a, ...b].map((c) => factorOf(c, f)).filter(Boolean))]
      .filter((v) => Math.abs(count(a, v) - count(b, v)) >= UNEVEN)
      .map((v) => `${f} "${v}" (${count(a, v)} with "${t.plan.values[0]}", ${count(b, v)} with "${t.plan.values[1]}")`);
  });
  return out.length ? `Uneven so far, so make it up in the next ones: ${out.join("; ")}.` : "";
}

function wrongText(m: Memory, t: PlannedTest): string {
  const wrong = t.plan.slots.flatMap((s) => {
    const card = cardOf(m, s);
    const value = card ? factorOf(card, t.factor) : "";
    return card && value && value !== s.value ? [`"${card.title}" was to be "${s.value}" and is "${value}"`] : [];
  });
  return wrong.length ? `Not as planned: ${wrong.join("; ")}. Tell the user: fix the video, or leave it out of the test.` : "";
}

function nextText(m: Memory, t: PlannedTest): string {
  const i = t.plan.slots.findIndex(isFree);
  if (i < 0) return `All ${t.plan.slots.length} places are taken.`;
  const pair = cardOf(m, t.plan.slots[i ^ 1]);
  const like = pair ? PAIRED.flatMap((f) => (factorOf(pair, f) ? [`${f} "${factorOf(pair, f)}"`] : [])) : [];
  const matched = pair && like.length ? ` It pairs with "${pair.title}": keep ${like.join(", ")} the same, with another story.` : "";
  return `NEXT SHORT: number ${i + 1} of ${t.plan.slots.length}, ${t.factor} "${t.plan.slots[i].value}". Say it to the user when proposing it, and make it so.${matched}`;
}

/** The plans under way: what comes next, and what is off. */
export function plansText(m: Memory): string {
  return openPlans(m)
    .map((t) => {
      const taken = t.plan.slots.flatMap((s, i) => (isFree(s) ? [] : [`${i + 1} "${s.value}": ${s.title}`]));
      return [`Decided beforehand: ${t.question} (${t.factor}, in turns).`, nextText(m, t), taken.length ? `Taken: ${taken.join("; ")}.` : "", unevenText(m, t), wrongText(m, t)].filter(Boolean).join("\n");
    })
    .join("\n");
}
