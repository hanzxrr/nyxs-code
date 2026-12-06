// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DesignEditor } from "@/components/artifacts/design/DesignEditor";
import { resetArtifactsForTests } from "@/lib/artifacts/artifactStore";
import { designSnapshot, resetDesignForTests } from "@/lib/artifacts/design/designStore";
import { getTranslations } from "@/lib/i18n";
import type { Artifact } from "@/lib/artifacts/types";

const t = getTranslations("en-US").design;

class NoopObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}

const blank = '<!doctype html><html data-nyxs-blank="design"><body><main><p>Empty</p></main></body></html>';
const page = '<!doctype html><html><body><h1>Hola</h1></body></html>';

const design = (id: string): Artifact => ({ id, name: "Landing", type: "design", createdAt: 1, updatedAt: 1, openedAt: 1, version: 1 });

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoopObserver);
  HTMLElement.prototype.setPointerCapture = () => {};
  localStorage.clear();
  sessionStorage.clear();
  resetDesignForTests();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open(html: string) {
  resetArtifactsForTests([design("d1")], [], { d1: [html] });
  const view = render(<DesignEditor artifactId="d1" />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  return view;
}

describe("DesignEditor", () => {
  it("opens a blank design as Claude's empty canvas, and adds an artboard", async () => {
    await open(blank);
    expect(screen.getByText(t.emptyCanvas)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t.addArtboard }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByRole("button", { name: t.artboardLabel.replace("{title}", "Artboard 1") })).toBeTruthy();
    // The new artboard is selected: the inspector shows its size.
    expect(screen.getByLabelText(t.artboardWidth)).toHaveProperty("value", "800");
    expect(designSnapshot().doc?.pages[0].items).toHaveLength(1);
  });

  it("shows the artifact's own page as an artboard, with its tools and panel", async () => {
    await open(page);
    expect(screen.getByRole("button", { name: t.artboardLabel.replace("{title}", "Landing") })).toBeTruthy();
    expect(screen.getByRole("toolbar", { name: t.tools })).toBeTruthy();
    for (const name of [t.select, t.hand, t.text, t.artboard, t.note, t.pencil, t.shapes]) expect(screen.getByRole("button", { name })).toBeTruthy();
    for (const name of [t.properties, t.layers, t.code, t.tweaks, t.theme]) expect(screen.getByRole("tab", { name })).toBeTruthy();
    expect(screen.getByText(t.nothingSelected)).toBeTruthy();
  });

  it("switches tools by key and undoes an edit with Ctrl+Z", async () => {
    const view = await open(blank);
    const root = view.container.querySelector("[data-design-editor]") as HTMLElement;
    fireEvent.keyDown(root, { key: "n" });
    expect(screen.getByRole("button", { name: t.note }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.keyDown(root, { key: "r" });
    expect(screen.getByRole("toolbar", { name: t.shapes })).toBeTruthy();
    fireEvent.keyDown(root, { key: "Escape" });
    expect(screen.getByRole("button", { name: t.select }).getAttribute("aria-pressed")).toBe("true");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t.addArtboard }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(designSnapshot().doc?.pages[0].items).toHaveLength(1);
    await act(async () => {
      fireEvent.keyDown(root, { key: "z", ctrlKey: true });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(designSnapshot().doc?.pages[0].items).toHaveLength(0);
    expect(screen.getByText(t.emptyCanvas)).toBeTruthy();
  });

  it("comments from the keyboard: each artboard is a button, Enter opens the comment", async () => {
    const view = await open(page);
    const root = view.container.querySelector("[data-design-editor]") as HTMLElement;
    fireEvent.keyDown(root, { key: "c" });
    const target = screen.getByRole("button", { name: t.commentOnArtboard.replace("{name}", "Landing") });
    expect(screen.getByRole("button", { name: t.commentOnCanvas })).toBeTruthy();
    await act(async () => {
      fireEvent.keyDown(target, { key: "Enter" });
      await new Promise((r) => setTimeout(r, 0));
    });
    // The comment box is open, so the keyboard targets step aside.
    expect(screen.queryByRole("button", { name: t.commentOnArtboard.replace("{name}", "Landing") })).toBeNull();
  });

  it("opens an artboard's menu with a right click on its title, even when it wasn't selected", async () => {
    await open(page);
    const title = screen.getByRole("button", { name: t.artboardLabel.replace("{title}", "Landing") });
    await act(async () => {
      fireEvent.pointerDown(title, { button: 2 });
      fireEvent.contextMenu(title, { clientX: 40, clientY: 40 });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByRole("menuitem", { name: t.copyAsSvg })).toBeTruthy();
  });

  it("opens the zoom and page menus with Claude's items", async () => {
    await open(page);
    fireEvent.click(screen.getByRole("button", { name: t.zoom }));
    for (const name of [t.zoomIn, t.zoomOut, t.fit, t.zoomToSelection, t.designGuides]) expect(screen.getByRole(name === t.designGuides ? "menuitemcheckbox" : "menuitem", { name: new RegExp(name) })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("dc-pages"));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: t.newPage }));
      await new Promise((r) => setTimeout(r, 0));
    });
    const doc = designSnapshot().doc!;
    expect(doc.pages.map((p) => p.name)).toEqual(["Page 1", "Page 2"]);
    expect(doc.pages[1].items[0]).toMatchObject({ kind: "artboard", title: "Artboard 1" });
  });
});
