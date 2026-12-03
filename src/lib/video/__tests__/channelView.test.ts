import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));

import { emptyMemory, newCard, type VideoCard } from "@/lib/video/channelMemory";
import { channelBrief, channelReview } from "@/lib/video/channelReview";
import { findLessons } from "@/lib/video/channelStats";
import { curveBeside, curveText, groupsText, withYouTubeResults, youtubeText } from "@/lib/video/channelView";
import { secondsOf, type YouTubeData, type YouTubeVideo } from "@/lib/video/channelYouTube";

const title = (id: string) => `T${id}`;

function video(i: number, views: number, durationSecs: number | undefined, more: Partial<YouTubeVideo> = {}): YouTubeVideo {
  return {
    card: String(i),
    // Wednesdays at noon here, so day and hour are one group each.
    publishedAt: new Date(2027, 0, 6, 12).toISOString(),
    privacy: "public",
    durationSecs,
    now: { views },
    windows: { 7: { views, engagedViews: views, averageViewPercentage: 80, likes: i, subscribersGained: 1, readAt: 0 } },
    curve: [],
    ...more,
  };
}

const data = (videos: YouTubeVideo[]): YouTubeData => ({ channelId: "UC1", channelTitle: "C", readAt: 0, videos });
const short = (n: number, from = 0) => Array.from({ length: n }, (_, i) => video(from + i, 1000 * (i + 1), 40));
const long = (n: number, from = 100) => Array.from({ length: n }, (_, i) => video(from + i, 100 * (i + 1), 70));

describe("groups of videos", () => {
  it("compares only sums, averages and differences of YouTube's numbers, with how many there are", () => {
    const out = groupsText(data([...short(5), ...long(5)]), []);
    expect(out).toContain("- By length:");
    // 1000…5000: 15,000 and 3000. 100…500: 1,500 and 300. All ten: 1,650.
    expect(out).toContain("under 45 s: 5 videos, 15,000 views in total, average views 3,000, watched 80%, likes 2, subscribers +1 (1,350 over the average of all 10). Without its most viewed one, average views 2,500.");
    expect(out).toContain("65 s or more: 5 videos, 1,500 views in total, average views 300, watched 80%, likes 102, subscribers +1 (1,350 under the average of all 10). Without its most viewed one, average views 250.");
    expect(out).not.toContain("Few videos");
    expect(out).toContain("By day it went out: not known yet (Monday to Friday: 10; two groups of 3 are needed)");
  });

  it("says it isn't known with few: 0, 1, 2 and 4 in a group", () => {
    expect(groupsText(data([]), [])).toBe("");
    expect(groupsText(data(short(1)), [])).toContain("By length: not known yet (under 45 s: 1; two groups of 3 are needed)");
    expect(groupsText(data([...short(9), ...long(2)]), [])).toContain("By length: not known yet (under 45 s: 9, 65 s or more: 2");
    const four = groupsText(data([...short(4), ...long(5)]), []);
    expect(four).toMatch(/under 45 s: 4 videos.*Few videos: look, but not known yet \(5 are needed to decide by\)/);
  });

  it("shows what a viral video does to its group, and leaves out what is missing", () => {
    const out = groupsText(data([...short(4), video(9, 2_000_000, 40), ...long(5)]), []);
    expect(out).toMatch(/under 45 s: 5 videos, 2,010,000 views in total, average views 402,000.*Without its most viewed one, average views 2,500/);
    const holes = [...short(5), ...long(5)];
    holes[0].windows[7] = { readAt: 0 };
    holes[1].durationSecs = undefined;
    const missing = groupsText(data(holes), []);
    expect(missing).toMatch(/under 45 s: 4 videos.*average views –/);
  });

  it("uses no label of ours unless Google allows it", () => {
    const cards: VideoCard[] = [...short(5), ...long(5)].map((v, i) => ({ ...newCard(), id: v.card, hook: i % 2 ? "paradox" : "question", cast: i % 2 ? [] : [{ name: "hugo", seconds: 3, narrator: true }] }));
    const d = data([...short(5), ...long(5)]);
    expect(youtubeText(d, title, cards)).not.toMatch(/paradox|question|hugo|narrator|hook|topic/i);
    expect(groupsText(d, cards, { ownLabels: true, curveWithScript: false, lessons: false })).toMatch(/By hook:\n {2}- question: 5 videos/);
  });
});

describe("what stays off for YouTube's data", () => {
  const cards = (n: number) => Array.from({ length: n }, (_, i) => ({ ...newCard(), id: String(i), title: `V${i}`, hook: i % 2 ? "paradox" : "question", durationSecs: 60, script: [{ start: 0, end: 30, text: "One." }, { start: 30, end: 58, text: "Two." }] }));
  const thirty = () => data(Array.from({ length: 30 }, (_, i) => video(i, i % 2 ? 9000 + i : 100 + i, 58, { curve: Array.from({ length: 100 }, (_, k) => ({ at: (k + 1) / 100, ratio: 1 - k / 200 })) })));

  it("is the statistics: 30 videos with an enormous difference give no lesson, level or chance", () => {
    const m = { ...emptyMemory(), videos: cards(30) };
    const d = thirty();
    expect(withYouTubeResults(m, d)).toBe(m);
    const seen = { text: youtubeText(d, title, m.videos), compared: 30, decisions: [] };
    for (const out of [channelBrief(m, seen), channelReview(m, seen)]) {
      expect(out).toMatch(/Next three: 2 like what works, 1 to explore/);
      const ours = out.replace(/How to use these numbers:[^\n]*/g, "");
      expect(ours).not.toMatch(/hint|likely|strong|median|chance|confidence|score|predict|forecast|lessons?,? from/i);
    }
    // Ready for the day Google allows it.
    const on = withYouTubeResults(m, d, { ownLabels: true, curveWithScript: true, lessons: true });
    expect(findLessons(on).lessons[0]).toMatchObject({ level: "likely" });
    expect(m.readings).toEqual([]);
  });

  it("is the curve beside the script", () => {
    const [card] = cards(1);
    const [v] = thirty().videos;
    expect(curveBeside(card, v)).toBe("");
    expect(curveBeside(card, v, { ownLabels: false, curveWithScript: true, lessons: false })).toMatch(/"Two\."/);
    expect(curveText(v)).toMatch(/^Audience watch ratio, from YouTube.*1% \(0\.6 s\) → 100%.*100% \(58 s\) → 50\.5%\.$/);
    expect(curveText({ ...v, curve: [] })).toBe("");
  });

  it("has nothing but sums, averages and differences in its code", () => {
    const code = readFileSync("src/lib/video/channelView.ts", "utf8").replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "");
    expect([...new Set(code.match(/Math\.\w+/g))].sort()).toEqual(["Math.abs", "Math.round"]);
    expect(code).not.toMatch(/\*\*|median|superiority|rankP|holm|verdict|findLessons|random|predict/i);
  });
});

describe("a video's length", () => {
  it("is read from YouTube's way of writing it", () => {
    expect(secondsOf("PT58S")).toBe(58);
    expect(secondsOf("PT1M2S")).toBe(62);
    expect(secondsOf("PT1H")).toBe(3600);
    expect(secondsOf(undefined)).toBeUndefined();
    expect(secondsOf("P1D")).toBeUndefined();
  });
});
