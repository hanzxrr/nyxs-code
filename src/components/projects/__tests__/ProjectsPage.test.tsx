// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ProjectsPage } from "../ProjectsPage";
import { getTranslations } from "@/lib/i18n";
import { resetProjectDirectoryForTests, setProjectDirectory, type ProjectEntry } from "@/lib/projects/projectDirectory";
import type { Project } from "@/lib/projects/types";

const t = getTranslations("en-US").projects;
const tp = t.page;

const project = (id: string, name: string, createdAt: number, extra: Partial<Project> = {}): Project => ({
  id, name, createdAt, repos: [], instructions: "", defaults: { where: "local" }, coordinatorChatId: `c-${id}`, memoryPath: "", ...extra,
});
const entry = (p: Project): ProjectEntry => ({ project: p, threads: [], coordinator: { streaming: false, blocked: false }, dot: null });

function renderPage(projects: Project[], handlers: { onSave?: (p: Project) => Promise<unknown>; onOpen?: (id: string) => void } = {}) {
  setProjectDirectory(projects.map(entry), []);
  const onSave = vi.fn(handlers.onSave ?? (async () => {}));
  const onOpen = vi.fn(handlers.onOpen ?? (() => {}));
  render(
    <ProjectsPage loaded models={[]} defaultModel="m" onOpen={onOpen} onCreate={async () => {}} onSave={onSave} onDelete={async () => {}} />,
  );
  return { onSave, onOpen };
}

const names = (list: HTMLElement) => within(list).getAllByRole("button", { name: /^(?!More options|Pin project|Unpin project)/ }).map((b) => b.textContent);

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  resetProjectDirectoryForTests();
});

describe("the Projects page", () => {
  it("puts pinned projects first under Pinned, and the rest under Recents with archived ones last", () => {
    renderPage([
      project("a", "Shop", 3, { pinned: false, archivedAt: 5 }),
      project("b", "Blog", 2),
      project("c", "Docs", 1, { pinned: false }),
    ]);
    const [pinned, recents] = screen.getAllByRole("list");
    expect(screen.getByRole("heading", { name: tp.pinnedSection })).toBeTruthy();
    expect(screen.getByRole("heading", { name: tp.recentSection })).toBeTruthy();
    expect(names(pinned)).toEqual([expect.stringContaining("Blog")]);
    expect(names(recents)).toEqual([expect.stringContaining("Docs"), expect.stringContaining(`Shop`)]);
    expect(names(recents)[1]).toContain(tp.archived);
  });

  it("shows no section titles when nothing is pinned, as Claude does", () => {
    renderPage([project("a", "Shop", 1, { pinned: false })]);
    expect(screen.queryByRole("heading", { name: tp.pinnedSection })).toBeNull();
    expect(screen.queryByRole("heading", { name: tp.recentSection })).toBeNull();
  });

  it("sorts A to Z and remembers it", () => {
    renderPage([project("a", "Zeta", 2), project("b", "Alpha", 1)]);
    fireEvent.click(screen.getByRole("button", { name: tp.sortLabel }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: tp.sortName }));
    expect(names(screen.getByRole("list"))).toEqual([expect.stringContaining("Alpha"), expect.stringContaining("Zeta")]);
    cleanup();
    renderPage([project("a", "Zeta", 2), project("b", "Alpha", 1)]);
    expect(names(screen.getByRole("list"))[0]).toContain("Alpha");
  });

  it("filters by name from the search", () => {
    renderPage([project("a", "Shop", 2), project("b", "Blog", 1)]);
    fireEvent.click(screen.getByRole("button", { name: tp.searchLabel }));
    fireEvent.change(screen.getByPlaceholderText(tp.search), { target: { value: "blo" } });
    expect(names(screen.getByRole("list"))).toEqual([expect.stringContaining("Blog")]);
    fireEvent.change(screen.getByPlaceholderText(tp.search), { target: { value: "nothing" } });
    expect(screen.getByText(tp.noMatches)).toBeTruthy();
  });

  it("runs the card menu's actions, also by their letters", () => {
    const { onSave } = renderPage([project("a", "Shop", 1)]);
    fireEvent.click(screen.getByRole("button", { name: tp.moreOptions.replace("{name}", "Shop") }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((b) => b.textContent)).toEqual([
      `${tp.unpin}P`, `${tp.markUnread}U`, `${tp.rename}R`, `${tp.notifications}${tp.shortCoordinator}`, `${tp.settings}S`, `${tp.archive}A`, `${tp.delete}D`,
    ]);
    fireEvent.keyDown(document, { key: "a" });
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a", archivedAt: expect.any(Number) }));
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: tp.unpinProject }));
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a", pinned: false }));
  });

  it("sets the project's notifications from the submenu", () => {
    const { onSave } = renderPage([project("a", "Shop", 1)]);
    fireEvent.click(screen.getByRole("button", { name: tp.moreOptions.replace("{name}", "Shop") }));
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(tp.notifications) }));
    expect(screen.getByRole("menuitemradio", { name: new RegExp(tp.notifyCoordinator) }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("menuitemradio", { name: new RegExp(tp.notifyNone) }));
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a", notify: "none" }));
  });

  it("renames a project in place", () => {
    const { onSave } = renderPage([project("a", "Shop", 1)]);
    fireEvent.click(screen.getByRole("button", { name: tp.moreOptions.replace("{name}", "Shop") }));
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(tp.rename) }));
    const input = screen.getByRole("textbox", { name: tp.rename });
    fireEvent.change(input, { target: { value: "Store" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a", name: "Store" }));
  });
});
