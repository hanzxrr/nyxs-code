import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));

import { emptyMemory, newCard, type Memory, type ScriptLine, type VideoCard } from "@/lib/video/channelMemory";
import { channelBrief, channelReview, lessonsText, nothingSeen } from "@/lib/video/channelReview";
import { AGES, drops, findLessons, holm, linesOnCurve, median, narratorSeconds, nextMix, rankP, RULES, sameStory, superiority, testProgress, verdict } from "@/lib/video/channelStats";

const [, , DAYS_7, DAYS_28] = AGES;
const START = Date.parse("2027-01-04T18:00:00Z");
const DAY = 86_400_000;

/** A repeatable random. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Views as wild as Shorts': most around the middle, a few enormous. */
const wild = (r: () => number, middle = 5000, spread = 1.5) => Math.round(middle * Math.exp(spread * Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r())));

function add(m: Memory, i: number, card: Partial<VideoCard>, views?: number, more: Record<string, number> = {}): VideoCard {
  const v = { ...newCard(), id: `v${i}`, title: `Video ${i}`, createdAt: START + i * DAY, publishedAt: new Date(START + i * DAY).toISOString(), publishHour: 18, ...card };
  m.videos.push(v);
  if (views !== undefined) m.readings.push({ id: `r${i}`, video: v.id, hours: DAYS_7.hours, views, at: START, ...more });
  return v;
}

const channel = (views: number[], card: (i: number) => Partial<VideoCard> = () => ({})) => {
  const m = emptyMemory();
  views.forEach((v, i) => add(m, i, card(i), v));
  return m;
};

describe("comparing a video with its channel", () => {
  it("says nothing with 0 or 1 videos", () => {
    const none = emptyMemory();
    expect(findLessons(none)).toEqual({ lessons: [], judged: 0, compared: 0 });
    expect(channelReview(none)).toMatch(/Not known yet: nothing is public/);
    const one = channel([2_000_000]);
    expect(verdict(one, "v0", DAYS_7, "views")).toMatchObject({ says: "unknown", others: 0, median: null });
    expect(channelReview(one, nothingSeen(), START + 40 * DAY)).toMatch(/not known yet whether that is good \(0 other/);
    expect(lessonsText(one)).toMatch(/no lesson is drawn from fewer than 8\. Don't give any/);
  });

  it("calls a video good or bad from 5 on, and still gives no lesson", () => {
    const m = channel([1000, 1200, 900, 1100, 4000], (i) => ({ hook: i === 4 ? "number" : "paradox" }));
    expect(verdict(m, "v4", DAYS_7, "views")).toMatchObject({ says: "above", median: 1050, others: 4, exception: false });
    expect(verdict(m, "v1", DAYS_7, "views")?.says).toBe("normal");
    expect(findLessons(m).lessons).toEqual([]);
    expect(nextMix(m)).toMatchObject({ safe: 0, explore: 3 });
    // Four videos have only three others each.
    expect(verdict(channel([1, 2, 3, 100]), "v3", DAYS_7, "views")?.says).toBe("unknown");
  });

  it("doesn't let a viral video raise the bar or make a lesson", () => {
    const usual = [1000, 1200, 900, 1100, 1050, 980, 1010, 1300, 870, 1150];
    const m = channel([...usual, 5_000_000], (i) => ({ hook: i === 10 || i < 2 ? "number" : "paradox" }));
    expect(verdict(m, "v10", DAYS_7, "views")).toMatchObject({ says: "above", exception: true });
    expect(verdict(m, "v3", DAYS_7, "views")?.says).toBe("normal");
    expect(findLessons(m).lessons.filter((l) => l.level !== "hint")).toEqual([]);
    expect(channelReview(m, nothingSeen(), START + 60 * DAY)).toMatch(/An exception: one video alone doesn't show why/);
  });

  it("only compares numbers taken at the same age", () => {
    const m = channel([1000, 1100, 1200, 900, 1000]);
    m.readings[4].hours = 400;
    expect(verdict(m, "v4", DAYS_7, "views")).toBeNull();
    expect(verdict(m, "v0", DAYS_7, "views")?.says).toBe("unknown");
    m.readings[4].hours = DAYS_7.hours + DAYS_7.within;
    expect(verdict(m, "v0", DAYS_7, "views")?.others).toBe(4);
  });

  it("works with what is missing", () => {
    const m = channel([1000, 1100, 1200, 900, 1000, 950, 1020, 1080]);
    m.readings[0].views = undefined;
    m.readings[1].stayedPercent = 70;
    add(m, 20, { publishedAt: null, publishHour: null });
    expect(findLessons(m).judged).toBe(7);
    expect(verdict(m, "v1", DAYS_7, "stayedPercent")).toMatchObject({ says: "unknown", others: 0 });
    expect(verdict(m, "v20", DAYS_7, "views")).toBeNull();
    expect(channelBrief(m)).toMatch(/Cards to complete/);
  });

  it("treats percentages by points, and equal views as normal", () => {
    const m = channel([100, 100, 100, 100, 100]);
    m.readings.forEach((r, i) => (r.avgPercent = [80, 82, 81, 79, 90][i]));
    expect(verdict(m, "v4", DAYS_7, "avgPercent")?.says).toBe("above");
    expect(verdict(m, "v0", DAYS_7, "avgPercent")?.says).toBe("normal");
    expect(verdict(m, "v4", DAYS_7, "views")?.says).toBe("normal");
    expect(verdict(channel([0, 0, 0, 0, 0]), "v4", DAYS_7, "views")).toMatchObject({ says: "normal", exception: false });
  });
});

describe("the statistics", () => {
  it("has the known exact values", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(superiority([2, 3], [1, 2])).toBe(0.875);
    // Every value over every other: 2 of the C(10,5) = 252 ways, and 2 of C(6,3) = 20.
    expect(rankP([6, 7, 8, 9, 10], [1, 2, 3, 4, 5])).toBeCloseTo(2 / 252, 10);
    expect(rankP([4, 5, 6], [1, 2, 3])).toBeCloseTo(0.1, 10);
    expect(rankP([1, 1, 1], [1, 1, 1])).toBe(1);
    expect(holm([0.01, 0.04, 0.03])).toEqual([0.03, 0.06, 0.06]);
  });

  it("is nearly the same just over the exact size", () => {
    const r = seeded(3);
    const a = Array.from({ length: 20 }, () => r() + 0.25);
    const b = Array.from({ length: 20 }, () => r());
    const c = Array.from({ length: 21 }, () => r());
    expect(rankP(a, b)).toBeGreaterThan(0);
    expect(Math.abs(rankP(a, [...b, 0.5]) - rankP(a, b))).toBeLessThan(0.02);
    expect(rankP(a, c)).toBeLessThan(1);
  });
});

describe("lessons", () => {
  const HOOKS = ["paradox", "number", "question"];
  const TOPICS = ["photo hoax", "con artist", "machine"];
  const random = (r: () => number): Partial<VideoCard> => ({
    hook: HOOKS[Math.floor(r() * 3)],
    topic: TOPICS[Math.floor(r() * 3)],
    voice: r() < 0.5 ? "a" : "b",
    durationSecs: 42 + r() * 28,
    publishHour: r() < 0.5 ? 18 : 10,
    cast: r() < 0.5 ? [] : [{ name: "hugo", seconds: 1 + 14 * r(), narrator: true }],
  });

  it("finds almost nothing when nothing is there: 30 videos, looking after each one", () => {
    let atTheEnd = 0;
    let ever = 0;
    let tested = 0;
    const channels = Number(process.env.NULL_CHANNELS ?? 60);
    const every = process.env.NULL_CHANNELS ? 1 : 3;
    for (let seed = 0; seed < channels; seed++) {
      const r = seeded(seed + 7000);
      const m = emptyMemory();
      m.tests.push({ id: "t", factor: "hook", value: "paradox", metric: "views", question: "?", open: true, at: START - DAY });
      let now = false;
      let seen = false;
      for (let i = 0; i < 30; i++) {
        add(m, i, random(r), wild(r), { avgPercent: 70 + 20 * r(), stayedPercent: 60 + 20 * r() });
        if (i < 7 || (i + 1) % every) continue;
        const found = findLessons(m).lessons;
        expect(found.filter((l) => l.level === "hint").length).toBeLessThanOrEqual(RULES.maxHints);
        now = found.some((l) => l.level !== "hint");
        seen ||= now;
      }
      if (findLessons(m).lessons.some((l) => l.level === "strong")) tested++;
      if (now) atTheEnd++;
      if (seen) ever++;
    }
    if (process.env.NULL_CHANNELS) console.log({ atTheEnd, ever, tested, channels });
    // Measured over 300 channels looked at after each video (NULL_CHANNELS=300).
    expect(atTheEnd / channels).toBeLessThanOrEqual(0.04);
    expect(ever / channels).toBeLessThanOrEqual(0.08);
    expect(tested / channels).toBeLessThanOrEqual(0.02);
  }, 200_000);

  it("finds a big real difference in 30 videos, and says how sure", () => {
    let found = 0;
    for (let seed = 0; seed < 40; seed++) {
      const r = seeded(seed + 500);
      const m = emptyMemory();
      for (let i = 0; i < 30; i++) {
        const card = { ...random(r), hook: i % 2 ? "paradox" : "question" };
        add(m, i, card, wild(r, card.hook === "paradox" ? 40_000 : 2000, 0.8));
      }
      const lesson = findLessons(m).lessons.find((l) => l.key.startsWith("hook|") && l.key.endsWith("|views"));
      if (lesson?.level === "likely") found++;
      expect(lesson?.level).not.toBe("strong");
    }
    expect(found).toBeGreaterThanOrEqual(36);
  });

  it("is strong only for what was tested beforehand, and counts only videos made after", () => {
    const build = (at: number) => {
      const m = emptyMemory();
      m.tests.push({ id: "t", factor: "hook", value: "Paradox", metric: "views", question: "?", open: true, at });
      for (let i = 0; i < 20; i++) add(m, i, { hook: i % 2 ? "paradox" : "question" }, (i % 2 ? 10_000 : 1000) + i);
      return m;
    };
    expect(findLessons(build(START - DAY)).lessons[0]).toMatchObject({ key: "hook|paradox|views", level: "strong", tested: true });
    const late = build(START + 18 * DAY);
    expect(testProgress(late, late.tests[0])).toEqual({ with: 1, without: 1, need: 5 });
    expect(findLessons(late).lessons[0]).toMatchObject({ level: "likely", tested: false });
  });

  it("judges the narrator with the same thresholds, and only when there are videos without", () => {
    const hugo = (seconds: number | null) => [{ name: "hugo", seconds, narrator: true }];
    const views = (i: number) => (i % 2 ? 9000 : 1000) + i;
    const build = (n: number, cast: (i: number) => VideoCard["cast"]) => channel(Array.from({ length: n }, (_, i) => views(i)), (i) => ({ durationSecs: 60, cast: cast(i) }));
    const about = (m: Memory) => findLessons(m).lessons.find((l) => l.key.startsWith("narrator|"));

    expect(about(build(16, (i) => (i % 2 ? hugo(4) : [])))).toMatchObject({ level: "likely", with: expect.any(Array) });
    // Seven is too few for any lesson; in all the videos, or unknown, there is nothing to compare.
    expect(about(build(7, (i) => (i % 2 ? hugo(4) : [])))).toBeUndefined();
    expect(about(build(16, () => hugo(4)))).toBeUndefined();
    expect(about(build(16, (i) => (i % 2 ? hugo(4) : null)))).toBeUndefined();
    // A voice with no picture is the same as not being seen.
    expect(about(build(16, (i) => (i % 2 ? hugo(null) : hugo(0))))?.level).toBe("likely");
    const test = build(20, (i) => (i % 2 ? hugo(4) : []));
    test.tests.push({ id: "t", factor: "narrator", value: "on screen", metric: "views", question: "Does Hugo help?", open: true, at: START - DAY });
    expect(about(test)).toMatchObject({ level: "strong", tested: true });
  });

  it("compares how long the narrator is seen only among the videos with them", () => {
    const m = channel(Array.from({ length: 16 }, (_, i) => (i % 2 ? 9000 : 1000) + i), (i) => ({ durationSecs: 60, cast: [{ name: "hugo", seconds: i % 2 ? 2 : 20, narrator: true }] }));
    expect(findLessons(m).lessons[0].key).toMatch(/^narratorTime\|(under 5%|over 15%) of the video\|views/);
    expect(narratorSeconds(m.videos[0])).toBe(20);
    expect(narratorSeconds({ ...m.videos[0], cast: null })).toBeNull();
    expect(narratorSeconds({ ...m.videos[0], cast: [] })).toBe(0);
  });

  it("drops a lesson when new results deny it", () => {
    const m = channel(
      Array.from({ length: 16 }, (_, i) => (i % 2 ? 9000 : 1000) + i),
      (i) => ({ hook: i % 2 ? "paradox" : "question" }),
    );
    expect(findLessons(m).lessons[0]?.level).toBe("likely");
    for (let i = 16; i < 28; i++) add(m, i, { hook: i % 2 ? "paradox" : "question" }, (i % 2 ? 700 : 12_000) + i);
    expect(findLessons(m).lessons.filter((l) => l.level !== "hint")).toEqual([]);
  });

  it("doesn't trust what the 28 days deny", () => {
    const m = channel(
      Array.from({ length: 16 }, (_, i) => (i % 2 ? 9000 : 1000) + i),
      (i) => ({ hook: i % 2 ? "paradox" : "question" }),
    );
    m.videos.forEach((v, i) => m.readings.push({ id: `l${i}`, video: v.id, hours: DAYS_28.hours, views: i % 2 ? 10_000 : 50_000 + i, at: START }));
    expect(findLessons(m).lessons.filter((l) => l.level !== "hint" && l.key.endsWith("views"))).toEqual([]);
  });

  it("says when two things can't be told apart, and doesn't go past a hint", () => {
    const views = Array.from({ length: 16 }, (_, i) => (i % 2 ? 9000 : 1000) + i);
    const both = channel(views, (i) => ({ hook: i % 2 ? "paradox" : "question", voice: i % 2 ? "a" : "b" }));
    const lesson = findLessons(both).lessons[0];
    expect(lesson).toMatchObject({ level: "hint" });
    expect(lesson.tiedTo.join()).toMatch(/voice|hook/);
    const inTime = channel(views.map((_, i) => (i > 7 ? 9000 : 1000) + i), (i) => ({ hook: i > 7 ? "paradox" : "question" }));
    const first = findLessons(inTime).lessons.find((l) => l.key.startsWith("hook|"));
    expect(first?.level).toBe("hint");
    expect(first?.tiedTo.join()).toMatch(/newest|oldest/);
  });

  it("sees the tie whichever side is all alike", () => {
    // The paradoxes use two voices and the questions always a third one.
    const m = channel(
      Array.from({ length: 16 }, (_, i) => (i % 2 ? 9000 : 1000) + i),
      (i) => ({ hook: i % 2 ? "paradox" : "question", voice: i % 2 ? (i % 4 === 1 ? "a" : "b") : "c" }),
    );
    const hook = findLessons(m).lessons.find((l) => l.key.startsWith("hook|"));
    expect(hook).toMatchObject({ level: "hint", tiedTo: ['voice "c"'] });
  });

  it("leaves out the ones the user said not to use", () => {
    const m = channel(
      Array.from({ length: 16 }, (_, i) => (i % 2 ? 9000 : 1000) + i),
      (i) => ({ hook: i % 2 ? "paradox" : "question" }),
    );
    const key = findLessons(m).lessons[0].key;
    m.ignored.push({ key, why: "" });
    expect(findLessons(m).lessons.map((l) => l.key)).not.toContain(key);
  });

  it("always leaves something to explore", () => {
    const m = channel(
      Array.from({ length: 16 }, (_, i) => (i % 2 ? 9000 : 1000) + i),
      (i) => ({ hook: i % 2 ? "paradox" : "question" }),
    );
    expect(nextMix(m)).toMatchObject({ safe: 2, explore: 1 });
    const flat = channel(Array.from({ length: 10 }, (_, i) => 1000 + i));
    expect(nextMix(flat)).toMatchObject({ safe: 1, explore: 2 });
  });

  it("says it goes together, never that it causes", () => {
    const m = channel(
      Array.from({ length: 16 }, (_, i) => (i % 2 ? 9000 : 1000) + i),
      (i) => ({ hook: i % 2 ? "paradox" : "question" }),
    );
    const said = lessonsText(m);
    expect(said).toMatch(/not what caused it/);
    expect(said).not.toMatch(/because|thanks to/);
    expect(said).toMatch(/less than 1% of the time/);
  });
});

describe("where people leave", () => {
  const script: ScriptLine[] = ["hook", "place", "doubt", "step", "blow", "reveal"].map((part, i) => ({ start: i * 10, end: i * 10 + 10, text: `Line ${i}.`, part }));
  /** A curve with a point every 2 s that loses 1 point each, and 12 more inside one line. */
  const curve = (hole: number) => {
    const out: { at: number; percent: number }[] = [];
    let percent = 100;
    for (let at = 0; at <= 60; at += 2) {
      out.push({ at, percent });
      percent -= at >= hole * 10 && at < hole * 10 + 4 ? 7 : 1;
    }
    return out;
  };

  it("joins the curve with the line said at that moment", () => {
    const lines = linesOnCurve(script, curve(2));
    expect(lines).toHaveLength(6);
    expect(lines[0]).toMatchObject({ from: 100, to: 95, lost: 5 });
    expect(drops(script, curve(2)).map((d) => d.line.part)).toEqual(["doubt"]);
  });

  it("finds no line when people leave evenly, and says nothing of a coarse or short curve", () => {
    expect(drops(script, curve(99))).toEqual([]);
    expect(drops(script, [{ at: 0, percent: 100 }, { at: 60, percent: 40 }])).toEqual([]);
    expect(linesOnCurve(script, curve(2).filter((p) => p.at <= 20))).toHaveLength(2);
    expect(linesOnCurve(script, [])).toEqual([]);
  });

  const withCurves = (holes: number[], views = 500) => {
    const m = emptyMemory();
    holes.forEach((hole, i) => {
      add(m, i, { script, durationSecs: 60 });
      m.readings.push({ id: `c${i}`, video: `v${i}`, hours: 200, views, curve: curve(hole), at: START });
    });
    return m;
  };

  it("needs 5 videos and the same part in most of them", () => {
    expect(findLessons(withCurves([2, 2, 2, 2])).lessons).toEqual([]);
    expect(findLessons(withCurves([2, 2, 2, 4, 1])).lessons).toMatchObject([{ key: "part|doubt|lost", level: "hint" }]);
    expect(findLessons(withCurves([2, 2, 1, 4, 3])).lessons).toEqual([]);
    expect(findLessons(withCurves([2, 2, 2, 2, 2, 2, 2, 2, 1, 3])).lessons).toMatchObject([{ level: "likely" }]);
  });

  it("doesn't read a curve few people made, or a script without its parts", () => {
    expect(findLessons(withCurves([2, 2, 2, 2, 2], 40)).lessons).toEqual([]);
    const m = withCurves([2, 2, 2, 2, 2]);
    m.videos.forEach((v) => (v.script = v.script.map((l, i) => (i ? { ...l, part: undefined } : l))));
    expect(findLessons(m).lessons).toEqual([]);
  });
});

describe("repeated stories", () => {
  const idea = (title: string, subject: string) => ({ title, subject });
  it("sees the same story under another title", () => {
    expect(sameStory(idea("The Kids Who Fooled Sherlock's Creator", "Cottingley fairies"), idea("Two girls, five photos", "The Cottingley Fairies, 1917"))).toBe(true);
    expect(sameStory(idea("The shoemaker captain", "Wilhelm Voigt, Köpenick"), idea("Captain of Kopenick", "Koepenick / Voigt Wilhelm Kopenick"))).toBe(true);
    expect(sameStory(idea("The chess robot", "Mechanical Turk"), idea("The Fake Giant", "Cardiff Giant"))).toBe(false);
    expect(sameStory(idea("The man who sold a country", "Gregor MacGregor"), idea("The man who sold the tower", "Victor Lustig"))).toBe(false);
    expect(sameStory(idea("", ""), idea("", ""))).toBe(false);
  });
});
