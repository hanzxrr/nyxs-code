import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn() }));
vi.mock("@/lib/turnWrapUp", () => ({ clearWrapUp: vi.fn(), subscribeWrapUps: vi.fn(), wrapUpStatuses: () => ({}) }));

import { attentionCount } from "@/lib/attentionBadge";

describe("attentionCount", () => {
  it("counts each waiting session once, and a blocked wrap-up only once its turn is over", () => {
    const statuses = {
      a: { line: "Needs the API key", blocked: true, at: 1 },
      b: { line: "Done", blocked: false, at: 1 },
      c: { line: "Which option?", blocked: true, at: 1 },
    };
    expect(attentionCount(new Set(), new Set(["a", "d"]), new Set(["d"]), statuses)).toBe(3);
    expect(attentionCount(new Set(["c"]), new Set(), new Set(), statuses)).toBe(1);
  });

  it("leaves out permissions or questions whose notifications are off", () => {
    const counts = { permission: false, question: true };
    expect(attentionCount(new Set(), new Set(["a"]), new Set(["b"]), {}, counts)).toBe(1);
    expect(attentionCount(new Set(), new Set(["a"]), new Set(["a"]), {}, counts)).toBe(1);
    expect(attentionCount(new Set(), new Set(["a"]), new Set(), {}, counts)).toBe(0);
  });
});
