import { beforeEach, describe, expect, it } from "vitest";
import { artifactById, resetArtifactsForTests } from "@/lib/artifacts/artifactStore";
import { artifactToolFor } from "@/lib/artifacts/artifactTools";
import { beginStep, boardPage, cancelStep, closeDesign, designSnapshot, editDesign, localDesignForTests, openDesign, ownsMainVersion, resetDesignForTests, redoDesign, saveBoardPage, undoDesign } from "@/lib/artifacts/design/designStore";
import { addComment } from "@/lib/artifacts/design/ops";
import { artifactBuiltInName, isArtifactToolName } from "@/lib/artifacts/names";
import type { ArtboardItem } from "@/lib/artifacts/design/model";

const tool = artifactToolFor("design_artboards")!;
const run = (input: Record<string, unknown>) => tool.run({ artifact_id: "d1", ...input }, { chat: "c1" });

beforeEach(async () => {
  resetDesignForTests();
  resetArtifactsForTests([{ id: "d1", name: "Landing", type: "design", createdAt: 1, updatedAt: 1, openedAt: 1, version: 1 }], [], { d1: ["<!doctype html><html><body><h1>Hola</h1></body></html>"] });
  await openDesign("d1");
});

describe("design_artboards", () => {
  it("is one of the artifact tools, built in and through MCP", () => {
    expect(isArtifactToolName("DesignArtboards")).toBe(true);
    expect(artifactBuiltInName("mcp__nyxs-artifacts__design_artboards")).toBe("DesignArtboards");
  });

  it("lists, adds, updates and deletes artboards in the open design, each one undoable", async () => {
    expect(await run({ action: "list" })).toContain('main "Landing" 1440×1024');
    const added = await run({ action: "add", title: "Login", width: 390, height: 844, html: "<p>login</p>", prototype: true });
    const board = designSnapshot().doc!.pages[0].items.find((i): i is ArtboardItem => i.kind === "artboard" && i.title === "Login")!;
    expect(added).toContain(board.id);
    expect(board).toMatchObject({ w: 390, h: 844, x: 1520, interactive: true });
    expect(await boardPage(board.id)).toBe("<p>login</p>");
    await run({ action: "update", artboard_id: board.id, edits: [{ old_string: "login", new_string: "entrar" }], title: "Entrar" });
    expect(await boardPage(board.id)).toBe("<p>entrar</p>");
    expect(designSnapshot().doc!.pages[0].items.find((i) => i.id === board.id)).toMatchObject({ title: "Entrar" });
    await run({ action: "delete", artboard_id: board.id });
    expect(designSnapshot().doc!.pages[0].items.some((i) => i.id === board.id)).toBe(false);
    await undoDesign();
    expect(designSnapshot().doc!.pages[0].items.some((i) => i.id === board.id)).toBe(true);
  });

  it("keeps a row's gaps when an artboard's width changes", async () => {
    await run({ action: "add", title: "A", width: 390, height: 844 });
    await run({ action: "update", artboard_id: "main", width: 390 });
    const boards = designSnapshot().doc!.pages[0].items.filter((i): i is ArtboardItem => i.kind === "artboard");
    expect(boards.map((b) => [b.title, b.x])).toEqual([
      ["Landing", 0],
      ["A", 470],
    ]);
  });

  it("makes and unmakes components", async () => {
    await run({ action: "add", title: "Botón", width: 200, height: 60, html: "<button>{{label}}</button>", component: true });
    const comp = designSnapshot().doc!.pages[0].items.find((i): i is ArtboardItem => i.kind === "artboard" && i.title === "Botón")!;
    expect(comp.component).toBe(true);
    expect(await run({ action: "list" })).toContain('"Botón" 200×60 (component)');
    await run({ action: "update", artboard_id: comp.id, component: false });
    expect(designSnapshot().doc!.pages[0].items.find((i) => i.id === comp.id)).not.toHaveProperty("component", true);
  });

  it("answers and resolves comments as Nyxs", async () => {
    let cid = "";
    editDesign((d) => {
      const r = addComment(d, { pageId: "page-1", x: 0, y: 0, label: "Landing", text: "Más grande", author: "user" })!;
      cid = r.id;
      return r.doc;
    });
    expect(await run({ action: "list" })).toContain(`${cid} on Landing: Más grande`);
    await run({ action: "reply", comment_id: cid, text: "Hecho" });
    await run({ action: "resolve", comment_id: cid });
    expect(designSnapshot().doc!.comments[0]).toMatchObject({ resolved: true, replies: [{ author: "agent", text: "Hecho" }] });
  });

  it("adds on a new page, and refuses other kinds and unknown artboards", async () => {
    await run({ action: "add", new_page: "Móvil", title: "Inicio" });
    const pages = designSnapshot().doc!.pages;
    expect(pages.map((p) => p.name)).toEqual(["Page 1", "Móvil"]);
    expect(pages[1].items).toHaveLength(1);
    await expect(run({ action: "read", artboard_id: "nope" })).rejects.toThrow(/No artboard/);
    resetArtifactsForTests([{ id: "d1", name: "Doc", type: "document", createdAt: 1, updatedAt: 1, openedAt: 1, version: 1 }], [], { d1: ["x"] });
    await expect(run({ action: "list" })).rejects.toThrow(/not a design/);
  });
});

describe("the editor's own saves", () => {
  it("counts the main page's new version as its own from the moment the store announces it", async () => {
    let done = false;
    const saving = saveBoardPage("main", "<p>editado</p>").then(() => {
      done = true;
    });
    let seen = 0;
    for (let i = 0; i < 50 && !seen; i++) {
      await Promise.resolve();
      const v = artifactById("d1")!.version;
      if (v > 1) seen = v;
    }
    expect(seen).toBe(2);
    expect(done).toBe(false);
    expect(ownsMainVersion(seen)).toBe(true);
    await saving;
    expect(ownsMainVersion(2)).toBe(true);
    expect(ownsMainVersion(3)).toBe(false);
  });
});

describe("a design file that doesn't read", () => {
  it("shows the load error and never saves a blank design over it", async () => {
    closeDesign();
    localDesignForTests("d1", "{ this is not json");
    await openDesign("d1");
    expect(designSnapshot()).toMatchObject({ doc: null, loadError: true });
    closeDesign();
    expect(localDesignForTests("d1")).toBe("{ this is not json");
  });
});

describe("Esc during a drag", () => {
  it("puts the design back as it was before the gesture, with nothing to redo", async () => {
    const before = designSnapshot().doc;
    beginStep();
    editDesign((d) => ({ ...d, cover: "moved" }), { merge: true });
    expect(designSnapshot().doc?.cover).toBe("moved");
    cancelStep();
    expect(designSnapshot().doc).toBe(before);
    expect(await redoDesign()).toBe(false);
    expect(await undoDesign()).toBe(false);
  });
});
