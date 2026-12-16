import { describe, expect, it } from "vitest";
import { fileHistoryJson } from "@/lib/chatStore";
import type { SerializedFileHistory } from "@/lib/fileHistory";

const snap = (messageId: string, files: string[]) => ({
  messageId,
  trackedFileBackups: Object.fromEntries(files.map((f, i) => [f, { backupFileName: `${f}@v${i + 1}`, version: i + 1 }])),
  timestamp: 0,
  leftAs: {},
});

describe("a chat's file history as saved", () => {
  it("is the same JSON as JSON.stringify, before and after a snapshot is replaced", () => {
    const first = { snapshots: [snap("m1", ["a.ts"]), snap("m2", ["a.ts", "b.ts"])], trackedFiles: ["a.ts", "b.ts"], snapshotSequence: 2 } as SerializedFileHistory;
    expect(fileHistoryJson(first)).toBe(JSON.stringify(first));
    // Replaced, as fileHistory.ts does: a new array with a new last snapshot.
    const next = { ...first, snapshots: [first.snapshots[0], snap("m2", ["a.ts", "b.ts", "c.ts"])], trackedFiles: ["a.ts", "b.ts", "c.ts"] };
    expect(fileHistoryJson(next)).toBe(JSON.stringify(next));
    expect(JSON.parse(fileHistoryJson(next))).toEqual(next);
  });

  it("writes any other shape as it is", () => {
    const odd = { snapshots: [], trackedFiles: [], snapshotSequence: 0, extra: true } as unknown as SerializedFileHistory;
    expect(fileHistoryJson(odd)).toBe(JSON.stringify(odd));
    const missing = { snapshots: [snap("m1", ["a.ts"])] } as unknown as SerializedFileHistory;
    expect(fileHistoryJson(missing)).toBe(JSON.stringify(missing));
  });
});
