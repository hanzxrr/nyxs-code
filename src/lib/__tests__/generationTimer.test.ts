import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelCall } from "@/lib/genSpeed";
import { generationTimer } from "@/lib/turnSupport";

afterEach(() => vi.useRealTimers());

/** Runs `parts` through the timer, each at its time. */
async function timed(parts: [number, Record<string, unknown>][]) {
  vi.useFakeTimers();
  const written: number[] = [];
  const calls: ModelCall[] = [];
  const transform = generationTimer({ onWritten: (n) => written.push(n), onModelCall: (c) => calls.push(c) })({ tools: {}, stopStream: () => {} } as never);
  const writer = transform.writable.getWriter();
  const reader = transform.readable.getReader();
  const passed: unknown[] = [];
  for (const [at, part] of parts) {
    vi.setSystemTime(at);
    void writer.write(part as never);
    passed.push((await reader.read()).value);
  }
  return { written, calls, passed };
}

describe("the generation timer of an API turn", () => {
  it("times each step from its first written piece to its last, not to the end of its tools", async () => {
    const { written, calls, passed } = await timed([
      [0, { type: "start-step" }],
      [400, { type: "reasoning-delta", id: "r", text: "pienso" }],
      [900, { type: "text-delta", id: "t", text: "Leo el archivo." }],
      [1000, { type: "tool-input-start", id: "a", toolName: "Read" }],
      [1500, { type: "tool-input-delta", id: "a", delta: '{"file_path":"a.ts"}' }],
      [1600, { type: "tool-call", toolCallId: "a", toolName: "Read", input: { file_path: "a.ts" } }],
      [1600, { type: "tool-call", toolCallId: "b", toolName: "Glob", input: { pattern: "*" } }],
      [5000, { type: "tool-result", toolCallId: "a" }],
      [6000, { type: "finish-step", usage: { outputTokens: 300 } }],
      [6100, { type: "start-step" }],
      [7000, { type: "text-delta", id: "t2", text: "Listo." }],
      [7000, { type: "finish-step", usage: { outputTokens: 2 } }],
    ]);
    expect(calls).toEqual([{ tokens: 300, ms: 1200 }]);
    // Text, reasoning and tool inputs; the call that came whole counts once.
    expect(written).toEqual([6, 15, 20, JSON.stringify({ pattern: "*" }).length, 6]);
    expect(passed).toHaveLength(12);
  });

  it("leaves out a step the provider reports no tokens for", async () => {
    const { calls } = await timed([
      [0, { type: "text-delta", id: "t", text: "uno" }],
      [2000, { type: "text-delta", id: "t", text: "dos" }],
      [2000, { type: "finish-step", usage: {} }],
    ]);
    expect(calls).toEqual([]);
  });
});
