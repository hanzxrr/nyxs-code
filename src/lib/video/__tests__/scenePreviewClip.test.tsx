// @vitest-environment jsdom
// What is over the scene at each moment in the player: its preview's picture, or nothing.
import { act, cleanup, render } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const at = vi.hoisted(() => ({ frame: 0, held: 0 }));
// Remotion lives in the video runtime, not in the app.
vi.mock("remotion", async () => {
  const { createContext } = await import("react");
  return {
    useCurrentFrame: () => at.frame,
    useBufferState: () => ({ delayPlayback: () => (at.held++, { unblock: () => void at.held-- }) }),
    Internals: { SequenceContext: createContext(null) },
    Freeze: ({ active, frame, children }: { active: boolean; frame: number; children: ReactNode }) => (
      <div data-testid="scene" data-frozen={active ? frame : ""}>
        {children}
      </div>
    ),
  };
});

import type { ScenePreviews } from "../../../../src-tauri/resources/video-template/nyxs/engine/scenePreview";
import type { SceneClip } from "../timelineSchema";

// By name, not with an import: the app's typecheck would follow it to Remotion.
const { PreviewedScene } = await vi.importActual<{
  PreviewedScene: ComponentType<{ clip: SceneClip; visibleFrames: number; previews: ScenePreviews; scene: (onLoaded: () => void) => ReactNode }>;
}>("../../../../src-tauri/resources/video-template/nyxs/engine/scenePreviewClip");

const clip = { id: "s", type: "scene", from: 0, durationInFrames: 60, file: "A", exportName: "A" } as SceneClip;

/** The player's side, with the stretch it has and whether its pictures are decoded. */
class Previews {
  playing = false;
  ready: [number, number] | null = [0, 60];
  decoded = true;
  drawnAt: number | null = null;
  private v = 0;
  private f = new Set<() => void>();
  subscribe = (f: () => void) => {
    this.f.add(f);
    return () => void this.f.delete(f);
  };
  state = () => this.v;
  onPicture = () => () => {};
  covers = (_c: SceneClip, frame: number) => !!this.ready && frame >= this.ready[0] && frame < this.ready[1];
  has = () => this.ready !== null;
  picture = () => (this.decoded ? { displayWidth: 4, displayHeight: 4 } : null);
  liveSoon = (_c: SceneClip, frame: number) => (this.ready && this.playing && this.ready[1] - frame <= 5 && this.ready[1] < 60 ? this.ready[1] : null);
  giveUp = vi.fn();
  drawn = (_id: string, frame: number) => void (this.drawnAt = frame);
  set(o: Partial<Pick<Previews, "playing" | "ready" | "decoded">>) {
    Object.assign(this, o);
    this.v++;
    this.f.forEach((f) => f());
  }
}

let previews: Previews;
const ui = () => (
  <PreviewedScene
    clip={clip}
    visibleFrames={60}
    previews={previews as unknown as ScenePreviews}
    scene={(onLoaded) => {
      onLoaded();
      return <p data-testid="inside" />;
    }}
  />
);
const paints = (n: number) => act(async () => { await vi.advanceTimersByTimeAsync(n * 16 + 1); });
const over = () => document.querySelector<HTMLElement>("[data-nyxs-preview]")?.style.visibility === "visible";
const scene = () => document.querySelector<HTMLElement>("[data-testid=scene]");
/** What kit3d/World.tsx does while its picture isn't drawn. */
const drawing = (on: boolean) => document.querySelector("[data-testid=inside]")?.toggleAttribute("data-nyxs-drawing", on);

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  previews = new Previews();
  at.frame = 0;
  at.held = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a scene clip with a smooth preview", () => {
  it("paused shows the scene and says it is drawn", async () => {
    render(ui());
    await paints(5);
    expect(over()).toBe(false);
    expect(previews.drawnAt).toBe(0);
  });

  it("plays the preview over the scene, which stands still", async () => {
    const view = render(ui());
    await paints(5);
    act(() => previews.set({ playing: true }));
    expect(over()).toBe(true);
    at.frame = 7;
    view.rerender(ui());
    expect(over()).toBe(true);
    expect(scene()?.dataset.frozen).toBe("0");
    expect(at.held).toBe(0);
  });

  it("keeps the picture after a pause until the scene has drawn that frame", async () => {
    const view = render(ui());
    await paints(5);
    act(() => previews.set({ playing: true }));
    at.frame = 20;
    view.rerender(ui());
    act(() => previews.set({ playing: false }));
    drawing(true);
    await paints(40);
    expect(over()).toBe(true);
    expect(scene()?.dataset.frozen).toBe("20");
    drawing(false);
    await paints(5);
    expect(over()).toBe(false);
    expect(previews.drawnAt).toBe(20);
  });

  it("goes the moment the scene is another version", async () => {
    const view = render(ui());
    await paints(5);
    act(() => previews.set({ playing: true }));
    at.frame = 20;
    view.rerender(ui());
    expect(over()).toBe(true);
    act(() => previews.set({ ready: null }));
    expect(over()).toBe(false);
  });

  it("gets the scene ready before a gap and waits for it there", async () => {
    previews.ready = [0, 30];
    const view = render(ui());
    await paints(5);
    act(() => previews.set({ playing: true }));
    at.frame = 26;
    view.rerender(ui());
    expect(scene()?.dataset.frozen).toBe("30");
    expect(over()).toBe(true);
    drawing(true);
    at.frame = 30;
    view.rerender(ui());
    // The last picture stays and the clock waits: neither black nor a frame lost.
    expect(over()).toBe(true);
    expect(at.held).toBe(1);
    drawing(false);
    await paints(2);
    expect(over()).toBe(false);
    expect(at.held).toBe(0);
  });

  it("stops the clock for a picture that isn't decoded, and gives up on one that never comes", async () => {
    render(ui());
    await paints(5);
    previews.decoded = false;
    act(() => previews.set({ playing: true }));
    expect(at.held).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(previews.giveUp).toHaveBeenCalledWith("s");
    expect(at.held).toBe(0);
  });

  it("doesn't keep a scene that was still loading when playback starts", async () => {
    render(ui());
    drawing(true);
    await paints(5);
    act(() => previews.set({ playing: true }));
    expect(scene()).toBeNull();
    expect(over()).toBe(true);
    act(() => previews.set({ playing: false }));
    expect(scene()).not.toBeNull();
  });
});
