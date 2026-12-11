// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setTranscriptView } from "@/lib/transcriptView";
import { ReasoningSummary, WorkTrace } from "@/components/message/WorkTrace";

afterEach(() => {
  cleanup();
  act(() => setTranscriptView("normal"));
});

const trace = (
  <WorkTrace
    items={[
      { kind: "reasoning", id: "r1", active: false },
      { kind: "tool", id: "t1", name: "Read", detail: "src/app.ts" },
    ]}
    endMap={new Map([["t1", { status: "ok" }]])}
    streaming={false}
    toolData={{}}
    awaitingPermission={false}
    reasoningData={{ r1: "Checking the entry point" }}
    reasoningTimes={{}}
  />
);

describe("focus transcript view", () => {
  it("hides the steps line and the reasoning that the other views show", () => {
    const { container } = render(
      <>
        {trace}
        <ReasoningSummary text="Weighing two options" seconds={3} />
      </>,
    );
    expect(container.textContent).not.toBe("");

    act(() => setTranscriptView("focus"));
    expect(container.textContent).toBe("");
    expect(screen.queryByRole("button")).toBeNull();

    act(() => setTranscriptView("thinking"));
    expect(screen.getByText(/Checking the entry point/)).toBeTruthy();
  });
});
