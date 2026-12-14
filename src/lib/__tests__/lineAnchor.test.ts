import { describe, expect, it } from "vitest";
import { findLine } from "@/lib/lineAnchor";

const block = (name: string) => [`function ${name}() {`, "  if (!ready) {", "    return;", "  }", `  run("${name}");`, "}", ""];

describe("findLine", () => {
  const old = [...block("a"), ...block("b"), ...block("c")];
  /** The line of `old` that closes b, and the one that returns in it. */
  const [closing, returning] = [12, 9];

  it("follows a line that moved, also one of several equal ones", () => {
    const now = [...block("new"), ...block("a"), ...block("b"), ...block("c")];
    expect(findLine(old, closing, now)).toBe(closing + 7);
    expect(findLine(old, returning, now)).toBe(returning + 7);
    expect(findLine(old, closing, [...block("a"), ...block("b"), ...block("new"), ...block("c")])).toBe(closing);
    // The whole function went below the next one.
    expect(findLine(old, closing, [...block("a"), ...block("c"), ...block("b")])).toBe(closing + 7);
  });

  it("doesn't take another equal line for one that is gone", () => {
    const now = [...block("a"), ...block("c")];
    expect(findLine(old, closing, now)).toBeNull();
    expect(findLine(old, returning, now)).toBeNull();
  });

  it("stays on its line when the ones next to it change, or its indentation does", () => {
    const edited = (line: number) => old.map((l, i) => (i === line ? "  run(other);" : l));
    expect(findLine(old, closing, edited(closing + 2))).toBe(closing);
    expect(findLine(old, closing - 1, edited(closing - 2))).toBe(closing - 1);
    // With the line above a brace changed, it could be a new block's.
    expect(findLine(old, closing, edited(closing - 1))).toBeNull();
    expect(findLine(["{", '  "a": 1', "}"], 0, ["{", '  "b": 1', "}"])).toBe(0);
    expect(findLine(old, returning, old.map((l) => `  ${l}`))).toBe(returning);
    expect(findLine(["a", "b", "c"], 1, ["x", "b", "y", "z"])).toBe(1);
    expect(findLine(["a", "b", "c"], 1, ["a", "bb", "c"])).toBeNull();
  });

  it("works with the stretches a diff leaves out unknown", () => {
    const before = [undefined, undefined, "x = 1", "y = 2", "z = 3", undefined];
    expect(findLine(before, 3, [undefined, undefined, "x = 1", "y = 2", "z = 3", undefined, "more"])).toBe(3);
    expect(findLine(before, 3, [undefined, "x = 1", "y = 2", "z = 3"])).toBe(2);
    expect(findLine(before, 3, [undefined, undefined, undefined, undefined])).toBeNull();
    expect(findLine(before, 0, ["x = 1"])).toBeNull();
  });

  it("gives its line or none, never another, whatever is edited around it", () => {
    let seed = 20261213;
    const below = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 2 ** 32) * n);
    };
    let found = 0;
    let kept = 0;
    for (let run = 0; run < 3000; run++) {
      const names = Array.from({ length: 2 + below(5) }, (_, i) => `f${i}`);
      const before = names.flatMap(block);
      const at = below(before.length);
      if (!before[at]) continue;
      // Each line with the index it had, through a few edits of whole functions and single lines.
      let now = before.map((text, was): { text: string; was: number | null } => ({ text, was }));
      for (let edit = 0; edit <= below(4); edit++) {
        const starts = now.flatMap((l, i) => (l.text.startsWith("function") ? [i] : []));
        const from = starts[below(starts.length)] ?? 0;
        const added = block(`g${run}_${edit}`).map((text) => ({ text, was: null }));
        const kind = below(4);
        if (kind === 0) now = [...now.slice(0, from), ...added, ...now.slice(from)];
        else if (kind === 1) now = now.filter((_, i) => i < from || i >= from + 7);
        else if (kind === 2) now = now.map((l, i) => (i === from + 4 ? { text: `  walk(${edit});`, was: null } : l));
        else now = [...now.slice(0, from + 1), { text: "  log();", was: null }, ...now.slice(from + 1)];
      }
      const truth = now.findIndex((l) => l.was === at);
      const got = findLine(before, at, now.map((l) => l.text));
      if (got !== null) expect(got, `${at} of\n${before.join("\n")}\n---\n${now.map((l) => l.text).join("\n")}`).toBe(truth);
      if (truth !== -1) kept++;
      if (got !== null) found++;
    }
    // It's no use if it always gives up.
    expect(found / kept).toBeGreaterThan(0.9);
  });
});
