// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/** Each block's render reads the transcript view once: counting the reads counts the renders. */
const views = vi.hoisted(() => ({ reads: 0 }));
vi.mock("@/lib/transcriptView", () => ({ useTranscriptView: () => { views.reads++; return "normal"; } }));
import { WorkTrace } from "@/components/message/WorkTrace";
import type { ToolEnd } from "@/components/message/parse";

afterEach(cleanup);

/** A block of finished steps above the one being written, with the message's records as a
 *  streaming tick gives them: every object made anew, the other block's reasoning grown. */
function block(tick: number) {
  return (
    <WorkTrace
      items={[
        { kind: "reasoning", id: "r1", active: false },
        { kind: "tool", id: "t1", name: "Read", detail: "src/app.ts" },
        { kind: "tool", id: "t2", name: "Edit", detail: "src/app.ts" },
      ]}
      endMap={new Map<string, ToolEnd>([["t1", { status: "ok" }], ["t2", { status: "ok" }]])}
      streaming
      toolData={{}}
      awaitingPermission={false}
      reasoningData={{ r1: "Checking the entry point", r2: "Now the tests".repeat(tick + 1) }}
      reasoningTimes={{ r2: { start: 0, end: tick } }}
    />
  );
}

describe("a finished step block while the reply goes on", () => {
  it("doesn't draw again on the ticks of another block's reasoning", () => {
    const { rerender } = render(block(0));
    const first = views.reads;
    for (let tick = 1; tick <= 50; tick++) act(() => rerender(block(tick)));
    expect(views.reads - first).toBe(0);
  });
});
