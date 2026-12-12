// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTranslations } from "@/lib/i18n";
import type { RenderProgress } from "@/lib/video/videoApi";

const fake = vi.hoisted(() => ({ progress: null as ((e: unknown) => void) | null }));
vi.mock("@/lib/video/videoApi", async (original) => ({
  ...(await original<typeof import("@/lib/video/videoApi")>()),
  render: async () => "r1",
  renderCancel: async () => undefined,
  onRenderProgress: async (cb: (e: unknown) => void) => { fake.progress = cb; return () => undefined; },
}));

import { RenderQueue } from "../render/RenderQueue";
import { getRenderJobs, startRender } from "../render/renderJobs";

const t = getTranslations("en-US").videoPanel;
const send = (p: Partial<RenderProgress>) => act(() => fake.progress!({ renderId: "r1", stage: "rendering", progress: 0.1, renderedFrames: 0, totalFrames: 630, graphics: "gpu", webgl: true, ...p }));
const sweep = () => document.querySelector(".compact-sweep");

beforeEach(async () => {
  vi.useFakeTimers({ now: 100_000 });
  await startRender("/w", "gummy", "Gummy · MP4", { compositionId: "Main", codec: "h264", outputName: "gummy" });
  render(<RenderQueue workspace="/w" slug="gummy" onClose={vi.fn()} anchorRef={{ current: null }} />);
});
afterEach(() => {
  act(() => fake.progress!({ renderId: "r1", stage: "cancelled", progress: 0, renderedFrames: 0, totalFrames: 0 }));
  cleanup();
  vi.useRealTimers();
});

describe("a render before its first frame", () => {
  it("says it's preparing the graphics card, with a running clock and no count", () => {
    send({});
    act(() => vi.advanceTimersByTime(14_000));
    expect(document.body.textContent).toContain(`${t.preparingGraphics} · 14 s`);
    // Another event with nothing drawn yet doesn't start the clock over.
    send({ encoder: "h264_nvenc" });
    act(() => vi.advanceTimersByTime(51_000));
    expect(document.body.textContent).toContain(`${t.preparingGraphics} · 1 min 05 s`);
    expect(document.body.textContent).not.toContain("630");
    expect(sweep()).not.toBeNull();
    expect(screen.getByText(t.cancelRender)).toBeTruthy();
  });

  it("goes back to counting with the first frame", () => {
    send({});
    send({ renderedFrames: 189, progress: 0.37 });
    expect(document.body.textContent).toContain(`${t.stages.rendering} · 37% · ${t.framesOf.replace("{a}", "189").replace("{b}", "630")}`);
    expect(sweep()).toBeNull();
    expect(getRenderJobs()[0].preparingSince).toBeUndefined();
  });

  it("doesn't blame the card when the project has no shaders, or it's the CPU that draws", () => {
    send({ webgl: false });
    expect(document.body.textContent).toContain(`${t.preparingRender} · 0 s`);
    send({ graphics: "cpu" });
    expect(document.body.textContent).toContain(t.preparingRender);
  });

  it("leaves the other stages as they were", () => {
    send({ stage: "bundling", progress: 0.05, totalFrames: 0 });
    expect(document.body.textContent).toContain(`${t.stages.bundling} · 5%`);
    expect(sweep()).toBeNull();
  });
});
