import { diffLines as packageDiffLines, structuredPatch } from "diff";
import { describe, expect, it } from "vitest";
import { diffLines, MAX_DIFF_STEPS, MAX_DIFF_WORK, patchHunks, splitLines, type LineChange } from "@/lib/lineDiff";
import { acceptHunk, computeHunks, rejectHunk } from "@/lib/review/hunks";

/** Always the same numbers, so a failure can be run again. */
function randomFrom(seed: number): (below: number) => number {
  let s = seed;
  return (below) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 2 ** 32) * below);
  };
}

/** A pair of texts with few different lines, so that many diffs are equally short, and with every
 *  kind of line ending, empty texts, a BOM and lines outside ASCII among them. */
function randomPair(rnd: (below: number) => number): [string, string] {
  const kinds = 1 + rnd(8);
  const words = ["a", "", "ñandú", "}", "\t日本", "🦝", "a ", "﻿b", "c\rd"];
  const eols = [["\n"], ["\r\n"], ["\n", "\r\n"]][rnd(3)];
  const line = () => words[rnd(kinds)] + eols[rnd(eols.length)];
  const end = (text: string) => (rnd(3) ? text : text.replace(/\r?\n$/, ""));
  const old = Array.from({ length: rnd(30) }, line);
  const next = rnd(4)
    ? old.flatMap((l) => [[l], [l], [l], [], [line()], [l, line()]][rnd(6)])
    : Array.from({ length: rnd(30) }, line);
  return [end(old.join("")), end(next.join(""))];
}

const PAIRS = (() => {
  const rnd = randomFrom(20261213);
  return Array.from({ length: 4000 }, () => randomPair(rnd));
})();

const big = (lines: number, changed: (i: number) => boolean): [string, string] => {
  const line = (i: number, tag: string) => (i % 7 === 0 ? "\n" : i % 11 === 0 ? "  }\n" : `  ${tag}(${i});\n`);
  const all = (f: (i: number) => string) => Array.from({ length: lines }, (_, i) => f(i)).join("");
  return [all((i) => line(i, "before")), all((i) => line(i, changed(i) ? "after" : "before"))];
};

describe("diffLines", () => {
  const same = ([a, b]: [string, string]) => {
    const expected = packageDiffLines(a, b).map((c) => [c.added ? "add" : c.removed ? "del" : "context", c.value, c.count]);
    expect(diffLines(a, b).map((c) => [c.type, c.lines.join(""), c.lines.length])).toEqual(expected);
  };

  it("finds the same changes as the diff package, also where several are as short", () => {
    for (const pair of PAIRS) same(pair);
  });

  it("finds the same changes in big files", () => {
    const rnd = randomFrom(7);
    same(big(1500, () => rnd(10) === 0));
    same(big(1500, () => rnd(10) < 3));
    same(big(600, () => true));
    same(["", big(600, () => true)[1]]);
    same([big(600, () => true)[0], ""]);
  });

  describe("past the longest search", () => {
    const texts = (changes: LineChange[]) => [
      changes.filter((c) => c.type !== "add").flatMap((c) => c.lines).join(""),
      changes.filter((c) => c.type !== "del").flatMap((c) => c.lines).join(""),
    ];
    const count = (changes: LineChange[], type: LineChange["type"]) =>
      changes.filter((c) => c.type === type).reduce((n, c) => n + c.lines.length, 0);

    it("still finds the fewest changes when they are spread over the file", () => {
      const lines = MAX_DIFF_STEPS * 3;
      const changed = (i: number) => i % 3 === 0;
      const [a, b] = big(lines, changed);
      const changes = diffLines(a, b);
      expect(texts(changes)).toEqual([a, b]);
      // Each changed line is unlike any other: the fewest is one removal and one addition each.
      const expected = Array.from({ length: lines }, (_, i) => i).filter((i) => changed(i) && i % 7 !== 0 && i % 11 !== 0).length;
      expect(expected * 2).toBeGreaterThan(MAX_DIFF_STEPS);
      expect(count(changes, "add")).toBe(expected);
      expect(count(changes, "del")).toBe(expected);
    });

    it("gives either text back from a file rewritten from top to bottom", () => {
      // Enough searches to spend all the work: each looks at about MAX_DIFF_STEPS² / 2 diagonals.
      const lines = (2 * MAX_DIFF_WORK) / MAX_DIFF_STEPS;
      const old = Array.from({ length: lines }, (_, i) => `old ${i}\n`).join("");
      const next = Array.from({ length: lines }, (_, i) => `new ${i}\n`).join("") + "same 1\nsame 2\n";
      const changes = diffLines(old + "same 1\nsame 2\n", next);
      expect(texts(changes)).toEqual([old + "same 1\nsame 2\n", next]);
      expect([count(changes, "del"), count(changes, "add")]).toEqual([lines, lines]);
      expect(changes[changes.length - 1]).toEqual({ type: "context", lines: ["same 1\n", "same 2\n"] });
    });
  });
});

describe("patchHunks", () => {
  it("groups them as the diff package does", () => {
    for (const [a, b] of PAIRS) {
      const expected = structuredPatch("f", "f", a, b, undefined, undefined, { context: 3 }).hunks;
      expect(patchHunks(diffLines(a, b), 3)).toEqual(expected.map(({ oldStart, newStart, lines }) => ({ oldStart, newStart, lines })));
    }
  });
});

describe("the blocks of a review", () => {
  it("give back either file byte for byte, whichever is accepted or rejected", () => {
    for (const [base, current] of PAIRS) {
      const hunks = computeHunks(base, current).reverse();
      let rejected = current;
      let accepted = base;
      for (const h of hunks) {
        rejected = rejectHunk(base, rejected, h);
        accepted = acceptHunk(accepted, current, h);
      }
      expect(rejected).toBe(base);
      expect(accepted).toBe(current);
    }
  });

  it("change only their own lines when one is taken alone", () => {
    for (const [base, current] of PAIRS.slice(0, 1000)) {
      const hunks = computeHunks(base, current);
      for (const h of hunks) {
        const b = splitLines(base);
        const c = splitLines(current);
        const next = splitLines(rejectHunk(base, current, h));
        const back = h.oldEnd - h.oldStart;
        expect(next.slice(0, h.newStart)).toEqual(c.slice(0, h.newStart));
        expect(next.slice(h.newStart, h.newStart + back)).toEqual(b.slice(h.oldStart, h.oldEnd));
        expect(next.slice(h.newStart + back)).toEqual(c.slice(h.newEnd));
      }
    }
  });
});
