import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/callModel", () => ({ callModel: vi.fn() }));
vi.mock("@/lib/connectorsMcp", () => ({ chatUsedGoogleData: () => false }));
vi.mock("@/lib/modelClient", () => ({ buildModel: vi.fn(), pickHelperModel: vi.fn() }));
vi.mock("@/lib/settingsRuntime", () => ({ getMergedSnapshot: () => ({}) }));
vi.mock("@/lib/promptSuggestion", () => ({ replyText: (s: string) => s.trim() }));

import { cleanRecap, recapTranscript, worthRecapping, type RecapTurn } from "@/lib/sessionRecap";

const long = "x".repeat(800);

describe("worthRecapping", () => {
  it("needs a finished reply after a real conversation", () => {
    const turns: RecapTurn[] = [
      { role: "user", content: "fix the login" },
      { role: "assistant", content: long },
      { role: "user", content: "and the tests" },
      { role: "assistant", content: long },
    ];
    expect(worthRecapping(turns)).toBe(true);
    expect(worthRecapping([...turns.slice(0, 3), { role: "assistant", content: long, streaming: true }])).toBe(false);
    expect(worthRecapping(turns.slice(0, 2))).toBe(false);
    expect(worthRecapping([...turns, { role: "user", content: "next" }])).toBe(false);
  });

  it("skips a short session", () => {
    expect(
      worthRecapping([
        { role: "user", content: "hi" },
        { role: "assistant", content: "hello" },
        { role: "user", content: "ok" },
        { role: "assistant", content: "done" },
      ]),
    ).toBe(false);
  });
});

describe("recapTranscript", () => {
  it("leaves out the app's own notices", () => {
    const text = recapTranscript([
      { role: "user", content: "start" },
      { role: "user", content: "resume prompt", notice: { kind: "resume" } },
      { role: "assistant", content: "went on" },
    ]);
    expect(text).toBe("[User]: start\n\n[Assistant]: went on");
  });
});

describe("cleanRecap", () => {
  it("drops a label, markdown and quotes", () => {
    expect(cleanRecap('Recap: "**Login** fixed.\nTests pass."')).toBe("Login fixed. Tests pass.");
    expect(cleanRecap("NONE")).toBe("");
  });
});
