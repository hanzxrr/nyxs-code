// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { DEFAULT_CLEANUP_PERIOD_DAYS } from "@/lib/configSchema";

const invoke = vi.hoisted(() => vi.fn(async (_cmd: string, _args?: unknown) => ({ sessionsDeleted: 0 })));
vi.mock("@/lib/ipc", () => ({ invoke }));
vi.mock("@/lib/settingsRuntime", () => ({ getMergedSettings: async () => ({}) }));
vi.mock("@/lib/sessionStorage", () => ({ listSessionsByState: async () => ({ active: [], archived: [] }) }));
vi.mock("@/lib/workspace", () => ({ loadRecentWorkspaces: () => [] }));
vi.mock("@/lib/sessionPrs", () => ({ readSessionPrs: async () => [] }));

import { useSessionList } from "@/lib/useSessionList";

afterEach(cleanup);

// The backend empties the trash and takes away the copies of deleted sessions when asked for this.
it("asks for the clean-up once per start, with nothing deleted nor any session open", async () => {
  const { rerender } = renderHook(({ ws, idle }) => useSessionList(ws, idle), { initialProps: { ws: null as string | null, idle: true } });
  const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));
  await settle();
  rerender({ ws: "D:/app", idle: false });
  await settle();
  rerender({ ws: "D:/app", idle: true });
  await settle();
  const asked = invoke.mock.calls.filter(([cmd]) => cmd === "nyxs_cleanup_old_sessions");
  expect(asked).toEqual([["nyxs_cleanup_old_sessions", { periodDays: DEFAULT_CLEANUP_PERIOD_DAYS }]]);
});
