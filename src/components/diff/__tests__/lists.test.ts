import { describe, expect, it } from "vitest";
import { stretches } from "../stretches";
import { buildTree, treeRows } from "../tree";
import type { DiffFile } from "../parse";

const file = (path: string): DiffFile => ({ path, added: 1, removed: 0, hunks: [] });
const name = (s: string) => s;

describe("stretches", () => {
  const many = Array.from({ length: 5000 }, (_, i) => `src/file${i}.ts`);

  it("leaves a normal list whole", () => {
    expect(stretches(many.slice(0, 300), name)).toEqual([{ key: "", items: many.slice(0, 300) }]);
    expect(stretches([], name)).toEqual([{ key: "", items: [] }]);
  });

  it("splits a long one into short stretches, in order and with nothing left out", () => {
    const parts = stretches(many, name);
    expect(parts.flatMap((p) => p.items)).toEqual(many);
    expect(new Set(parts.map((p) => p.key)).size).toBe(parts.length);
    expect(parts.length).toBeGreaterThan(80);
    expect(Math.max(...parts.map((p) => p.items.length))).toBeLessThan(350);
  });

  it("keeps the other stretches as they were when a file comes or goes", () => {
    const before = stretches(many, name);
    const after = stretches([...many.slice(0, 2500), "src/new.ts", ...many.slice(2501)], name);
    const same = after.filter((p) => before.some((b) => b.key === p.key && b.items.join() === p.items.join()));
    expect(same.length).toBeGreaterThanOrEqual(before.length - 3);
  });
});

describe("the tree's rows", () => {
  const tree = buildTree(["b.ts", "src/lib/a.ts", "src/lib/deep/z.ts", "src/x.ts", "A.ts"].map(file));
  const rows = (folded: string[]) => treeRows(tree, new Set(folded)).map((r) => `${" ".repeat(r.depth)}${r.node.name}`);

  it("go folders first, each with what is inside, but for the folded ones", () => {
    expect(rows([])).toEqual(["src", " lib", "  deep", "   z.ts", "  a.ts", " x.ts", "A.ts", "b.ts"]);
    expect(rows(["src/lib"])).toEqual(["src", " lib", " x.ts", "A.ts", "b.ts"]);
    expect(rows(["src"])).toEqual(["src", "A.ts", "b.ts"]);
  });

  it("tell a file from a folder with its name", () => {
    expect(treeRows(buildTree([file("a"), file("a/b")]), new Set()).map((r) => `${r.depth}${r.node.path}`)).toEqual(["0a", "1a/b", "0a"]);
  });
});
