import { expect, it } from "vitest";
import { parseComparison } from "../compare";

const compare = (o: object) => parseComparison(JSON.stringify(o));
const items = [{ name: "Prisma", note: "Gratis" }, "Drizzle"];

it("reads the options, their points and the one recommended", () => {
  const c = compare({ items, rows: [{ label: "Tipos", values: [true, false] }, { label: "Peso", values: ["1 MB"] }, { label: "", values: [1, 2] }], pick: "drizzle" })!;
  expect(c.items).toEqual([{ name: "Prisma", note: "Gratis" }, { name: "Drizzle" }]);
  expect(c.rows).toEqual([
    { label: "Tipos", values: [true, false] },
    { label: "Peso", values: ["1 MB", null] },
  ]);
  expect(c.pick).toBe(1);
});

it("has nothing to compare with one option, five, or no points", () => {
  const rows = [{ label: "a", values: [true] }];
  expect(compare({ items: ["A"], rows })).toBeNull();
  expect(compare({ items: ["A", "B", "C", "D", "E"], rows })).toBeNull();
  expect(compare({ items, rows: [] })).toBeNull();
  expect(compare({ items, rows: [{ label: "a", values: [null, ""] }] })).toBeNull();
});
