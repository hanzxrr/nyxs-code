import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));

import type { Settings } from "@/lib/settings";
import { nativeVideoLimit, nativeVideoRejected } from "@/lib/toolMedia";
import { lookPrompt, pickVideoModel, spokenIn, stretchesOf } from "@/lib/video/watchTool";
import type { Composition } from "@/lib/video/timelineSchema";

const model = (provider: string, apiModel: string) => ({ id: `${provider}:${apiModel}`, name: apiModel, provider, apiModel });
const settings = (models: ReturnType<typeof model>[]) => {
  const out: Record<string, unknown> = {};
  for (const m of models) out[m.provider] = { apiKey: "k", models: [...((out[m.provider] as { models?: unknown[] })?.models ?? []), m], enabled: models.map((x) => x.id) };
  return out as unknown as Settings;
};

const comp = {
  id: "Main", width: 1080, height: 1920, fps: 30, durationInFrames: 1800, markers: [],
  tracks: [{ kind: "text", clips: [{ type: "captions", from: 0, durationInFrames: 1800, captions: Array.from({ length: 60 }, (_, i) => ({ text: `w${i}`, startMs: i * 1000, endMs: i * 1000 + 400 })) }] }],
} as unknown as Composition;

describe("who may watch the draft", () => {
  it("is only a model the user has that takes video, named by the caller", () => {
    const s = settings([model("qwen", "qwen4-max"), model("openai", "gpt-5")]);
    expect(pickVideoModel(s, "Qwen4-Max").apiModel).toBe("qwen4-max");
    expect(() => pickVideoModel(s, undefined)).toThrow(/Ask the user/);
    expect(() => pickVideoModel(s, "gpt-5")).toThrow(/isn't one of/);
    expect(() => pickVideoModel(settings([model("openai", "gpt-5")]), "gpt-5")).toThrow(/None of the user's models/);
  });

  it("takes one hidden from the picker only by its whole id, and only with a key", () => {
    const s = settings([model("qwen", "qwen4-max"), model("google", "gemini-3.8-flash")]) as unknown as Record<string, { enabled: string[]; apiKey: string }>;
    s.qwen.enabled = [];
    expect(() => pickVideoModel(s as never, "qwen4-max")).toThrow(/isn't one of/);
    expect(pickVideoModel(s as never, "qwen:qwen4-max").apiModel).toBe("qwen4-max");
    s.qwen.apiKey = "";
    expect(() => pickVideoModel(s as never, "qwen:qwen4-max")).toThrow();
  });

  it("leaves out one whose endpoint turned a video down", () => {
    nativeVideoRejected.add("qwen/qwen4-max");
    expect(() => pickVideoModel(settings([model("qwen", "qwen4-max")]), "qwen4-max")).toThrow();
    nativeVideoRejected.clear();
  });

  it("is sent clips its endpoint takes", () => {
    // DashScope's limit is 10 MB of base64.
    expect((nativeVideoLimit("qwen/qwen4-max") * 4) / 3).toBeLessThan(10 * 1024 * 1024);
    expect(nativeVideoLimit("google/gemini-3.8-flash")).toBe(20 * 1024 * 1024);
  });
});

describe("what it watches", () => {
  it("covers every frame once, in stretches of about 15 s", () => {
    for (const last of [40, 449, 1000, 1793]) {
      const all = stretchesOf([0, last], 30);
      expect(all[0].from).toBe(0);
      expect(all.at(-1)!.to).toBe(last);
      all.slice(1).forEach((s, i) => expect(s.from).toBe(all[i].to + 1));
      for (const s of all) expect(s.to - s.from + 1).toBeLessThanOrEqual(15 * 30 * 1.5);
    }
    expect(stretchesOf([0, 1793], 30)).toHaveLength(4);
    expect(stretchesOf([100, 200], 30)).toEqual([{ from: 100, to: 200 }]);
  });

  it("knows what is said, in the clip's own seconds, and nothing from outside it", () => {
    const said = spokenIn(comp, { from: 300, to: 599 });
    expect(said.startsWith("[0.0s] w10 w11")).toBe(true);
    expect(said).not.toContain("w9 ");
    expect(said).not.toContain("w20");
    const prompt = lookPrompt(comp, { from: 300, to: 599 });
    expect(prompt).toContain("10.0 seconds long: seconds 10.0 to 20.0");
    expect(prompt).toContain("no sound");
  });
});
