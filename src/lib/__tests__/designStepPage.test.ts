import { beforeEach, describe, expect, it } from "vitest";
import { resetArtifactsForTests } from "@/lib/artifacts/artifactStore";
import { asOneStep, boardPage, designSnapshot, editDesign, knowBoardPage, openDesign, redoDesign, resetDesignForTests, saveBoardPage, stepPage, undoDesign } from "@/lib/artifacts/design/designStore";
import type { NoteItem } from "@/lib/artifacts/design/model";

const note = (id: string): NoteItem => ({ kind: "note", id, style: "note", x: 0, y: 0, w: 240, h: 40, text: "", size: 14, color: "default", fill: "default" });

beforeEach(async () => {
  resetDesignForTests();
  resetArtifactsForTests([{ id: "d1", name: "Landing", type: "design", createdAt: 1, updatedAt: 1, openedAt: 1, version: 1 }], [], { d1: ["<!doctype html><html><body><h1>Hola</h1></body></html>"] });
  await openDesign("d1");
  editDesign((d) => ({ ...d, pages: [...d.pages, { ...d.pages[0], id: "page-2", name: "Second", items: [] }] }));
});

describe("the page an undo step is on", () => {
  it("names the one page a step changes", () => {
    editDesign((d) => ({ ...d, pages: d.pages.map((p) => (p.id === "page-2" ? { ...p, items: [note("n1")] } : p)) }));
    expect(stepPage("undo")).toBe("page-2");
  });

  it("has none for a page added or removed", () => {
    expect(stepPage("undo")).toBeNull();
  });

  it("follows the step to redo", async () => {
    editDesign((d) => ({ ...d, pages: d.pages.map((p) => (p.id === "page-2" ? { ...p, items: [note("n1")] } : p)) }));
    await undoDesign();
    expect(designSnapshot().doc!.pages[1].items).toHaveLength(0);
    expect(stepPage("redo")).toBe("page-2");
  });
});

describe("an operation on several artboards", () => {
  it("undoes and redoes as one step", async () => {
    knowBoardPage("b1", "<p>one</p>");
    knowBoardPage("b2", "<p>two</p>");
    await asOneStep(async () => {
      await saveBoardPage("b1", "<p>ONE</p>");
      await saveBoardPage("b2", "<p>TWO</p>");
    });
    expect(await boardPage("b1")).toBe("<p>ONE</p>");
    await undoDesign();
    expect(await boardPage("b1")).toBe("<p>one</p>");
    expect(await boardPage("b2")).toBe("<p>two</p>");
    await redoDesign();
    expect(await boardPage("b2")).toBe("<p>TWO</p>");
    expect(await boardPage("b1")).toBe("<p>ONE</p>");
  });
});
