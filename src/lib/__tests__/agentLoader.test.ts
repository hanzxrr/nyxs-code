import { beforeEach, describe, expect, it, vi } from "vitest";

const agent = { streamChat: vi.fn() };
vi.mock("@/lib/ai", () => agent);

const splash = { gone: false, waiting: [] as (() => void)[] };
vi.mock("@/lib/splash", () => ({
  whenSplashGone: (run: () => void) => (splash.gone ? run() : splash.waiting.push(run)),
}));

beforeEach(() => {
  vi.resetModules();
  splash.gone = false;
  splash.waiting = [];
});

describe("loading the agent", () => {
  it("loads it once, however many ask", async () => {
    const { loadAgent } = await import("@/lib/agentLoader");
    const [a, b] = await Promise.all([loadAgent(), loadAgent()]);
    expect(a.streamChat).toBe(agent.streamChat);
    expect(b).toBe(a);
  });

  it("tries again after a load that failed", async () => {
    vi.doMock("@/lib/ai", () => {
      throw new Error("chunk failed to load");
    });
    const { loadAgent } = await import("@/lib/agentLoader");
    await expect(loadAgent()).rejects.toThrow();
    vi.doMock("@/lib/ai", () => agent);
    await expect(loadAgent()).resolves.toMatchObject({ streamChat: agent.streamChat });
  });

  it("preloads it only once the splash has gone and the page is idle", async () => {
    const idle: (() => void)[] = [];
    vi.stubGlobal("window", { requestIdleCallback: (run: () => void) => idle.push(run) });
    const { preloadAgent } = await import("@/lib/agentLoader");
    preloadAgent();
    expect(splash.waiting).toHaveLength(1);
    expect(idle).toHaveLength(0);
    splash.waiting[0]();
    expect(idle).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});
