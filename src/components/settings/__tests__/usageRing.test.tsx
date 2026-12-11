// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

// jsdom has no PointerEvent: without one, the pointer's position is lost.
if (!("PointerEvent" in window)) (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = class extends MouseEvent {};

const { UsageAnalytics } = await import("../usage/UsageAnalytics");

afterEach(cleanup);

const group = (provider: string, tokens: number) => ({ id: provider, provider, model: "", tokens, turns: 1, costUsd: 0 });
const summary = {
  days: [{ day: "2026-12-10", tokens: 1000, costUsd: 0 }],
  tokens: 1000,
  split: { input: 400, output: 100, cacheRead: 500, cacheWrite: 0 },
  turns: 2,
  costUsd: 0,
  activeDays: 1,
  peak: { day: "2026-12-10", tokens: 1000 },
  longestMs: 0,
  byProvider: [group("anthropic", 750), group("openai", 250)],
  byModel: [],
};

describe("the token distribution ring", () => {
  it("names the slice under the pointer in the middle and below, and lets go on leaving", async () => {
    const { container } = render(<UsageAnalytics summary={summary} rangeControl={null} />);
    const ring = container.querySelector("svg[overflow='visible']")!.parentElement!;
    expect(screen.queryByRole("status")).toBeNull();
    // jsdom puts the ring at 0,0: straight above the middle is the first slice's first tick.
    await act(async () => { fireEvent.pointerMove(ring, { clientX: 120, clientY: 120 - 97 }); });
    // Only the tick under the pointer reaches out all the way, its neighbours a little, the rest
    // not at all, and none of them into the ring.
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    const lines = [...ring.querySelectorAll("line")];
    const length = (l: Element) => Math.hypot(+l.getAttribute("x2")! - +l.getAttribute("x1")!, +l.getAttribute("y2")! - +l.getAttribute("y1")!);
    expect(length(lines[0])).toBeCloseTo(26 + 22, 0);
    expect(length(lines[1])).toBeCloseTo(26 + 22 * 0.3, 0);
    expect(length(lines[2])).toBeCloseTo(26, 0);
    expect(length(lines[60])).toBeCloseTo(26, 0);
    for (const l of lines) expect(Math.hypot(+l.getAttribute("x1")! - 120, +l.getAttribute("y1")! - 120)).toBeCloseTo(84, 0);
    const label = screen.getByRole("status");
    expect(label.textContent).toContain("750");
    expect(ring.textContent).toContain("75%");
    // Just left of the top is the end of the ring: the second slice.
    await act(async () => { fireEvent.pointerMove(ring, { clientX: 120 - 20, clientY: 120 - 95 }); });
    expect(screen.getByRole("status").textContent).toContain("250");
    expect(ring.textContent).toContain("25%");
    await act(async () => { fireEvent.pointerLeave(ring); });
    expect(screen.queryByRole("status")).toBeNull();
  });
});
