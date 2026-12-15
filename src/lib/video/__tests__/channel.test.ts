import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({
  stored: { memory: { revision: 0, data: null as unknown }, youtube: { revision: 0, data: null as unknown } },
  packages: [] as unknown[],
  timeline: "{}",
  narration: null as unknown,
  racing: 0,
  forgot: 0,
}));

vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown>) => {
    switch (cmd) {
      case "video_channel_read":
        return structuredClone(backend.stored);
      case "video_channel_write": {
        const part = backend.stored[args.part as "memory" | "youtube"];
        if (backend.racing > 0) {
          backend.racing--;
          part.revision++;
        }
        if (part.revision !== args.revision) throw new Error("channel-changed: it was written meanwhile. Read it again.");
        part.data = structuredClone(args.data ?? null);
        part.revision = args.data === null ? 0 : part.revision + 1;
        return part.revision;
      }
      case "video_channel_forget_youtube":
        backend.forgot++;
        backend.stored.youtube = { revision: 0, data: null };
        return undefined;
      case "video_publish_list":
        return structuredClone(backend.packages);
      case "video_publish_save": {
        const list = backend.packages as Record<string, unknown>[];
        const next = { ...(args.package as Record<string, unknown>) };
        next.id ||= `pub-${list.length + 1}`;
        const at = list.findIndex((p) => p.id === next.id);
        if (at >= 0) list[at] = next;
        else list.push(next);
        return { ...next };
      }
      case "video_publish_check":
        return { facts: null, issues: [], description: "" };
      case "video_read_timeline":
        return backend.timeline;
      case "video_voice_recall":
        return backend.narration;
      default:
        throw new Error(`unexpected command ${cmd}`);
    }
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));
vi.mock("@/lib/workspace", () => ({ loadWorkspace: () => "/w" }));

const routines = vi.hoisted(() => ({ data: { teams: [], tasks: [] as Record<string, unknown>[] }, broken: false }));
vi.mock("@/lib/scheduledTasks", () => ({
  loadRoutines: vi.fn(async () => structuredClone(routines.data)),
  saveRoutines: vi.fn(async (d: typeof routines.data) => {
    if (routines.broken) throw new Error("routines.json can't be read");
    routines.data = structuredClone(d);
  }),
  computeNextRun: vi.fn(() => 123),
  newId: vi.fn(() => "task_1"),
}));

const youtube = vi.hoisted(() => ({ calls: [] as URL[], connected: true, mayRead: true, authError: null as Error | null, answer: (_url: URL): { status?: number; body: unknown } => ({ body: {} }) }));
vi.mock("@/lib/video/youtubeAuth", () => {
  class YouTubeAuthError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return {
    YouTubeAuthError,
    isYouTubeConnected: vi.fn(async () => youtube.connected),
    canReadYouTubeResults: vi.fn(async () => youtube.mayRead),
    youtubeChannel: vi.fn(async () => {
      throw new Error("the sign-in that can upload must never be used here");
    }),
    youtubeReadChannel: vi.fn(async () => {
      if (youtube.authError) throw youtube.authError;
      return { id: "UC1", title: "Paper Tales", thumbnail: null };
    }),
    // Told apart by the address Rust asks, as YouTube has them.
    youtubeRead: vi.fn(async (report: "videos" | "analytics", params: Record<string, string>) => {
      const url = new URL(report === "videos" ? "https://www.googleapis.com/youtube/v3/videos" : "https://youtubeanalytics.googleapis.com/v2/reports");
      url.search = new URLSearchParams(params).toString();
      youtube.calls.push(url);
      const { status, body } = youtube.answer(url);
      return { status: status ?? 200, body: structuredClone(body) as Record<string, unknown> };
    }),
  };
});

import { changeMemory, loadMemory, publicMoment, type Memory } from "@/lib/video/channelMemory";
import { captionLines, capturesDone, rememberingPublishTools } from "@/lib/video/channelCapture";
import { CHANNEL_TOOLS } from "@/lib/video/channelTool";
import { windowDays, type YouTubeData } from "@/lib/video/channelYouTube";
import { YOUTUBE_POLICY } from "@/lib/video/channelPolicy";
import { emptyPackage, savePackage, type PublishPackage } from "@/lib/video/publishApi";
import type { CaptionsClip } from "@/lib/video/timelineSchema";
import { loadVideoGuide, VIDEO_SKILL } from "@/lib/video/videoSkill";
import { YouTubeAuthError } from "@/lib/video/youtubeAuth";
import { CLI_VIDEO_PROMPT, VIDEO_TOOLS } from "@/lib/videoTools";

const run = async (name: string, input: Record<string, unknown> = {}) => {
  const def = VIDEO_TOOLS.find((d) => d.name === name);
  if (!def) throw new Error(`no tool ${name}`);
  return (await def.run(input, { chat: "c", workspace: "/w" })).text;
};
const memory = () => loadMemory("/w");

const uploaded = (n: number, date = "2027-01-04T18:00:00Z"): PublishPackage => ({
  ...emptyPackage(),
  id: `pub-${n}`,
  title: `Story ${n}`,
  videoPath: `/v/${n}.mp4`,
  visibility: "public",
  status: "uploaded",
  videoId: `video00000${n}`.slice(-11),
  uploadedAt: Date.parse(date),
});

const narration = (texts: string[]) => {
  let at = 0;
  const lines = texts.map((t) => {
    const words = t.split(" ").map((text) => ({ text, start: at, end: (at += 0.25) }));
    return { start: words[0].start, end: at, words };
  });
  return { src: "media/voice.wav", request: { engine: "local", voice: "am_fenrir", lines: [] }, lines };
};

const project = (from = 0, trimStart = 0) =>
  JSON.stringify({
    version: 1,
    assets: [{ id: "a1", src: "media/voice.wav" }],
    compositions: [{ id: "main", fps: 30, durationInFrames: 1800, tracks: [{ id: "t", clips: [{ id: "voice", type: "audio", assetId: "a1", from, trimStart, durationInFrames: 1800 }] }] }],
  });

beforeEach(() => {
  backend.stored = { memory: { revision: 0, data: null }, youtube: { revision: 0, data: null } };
  backend.packages = [];
  backend.timeline = project();
  backend.narration = narration(["Two kids fooled a genius.", "It was paper."]);
  backend.racing = 0;
  backend.forgot = 0;
  youtube.calls = [];
  youtube.connected = false;
  youtube.mayRead = true;
  youtube.authError = null;
  youtube.answer = () => ({ body: {} });
  routines.data = { teams: [], tasks: [] };
  routines.broken = false;
});

// A save's card is written without anyone waiting: it can't end in the next test.
afterEach(capturesDone);

describe("\"crea un short\"", () => {
  it("is sent to the channel's memory first, whichever agent reads it", async () => {
    expect(CLI_VIDEO_PROMPT).toMatch(/ask for a short, with or without a topic.*channel_read/);
    const read = VIDEO_TOOLS.find((d) => d.name === "channel_read");
    expect(read?.description).toMatch(/first whenever the user asks for a short.*crea un short/);
    expect(read?.readOnly).toBe(true);
    expect(VIDEO_SKILL.whenToUse).toContain("short");
    const shorts = await run("guide", { topic: "shorts" });
    expect(shorts).toMatch(/Before this, topic "channel"/);
  });

  it("has the whole flow in the guide", async () => {
    const guide = await run("guide", { topic: "channel" });
    expect(guide.startsWith("## The channel")).toBe(true);
    for (const rule of [/channel_read` first, always/, /Offer \*\*three\*\*/, /Recommend one and wait/, /Never ask the user for numbers/, /You choose and don't ask me/, /upload is always the user's own press/, /two independent sources/i, /Not known yet/, /its terms forbid it/]) expect(guide).toMatch(rule);
    const whole = await loadVideoGuide();
    for (const def of CHANNEL_TOOLS) expect(whole).toContain(`\`${def.name}\``);
  });

  it("starts with an empty memory, saying so, and writes nothing by reading", async () => {
    const brief = await run("channel_read");
    expect(brief).toMatch(/0 video\(s\)/);
    expect(brief).toMatch(/isn't known yet/);
    expect(brief).toMatch(/0 like what works, 3 to explore/);
    expect(brief).toMatch(/never loosens the two sources/);
    expect(backend.stored.memory.data).toBeNull();
  });

  it("doesn't let a story be proposed twice", async () => {
    backend.packages = [uploaded(1)];
    await run("channel_save", { kind: "video", id: "pub-1", subject: "Cottingley fairies" });
    const out = await run("channel_save", {
      kind: "idea",
      ideas: [
        { title: "Two girls and five photos", subject: "The Cottingley Fairies" },
        { title: "The shoemaker captain", subject: "Wilhelm Voigt", explore: true, why: "to try a con artist" },
      ],
    });
    expect(out).toMatch(/NOT SAVED "Two girls and five photos": it looks like the video "Story 1"/);
    const [idea] = (await memory()).ideas;
    await run("channel_save", { kind: "idea", id: idea.id, state: "rejected", why: "too well known in Germany" });
    expect(await run("channel_save", { kind: "idea", title: "The captain", subject: "Voigt, Wilhelm" })).toMatch(/NOT SAVED.*rejected: too well known/);
    expect(await run("channel_read")).toMatch(/Wilhelm Voigt \(rejected: too well known in Germany\)/);
  });
});

describe("the card of each video", () => {
  it("is made by publish_save, with the script, its times, the voice and the length", async () => {
    const out = await run("publish_save", { video_path: "/v/1.mp4", title: "The Kids Who Fooled Sherlock", project: "fairies", language: "en" });
    expect(out).toMatch(/^Saved pub-1/);
    expect(out).toMatch(/Channel memory: card vid-\w+\. It lacks idea, subject, topic, hook, structure, parts/);
    const [card] = (await memory()).videos;
    expect(card).toMatchObject({ packageId: "pub-1", title: "The Kids Who Fooled Sherlock", project: "fairies", voice: "local am_fenrir", durationSecs: 60, language: "en", publishedAt: null });
    expect(card.script.map((l) => [l.start, l.end, l.text])).toEqual([[0, 1.25, "Two kids fooled a genius."], [1.25, 2, "It was paper."]]);
    expect(card.script[0].words?.[1]).toEqual({ text: "kids", start: 0.25, end: 0.5 });

    await run("channel_save", { kind: "video", id: "pub-1", idea: "i", subject: "s", topic: "photo hoax", hook: "paradox", structure: "story", parts: ["hook", "reveal"] });
    await run("publish_save", { id: "pub-1", title: "New title" });
    const [again] = (await memory()).videos;
    expect(again).toMatchObject({ id: card.id, title: "New title", hook: "paradox" });
    expect(again.script.map((l) => l.part)).toEqual(["hook", "reveal"]);
  });

  it("counts from where the voice is in the video", async () => {
    backend.timeline = project(60, 15);
    await run("publish_save", { video_path: "/v/1.mp4", title: "T", project: "fairies" });
    // Two seconds later, without the half second trimmed: two words are gone.
    expect((await memory()).videos[0].script[0]).toMatchObject({ start: 2, end: 2.75, text: "fooled a genius." });
  });

  it("keeps the cast and the places, one spelling each, and whose channel it is", async () => {
    backend.packages = [uploaded(1), uploaded(2), uploaded(3)];
    await run("channel_save", { kind: "video", id: "pub-1", duration_seconds: 60, cast: [{ name: "Hugo", seconds: 4.5, narrator: true }, { name: "oldElsie" }, { name: "Conan Doyle@Young", seconds: 12 }], places: ["Hugo Studio", "hugo_studio", "Cottingley beck"] });
    // Known as the narrator from then on, whoever writes the card.
    await run("channel_save", { kind: "video", id: "pub-2", duration_seconds: 60, cast: [{ name: "hugo", seconds: 10 }] });
    await run("channel_save", { kind: "video", id: "pub-3", cast: [] , places: [] });
    const [a, b, c] = (await memory()).videos;
    expect(a.cast).toEqual([{ name: "hugo", seconds: 4.5, narrator: true }, { name: "old-elsie", seconds: null, narrator: false }, { name: "conan-doyle", look: "young", seconds: 12, narrator: false }]);
    expect(a.places).toEqual(["hugo-studio", "cottingley-beck"]);
    expect(b.cast?.[0].narrator).toBe(true);
    expect([c.cast, c.places]).toEqual([[], []]);
    expect(await run("channel_read", { about: "video", id: "pub-1" })).toMatch(/cast: hugo 4\.5 s \(narrator\), old-elsie, conan-doyle@young 12 s\nnarrator on screen: 4\.5 s\nplaces: hugo-studio/);
    expect(await run("channel_read")).toMatch(/narrator is seen in 2 video\(s\) and not in 1\. Whether that helps isn't known yet/);
    await expect(run("channel_save", { kind: "video", id: "pub-1", cast: [{ name: "hugo", seconds: 90 }] })).rejects.toThrow(/from 0 to 60/);
    await expect(run("channel_save", { kind: "video", id: "pub-1", cast: "hugo" })).rejects.toThrow(/list of/);
    await expect(run("channel_save", { kind: "video", id: "pub-1", cast: [{ name: " " }] })).rejects.toThrow(/name is missing/);
  });

  it("keeps the character library's ids as they are", async () => {
    backend.packages = [uploaded(1)];
    const ids = ["hugo", "frances", "elsie", "conan-doyle", "frances-mother", "elsie-mother", "elsie-father", "photo-expert", "kodak-man", "critic"];
    const places = ["cottingley-beck", "wright-kitchen", "conan-doyle-study", "magazine-office", "hugo-studio"];
    await run("channel_save", { kind: "video", id: "pub-1", cast: [...ids, "elsie@old", "frances@old"], places });
    const [card] = (await memory()).videos;
    expect(card.cast?.map((p) => (p.look ? `${p.name}@${p.look}` : p.name))).toEqual([...ids, "elsie@old", "frances@old"]);
    expect(card.places).toEqual(places);
  });

  it("reads a card from before there was a cast", async () => {
    backend.packages = [uploaded(1)];
    await run("channel_save", { kind: "note", what: "x" });
    const data = backend.stored.memory.data as { videos: Record<string, unknown>[] };
    data.videos = data.videos.map(({ cast: _cast, places: _places, ...v }) => v);
    expect(await run("channel_read", { about: "video", id: "pub-1" })).toMatch(/Missing: .*cast, places/);
  });

  it("takes the captions when the voice wasn't made here", () => {
    const captions = ["Hello", " there.", "Bye!"].map((text, i) => ({ text, startMs: i * 500, endMs: i * 500 + 400 }));
    expect(captionLines({ type: "captions", from: 30, captions } as unknown as CaptionsClip, 30).map((l) => [l.start, l.text])).toEqual([[1, "Hello there."], [2, "Bye!"]]);
  });

  it("is also made for what was saved without the agent, and never stops a package from saving", async () => {
    backend.packages = [uploaded(1)];
    expect(await run("channel_read", { about: "videos" })).toMatch(/"Story 1" · (out|goes out) 2027-01-04/);
    backend.timeline = "not json";
    expect(await run("publish_save", { video_path: "/v/2.mp4", title: "T", project: "broken" })).toMatch(/card vid-\w+.*script/);
    backend.stored.memory.data = { videos: "oops" };
    const out = await run("publish_save", { video_path: "/v/3.mp4", title: "T3" });
    expect(out).toMatch(/^Saved pub-3/);
    expect(out).toMatch(/Channel memory: not saved.*isn't a list/);
    expect(backend.stored.memory.data).toEqual({ videos: "oops" });
  });

  it("doesn't turn a save into an error when the package's id is strange", async () => {
    const [def] = rememberingPublishTools([{ name: "publish_save", description: "", inputSchema: { type: "object", properties: {}, additionalProperties: false }, readOnly: false, run: async () => ({ text: "Saved it" }) }]);
    expect((await def.run({ id: "" }, { chat: "c", workspace: "/w" })).text).toMatch(/^Saved it/);
  });

  it("is made when the user saves in the publish dialog", async () => {
    await savePackage("/w", { ...emptyPackage(), videoPath: "/v/9.mp4", title: "From the dialog", project: "fairies" });
    await vi.waitFor(async () => expect((await memory()).videos).toMatchObject([{ title: "From the dialog", voice: "local am_fenrir" }]));
  });

  it("keeps what someone corrected by hand, and doesn't come back once deleted", async () => {
    backend.packages = [uploaded(1)];
    await run("channel_save", { kind: "video", id: "pub-1", title: "Mine", published_at: "2027-01-05T09:30:00+01:00" });
    await run("channel_read");
    expect((await memory()).videos[0]).toMatchObject({ title: "Mine", publishedAt: "2027-01-05T08:30:00.000Z", publishHour: 9 });
    await run("channel_results", { readings: [{ video: "pub-1", age: "7 days", views: 10 }] });
    await run("channel_delete", { kind: "video", id: "Mine" });
    await run("channel_read");
    expect(await memory()).toMatchObject({ videos: [], readings: [], forgotten: ["pub-1"] });
  });

  it("knows when a video became public", () => {
    const slot = { date: "2027-01-05", time: "10:00", timeZone: "Europe/Madrid" };
    const scheduled = { ...emptyPackage(), visibility: "scheduled" as const, publishAt: slot };
    expect(publicMoment(scheduled)).toBe("2027-01-05T09:00:00Z");
    expect(publicMoment({ ...scheduled, uploadedAt: Date.parse("2027-01-06T00:00:00Z") })).toBe("2027-01-06T00:00:00.000Z");
    expect(publicMoment({ ...uploaded(1), visibility: "private" })).toBeNull();
  });

  it("refuses what it can't understand", async () => {
    backend.packages = [uploaded(1)];
    await run("channel_read");
    await expect(run("channel_save", { kind: "video", id: "nope" })).rejects.toThrow(/No video "nope"\. Videos: vid-\w+ "Story 1"/);
    await expect(run("channel_save", { kind: "video", id: "pub-1", parts: ["hook"] })).rejects.toThrow(/one name per script line/);
    await expect(run("channel_save", { kind: "video", id: "pub-1", youtube_id: "short" })).rejects.toThrow(/isn't a YouTube video id/);
    await expect(run("channel_save", { kind: "thing" })).rejects.toThrow(/kind is one of/);
    await expect(run("channel_read", { about: "video" })).rejects.toThrow(/No video/);
  });
});

describe("what the user says, and what is tried", () => {
  it("keeps the correction with its reason and shows it before any lesson", async () => {
    await run("channel_save", { kind: "note", about: "voice", what: "Don't use the deep voice", why: "it sounds like an ad" });
    expect(await run("channel_read")).toMatch(/it goes before any lesson.*\n.*\[voice\] Don't use the deep voice · because: it sounds like an ad/);
    const [note] = (await memory()).notes;
    await run("channel_save", { kind: "note", id: note.id, why: "too dramatic" });
    expect((await memory()).notes).toMatchObject([{ what: "Don't use the deep voice", why: "too dramatic" }]);
    await run("channel_delete", { kind: "note", id: note.id });
    expect((await memory()).notes).toEqual([]);
  });

  it("tries two things at most", async () => {
    const test = (value: string) => run("channel_save", { kind: "test", factor: "hook", value, question: `Does ${value} work?` });
    await test("question");
    await test("number");
    await expect(test("threat")).rejects.toThrow(/already 2 open tests/);
    await run("channel_save", { kind: "test", id: (await memory()).tests[0].id, open: false });
    expect(await test("threat")).toMatch(/Only videos made from now on count/);
    await expect(run("channel_save", { kind: "test", factor: "luck", value: "x", question: "?" })).rejects.toThrow(/factor is one of/);
  });

  it("deletes everything only after a yes", async () => {
    await run("channel_save", { kind: "note", what: "x" });
    await expect(run("channel_delete", { kind: "everything" })).rejects.toThrow(/Ask the user/);
    await run("channel_delete", { kind: "everything", confirm: true });
    expect(backend.stored.memory.data).toBeNull();
  });

  it("doesn't lose a change when two are written at once", async () => {
    backend.racing = 2;
    await Promise.all(["a", "b", "c"].map((what) => run("channel_save", { kind: "note", what })));
    expect((await memory()).notes.map((n) => n.what)).toEqual(["a", "b", "c"]);
    await expect(changeMemory("/w", () => Promise.reject(new Error("x")))).rejects.toThrow("x");
    expect((await memory()).notes).toHaveLength(3);
  });
});

describe("the numbers the user gives", () => {
  beforeEach(() => {
    backend.packages = [uploaded(1)];
  });

  it("are kept by age, and the last one of an age counts", async () => {
    await run("channel_results", { readings: [{ video: "Story 1", age: "7 days", views: 1200, stayed_percent: 71.5, curve: [[0, 100], [3, 78]] }] });
    await run("channel_results", { readings: [{ video: "pub-1", hours: 168.4, views: 1300 }, { video: "pub-1", seen_at: "2027-01-05T18:00:00Z", views: 400 }] });
    const { readings } = await memory();
    expect(readings.map((r) => [r.hours, r.views, r.stayedPercent])).toEqual([[168.4, 1300, 71.5], [24, 400, undefined]]);
    expect(readings[0].curve).toEqual([{ at: 0, percent: 100 }, { at: 3, percent: 78 }]);
    expect(await run("channel_read", { about: "video", id: "pub-1" })).toMatch(/Not known yet|not known yet/);
  });

  it("are refused when they can't be", async () => {
    const read = (o: Record<string, unknown>) => run("channel_results", { readings: [{ video: "pub-1", age: "7 days", ...o }] });
    await expect(read({})).rejects.toThrow(/has no numbers/);
    await expect(read({ views: "12k" })).rejects.toThrow(/views must be a number/);
    await expect(read({ views: -1 })).rejects.toThrow(/views must be a number/);
    await expect(read({ stayed_percent: 140 })).rejects.toThrow(/stayed_percent/);
    await expect(read({ age: "a week", views: 1 })).rejects.toThrow(/age is one of/);
    await expect(run("channel_results", { readings: [{ video: "pub-1", seen_at: "2027-01-04T17:00:00Z", views: 1 }] })).rejects.toThrow(/wasn't public/);
    await expect(run("channel_results", { readings: [] })).rejects.toThrow(/list of/);
    await expect(run("channel_results", {})).rejects.toThrow(/from: "youtube"/);
    expect((await memory()).readings).toEqual([]);
  });

  it("say which lessons appeared, and which went away", async () => {
    backend.packages = Array.from({ length: 16 }, (_, i) => uploaded(i + 10, `2027-01-${String(i + 4).padStart(2, "0")}T18:00:00Z`));
    await run("channel_read");
    await changeMemory("/w", (m: Memory) => m.videos.forEach((v, i) => (v.hook = i % 2 ? "paradox" : "question")));
    const readings = (flip: boolean) => Array.from({ length: 16 }, (_, i) => ({ video: `pub-${i + 10}`, age: "7 days", views: (i % 2 === (flip ? 0 : 1) ? 9000 : 1000) + i }));
    expect(await run("channel_results", { readings: readings(false) })).toMatch(/now likely: Videos with hook "(question|paradox)"/);
    expect(await run("channel_review")).toMatch(/LIKELY/);
    // The same videos with even numbers: the lesson goes.
    const out = await run("channel_results", { readings: Array.from({ length: 16 }, (_, i) => ({ video: `pub-${i + 10}`, age: "7 days", views: 1000 + ((i * 7) % 16) })) });
    expect(out).toMatch(/now no longer holds/);
    expect(await run("channel_read", { about: "changes" })).toMatch(/no longer holds/);
  });
});

describe("YouTube's API", () => {
  const NOW = Date.parse("2027-02-20T12:00:00Z");
  const header = (names: string[]) => names.map((name) => ({ name }));
  const analytics = (url: URL) => {
    if (url.searchParams.get("dimensions") === "elapsedVideoTimeRatio") return { columnHeaders: header(["elapsedVideoTimeRatio", "audienceWatchRatio"]), rows: Array.from({ length: 100 }, (_, i) => [(i + 1) / 100, 1.1 - i / 200]) };
    const days = (Date.parse(url.searchParams.get("endDate") ?? "") - Date.parse(url.searchParams.get("startDate") ?? "")) / 86_400_000 + 1;
    // Out of order on purpose: the header says which is which.
    return { columnHeaders: header(["likes", "views", "engagedViews", "averageViewPercentage"]), rows: [[days * 10, days * 1000, days * 700, 81.25]] };
  };
  const item = (p: PublishPackage, channelId = "UC1", privacyStatus = "public") => ({ id: p.videoId, snippet: { channelId, publishedAt: "2027-01-04T18:00:00Z" }, contentDetails: { duration: "PT58S" }, statistics: { viewCount: "31000", likeCount: "300" }, status: { privacyStatus } });
  const normal = (url: URL) => (url.hostname === "www.googleapis.com" ? { body: { items: (backend.packages as PublishPackage[]).map((p) => item(p)) } } : { body: analytics(url) });
  const read = () => run("channel_results", { from: "youtube" });
  const stored = () => backend.stored.youtube.data as YouTubeData;

  beforeEach(() => {
    backend.packages = [uploaded(1), uploaded(2)];
    youtube.connected = true;
    youtube.answer = normal;
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    return () => vi.useRealTimers();
  });

  it("is read on its own when asked for a short or for the channel, and never asks the user for numbers", async () => {
    for (const ask of ["channel_read", "channel_review"]) {
      backend.stored.youtube = { revision: 0, data: null };
      youtube.calls = [];
      const out = await run(ask);
      expect(youtube.calls.length).toBeGreaterThan(0);
      expect(out).toMatch(/First 7 days, most viewed first/);
      expect(out).toMatch(/Never ask the user for numbers/);
      expect(out.replace(/Never ask the user for numbers, files or screenshots\./g, "")).not.toMatch(/ask (the user|them) for|paste|export|screenshot|Studio/i);
    }
  });

  it("isn't asked again for an hour, unless it's wanted right now", async () => {
    await run("channel_read");
    youtube.calls = [];
    await run("channel_review");
    expect(youtube.calls).toEqual([]);
    await read();
    expect(youtube.calls.length).toBeGreaterThan(0);
    youtube.calls = [];
    vi.setSystemTime(NOW + 61 * 60_000);
    await run("channel_read");
    expect(youtube.calls.length).toBeGreaterThan(0);
  });

  it("isn't read without the permission, or once the user turned it off", async () => {
    youtube.mayRead = false;
    expect(await run("channel_read")).toMatch(/without the permission to see results.*at most once/);
    youtube.mayRead = true;
    youtube.connected = false;
    expect(await run("channel_read")).toMatch(/isn't connected.*at most once, and go on without numbers/);
    youtube.connected = true;
    await run("channel_delete", { kind: "youtube" });
    expect(await run("channel_read")).toMatch(/asked not to read YouTube/);
    expect(youtube.calls).toEqual([]);
    expect(await read()).toMatch(/First 7 days/);
    expect((await memory()).youtubeOff).toBe(false);
  });

  it("asks only its official addresses, only to read, for the user's own channel", async () => {
    await read();
    expect([...new Set(youtube.calls.map((u) => u.hostname + u.pathname))]).toEqual(["www.googleapis.com/youtube/v3/videos", "youtubeanalytics.googleapis.com/v2/reports"]);
    const reports = youtube.calls.filter((u) => u.hostname.startsWith("youtubeanalytics"));
    expect(reports.every((u) => u.searchParams.get("ids") === "channel==MINE")).toBe(true);
    // Four windows and the curve, for each video.
    expect(reports).toHaveLength(10);
    expect(reports.map((u) => [u.searchParams.get("startDate"), u.searchParams.get("endDate")])).toContainEqual(["2027-01-04", "2027-01-31"]);
    expect(youtube.calls.some((u) => u.toString().includes("secret-token"))).toBe(false);
  });

  it("shows YouTube's numbers as they are, with plain averages, and makes no lesson of them", async () => {
    const out = await read();
    expect(out).toMatch(/From YouTube's API, channel "Paper Tales"/);
    expect(out).toMatch(/First 7 days, most viewed first:\n- "Story 1": views 7,000, engaged 4,900, watched – \(81\.3%\), likes 70/);
    expect(out).toMatch(/All 2: 14,000 views in total, average views 7,000, watched 81\.3%, likes 70/);
    expect(out).toMatch(/Most liked first: "Story 1" 70, "Story 2" 70/);
    expect(out).not.toMatch(/median|score|lesson|chance|likely|confidence|predict/i);
    expect((await memory()).readings).toEqual([]);
    const review = await run("channel_review");
    expect(review).toMatch(/--- Apart: YouTube's API ---/);
    expect(review).not.toMatch(/Lessons|median|HINT|LIKELY|STRONG|% of the time/);
  });

  it("asks for what is new only, and again after a week", async () => {
    await read();
    youtube.calls = [];
    await read();
    expect(youtube.calls.filter((u) => u.searchParams.get("dimensions") === null && u.hostname.startsWith("youtubeanalytics"))).toEqual([]);
    vi.setSystemTime(NOW + 8 * 86_400_000);
    await read();
    expect(youtube.calls.filter((u) => u.searchParams.get("dimensions") === null && u.hostname.startsWith("youtubeanalytics"))).toHaveLength(8);
  });

  it("waits for the days YouTube doesn't have yet", () => {
    const at = "2027-01-04T18:00:00Z";
    expect(windowDays(at, 7, Date.parse("2027-01-12T20:00:00Z"))).toBeNull();
    expect(windowDays(at, 7, Date.parse("2027-01-13T20:00:00Z"))).toEqual({ startDate: "2027-01-04", endDate: "2027-01-10" });
    // Published in the evening in California: it's the day before there.
    expect(windowDays("2027-01-05T03:00:00Z", 1, NOW)?.startDate).toBe("2027-01-04");
  });

  it("shows the curve alone, and not beside the script", async () => {
    await read();
    await changeMemory("/w", (m) => {
      m.videos[0].durationSecs = 10;
      m.videos[0].script = [{ start: 0.1, end: 3, text: "First." }, { start: 3, end: 6, text: "Second." }];
    });
    const out = await run("channel_read", { about: "video", id: "pub-1" });
    expect(out).toMatch(/Audience watch ratio, from YouTube, at each part of the video: 1% \(0\.6 s\) → 110%, 10% \(5\.8 s\)/);
    expect(out).not.toMatch(/where each line falls/);
  });

  it("keeps a decision with the numbers it may come from, without the numbers", async () => {
    await read();
    for (const why of ["45 s videos got 12k", "81% watched", "had 3,000 views", "tuvo 300 vistas"]) await expect(run("channel_save", { kind: "decision", what: "Shorter", why })).rejects.toThrow(/in words/);
    await run("channel_save", { kind: "decision", what: "Try a shorter one, set in 1917", why: "the short ones were seen more, with few videos" });
    expect(stored().decisions).toHaveLength(1);
    expect((await memory()).decisions).toEqual([]);
    await read();
    expect(await run("channel_read")).toMatch(/Decided before, to try next:\n.*Try a shorter one, set in 1917/);
    expect(JSON.stringify(await memory())).not.toContain("shorter");
    await run("channel_delete", { kind: "decision", id: stored().decisions?.[0].id });
    expect(stored().decisions).toEqual([]);
    await run("channel_save", { kind: "decision", what: "Try another hook" });
    youtube.connected = false;
    await run("channel_read");
    expect(stored()).toBeNull();
    // Nothing of YouTube in view: it's only the agent's and the user's.
    await run("channel_save", { kind: "decision", what: "Start with the trick" });
    expect((await memory()).decisions).toMatchObject([{ what: "Start with the trick" }]);
  });

  it("goes with the sign-in, decisions included", async () => {
    await read();
    await run("channel_save", { kind: "decision", what: "Try a shorter one" });
    youtube.authError = new YouTubeAuthError("signInExpired", "gone");
    await read();
    expect(JSON.stringify(backend.stored)).not.toMatch(/shorter one|windows/);
  });

  it("drops what isn't the user's any more: another channel's, deleted, private", async () => {
    await read();
    expect(stored().videos).toHaveLength(2);
    youtube.answer = (url) => (url.hostname === "www.googleapis.com" ? { body: { items: [item(uploaded(1), "UC-other")] } } : { body: analytics(url) });
    await read();
    expect(stored().videos).toEqual([]);
    youtube.calls = [];
    youtube.answer = (url) => (url.hostname === "www.googleapis.com" ? { body: { items: [item(uploaded(1), "UC1", "private")] } } : { body: analytics(url) });
    expect(await read()).toMatch(/"Story 1" private/);
    expect(youtube.calls).toHaveLength(1);
  });

  it("says when the user left reading out", async () => {
    youtube.authError = new YouTubeAuthError("missingScope", "no reading");
    expect(await read()).toMatch(/without the permission to see results/);
    expect(youtube.calls).toEqual([]);
  });

  it("deletes everything when the permission is gone", async () => {
    await read();
    youtube.authError = new YouTubeAuthError("signInExpired", "gone");
    expect(await read()).toMatch(/YouTube isn't connected/);
    expect(backend.forgot).toBe(1);
    expect(stored()).toBeNull();

    youtube.authError = null;
    await read();
    youtube.answer = () => ({ status: 401, body: { error: { message: "Invalid Credentials" } } });
    await read();
    expect(backend.forgot).toBe(2);

    youtube.answer = normal;
    await read();
    youtube.connected = false;
    expect(await read()).toMatch(/YouTube isn't connected/);
    expect(stored()).toBeNull();

    youtube.connected = true;
    await read();
    await run("channel_delete", { kind: "youtube" });
    expect(stored()).toBeNull();
  });

  it("explains what is off, and keeps what it had", async () => {
    await read();
    const refuse = (status: number, reason: string) => (youtube.answer = (url) => (url.hostname === "www.googleapis.com" ? normal(url) : { status, body: { error: { message: "no", errors: [{ reason }] } } }));
    vi.setSystemTime(NOW + 8 * 86_400_000);
    refuse(403, "accessNotConfigured");
    expect(await read()).toMatch(/"YouTube Analytics API" is off[\s\S]*Story 1/);
    refuse(403, "insufficientPermissions");
    expect(await read()).toMatch(/without the permission to see results/);
    refuse(429, "quotaExceeded");
    expect(await read()).toMatch(/daily allowance ran out/);
    refuse(500, "backendError");
    expect(await read()).toMatch(/answered an error/);
    expect(stored().videos[0].windows[7]?.views).toBe(7000);
    youtube.answer = () => {
      throw new Error("no network");
    };
    expect(await read()).toMatch(/couldn't be reached/);
    expect(stored().videos[0].windows[7]?.views).toBe(7000);
  });

  it("copes with a report without rows and a video without its counts", async () => {
    youtube.answer = (url) => (url.hostname === "www.googleapis.com" ? { body: { items: [{ id: uploaded(1).videoId, snippet: { channelId: "UC1", publishedAt: "2027-01-04T18:00:00Z" }, status: { privacyStatus: "public" } }] } } : { body: { columnHeaders: header(["views"]) } });
    expect(await read()).toMatch(/"Story 1": views –/);
  });
});

describe("the weekly review", () => {
  it("is only made with a yes, once, and turned off without deleting it", async () => {
    await run("channel_read");
    await run("channel_review");
    expect(routines.data.tasks).toEqual([]);
    await run("channel_weekly", { on: false });
    expect(routines.data.tasks).toEqual([]);
    await run("channel_weekly", { on: true, name: "Repaso semanal del canal" });
    await run("channel_weekly", { on: true });
    expect(routines.data.tasks).toMatchObject([{ name: "Repaso semanal del canal", cron: "0 10 * * 1", workspace: "/w", enabled: true, nextRunAt: 123 }]);
    expect(String(routines.data.tasks[0].prompt)).toMatch(/Never ask me for numbers\. Don't make, change or publish anything/);
    await run("channel_weekly", { on: false });
    expect(routines.data.tasks).toMatchObject([{ enabled: false }]);
    await expect(run("channel_weekly", {})).rejects.toThrow(/true or false/);
    routines.broken = true;
    await expect(run("channel_weekly", { on: true })).rejects.toThrow(/can't be read/);
  });
});

describe("the rules of the house", () => {
  it("never lets YouTube's API data into the lessons", () => {
    const stats = readFileSync("src/lib/video/channelStats.ts", "utf8");
    expect(stats).not.toMatch(/from "\.\/channel(YouTube|View)"/);
    expect(readFileSync("src/lib/video/channelYouTube.ts", "utf8")).not.toMatch(/findLessons|verdict\(|readings/);
    expect(YOUTUBE_POLICY).toEqual({ ownLabels: false, curveWithScript: false, lessons: false });
    expect(Object.isFrozen(YOUTUBE_POLICY)).toBe(true);
  });

  it("never asks for the token that can upload", () => {
    const dir = "src/lib/video";
    for (const f of readdirSync(dir).filter((n) => /^channel.*\.ts$/.test(n))) {
      const code = readFileSync(join(dir, f), "utf8");
      expect(code, f).not.toMatch(/youtubeReady|youtubeChannel\b|reading: false/);
    }
  });

  it("can't write on YouTube: it only asks with GET", () => {
    const dir = "src/lib/video";
    for (const f of readdirSync(dir).filter((n) => /^channel.*\.ts$/.test(n))) {
      const code = readFileSync(join(dir, f), "utf8");
      expect(code, f).not.toMatch(/method: ?"(POST|PUT|DELETE)"|uploadConfirmedPackage|video_publish_upload/);
    }
  });

  it("asks permission for everything that changes something", () => {
    expect(CHANNEL_TOOLS.map((d) => [d.name, d.readOnly])).toEqual([
      ["channel_read", true],
      ["channel_save", false],
      ["channel_results", false],
      ["channel_review", true],
      ["channel_weekly", false],
      ["channel_delete", false],
    ]);
  });
});
