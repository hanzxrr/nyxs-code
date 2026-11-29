import { describe, expect, it } from "vitest";
import { cleanProgressLine, FIRST_SUMMARY_MS, MAX_SUMMARIES, SUMMARY_INTERVAL_MS, trackSubagentProgress } from "@/lib/subagentProgress";

const call = (n: number) => ({ kind: "tool-call" as const, callId: `c${n}`, name: "Read", detail: `src/f${n}.ts` });
const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(reply = "Leyendo los archivos de configuración") {
  let clock = 0;
  const prompts: string[] = [];
  const lines: string[] = [];
  const tracker = trackSubagentProgress({
    task: "Find where the config is loaded",
    language: "Spanish",
    summarize: async (prompt) => {
      prompts.push(prompt);
      return reply;
    },
    onSummary: (line) => lines.push(line),
    now: () => clock,
  });
  return { tracker, prompts, lines, at: (ms: number) => (clock = ms) };
}

describe("trackSubagentProgress", () => {
  it("asks nothing for a short agent", async () => {
    const { tracker, prompts, at } = setup();
    at(FIRST_SUMMARY_MS - 1);
    for (let i = 0; i < 10; i++) tracker.note(call(i));
    await flush();
    expect(prompts).toEqual([]);
  });

  it("summarizes a long agent's latest calls in the user's language", async () => {
    const { tracker, prompts, lines, at } = setup();
    tracker.note({ kind: "text", delta: "Voy a mirar la configuración." });
    at(FIRST_SUMMARY_MS);
    tracker.note(call(1));
    tracker.note(call(2));
    await flush();
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("Read: src/f2.ts");
    expect(prompts[0]).toContain("Voy a mirar");
    expect(prompts[0]).toContain("in Spanish");
    expect(lines).toEqual(["Leyendo los archivos de configuración"]);
  });

  it("waits the interval and new calls before asking again, and stops at the cap", async () => {
    const { tracker, prompts, at } = setup();
    let t = FIRST_SUMMARY_MS;
    at(t);
    tracker.note(call(1));
    tracker.note(call(2));
    await flush();
    at(t + SUMMARY_INTERVAL_MS - 1);
    tracker.note(call(3));
    tracker.note(call(4));
    await flush();
    expect(prompts).toHaveLength(1);
    for (let i = 0; i < MAX_SUMMARIES + 3; i++) {
      t += SUMMARY_INTERVAL_MS;
      at(t);
      tracker.note(call(10 + i * 2));
      tracker.note(call(11 + i * 2));
      await flush();
    }
    expect(prompts).toHaveLength(MAX_SUMMARIES);
  });

  it("drops a line that comes back after the agent ended", async () => {
    let release: (text: string) => void = () => {};
    const lines: string[] = [];
    const tracker = trackSubagentProgress({
      task: "t",
      summarize: () => new Promise((r) => (release = r)),
      onSummary: (line) => lines.push(line),
      now: () => FIRST_SUMMARY_MS,
    });
    tracker.note(call(1));
    tracker.note(call(2));
    tracker.stop();
    release("Leyendo");
    await flush();
    expect(lines).toEqual([]);
  });
});

describe("cleanProgressLine", () => {
  it("keeps the first line without quotes, markdown or final period", () => {
    expect(cleanProgressLine('"**Running the tests.**"\nmore')).toBe("Running the tests");
    expect(cleanProgressLine("- Reading the router")).toBe("Reading the router");
    expect(cleanProgressLine("  ")).toBe("");
  });
});
