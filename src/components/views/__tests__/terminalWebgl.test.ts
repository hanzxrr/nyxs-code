import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadWebglRenderer, type WebglAddonLike } from "../terminalWebgl";

/** A WebGL addon with no GPU behind it: what a test needs to make it lose its context. */
class FakeAddon implements WebglAddonLike {
  static made: FakeAddon[] = [];
  loseContext: (() => void) | null = null;
  disposed = 0;
  constructor() { FakeAddon.made.push(this); }
  activate() {}
  dispose() { this.disposed++; }
  onContextLoss(listener: () => void) {
    this.loseContext = listener;
    return { dispose: () => { this.loseContext = null; } };
  }
}

const load = async () => ({ WebglAddon: FakeAddon });
const term = () => ({ loadAddon: vi.fn() });

beforeEach(() => {
  FakeAddon.made = [];
  vi.stubGlobal("WebGL2RenderingContext", class {});
});
afterEach(() => vi.unstubAllGlobals());

describe("the terminal's WebGL renderer", () => {
  it("goes back to the DOM renderer once when the context is lost, and doesn't try again", async () => {
    const t = term();
    const drop = await loadWebglRenderer(t, () => false, load);
    const addon = FakeAddon.made[0];
    expect(t.loadAddon).toHaveBeenCalledWith(addon);
    addon.loseContext?.();
    expect(addon.disposed).toBe(1);
    expect(addon.loseContext).toBeNull();
    // Closing the terminal afterwards doesn't dispose it again, and nothing new is made.
    drop?.();
    expect(addon.disposed).toBe(1);
    expect(FakeAddon.made).toHaveLength(1);
    expect(t.loadAddon).toHaveBeenCalledTimes(1);
  });

  it("keeps the DOM renderer without WebGL, when the addon fails or the terminal closed first", async () => {
    vi.stubGlobal("WebGL2RenderingContext", undefined);
    const noGl = term();
    expect(await loadWebglRenderer(noGl, () => false, load)).toBeNull();
    expect(noGl.loadAddon).not.toHaveBeenCalled();
    vi.stubGlobal("WebGL2RenderingContext", class {});

    const failing = term();
    failing.loadAddon.mockImplementation(() => { throw new Error("Could not create a WebGL2 context"); });
    expect(await loadWebglRenderer(failing, () => false, load)).toBeNull();
    expect(FakeAddon.made[0].disposed).toBe(1);

    const closed = term();
    expect(await loadWebglRenderer(closed, () => true, load)).toBeNull();
    expect(closed.loadAddon).not.toHaveBeenCalled();

    const missing = term();
    expect(await loadWebglRenderer(missing, () => false, () => Promise.reject(new Error("chunk failed")))).toBeNull();
  });
});
