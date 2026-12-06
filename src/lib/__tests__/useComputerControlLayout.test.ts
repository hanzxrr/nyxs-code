// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ComputerControlEvent } from "@/lib/useComputerControlLayout";

const events = vi.hoisted(() => ({ handler: null as ((e: { payload: ComputerControlEvent }) => void) | null }));

vi.mock("@tauri-apps/api/event", () => ({
  listen: async (_name: string, handler: (e: { payload: ComputerControlEvent }) => void) => {
    events.handler = handler;
    return () => {
      events.handler = null;
    };
  },
}));

const { useComputerControlLayout } = await import("@/lib/useComputerControlLayout");

/** The app as far as the hook sees it: the session open and the sidebar. */
function setup(open: string | null) {
  const shown: string[] = [];
  const setSidebarOpen = vi.fn();
  const hook = renderHook(({ active }) => useComputerControlLayout(true, setSidebarOpen, active, (id) => shown.push(id)), {
    initialProps: { active: open },
  });
  const send = (payload: ComputerControlEvent) => act(() => events.handler!({ payload }));
  return { hook, shown, setSidebarOpen, send };
}

describe("the window stepping aside while an agent uses the computer", () => {
  beforeEach(() => {
    events.handler = null;
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  });

  it("shows the session using the computer, and the user's again when the agent lets go", async () => {
    const { hook, shown, send } = setup("mine");
    await waitFor(() => expect(events.handler).not.toBeNull());

    send({ on: true, chat: "agent" });
    expect(shown).toEqual(["agent"]);
    expect(hook.result.current).toBe(true);

    hook.rerender({ active: "agent" });
    send({ on: false, chat: null });
    expect(shown).toEqual(["agent", "mine"]);
    expect(hook.result.current).toBe(false);
  });

  it("leaves the session alone when it is already the one using the computer", async () => {
    const { shown, send } = setup("agent");
    await waitFor(() => expect(events.handler).not.toBeNull());

    send({ on: true, chat: "agent" });
    send({ on: false, chat: null });
    expect(shown).toEqual([]);
  });

  it("stays on the session the user opened while the agent worked", async () => {
    const { hook, shown, send } = setup("mine");
    await waitFor(() => expect(events.handler).not.toBeNull());

    send({ on: true, chat: "agent" });
    hook.rerender({ active: "another" });
    send({ on: false, chat: null });
    expect(shown).toEqual(["agent"]);
  });

  it("shows nothing new when the agent's session couldn't be told", async () => {
    const { shown, setSidebarOpen, send } = setup("mine");
    await waitFor(() => expect(events.handler).not.toBeNull());

    send({ on: true, chat: null });
    expect(shown).toEqual([]);
    expect(setSidebarOpen).toHaveBeenCalledWith(false);
  });
});
