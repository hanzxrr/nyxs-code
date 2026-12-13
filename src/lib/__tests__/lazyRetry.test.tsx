// @vitest-environment jsdom
import { Component, Suspense, type ReactNode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lazyRetry, retryFailedLoads } from "@/lib/lazyRetry";

function Hello() {
  return <p>hello</p>;
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <p>broken</p> : this.props.children;
  }
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("lazyRetry", () => {
  it("loads the view on a second try after a failed fetch", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const View = lazyRetry(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("Failed to fetch dynamically imported module");
      return { default: Hello };
    });
    render(
      <Suspense fallback={<p>loading</p>}>
        <View />
      </Suspense>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByText("hello")).toBeTruthy();
    expect(calls).toBe(2);
  });

  it("reloads only once a minute when the view keeps failing", async () => {
    const reload = vi.fn();
    const location = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...location, reload } });
    try {
      sessionStorage.setItem("nyxs.lazyChunkReloadAt", String(Date.now()));
      const failing = vi.fn(async (): Promise<{ default: typeof Hello }> => {
        throw new TypeError("Failed to fetch dynamically imported module");
      });
      const View = lazyRetry(failing);
      vi.spyOn(console, "error").mockImplementation(() => {});
      render(
        <Boundary>
          <Suspense fallback={<p>loading</p>}>
            <View />
          </Suspense>
        </Boundary>,
      );
      expect(await screen.findByText("broken", undefined, { timeout: 3000 })).toBeTruthy();
      expect(reload).not.toHaveBeenCalled();
      expect(failing).toHaveBeenCalledTimes(2);
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: location });
    }
  });

  it("loads again, when asked to, a view that didn't load", async () => {
    vi.useFakeTimers();
    sessionStorage.setItem("nyxs.lazyChunkReloadAt", String(Date.now()));
    vi.spyOn(console, "error").mockImplementation(() => {});
    let works = false;
    const View = lazyRetry(async () => {
      if (!works) throw new TypeError("Failed to fetch dynamically imported module");
      return { default: Hello };
    });
    const ui = (key: string) => <Boundary key={key}><Suspense fallback={<p>loading</p>}><View /></Suspense></Boundary>;
    const { rerender } = render(ui("a"));
    const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    await settle();
    expect(screen.getByText("broken")).toBeTruthy();
    works = true;
    rerender(ui("b"));
    await settle();
    expect(screen.getByText("broken")).toBeTruthy();
    retryFailedLoads();
    rerender(ui("c"));
    await settle();
    expect(screen.getByText("hello")).toBeTruthy();
  });
});
