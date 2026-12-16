import { expect, it } from "vitest";
import { LruMap } from "@/lib/lruMap";

it("keeps the entries used last and lets the oldest go", () => {
  const m = new LruMap<string, number>(2);
  m.set("a", 1);
  m.set("b", 2);
  // Reading "a" makes "b" the oldest.
  expect(m.get("a")).toBe(1);
  m.set("c", 3);
  expect([...m.keys()].sort()).toEqual(["a", "c"]);
  // Setting an entry again doesn't count twice.
  m.set("c", 4);
  expect(m.size).toBe(2);
  expect(m.get("c")).toBe(4);
  expect(m.get("missing")).toBeUndefined();
});
