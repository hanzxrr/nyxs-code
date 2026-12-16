// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("afterStartup", () => {
  async function withSplash() {
    vi.resetModules();
    const el = document.createElement("div");
    el.id = "nyxs-splash";
    document.body.appendChild(el);
    return import("@/lib/splash");
  }

  it("waits for the splash to go, then for the page to be idle", async () => {
    vi.useFakeTimers();
    const { afterStartup, splashGone } = await withSplash();
    const run = vi.fn();
    afterStartup(run);
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).not.toHaveBeenCalled();
    splashGone();
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does nothing once cancelled", async () => {
    vi.useFakeTimers();
    const { afterStartup, splashGone } = await withSplash();
    const run = vi.fn();
    const cancel = afterStartup(run);
    splashGone();
    cancel();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("getSecrets", () => {
  async function store(invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
    vi.resetModules();
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    vi.doMock("@/lib/ipc", () => ({ invoke }));
    return import("@/lib/secureStore");
  }

  it("reads every account in one request, in order", async () => {
    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) =>
      cmd === "nyxs_secret_get_many" ? (args!.accounts as string[]).map((a) => (a === "b" ? "kb" : null)) : null,
    );
    const { getSecrets } = await store(invoke);
    expect(await getSecrets(["a", "b", "c"])).toEqual([null, "kb", null]);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("falls back to one read each on a backend without the batched command", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "nyxs_secret_get_many") throw new Error("command nyxs_secret_get_many not found");
      return args!.account === "a" ? "ka" : null;
    });
    const { getSecrets } = await store(invoke);
    expect(await getSecrets(["a", "b"])).toEqual(["ka", null]);
    expect(invoke.mock.calls.filter(([c]) => c === "nyxs_secret_get")).toHaveLength(2);
  });
});
