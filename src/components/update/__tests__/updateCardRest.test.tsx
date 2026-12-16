// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn(async () => null) }));

const { UpdateCard } = await import("../UpdateCard");
const { IDLE_MS } = await import("@/lib/windowInFront");
import type { CardSlide } from "@/lib/updateCard";

const slide = (title: string): CardSlide => ({ title: { "en-US": title }, desc: { "en-US": "" }, scene: { kind: "icon", icon: "zap" } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("holds its demos still once nobody is using Nyxs, and goes on at the first input", async () => {
  const card = render(
    <UpdateCard version="1.0.0" slides={[slide("One"), slide("Two")]} lang="en-US" status="available" progress={0} onInstall={() => {}} onDismiss={() => {}} onRetry={() => {}} />,
  );
  const root = () => card.container.querySelector("[data-update-card]")!;
  expect(root().className).not.toContain("animation-play-state:paused");

  await act(async () => void (await vi.advanceTimersByTimeAsync(IDLE_MS + 1000)));
  expect(root().className).toContain("animation-play-state:paused");
  const shown = screen.getByRole("tab", { selected: true }).getAttribute("aria-label");
  // Resting, the slides don't turn.
  await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
  expect(screen.getByRole("tab", { selected: true }).getAttribute("aria-label")).toBe(shown);

  await act(async () => void window.dispatchEvent(new Event("pointermove")));
  expect(root().className).not.toContain("animation-play-state:paused");
});
