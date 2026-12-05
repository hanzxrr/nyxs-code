// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ProjectsList } from "../ProjectsList";
import { getTranslations } from "@/lib/i18n";
import { resetProjectDirectoryForTests, setProjectDirectory } from "@/lib/projects/projectDirectory";
import type { Project } from "@/lib/projects/types";

const tp = getTranslations("en-US").projects.page;
const project = (id: string, name: string, extra: Partial<Project> = {}): Project => ({
  id, name, createdAt: 1, repos: [], instructions: "", defaults: { where: "local" }, coordinatorChatId: `c-${id}`, memoryPath: "", ...extra,
});

afterEach(() => {
  cleanup();
  resetProjectDirectoryForTests();
});

describe("a project's row in the sidebar", () => {
  it("lists pinned projects only, and its ⋯ opens the project's menu, letters and all", () => {
    setProjectDirectory(
      [project("a", "Shop"), project("b", "Blog", { pinned: false })].map((p) => ({ project: p, threads: [], coordinator: { streaming: false, blocked: false }, dot: null })),
      [],
    );
    const onSave = vi.fn(async () => {});
    render(<ProjectsList onOpen={() => {}} actions={{ onSave, onDelete: async () => {}, models: [], defaultModel: "m" }} />);
    expect(screen.queryByText("Blog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tp.moreOptions.replace("{name}", "Shop") }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((b) => b.textContent)).toEqual([
      `${tp.unpin}P`, `${tp.markUnread}U`, `${tp.rename}R`, `${tp.notifications}${tp.shortCoordinator}`, `${tp.settings}S`, `${tp.archive}A`, `${tp.delete}D`,
    ]);
    fireEvent.keyDown(document, { key: "p" });
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a", pinned: false }));
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
