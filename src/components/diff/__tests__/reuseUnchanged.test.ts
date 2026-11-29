import { describe, expect, it } from "vitest";
import { reuseUnchanged, type DiffFile } from "../parse";

const file = (path: string, text: string): DiffFile => ({
  path,
  added: 1,
  removed: 0,
  hunks: [{ oldStart: 1, oldCount: 0, newStart: 1, newCount: 1, rows: [{ type: "add", text, newLn: 1 }] }],
});

describe("reuseUnchanged", () => {
  it("keeps the old list when nothing changed", () => {
    const prev = [file("a.ts", "x"), file("b.ts", "y")];
    expect(reuseUnchanged(prev, [file("a.ts", "x"), file("b.ts", "y")])).toBe(prev);
  });

  it("keeps unchanged files and takes the changed ones", () => {
    const prev = [file("a.ts", "x"), file("b.ts", "y")];
    const next = reuseUnchanged(prev, [file("a.ts", "x"), file("b.ts", "z")]);
    expect(next).not.toBe(prev);
    expect(next[0]).toBe(prev[0]);
    expect(next[1].hunks[0].rows[0].text).toBe("z");
  });

  it("follows a new order and dropped files", () => {
    const prev = [file("a.ts", "x"), file("b.ts", "y")];
    const next = reuseUnchanged(prev, [file("b.ts", "y")]);
    expect(next).toHaveLength(1);
    expect(next[0]).toBe(prev[1]);
  });
});
