import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetArtifactsForTests } from "@/lib/artifacts/artifactStore";
import { designSnapshot, editDesign, noteLaunch, openDesign, resetDesignForTests } from "@/lib/artifacts/design/designStore";
import { normalizeDesign } from "@/lib/artifacts/design/model";

beforeEach(async () => {
  resetDesignForTests();
  resetArtifactsForTests([{ id: "d1", name: "Landing", type: "design", createdAt: 1, updatedAt: 1, openedAt: 1, version: 1 }], [], { d1: ["<!doctype html><html><body><h1>Hola</h1></body></html>"] });
  await openDesign("d1");
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("where a design opens", () => {
  it("is written with the design's next save, not on its own", () => {
    noteLaunch({ view: "focused", board: "main" });
    vi.runAllTimers();
    expect(designSnapshot().doc!.launch).toBeUndefined();
    editDesign((d) => ({ ...d, cover: "main" }));
    vi.runAllTimers();
    expect(designSnapshot().doc!.launch).toEqual({ view: "focused", board: "main" });
  });

  it("is read back from a saved design, and dropped when it's malformed", () => {
    const base = { version: 1, pages: [{ id: "page-1", name: "Page 1", items: [] }], comments: [] };
    expect(normalizeDesign({ ...base, launch: { view: "canvas", page: "page-1" } })?.launch).toEqual({ view: "canvas", page: "page-1" });
    expect(normalizeDesign({ ...base, launch: { view: "focused" } })?.launch).toBeUndefined();
  });
});
