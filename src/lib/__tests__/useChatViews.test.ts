// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { MAX_BUSY_PREVIEWS, restoreChatViews, toggledView, useChatViews, withoutView, withView } from "@/lib/useChatViews";
import { OPEN_PREVIEW_EVENT, registerPreviewTab } from "@/lib/previewControl";
import { OPEN_DIFF_EVENT } from "@/lib/diffComments";
import { requestShowPane } from "@/lib/showPane";

describe("useChatViews", () => {
  // Each hook saves its views for a reload, and the next one would restore them.
  beforeEach(() => sessionStorage.clear());

  it("gives each chat its own browser when the saved views had two on one slot", () => {
    const views = (slot: string) => ({ open: true, views: ["preview"], previewFile: "", slot, previewStarted: true, usedAt: 1, workspace: null });
    sessionStorage.setItem("nyxs.reload.views", JSON.stringify({ a: views("views-1"), b: views("views-1"), c: views("views-3") }));
    const restored = restoreChatViews();
    const slots = Object.values(restored).map((v) => v.slot);
    expect(new Set(slots).size).toBe(3);
    expect(restored.a.slot).toBe("views-1");
    expect(restored.c.slot).toBe("views-3");
  });

  it("lists the live browsers in one order whichever chat is in front", () => {
    const { result, rerender } = renderHook(({ id }) => useChatViews(id, null, () => null), { initialProps: { id: "x" as string | null } });
    act(() => result.current.patchViews((cur) => withView(cur, "preview")));
    rerender({ id: "y" });
    act(() => result.current.patchViews((cur) => withView(cur, "preview")));
    const order = result.current.previewSlots.map((p) => p.slot);
    rerender({ id: "x" });
    expect(result.current.previewSlots.map((p) => p.slot)).toEqual(order);
    rerender({ id: "y" });
    expect(result.current.previewSlots.map((p) => p.slot)).toEqual(order);
  });

  it("keeps the browser of the chat left behind alive when switching chats", () => {
    const { result, rerender } = renderHook(({ id, ws }) => useChatViews(id, ws, () => ws), {
      initialProps: { id: "a" as string | null, ws: "D:\\p" as string | null },
    });
    act(() => result.current.patchViews((cur) => withView(cur, "preview")));
    const slotA = result.current.currentViews?.slot;
    rerender({ id: "b", ws: "D:\\p" });
    act(() => result.current.patchViews((cur) => withView(cur, "preview")));
    const slotB = result.current.currentViews?.slot;
    expect(slotA).toBeTruthy();
    expect(slotB).toBeTruthy();
    expect(slotA).not.toBe(slotB);
    expect(result.current.previewSlots.map((p) => p.slot).sort()).toEqual([slotA, slotB].sort());
    rerender({ id: "a", ws: "D:\\p" });
    expect(result.current.previewSlots.map((p) => p.slot).sort()).toEqual([slotA, slotB].sort());
  });

  it("starts the browser of a chat in the background out of sight, not in the chat on screen", () => {
    const { result } = renderHook(() => useChatViews("shown", "D:\\shown", (id) => (id === "busy" ? "D:\\mail" : "D:\\shown")));
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_PREVIEW_EVENT, { detail: { chat: "busy" } }));
    });
    // The chat on screen keeps its panel as it was.
    expect(result.current.viewsOpen).toBe(false);
    const busy = result.current.previewSlots.find((p) => p.workspace === "D:\\mail");
    expect(busy).toBeTruthy();
    expect(busy?.slot).not.toBe(result.current.currentViews?.slot);
    // The chat's own agent, on screen, still brings its browser up.
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_PREVIEW_EVENT, { detail: { chat: "shown" } }));
    });
    expect(result.current.openViews).toEqual(["preview"]);
  });

  it("opens the Preview tool's page in the browser of the agent's chat, not in the one on screen", () => {
    const { result } = renderHook(() => useChatViews("shown", "D:\\shown", (id) => (id === "busy" ? "D:\\mail" : "D:\\shown")));
    act(() => result.current.patchViews((cur) => withView(cur, "preview")));
    act(() => result.current.showPreviewOf("busy", "report.html"));
    const shown = result.current.previewSlots.find((p) => p.slot === result.current.currentViews?.slot);
    expect(shown?.previewFile).toBe("");
    expect(result.current.previewSlots.find((p) => p.workspace === "D:\\mail")?.previewFile).toBe("report.html");
    // The chat on screen shows its own.
    act(() => result.current.showPreviewOf("shown", "index.html"));
    expect(result.current.previewSlots.find((p) => p.slot === result.current.currentViews?.slot)?.previewFile).toBe("index.html");
  });

  it("opens a file the agent wrote behind the view the user has in front", () => {
    const { result } = renderHook(() => useChatViews("w", "D:\\w", () => "D:\\w"));
    const slotFile = () => result.current.previewSlots.find((p) => p.slot === result.current.currentViews?.slot)?.previewFile;
    // With nothing on screen the panel comes up with it.
    act(() => result.current.showPreviewOf("w", "D:\\w\\a.html", { auto: true }));
    expect(result.current.openViews).toEqual(["preview"]);
    act(() => result.current.patchViews((cur) => withoutView(cur, "preview")));
    act(() => result.current.openView("diff"));
    act(() => result.current.showPreviewOf("w", "D:\\w\\b.png", { auto: true }));
    expect(result.current.openViews).toEqual(["diff"]);
    expect(result.current.currentViews?.views).toEqual(["diff", "preview"]);
    expect(slotFile()).toBe("D:\\w\\b.png");
  });

  it("leaves the user's tab in front while the agent works in a browser behind it", () => {
    const { result } = renderHook(() => useChatViews("w", "D:\\w", () => "D:\\w"));
    const command = () => act(() => { window.dispatchEvent(new CustomEvent(OPEN_PREVIEW_EVENT, { detail: { chat: "w" } })); });
    command();
    expect(result.current.openViews).toEqual(["preview"]);
    act(() => result.current.openView("terminal"));
    command();
    expect(result.current.openViews).toEqual(["terminal"]);
    expect(result.current.previewSlots).toHaveLength(1);
  });

  it("closes a tab onto the one before it, and the panel with the last; hidden, it keeps them", () => {
    const { result } = renderHook(() => useChatViews("w", "D:\\w", () => "D:\\w"));
    const open = () => [result.current.viewsOpen, result.current.front, result.current.currentViews?.views];
    for (const v of ["diff", "files", "terminal"] as const) act(() => result.current.openView(v));
    act(() => result.current.openView("files"));
    expect(open()).toEqual([true, "files", ["diff", "files", "terminal"]]);
    act(() => result.current.patchViews((cur) => toggledView(cur, "files")));
    expect(open()).toEqual([false, "files", ["diff", "files", "terminal"]]);
    expect(result.current.openViews).toEqual([]);
    act(() => result.current.patchViews((cur) => toggledView(cur, "terminal")));
    expect(open()).toEqual([true, "terminal", ["diff", "files", "terminal"]]);
    act(() => result.current.patchViews((cur) => withoutView(cur, "diff")));
    expect(open()).toEqual([true, "terminal", ["files", "terminal"]]);
    act(() => result.current.patchViews((cur) => withoutView(cur, "terminal")));
    expect(open()).toEqual([true, "files", ["files"]]);
    act(() => result.current.patchViews((cur) => withoutView(cur, "files")));
    expect(open()).toEqual([false, null, []]);
  });

  it("shows the agent's pane in its own chat's panel, and Changes the way the user opens it", () => {
    const { result, rerender } = renderHook(({ id }) => useChatViews(id, "D:/p", () => "D:/p"), { initialProps: { id: "pane-shown" as string | null } });
    act(() => requestShowPane({ chat: "pane-busy", pane: "terminal" }));
    // The chat on screen keeps its panel as it was.
    expect(result.current.viewsOpen).toBe(false);
    act(() => requestShowPane({ chat: "pane-shown", pane: "files" }));
    expect(result.current.openViews).toEqual(["files"]);
    const diffs: (string | undefined)[] = [];
    const onDiff = (e: Event) => diffs.push((e as CustomEvent<string | undefined>).detail);
    window.addEventListener(OPEN_DIFF_EVENT, onDiff);
    act(() => requestShowPane({ chat: "pane-shown", pane: "diff", path: "D:/p/a.ts" }));
    window.removeEventListener(OPEN_DIFF_EVENT, onDiff);
    expect(diffs).toEqual(["D:/p/a.ts"]);
    rerender({ id: "pane-busy" });
    expect(result.current.openViews).toEqual(["terminal"]);
  });

  /** The user goes to each chat in turn and opens its browser. */
  function openBrowsersIn(rerender: (props: { id: string | null; busy: ReadonlySet<string> }) => void, chats: string[], busy: ReadonlySet<string>, result: { current: ReturnType<typeof useChatViews> }) {
    for (const id of chats) {
      rerender({ id, busy });
      act(() => result.current.patchViews((cur) => withView(cur, "preview")));
    }
  }

  const liveSlots = (result: { current: ReturnType<typeof useChatViews> }) => result.current.previewSlots.map((p) => p.slot);

  it("keeps the browser an agent works with in the background while the user opens four others", () => {
    const none: ReadonlySet<string> = new Set();
    const { result, rerender } = renderHook(({ id, busy }) => useChatViews(id, "D:\\p", () => "D:\\p", busy), {
      initialProps: { id: "c1" as string | null, busy: none },
    });
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_PREVIEW_EVENT, { detail: { chat: "agent" } }));
    });
    const agentSlot = result.current.previewSlots.find((p) => p.slot !== result.current.currentViews?.slot)?.slot;
    expect(agentSlot).toBeTruthy();
    openBrowsersIn(rerender, ["c1", "c2", "c3", "c4"], none, result);
    expect(liveSlots(result)).toContain(agentSlot);
    expect(liveSlots(result).length).toBeLessThanOrEqual(5);
  });

  it("keeps the browser of a chat with a turn running, however long ago it was used", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const busy: ReadonlySet<string> = new Set(["agent"]);
      const { result, rerender } = renderHook(({ id, busy }) => useChatViews(id, "D:\\p", () => "D:\\p", busy), {
        initialProps: { id: "c1" as string | null, busy },
      });
      act(() => {
        window.dispatchEvent(new CustomEvent(OPEN_PREVIEW_EVENT, { detail: { chat: "agent" } }));
      });
      const agentSlot = result.current.previewSlots[0]?.slot;
      vi.setSystemTime(1_000_000 + 60 * 60_000);
      openBrowsersIn(rerender, ["c1", "c2", "c3", "c4"], busy, result);
      expect(liveSlots(result)).toContain(agentSlot);
      // Once its turn is over and an hour has passed, it's the first to go.
      rerender({ id: "c4", busy: new Set() });
      expect(liveSlots(result)).not.toContain(agentSlot);
      expect(liveSlots(result)).toHaveLength(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the browser the user is working in when an agent in the background is on it", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const none: ReadonlySet<string> = new Set();
      const busy: ReadonlySet<string> = new Set(["c1"]);
      const { result, rerender } = renderHook(({ id, busy }) => useChatViews(id, "D:\\p", () => "D:\\p", busy), {
        initialProps: { id: "c1" as string | null, busy: none },
      });
      act(() => result.current.patchViews((cur) => withView(cur, "preview")));
      const c1 = result.current.currentViews?.slot;
      vi.setSystemTime(1_000_000 + 60 * 60_000);
      // c1's agent goes on working while the user moves through four other chats.
      openBrowsersIn(rerender, ["c2", "c3", "c4", "c5"], busy, result);
      expect(liveSlots(result)).toContain(c1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("puts a browser with no pages to sleep before one with pages when an agent starts its own", () => {
    const none: ReadonlySet<string> = new Set();
    const { result, rerender } = renderHook(({ id, busy }) => useChatViews(id, "D:\\p", () => "D:\\p", busy), {
      initialProps: { id: "p2" as string | null, busy: none },
    });
    const slots: Record<string, string> = {};
    for (const id of ["p2", "p3", "empty", "p4"]) {
      rerender({ id, busy: none });
      act(() => result.current.patchViews((cur) => withView(cur, "preview")));
      slots[id] = result.current.currentViews!.slot;
    }
    const tab = (kind: "external" | "empty") => ({
      info: () => ({ kind, url: kind === "empty" ? "" : "https://mail.example.com" }),
      navigate: async () => "",
      reload: async () => "",
      exec: async () => "",
      bounds: () => null,
      capture: async () => ({ data: "", width: 1, height: 1, sourceWidth: 1, sourceHeight: 1 }),
      onScreen: () => false,
    });
    const offs = [
      registerPreviewTab(slots.p2, "t", tab("external")),
      registerPreviewTab(slots.p3, "t", tab("external")),
      registerPreviewTab(slots.empty, "t", tab("empty")),
      registerPreviewTab(slots.p4, "t", tab("external")),
    ];
    try {
      act(() => {
        window.dispatchEvent(new CustomEvent(OPEN_PREVIEW_EVENT, { detail: { chat: "agent" } }));
      });
      const live = liveSlots(result);
      expect(live).toHaveLength(4);
      expect(live).toEqual(expect.arrayContaining([slots.p2, slots.p3, slots.p4]));
      expect(live).not.toContain(slots.empty);
    } finally {
      offs.forEach((off) => off());
    }
  });

  it("doesn't grow without end when every chat's agent is on its browser", () => {
    const chats = Array.from({ length: 12 }, (_, i) => `busy-${i}`);
    const busy: ReadonlySet<string> = new Set(chats);
    const { result } = renderHook(() => useChatViews("shown", "D:\\p", () => "D:\\p", busy));
    for (const chat of chats) {
      act(() => {
        window.dispatchEvent(new CustomEvent(OPEN_PREVIEW_EVENT, { detail: { chat } }));
      });
    }
    expect(result.current.previewSlots).toHaveLength(MAX_BUSY_PREVIEWS);
  });

  it("doesn't give a new chat the slot of a deleted chat whose tabs are still saved", () => {
    sessionStorage.setItem("nyxs.reload.browser:views-900", JSON.stringify({ tabs: [{ id: "tab-1", fresh: false }], activeId: "tab-1", pages: {} }));
    const { result } = renderHook(() => useChatViews("new", null, () => null));
    act(() => result.current.patchViews((cur) => withView(cur, "preview")));
    expect(Number(/\d+$/.exec(result.current.currentViews?.slot ?? "")?.[0])).toBeGreaterThan(900);
  });
});
