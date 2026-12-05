import { describe, expect, it } from "vitest";
import { latestTotals, projectUsage, readTotals, tokenSum, totalsOfMessages, totalsOfTurn, withTurnUsage } from "../projectUsage";

const turn = (inputTokens: number, outputTokens: number, readTokens = 0, creationTokens = 0) => ({ inputTokens, outputTokens, readTokens, creationTokens });

describe("project usage", () => {
  it("takes the cache out of a turn's input, which counts it", () => {
    expect(totalsOfTurn(turn(1000, 200, 600, 300))).toEqual({ input: 100, output: 200, cacheRead: 600, cacheWrite: 300 });
    expect(totalsOfTurn(turn(100, 5, 80, 50))).toEqual({ input: 0, output: 5, cacheRead: 80, cacheWrite: 50 });
  });

  it("adds a turn to the session's totals", () => {
    const chat = { usageTotals: { input: 10, output: 20, cacheWrite: 0, cacheRead: 5 }, messages: [] };
    expect(withTurnUsage(chat, turn(110, 30, 50, 0), ["r1"])).toEqual({ input: 70, output: 50, cacheWrite: 0, cacheRead: 55 });
  });

  it("starts a session saved before it kept totals from its earlier replies, without counting this turn twice", () => {
    const messages = [
      { id: "a", usage: turn(100, 10) },
      { id: "b" },
      // This turn's reply already carries its usage.
      { id: "r1", usage: turn(50, 5) },
    ];
    expect(withTurnUsage({ messages }, turn(50, 5), ["r1"])).toEqual({ input: 150, output: 15, cacheWrite: 0, cacheRead: 0 });
    expect(totalsOfMessages([{}])).toBeUndefined();
  });

  it("keeps the newer of two saved copies", () => {
    const older = { input: 10, output: 5, cacheWrite: 1, cacheRead: 2 };
    const newer = { input: 30, output: 9, cacheWrite: 1, cacheRead: 8 };
    expect(latestTotals(older, newer)).toEqual(newer);
    expect(latestTotals(newer, older)).toEqual(newer);
    expect(latestTotals(undefined, older)).toEqual(older);
    expect(readTotals({ input: "x", output: 4 })).toEqual({ input: 0, output: 4, cacheWrite: 0, cacheRead: 0 });
  });

  it("splits the project's tokens among its sessions, biggest first", () => {
    const { total, rows } = projectUsage([
      { id: "coord", title: "Coordinator", totals: { input: 100, output: 0, cacheWrite: 0, cacheRead: 0 } },
      { id: "t1", title: "Fix", totals: { input: 200, output: 100, cacheWrite: 0, cacheRead: 0 } },
      { id: "t2", title: "Idle", totals: null },
    ]);
    expect(tokenSum(total)).toBe(400);
    expect(rows.map((r) => [r.id, r.tokens, r.share])).toEqual([
      ["t1", 300, 75],
      ["coord", 100, 25],
      ["t2", 0, 0],
    ]);
  });
});
