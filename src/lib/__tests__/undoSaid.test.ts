import { describe, expect, it } from "vitest";
import { undoSaid } from "@/lib/artifacts/design/undoSaid";
import type { DesignDoc } from "@/lib/artifacts/design/model";

const doc = (names: string[], guides: unknown[] = []) =>
  ({ version: 1, pages: names.map((n, i) => ({ id: `p${i}`, name: n, items: i === 0 ? [{ kind: "artboard", id: "a", title: "A", x: 0, y: 0, w: 1, h: 1, guides }] : [] })), comments: [] }) as unknown as DesignDoc;

describe("what an undo or redo is said to have changed", () => {
  it("tells a guide, a page brought back or deleted again, and other page changes", () => {
    expect(undoSaid(doc(["A"]), doc(["A"], [{ kind: "grid" }]), "undo")).toBe("guide");
    expect(undoSaid(doc(["A"]), doc(["A", "B"]), "undo")).toBe("pageDelete");
    expect(undoSaid(doc(["A", "B"]), doc(["A"]), "redo")).toBe("pageDelete");
    expect(undoSaid(doc(["A", "B"]), doc(["A"]), "undo")).toBe("page");
    expect(undoSaid(doc(["A", "B"]), doc(["A", "C"]), "undo")).toBe("page");
    expect(undoSaid(doc(["A"]), doc(["A"]), "undo")).toBeNull();
  });
});
