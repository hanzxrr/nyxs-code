import { beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({ revision: 0, data: null as unknown, packages: [] as unknown[] }));
vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: { part?: string; data?: unknown }) => {
    if (cmd === "video_channel_read") return structuredClone({ memory: { revision: backend.revision, data: backend.data }, youtube: { revision: 0, data: null } });
    if (cmd === "video_channel_write") {
      if (args.part !== "memory") return 0;
      backend.data = structuredClone(args.data);
      return ++backend.revision;
    }
    if (cmd === "video_publish_list") return structuredClone(backend.packages);
    throw new Error(`unexpected command ${cmd}`);
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ loadWorkspace: () => "/w" }));
vi.mock("@/lib/video/youtubeAuth", () => ({ isYouTubeConnected: vi.fn(async () => false), canReadYouTubeResults: vi.fn(async () => false), YouTubeAuthError: class extends Error {} }));

import { loadMemory } from "@/lib/video/channelMemory";
import { CHANNEL_TOOLS } from "@/lib/video/channelTool";

const run = async (name: string, input: Record<string, unknown> = {}) => {
  const def = CHANNEL_TOOLS.find((d) => d.name === name);
  if (!def) throw new Error(`no tool ${name}`);
  return (await def.run(input, { chat: "c", workspace: "/w" })).text;
};
const save = (kind: string, input: Record<string, unknown>) => run("channel_save", { kind, ...input });
const plan = async () => (await loadMemory("/w")).tests[0].plan?.slots ?? [];
const ideaId = async (subject: string) => (await loadMemory("/w")).ideas.find((i) => i.subject === subject)?.id;
const choose = (subject: string) => save("idea", { title: `Story of ${subject}`, subject, state: "chosen" });
const SUBJECTS = ["Cottingley", "Köpenick", "Turk", "Vermeer", "Caraboo", "Cardiff", "Poyais", "Nessie", "Moon", "Spaghetti", "Lustig"];
const hugo = [{ name: "hugo", seconds: 5, narrator: true }];
const video = (subject: string, cast: unknown, more: Record<string, unknown> = {}) => save("video", { title: `Film of ${subject}`, subject, cast, places: [], duration_seconds: 60, ...more });

beforeEach(async () => {
  backend.revision = 0;
  backend.data = null;
  backend.packages = [];
  await save("test", { factor: "narrator", value: "on screen", question: "Does seeing Hugo help?", alternate: { other: "not on screen", count: 10 } });
});

describe("a test in turns", () => {
  it("is laid out beforehand: five and five, the first with", async () => {
    expect((await plan()).map((s) => s.value)).toEqual(Array.from({ length: 10 }, (_, i) => (i % 2 ? "not on screen" : "on screen")));
    expect(await run("channel_read")).toMatch(/NEXT SHORT: number 1 of 10, narrator "on screen"/);
  });

  it("gives each chosen story the next place, and says so when the next is proposed", async () => {
    await save("idea", { title: "Only proposed", subject: "Piltdown" });
    expect((await plan()).every((s) => !s.idea)).toBe(true);
    for (const [i, subject] of SUBJECTS.slice(0, 10).entries()) {
      expect(await run("channel_read")).toContain(`NEXT SHORT: number ${i + 1} of 10, narrator "${i % 2 ? "not on screen" : "on screen"}"`);
      expect(await choose(subject)).toContain(`It's number ${i + 1} of 10`);
    }
    expect(await run("channel_read")).toContain("All 10 places are taken.");
    expect(await choose(SUBJECTS[10])).not.toContain("It's number");
  });

  it("keeps a story's place, and gives it back when the story won't be made", async () => {
    await choose("Cottingley");
    await choose("Turk");
    const id = await ideaId("Turk");
    expect(await save("idea", { id, state: "made" })).toContain("number 2 of 10");
    await save("idea", { id: await ideaId("Cottingley"), state: "rejected", why: "weak" });
    expect(await run("channel_read")).toContain('NEXT SHORT: number 1 of 10, narrator "on screen"');
    await run("channel_delete", { kind: "idea", id });
    expect((await plan()).some((s) => s.idea || s.title)).toBe(false);
  });

  it("joins the place with the video, and pairs the next one with it", async () => {
    await choose("Cottingley");
    await video("Cottingley", hugo, { hook: "paradox", published_at: "2027-01-05T18:00:00+01:00" });
    expect((await plan())[0]).toMatchObject({ title: "Film of Cottingley", video: expect.stringMatching(/^vid-/) });
    expect(await run("channel_read")).toContain('It pairs with "Film of Cottingley": keep hook "paradox", length "55 to 65 s", hour "16:00 to 20:00" the same');
    await choose("Köpenick");
    // The third starts another pair: nothing to copy.
    expect(await run("channel_read")).toMatch(/NEXT SHORT: number 3 of 10, narrator "on screen"\. Say it to the user when proposing it, and make it so\.\n/);
  });

  it("warns of a video that isn't as planned, and of what goes along with it", async () => {
    await choose("Cottingley");
    await choose("Turk");
    await video("Turk", hugo);
    expect(await run("channel_read")).toContain('Not as planned: "Film of Turk" was to be "not on screen" and is "on screen"');
    await video("Cottingley", hugo, { hook: "paradox" });
    await choose("Vermeer");
    await video("Vermeer", hugo, { hook: "paradox" });
    const brief = await run("channel_review");
    expect(brief).toContain('hook "paradox" (2 with "on screen", 0 with "not on screen")');
    await video("Caraboo", [], { hook: "paradox" });
    expect(await run("channel_read")).not.toContain("hook \"paradox\" (");
  });

  it("gives a video without an idea the place of what it turned out to be, and frees it if deleted", async () => {
    await video("Nessie", []);
    expect((await plan())[1].title).toBe("Film of Nessie");
    await run("channel_delete", { kind: "video", id: "Film of Nessie" });
    expect((await plan())[1]).toMatchObject({ video: null, title: "" });
  });

  it("refuses a plan that can't be, and stops when the test is closed", async () => {
    const bad = (alternate: unknown) => save("test", { factor: "hook", value: "a", question: "?", alternate });
    await expect(bad({ other: "b", count: 9 })).rejects.toThrow(/even count/);
    await expect(bad({ other: "a", count: 10 })).rejects.toThrow(/other/);
    await expect(bad({ other: "b", count: 0 })).rejects.toThrow(/count/);
    await save("test", { id: (await loadMemory("/w")).tests[0].id, open: false });
    expect(await run("channel_read")).not.toContain("NEXT SHORT");
    expect(await choose("Turk")).not.toContain("It's number");
  });

  it("doesn't compare the two sides with YouTube's numbers", async () => {
    expect(await run("channel_review")).not.toMatch(/HINT|LIKELY|STRONG|median/);
  });
});
