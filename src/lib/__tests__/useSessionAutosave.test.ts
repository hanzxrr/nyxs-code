// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { Chat } from "@/lib/chatStore";

const saveSession = vi.fn(async (..._args: unknown[]) => {});
vi.mock("@/lib/sessionStorage", () => ({ saveSession: (...args: unknown[]) => saveSession(...args), sessionWritesDone: async () => {} }));

const { markChatAsOnDisk, useSessionAutosave } = await import("@/lib/useSessionAutosave");
const { finishBeforeClose } = await import("@/lib/beforeClose");

const chatWith = (content: string): Chat => ({
  id: "s1",
  title: "t",
  workspace: "E:/repo",
  messages: [{ id: "m1", role: "assistant", content } as Chat["messages"][number]],
});

function setup() {
  const onSaved = vi.fn();
  const restorableMsgIds = new Set<string>();
  const hook = renderHook(({ chat, others = [] }: { chat: Chat; others?: Chat[] }) =>
    useSessionAutosave({ ready: true, chats: [chat, ...others], activeId: chat.id, restorableMsgIds, withFileHistory: (cs) => cs, onSaved }),
  { initialProps: { chat: chatWith("") } as { chat: Chat; others?: Chat[] } });
  return { ...hook, onSaved };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  saveSession.mockClear();
});

describe("useSessionAutosave", () => {
  it("saves the session once changes stop for a moment", async () => {
    vi.useFakeTimers();
    const { onSaved } = setup();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(saveSession).toHaveBeenCalledOnce();
    expect(onSaved).toHaveBeenCalledOnce();
  });

  it("saves during a long reply, whose chunks keep putting the save off", async () => {
    vi.useFakeTimers();
    const { rerender } = setup();
    for (let i = 0; i < 30; i++) {
      await act(async () => {
        rerender({ chat: chatWith("x".repeat(i + 1)) });
        await vi.advanceTimersByTimeAsync(200);
      });
    }
    expect(saveSession).toHaveBeenCalled();
    // The newest content of the reply when the save went out.
    const saved = saveSession.mock.calls[0][1] as Chat;
    expect(saved.messages[0].content.length).toBeGreaterThan(20);
  });

  it("lists the sessions again after a save mid-reply only for a new session", async () => {
    vi.useFakeTimers();
    const streaming = (content: string): Chat => {
      const c = chatWith(content);
      return { ...c, messages: c.messages.map((m) => ({ ...m, streaming: true })) };
    };
    const { rerender, onSaved } = setup();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(onSaved).toHaveBeenCalledTimes(1);
    for (const text of ["a", "ab"]) {
      rerender({ chat: streaming(text) });
      await act(() => vi.advanceTimersByTimeAsync(1000));
    }
    expect(saveSession).toHaveBeenCalledTimes(3);
    expect(onSaved).toHaveBeenCalledTimes(1);
    rerender({ chat: chatWith("abc") });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(onSaved).toHaveBeenCalledTimes(2);
  });

  const savedIds = () => saveSession.mock.calls.map((c) => `${(c[1] as Chat).id} in ${String(c[0])}`);

  it("saves a chat left while its reply was running, in its own folder", async () => {
    vi.useFakeTimers();
    const { rerender } = setup();
    const other = { ...chatWith("elsewhere"), id: "s2", workspace: "E:/other" };
    const open = chatWith("");
    rerender({ chat: open });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    saveSession.mockClear();
    rerender({ chat: open, others: [other] });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    // Only the one that changed, and once.
    rerender({ chat: open, others: [other] });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(savedIds()).toEqual(["s2 in E:/other"]);
  });

  it("doesn't save chats just read from disk, nor the ones without their messages loaded", async () => {
    vi.useFakeTimers();
    const { rerender } = setup();
    const opened = { ...chatWith("read"), id: "s2" };
    markChatAsOnDisk(opened);
    rerender({ chat: opened, others: [{ ...chatWith(""), id: "s3", messages: [] }] });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(saveSession).not.toHaveBeenCalled();
  });

  it("doesn't save a chat deleted while its save was waiting", async () => {
    vi.useFakeTimers();
    const { rerender } = setup();
    rerender({ chat: { ...chatWith("new"), id: "s2" } });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(savedIds()).toEqual(["s2 in E:/repo"]);
  });

  it("tries a failed save again", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    saveSession.mockRejectedValueOnce(new Error("disk full"));
    const { onSaved } = setup();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(onSaved).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(saveSession).toHaveBeenCalledTimes(2);
    expect(onSaved).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("saves what was waiting before the window closes", async () => {
    vi.useFakeTimers();
    setup();
    await act(async () => {
      await finishBeforeClose();
    });
    expect(saveSession).toHaveBeenCalledOnce();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(saveSession).toHaveBeenCalledOnce();
  });

  it("lets the window close when a save doesn't answer", async () => {
    vi.useFakeTimers();
    saveSession.mockReturnValueOnce(new Promise(() => {}));
    setup();
    const closed = vi.fn();
    void finishBeforeClose().then(closed);
    await act(() => vi.advanceTimersByTimeAsync(3500));
    expect(closed).toHaveBeenCalled();
  });
});
