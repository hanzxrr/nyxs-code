import { describe, expect, it } from "vitest";
import { dateBucket, DEFAULT_THREAD_PREFS, reminderTime, threadSections } from "../threadPanel";
import type { ThreadEntry } from "../projectDirectory";

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).getTime();
const thread = (id: string, extra: Partial<ThreadEntry> = {}): ThreadEntry => ({
  id, projectId: "p", title: id, threadTitle: id, group: "review", updatedAt: 0, replies: 0, streaming: false, blocked: false, ...extra,
});

describe("the project panel's thread list", () => {
  it("puts a thread in its date group by calendar days", () => {
    const now = at(2026, 11, 5, 9);
    expect(dateBucket(at(2026, 11, 5, 0), now)).toBe("today");
    expect(dateBucket(at(2026, 11, 4, 23), now)).toBe("yesterday");
    expect(dateBucket(at(2026, 10, 29), now)).toBe("thisWeek");
    expect(dateBucket(at(2026, 10, 10), now)).toBe("thisMonth");
    expect(dateBucket(at(2026, 9, 1), now)).toBe("older");
  });

  it("sorts by creation, falling back to the last change for a thread not saved yet", () => {
    const sections = threadSections([thread("old", { createdAt: 1, updatedAt: 50 }), thread("new", { updatedAt: 10 })], {
      prefs: { ...DEFAULT_THREAD_PREFS, sortBy: "created", groupBy: "none" },
      pinned: [],
      query: "",
      now: 100,
    });
    expect(sections).toEqual([{ key: "all", threads: [expect.objectContaining({ id: "new" }), expect.objectContaining({ id: "old" })] }]);
  });

  it("reminds at the same time of day", () => {
    const now = at(2026, 11, 5, 23);
    expect(reminderTime("tomorrow", now)).toBe(at(2026, 11, 6, 23));
    expect(reminderTime("in3Days", now)).toBe(at(2026, 11, 8, 23));
    expect(reminderTime("nextWeek", now)).toBe(at(2026, 11, 12, 23));
  });
});
