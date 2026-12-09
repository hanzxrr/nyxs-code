// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const keys = vi.hoisted(() => ({ openai: "", google: "" }));
const calls = vi.hoisted(() => [] as { url: string; body: Record<string, unknown> }[]);
const replies = vi.hoisted(() => [] as { status: number; body: unknown }[]);

vi.mock("@/lib/settings", () => ({ loadSettings: () => ({ openai: { apiKey: keys.openai }, google: { apiKey: keys.google } }) }));
vi.mock("@/lib/ipc", () => ({ invoke: vi.fn(async (_cmd: string, args: { ext: string }) => `C:/Users/me/.nyxs/generated-images/image-1.${args.ext}`) }));
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: vi.fn() }));

import { imageGenAvailable, imageGenResultText, runImageGen } from "../tool";
import { handleImageGenMcp } from "@/lib/imageGenMcp";
import { isImageGenTool } from "../names";

beforeEach(() => {
  keys.openai = "";
  keys.google = "";
  calls.length = 0;
  replies.length = 0;
  globalThis.fetch = vi.fn(async (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const r = replies.shift() ?? { status: 500, body: { error: { message: "no reply" } } };
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof fetch;
});

describe("generating a picture", () => {
  it("needs an OpenAI or Google key", async () => {
    expect(imageGenAvailable()).toBe(false);
    const out = await runImageGen({ prompt: "a cat" });
    expect(out.ok).toBe(false);
    expect(imageGenResultText(out)).toMatch(/Settings > Providers/);
  });

  it("moves on to an older model the account can use, and saves what it makes", async () => {
    keys.openai = "sk-test";
    replies.push({ status: 404, body: { error: { message: "The model gpt-image-2.5-flare does not exist" } } });
    replies.push({ status: 200, body: { data: [{ b64_json: "iVBOR" }] } });
    const out = await runImageGen({ prompt: "a night city", shape: "landscape" });
    expect(out).toEqual({ ok: true, path: "C:/Users/me/.nyxs/generated-images/image-1.png", model: "gpt-image-2" });
    expect(calls.map((c) => c.body.model)).toEqual(["gpt-image-2.5-flare", "gpt-image-2"]);
    expect(calls[1].body.size).toBe("1536x1024");
    expect(imageGenResultText(out)).toContain("![short description](C:/Users/me/.nyxs/generated-images/image-1.png)");
  });

  it("uses Google's image model when that is the key there is", async () => {
    keys.google = "g-test";
    replies.push({ status: 200, body: { candidates: [{ content: { parts: [{ inlineData: { data: "/9j/", mimeType: "image/jpeg" } }] } }] } });
    const out = await runImageGen({ prompt: "a logo", shape: "portrait" });
    expect(out).toMatchObject({ ok: true, path: expect.stringMatching(/\.jpg$/) });
    expect(calls[0].url).toContain("gemini-3.1-flash-image:generateContent");
    expect((calls[0].body.generationConfig as { imageConfig: { aspectRatio: string } }).imageConfig.aspectRatio).toBe("9:16");
  });

  it("reports a refusal instead of trying other models", async () => {
    keys.openai = "sk-test";
    replies.push({ status: 400, body: { error: { message: "Your request was rejected by the safety system." } } });
    const out = await runImageGen({ prompt: "something" });
    expect(out).toEqual({ ok: false, error: "OpenAI: Your request was rejected by the safety system." });
    expect(calls).toHaveLength(1);
  });

  it("is offered to CLI agents over MCP, and known by both names in the chat", async () => {
    const list = await handleImageGenMcp({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(JSON.stringify(list)).toContain('"name":"generate_image"');
    expect(isImageGenTool("GenerateImage")).toBe(true);
    expect(isImageGenTool("mcp__nyxs-image__generate_image")).toBe(true);
    expect(isImageGenTool("Read")).toBe(false);
  });
});
