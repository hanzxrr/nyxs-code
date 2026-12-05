// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { resetProjectDirectoryForTests, setProjectDirectory, type ProjectEntry, type ThreadEntry } from "../projectDirectory";
import { REMINDER_CHECK_MS, resetThreadRemindersForTests, useThreadReminders } from "../threadReminders";
import { threadSettingsOf } from "../sessionFields";
import { resetSessionMarksForTests, sessionMarks } from "@/lib/sessionMarks";
import { notifyThreadReminder } from "@/lib/notify";

vi.mock("@/lib/notify", () => ({ notifyThreadReminder: vi.fn(async () => {}) }));

const publish = (remindAt: number) => {
  const thread: ThreadEntry = {
    id: "t-1", projectId: "p", title: "Fix checkout", threadTitle: "Fix checkout", group: "review", updatedAt: 1, replies: 1, streaming: false, blocked: false,
    settings: { focus: "Bug", remindAt },
  };
  const entry: ProjectEntry = {
    project: { id: "p", name: "Shop", createdAt: 1, repos: [], instructions: "", defaults: { where: "local" }, coordinatorChatId: "c", memoryPath: "" },
    threads: [thread],
    coordinator: { streaming: false, blocked: false },
    dot: null,
  };
  setProjectDirectory([entry], []);
};

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  resetSessionMarksForTests();
  resetThreadRemindersForTests();
  vi.mocked(notifyThreadReminder).mockClear();
});
afterEach(() => {
  cleanup();
  resetProjectDirectoryForTests();
  vi.useRealTimers();
});

describe("a thread's reminder", () => {
  it("fires once it is due: unread, a notification, and the reminder cleared", async () => {
    publish(Date.now() + 10_000);
    const save = vi.fn(async () => {});
    renderHook(() => useThreadReminders(save));
    expect(save).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(REMINDER_CHECK_MS);
    });
    expect(sessionMarks().unread).toEqual(["t-1"]);
    expect(notifyThreadReminder).toHaveBeenCalledWith("Fix checkout", "t-1");
    expect(save).toHaveBeenCalledWith("t-1", { title: "Fix checkout", settings: { focus: "Bug" } });
    // The directory hasn't caught up with the save yet: it doesn't fire again.
    await act(async () => {
      vi.advanceTimersByTime(REMINDER_CHECK_MS);
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("fires on launch when it fell due while the app was closed", () => {
    const save = vi.fn(async () => {});
    renderHook(() => useThreadReminders(save));
    // The threads are listed after the hook mounts.
    act(() => publish(Date.now() - 60_000));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("is kept when the thread's meta is read back", () => {
    expect(threadSettingsOf({ remindAt: 1_800_000_000_000 })).toEqual({ remindAt: 1_800_000_000_000 });
    expect(threadSettingsOf({ remindAt: "soon" })).toBeUndefined();
  });
});
