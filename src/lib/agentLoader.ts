// The agent (src/lib/ai.ts and all it brings: the turn, its tools, the model clients, the other
// CLIs) loads apart from the app, which starts faster without it. It comes in the background
// once the app is on screen, and whatever needs it first waits for it here.
import { whenSplashGone } from "./splash";

type Agent = typeof import("./ai");

let loading: Promise<Agent> | null = null;

/** The agent, loaded the first time it's asked for. A load that fails is tried again next time. */
export function loadAgent(): Promise<Agent> {
  loading ??= import("./ai").catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** Loads the agent once the splash has gone and the page is idle, so the first message doesn't
 *  wait for it and the start-up isn't slowed by it. */
export function preloadAgent(): void {
  whenSplashGone(() => {
    const load = () => void loadAgent().catch(() => undefined);
    if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(load, { timeout: 3000 });
    else window.setTimeout(load, 500);
  });
}
