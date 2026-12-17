import { describe, expect, it, vi, afterEach } from "vitest";
import { stepCountIs, tool, type ModelMessage } from "ai";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { z } from "zod";
import { withStallTimeout } from "@/lib/stallTimeout";
import { callModel } from "@/lib/callModel";

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
const finish = (reason: string) => ({ type: "finish", finishReason: { unified: reason, raw: reason }, usage });
const text = (t: string) => [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: t }, { type: "text-end", id: "t" }];

/** A model whose stream sends `chunks` and then, unless `end`, never sends again. */
function hanging(chunks: unknown[], end = false) {
  let signal: AbortSignal | undefined;
  const model = new MockLanguageModelV3({
    doStream: async (options: { abortSignal?: AbortSignal }) => {
      signal = options.abortSignal;
      return {
        stream: new ReadableStream({
          start(c) {
            for (const chunk of chunks) c.enqueue(chunk as never);
            if (end) c.close();
          },
        }),
      };
    },
  });
  return { model, signal: () => signal };
}

async function readAll(stream: ReadableStream<unknown>) {
  const parts: Array<{ type: string; error?: unknown }> = [];
  for await (const part of stream as unknown as AsyncIterable<{ type: string; error?: unknown }>) parts.push(part);
  return parts;
}

afterEach(() => vi.useRealTimers());

describe("withStallTimeout", () => {
  it("ends a stream the provider stopped sending, and drops the request", async () => {
    vi.useFakeTimers();
    const { model, signal } = hanging(text("Hi"));
    const { stream } = await withStallTimeout(model, 1_000).doStream({ prompt: [] } as never);
    const read = readAll(stream);
    await vi.advanceTimersByTimeAsync(1_000);
    const parts = await read;
    expect(parts.map((p) => p.type)).toEqual(["text-start", "text-delta", "text-end", "error"]);
    expect(String((parts.at(-1)!.error as Error).message)).toBe("Chunk timeout of 1000ms exceeded");
    expect(signal()?.aborted).toBe(true);
  });

  it("doesn't count the time a slow reader takes between reads", async () => {
    vi.useFakeTimers();
    const { model } = hanging([...text("Hi"), finish("stop")], true);
    const { stream } = await withStallTimeout(model, 1_000).doStream({ prompt: [] } as never);
    const reader = stream.getReader();
    const types: string[] = [];
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      types.push(next.value.type);
      await vi.advanceTimersByTimeAsync(5_000);
    }
    expect(types).toEqual(["text-start", "text-delta", "text-end", "finish"]);
  });

  it("passes the user's stop on to the provider", async () => {
    const { model, signal } = hanging(text("Hi"));
    const stop = new AbortController();
    await withStallTimeout(model, 60_000).doStream({ prompt: [], abortSignal: stop.signal } as never);
    stop.abort();
    expect(signal()?.aborted).toBe(true);
  });
});

describe("callModel's chunk limit", () => {
  it("lets a tool run longer than the limit without ending the turn", async () => {
    let n = 0;
    const model = new MockLanguageModelV3({
      doStream: async () => {
        n++;
        const chunks =
          n === 1
            ? [{ type: "tool-call", toolCallId: "c1", toolName: "Build", input: "{}" }, finish("tool-calls")]
            : [...text("Built."), finish("stop")];
        return { stream: simulateReadableStream({ chunks: chunks as never }) };
      },
    });
    // The build takes several times the limit; the old limit failed the step and aborted it.
    let toolSignal: AbortSignal | undefined;
    const build = tool({
      description: "build",
      inputSchema: z.object({}),
      execute: async (_input, { abortSignal }) => {
        toolSignal = abortSignal;
        await new Promise((r) => setTimeout(r, 200));
        return "ok";
      },
    });
    const messages: ModelMessage[] = [{ role: "user", content: "build it" }];
    const result = callModel({ model, messages, tools: { Build: build }, stopWhen: stepCountIs(3), timeout: { chunkMs: 40 } });
    const parts = await readAll(result.fullStream as never);
    expect(parts.filter((p) => p.type === "error")).toEqual([]);
    expect(await result.text).toBe("Built.");
    expect(toolSignal?.aborted ?? false).toBe(false);
  });
});
